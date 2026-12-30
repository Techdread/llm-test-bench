// Shared visual & video evidence capture and compact append-only storage
// for the Forge family ("Eyes for the Forge").
//
// Design goals:
// 1. DOM-free at import time so every pure helper (capture plans, SHA-256
//    deduplication, evidence persistence, pixel/motion analysis) is unit-tested
//    in Node.
// 2. Small, model-appropriate media by default:
//      - still:         WebP q=0.82, max 896×504   (~40–80 KB)
//      - clip:          640×360 @ 8 fps, 4 s, 320 kbps H.264/VP9 (~160 KB)
//      - contact_sheet: labelled WebP grid (q=0.80) (~80–120 KB)
// 3. Content-addressed append-only storage under `<runDir>/evidence/`:
//      - binary saved once as `evidence/<kind>-<sha12>.<ext>` (deduplicated)
//      - tiny recipe sidecar `evidence/turn-<NN>-<seq>.json` (<1 KB)
//      - traces hold only `{ type: 'video_ref'|'image_ref', path, sha256, ... }`

import { buildProjectPreview } from './previewAdapters.js';

const MEDIABUNNY_URL = new URL('../../lib/mediabunny/1.66.5/index.mjs', import.meta.url).href;

export const EVIDENCE_DIR = 'evidence';

export const VISUAL_PRESETS = Object.freeze({
  still: Object.freeze({
    mode: 'still',
    width: 896,
    height: 504,
    quality: 0.82,
    mimeType: 'image/webp',
    settleMs: 700,
  }),
  clip: Object.freeze({
    mode: 'clip',
    width: 640,
    height: 360,
    fps: 8,
    durationSec: 4,
    bitrate: 320_000,
    quality: 0.80,
    settleMs: 600,
  }),
  contact_sheet: Object.freeze({
    mode: 'contact_sheet',
    width: 320,
    height: 180,
    cols: 3,
    frames: 6,
    durationSec: 4,
    quality: 0.80,
    mimeType: 'image/webp',
    settleMs: 600,
  }),
  turntable: Object.freeze({
    mode: 'clip',
    width: 512,
    height: 512,
    fps: 8,
    durationSec: 3.5,
    bitrate: 320_000,
    quality: 0.80,
    settleMs: 600,
  }),
});

export const CAPTURE_LIMITS = Object.freeze({
  minWidth: 160,
  maxWidth: 1024,
  minHeight: 120,
  maxHeight: 768,
  minFps: 2,
  maxFps: 12,
  minDurationSec: 1,
  maxDurationSec: 8,
  minFrames: 2,
  maxFrames: 9,
  maxBitrate: 500_000,
  minBitrate: 120_000,
  maxActions: 24,
});

const EXT_BY_MIME = Object.freeze({
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'image/webp': 'webp',
  'image/png': 'png',
  'image/jpeg': 'jpg',
});

function clamp(n, min, max, fallback) {
  const num = Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function even(n) {
  const r = Math.round(n);
  return r % 2 === 0 ? r : r - 1;
}

/** Normalize and cap an inspect_visual request into a compact capture plan. */
export function normalizeCapturePlan(options = {}) {
  const rawMode = String(options?.mode || 'still').toLowerCase().replace(/-/g, '_');
  const mode = ['still', 'clip', 'contact_sheet', 'turntable'].includes(rawMode) ? rawMode : 'still';
  const preset = VISUAL_PRESETS[mode] || VISUAL_PRESETS.still;
  const vp = options?.viewport && typeof options.viewport === 'object' ? options.viewport : null;

  const width = even(clamp(vp?.width ?? options?.width, CAPTURE_LIMITS.minWidth, CAPTURE_LIMITS.maxWidth, preset.width));
  const height = even(clamp(vp?.height ?? options?.height, CAPTURE_LIMITS.minHeight, CAPTURE_LIMITS.maxHeight, preset.height));
  const fps = Math.round(clamp(options?.fps, CAPTURE_LIMITS.minFps, CAPTURE_LIMITS.maxFps, preset.fps || 8));
  const durationSec = Number(clamp(
    options?.durationSec,
    CAPTURE_LIMITS.minDurationSec,
    CAPTURE_LIMITS.maxDurationSec,
    preset.durationSec || 4,
  ).toFixed(2));
  const startSec = Math.max(0, Number(options?.startSec) || 0);
  const frames = Math.round(clamp(
    options?.frames,
    CAPTURE_LIMITS.minFrames,
    CAPTURE_LIMITS.maxFrames,
    preset.frames || 6,
  ));
  const bitrate = Math.round(clamp(
    options?.bitrate,
    CAPTURE_LIMITS.minBitrate,
    CAPTURE_LIMITS.maxBitrate,
    preset.bitrate || 320_000,
  ));
  const actions = Array.isArray(options?.actions)
    ? options.actions.slice(0, CAPTURE_LIMITS.maxActions).map(normalizeAction).filter(Boolean)
    : [];

  return {
    mode: mode === 'turntable' ? 'clip' : mode,
    preset: mode,
    width,
    height,
    fps,
    durationSec,
    startSec,
    frames,
    cols: preset.cols || 3,
    bitrate,
    quality: preset.quality || 0.80,
    settleMs: Math.round(clamp(options?.settleMs, 100, 4000, preset.settleMs || 600)),
    actions,
    question: String(options?.question || '').trim().slice(0, 400),
    preferFormat: options?.preferFormat === 'image' ? 'image' : 'video',
  };
}

function normalizeAction(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = String(raw.kind || raw.action || '').toLowerCase();
  if (!['clickstart', 'click', 'key', 'wait', 'drag', 'scroll'].includes(kind)) return null;
  return {
    kind,
    ...(raw.code ? { code: String(raw.code).slice(0, 40) } : {}),
    ...(raw.key ? { key: String(raw.key).slice(0, 40) } : {}),
    ...(raw.selector ? { selector: String(raw.selector).slice(0, 120) } : {}),
    ...(Number.isFinite(Number(raw.x)) ? { x: Number(raw.x) } : {}),
    ...(Number.isFinite(Number(raw.y)) ? { y: Number(raw.y) } : {}),
    ...(Number.isFinite(Number(raw.dx)) ? { dx: Number(raw.dx) } : {}),
    ...(Number.isFinite(Number(raw.dy)) ? { dy: Number(raw.dy) } : {}),
    ms: Math.round(clamp(raw.holdMs ?? raw.ms, 30, 3000, 300)),
  };
}

// ── SHA-256 (Web Crypto + pure-JS fallback for insecure/Node contexts) ──

const SHA_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Fallback(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map(n => n.toString(16).padStart(8, '0')).join('');
}

export async function sha256Hex(data) {
  const bytes = data instanceof Uint8Array
    ? data
    : (data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(await data.arrayBuffer()));
  if (globalThis.crypto?.subtle) {
    try {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
      return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
    } catch { /* fall through to pure JS */ }
  }
  return sha256Fallback(bytes);
}

export function bytesToDataUrl(bytes, mimeType) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < arr.length; i += chunk) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunk));
  }
  const b64 = typeof btoa === 'function'
    ? btoa(binary)
    : Buffer.from(arr).toString('base64');
  return `data:${mimeType};base64,${b64}`;
}

export function extensionForMediaMime(mimeType = '') {
  const clean = String(mimeType).toLowerCase().split(';')[0].trim();
  return EXT_BY_MIME[clean] || (clean.startsWith('video/') ? 'mp4' : 'webp');
}

// ── Content-addressed append-only persistence in `<runDir>/evidence/` ──

async function fileExists(dir, name) {
  try {
    await dir.getFileHandle(name);
    return true;
  } catch {
    return false;
  }
}

async function nextRecipeFilename(dir, turn) {
  const t = String(Math.max(0, Number(turn) || 0)).padStart(2, '0');
  for (let seq = 1; seq < 1000; seq++) {
    const name = `turn-${t}-${String(seq).padStart(2, '0')}.json`;
    if (!(await fileExists(dir, name))) return name;
  }
  return `turn-${t}-${Date.now()}.json`;
}

/**
 * Persist one visual evidence binary into `<runDir>/evidence/`, deduplicated
 * by SHA-256, plus a tiny append-only JSON recipe sidecar.
 * Returns a compact VisualEvidenceRef safe to embed in trace.json / forge.json.
 */
export async function saveVisualEvidence(runDir, {
  bytes,
  mimeType,
  kind = 'clip',
  turn = 0,
  width = null,
  height = null,
  fps = null,
  durationMs = null,
  label = '',
  recipe = null,
  diagnostics = null,
} = {}) {
  const arr = bytes instanceof Uint8Array
    ? bytes
    : (bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : new Uint8Array(await bytes.arrayBuffer()));
  const cleanMime = String(mimeType || 'image/webp').split(';')[0].trim().toLowerCase();
  const ext = extensionForMediaMime(cleanMime);
  const sha256 = await sha256Hex(arr);
  const isVideo = cleanMime.startsWith('video/');
  const safeKind = String(kind || (isVideo ? 'clip' : 'still')).replace(/[^a-z0-9_-]+/gi, '-').toLowerCase();
  const binaryName = `${safeKind}-${sha256.slice(0, 12)}.${ext}`;
  const relPath = `${EVIDENCE_DIR}/${binaryName}`;

  let deduplicated = false;
  let recipePath = null;

  if (runDir && typeof runDir.getDirectoryHandle === 'function') {
    const evidenceDir = await runDir.getDirectoryHandle(EVIDENCE_DIR, { create: true });
    if (await fileExists(evidenceDir, binaryName)) {
      deduplicated = true;
    } else {
      const fh = await evidenceDir.getFileHandle(binaryName, { create: true });
      const w = await fh.createWritable();
      await w.write(arr);
      await w.close();
    }

    const recipeName = await nextRecipeFilename(evidenceDir, turn);
    recipePath = `${EVIDENCE_DIR}/${recipeName}`;
    const recipeDoc = {
      schemaVersion: 1,
      capturedAt: new Date().toISOString(),
      turn: Number(turn) || 0,
      kind: safeKind,
      path: relPath,
      sha256,
      mimeType: cleanMime,
      bytes: arr.byteLength,
      width,
      height,
      ...(fps != null ? { fps } : {}),
      ...(durationMs != null ? { durationMs } : {}),
      ...(label ? { label } : {}),
      ...(recipe ? { recipe } : {}),
      ...(diagnostics ? { diagnostics } : {}),
    };
    const rfh = await evidenceDir.getFileHandle(recipeName, { create: true });
    const rw = await rfh.createWritable();
    await rw.write(JSON.stringify(recipeDoc, null, 2));
    await rw.close();
  }

  return {
    type: isVideo ? 'video_ref' : 'image_ref',
    kind: safeKind,
    path: relPath,
    ...(recipePath ? { recipePath } : {}),
    sha256,
    mimeType: cleanMime,
    bytes: arr.byteLength,
    width,
    height,
    ...(fps != null ? { fps } : {}),
    ...(durationMs != null ? { durationMs } : {}),
    ...(label ? { label } : {}),
    deduplicated,
  };
}

/** Read a saved visual evidence file from `<runDir>/evidence/...` as a File/Blob. */
export async function readVisualEvidenceFile(runDir, relPath) {
  if (!runDir || !relPath) return null;
  try {
    const parts = String(relPath).replace(/^\/+/, '').split('/').filter(Boolean);
    let dir = runDir;
    for (let i = 0; i < parts.length - 1; i++) dir = await dir.getDirectoryHandle(parts[i]);
    const fh = await dir.getFileHandle(parts[parts.length - 1]);
    return await fh.getFile();
  } catch {
    return null;
  }
}

// ── Pure pixel / motion telemetry (tested in Node) ──

function samplePairDiff(a, b, tolerance = 20) {
  if (!a || !b || a.length !== b.length) return 0;
  let changed = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i][0] - b[i][0]) + Math.abs(a[i][1] - b[i][1]) + Math.abs(a[i][2] - b[i][2]);
    if (d > tolerance) changed++;
  }
  return changed;
}

/**
 * Summarize 25-point RGB samples captured across one or more frames.
 * Gives the model immediate objective signals (blank canvas, flat color,
 * whether motion actually occurred) alongside the image/video itself.
 */
export function analyzeSampledFrames(samples = []) {
  const valid = (samples || []).filter(s => Array.isArray(s) && s.length > 0);
  if (!valid.length) {
    return { framesAnalyzed: 0, blank: null, distinctColours: 0, maxFrameDelta: 0, animated: null };
  }
  let maxDistinct = 0;
  for (const s of valid) {
    const distinct = new Set(s.map(p => `${p[0] >> 3},${p[1] >> 3},${p[2] >> 3}`)).size;
    if (distinct > maxDistinct) maxDistinct = distinct;
  }
  let maxDelta = 0;
  for (let i = 1; i < valid.length; i++) {
    const delta = samplePairDiff(valid[i - 1], valid[i]);
    if (delta > maxDelta) maxDelta = delta;
  }
  const blank = maxDistinct <= 1;
  const animated = valid.length >= 2 ? maxDelta > 0 : null;
  return {
    framesAnalyzed: valid.length,
    blank,
    distinctColours: maxDistinct,
    maxFrameDelta: maxDelta,
    animated,
  };
}

export function formatVisualSummary({ plan, ref, analysis, errors = [], canvasInfo = null, source = 'live' }) {
  const lines = [];
  const kindLabel = ref?.type === 'video_ref' ? 'video clip' : (plan.mode === 'contact_sheet' ? 'contact sheet' : 'still image');
  const dims = ref?.width && ref?.height ? `${ref.width}×${ref.height}` : `${plan.width}×${plan.height}`;
  const kb = ref?.bytes != null ? `${(ref.bytes / 1024).toFixed(1)} KB` : '';
  const timing = ref?.durationMs ? `, ${(ref.durationMs / 1000).toFixed(1)}s @ ${ref.fps || plan.fps} fps` : '';
  lines.push(`Captured ${kindLabel} (${dims}${timing}${kb ? `, ${kb}` : ''}, source: ${source}).`);
  if (ref?.path) lines.push(`Saved evidence: ${ref.path}${ref.deduplicated ? ' (deduplicated)' : ''}`);
  if (canvasInfo) lines.push(`Canvas: ${canvasInfo.width}×${canvasInfo.height} (${canvasInfo.kind})`);
  if (analysis && analysis.framesAnalyzed > 0) {
    const flags = [];
    if (analysis.blank) flags.push('WARNING: frame appears blank/single solid colour');
    else flags.push(`${analysis.distinctColours} distinct colour buckets`);
    if (analysis.animated === true) flags.push(`motion detected (max ${analysis.maxFrameDelta}/25 sample points changed)`);
    else if (analysis.animated === false) flags.push('WARNING: no pixel motion detected across frames');
    lines.push(`Pixel check: ${flags.join('; ')}.`);
  }
  if (errors.length) {
    lines.push(`Console/runtime errors (${errors.length}):`);
    for (const e of errors.slice(0, 8)) lines.push(`- ${e.message || e}`);
  } else {
    lines.push('Console/runtime errors: none.');
  }
  return lines.join('\n');
}

// ── Browser-only sandbox capture engine ──

const VISUAL_PROBE_BOOTSTRAP = `(() => {
  const P = window.__forgeVisualProbe = { errors: [], contexts: 0 };
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, options) {
    const gl = type === 'webgl' || type === 'webgl2';
    const ctx = getContext.call(this, type, gl ? { ...(options || {}), preserveDrawingBuffer: true } : options);
    if (ctx && gl) { this.__forgeGl = ctx; P.contexts++; }
    if (ctx && type === 'webgpu') { this.__forgeGpu = true; P.contexts++; }
    return ctx;
  };
  const AC = window.AudioContext || window.webkitAudioContext;
  if (AC) {
    const Muted = class extends AC {
      constructor(...a) { super(...a); try { super.suspend(); } catch {} }
      resume() { return Promise.resolve(); }
    };
    window.AudioContext = Muted;
    if (window.webkitAudioContext) window.webkitAudioContext = Muted;
  }
  const origErr = console.error;
  console.error = function (...args) {
    P.errors.push({ kind: 'console.error', message: args.map(a => String(a)).join(' ').slice(0, 300) });
    return origErr.apply(this, args);
  };
  window.addEventListener('error', e => {
    P.errors.push({ kind: 'error', message: String(e?.message || e?.error || 'script error').slice(0, 300) });
  });
  window.addEventListener('unhandledrejection', e => {
    P.errors.push({ kind: 'rejection', message: String(e?.reason?.message || e?.reason || 'unhandled rejection').slice(0, 300) });
  });
  P.mainCanvas = () => [...document.querySelectorAll('canvas')]
    .filter(c => c.width > 0 && c.height > 0 && c.isConnected)
    .sort((a, b) => (b.width * b.height) - (a.width * a.height))[0] || null;
})();`;

const START_BUTTON_RE = /^\s*(start|play|new game|begin|start game|play game|click to (start|play)|enter)\b/i;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function sampleCanvas25(canvas) {
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    const W = canvas.width, H = canvas.height;
    const out = [];
    for (let i = 1; i <= 5; i++) {
      for (let j = 1; j <= 5; j++) {
        const x = Math.floor((W * i) / 6);
        const y = Math.floor((H * j) / 6);
        const px = ctx.getImageData(x, y, 1, 1).data;
        out.push([px[0], px[1], px[2]]);
      }
    }
    return out;
  } catch {
    return null;
  }
}

function drawLetterboxed(srcCanvas, destCanvas) {
  const ctx = destCanvas.getContext('2d');
  ctx.fillStyle = '#0e1116';
  ctx.fillRect(0, 0, destCanvas.width, destCanvas.height);
  if (!srcCanvas || !srcCanvas.width || !srcCanvas.height) return false;
  const scale = Math.min(destCanvas.width / srcCanvas.width, destCanvas.height / srcCanvas.height);
  const dw = Math.max(1, Math.round(srcCanvas.width * scale));
  const dh = Math.max(1, Math.round(srcCanvas.height * scale));
  const dx = Math.floor((destCanvas.width - dw) / 2);
  const dy = Math.floor((destCanvas.height - dh) / 2);
  ctx.drawImage(srcCanvas, dx, dy, dw, dh);
  return true;
}

async function snapshotDomToCanvas(doc, destCanvas) {
  const ctx = destCanvas.getContext('2d');
  ctx.fillStyle = '#0e1116';
  ctx.fillRect(0, 0, destCanvas.width, destCanvas.height);
  try {
    const xml = new XMLSerializer().serializeToString(doc.documentElement);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${destCanvas.width}" height="${destCanvas.height}"><foreignObject width="100%" height="100%">${xml}</foreignObject></svg>`;
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });
      ctx.drawImage(img, 0, 0, destCanvas.width, destCanvas.height);
      return true;
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return false;
  }
}

async function canvasToBlob(canvas, mimeType = 'image/webp', quality = 0.82) {
  const blob = await new Promise(resolve => canvas.toBlob(resolve, mimeType, quality));
  if (blob) return blob;
  return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
}

function stitchContactSheet(frameCanvases, timestamps, { cols = 3, tileWidth = 320, tileHeight = 180 } = {}) {
  const n = frameCanvases.length;
  const c = Math.min(cols, Math.max(1, n));
  const rows = Math.ceil(n / c);
  const grid = document.createElement('canvas');
  grid.width = c * tileWidth;
  grid.height = rows * tileHeight;
  const g = grid.getContext('2d');
  g.fillStyle = '#0e1116';
  g.fillRect(0, 0, grid.width, grid.height);
  frameCanvases.forEach((fc, idx) => {
    const x = (idx % c) * tileWidth;
    const y = Math.floor(idx / c) * tileHeight;
    g.drawImage(fc, x, y, tileWidth, tileHeight);
    const label = `${Number(timestamps[idx] || 0).toFixed(2)}s`;
    g.fillStyle = 'rgba(0, 0, 0, 0.72)';
    g.fillRect(x + 4, y + tileHeight - 22, 58, 18);
    g.fillStyle = '#ffffff';
    g.font = 'bold 12px monospace';
    g.fillText(label, x + 9, y + tileHeight - 9);
  });
  return grid;
}

async function encodeClipWithMediabunny(frameCanvases, { width, height, fps, bitrate }) {
  try {
    const MB = await import(MEDIABUNNY_URL);
    const candidates = [
      { codec: 'avc', mimeType: 'video/mp4', format: () => new MB.Mp4OutputFormat({ fastStart: 'in-memory' }) },
      { codec: 'vp9', mimeType: 'video/webm', format: () => new MB.WebMOutputFormat() },
      { codec: 'vp8', mimeType: 'video/webm', format: () => new MB.WebMOutputFormat() },
    ];
    let chosen = null;
    for (const c of candidates) {
      try {
        if (await MB.canEncodeVideo(c.codec, { width, height, bitrate })) {
          chosen = c;
          break;
        }
      } catch { /* try next codec */ }
    }
    if (!chosen) return null;

    const target = new MB.BufferTarget();
    const output = new MB.Output({ format: chosen.format(), target });
    const stage = document.createElement('canvas');
    stage.width = width;
    stage.height = height;
    const sctx = stage.getContext('2d');
    const source = new MB.CanvasSource(stage, { codec: chosen.codec, bitrate });
    output.addVideoTrack(source, { frameRate: fps });
    await output.start();

    const frameDur = 1 / fps;
    for (let i = 0; i < frameCanvases.length; i++) {
      sctx.clearRect(0, 0, width, height);
      sctx.drawImage(frameCanvases[i], 0, 0, width, height);
      await source.add(i * frameDur, frameDur);
    }
    source.close();
    await output.finalize();
    const bytes = new Uint8Array(target.buffer);
    return { bytes, mimeType: chosen.mimeType, codec: chosen.codec };
  } catch {
    return null;
  }
}

async function runAction(win, doc, canvas, action) {
  if (!action) return;
  if (action.kind === 'wait') {
    await sleep(action.ms);
    return;
  }
  if (action.kind === 'clickstart') {
    const btn = [...doc.querySelectorAll('button, [role="button"], a, input[type="button"], input[type="submit"]')]
      .find(el => START_BUTTON_RE.test(el.textContent || el.value || el.getAttribute?.('aria-label') || ''));
    if (btn) btn.click();
    else if (canvas) canvas.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
    await sleep(Math.min(action.ms, 500));
    return;
  }
  if (action.kind === 'click') {
    const el = action.selector ? doc.querySelector(action.selector) : (canvas || doc.body);
    if (el) {
      const rect = el.getBoundingClientRect?.() || { left: 0, top: 0, width: 100, height: 100 };
      const clientX = action.x != null ? action.x : rect.left + rect.width / 2;
      const clientY = action.y != null ? action.y : rect.top + rect.height / 2;
      el.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true, clientX, clientY }));
      el.dispatchEvent(new win.MouseEvent('mousedown', { bubbles: true, clientX, clientY }));
      el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, clientX, clientY }));
      el.dispatchEvent(new win.MouseEvent('mouseup', { bubbles: true, clientX, clientY }));
    }
    await sleep(Math.min(action.ms, 300));
    return;
  }
  if (action.kind === 'key') {
    const code = action.code || action.key || 'Space';
    const key = action.key || code;
    const target = canvas || doc.body || win;
    target.dispatchEvent(new win.KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }));
    win.dispatchEvent(new win.KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }));
    await sleep(action.ms);
    target.dispatchEvent(new win.KeyboardEvent('keyup', { key, code, bubbles: true, cancelable: true }));
    win.dispatchEvent(new win.KeyboardEvent('keyup', { key, code, bubbles: true, cancelable: true }));
    return;
  }
  if (action.kind === 'drag' && canvas) {
    const rect = canvas.getBoundingClientRect();
    const x0 = action.x ?? (rect.left + rect.width / 2);
    const y0 = action.y ?? (rect.top + rect.height / 2);
    const dx = action.dx ?? 120;
    const dy = action.dy ?? 0;
    const steps = 6;
    canvas.dispatchEvent(new win.PointerEvent('pointerdown', { bubbles: true, clientX: x0, clientY: y0, button: 0 }));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      canvas.dispatchEvent(new win.PointerEvent('pointermove', {
        bubbles: true, clientX: x0 + dx * t, clientY: y0 + dy * t, buttons: 1,
      }));
      await sleep(Math.max(16, Math.floor(action.ms / steps)));
    }
    canvas.dispatchEvent(new win.PointerEvent('pointerup', { bubbles: true, clientX: x0 + dx, clientY: y0 + dy, button: 0 }));
  }
}

/**
 * Boot a Forge project in a hidden sandboxed iframe, capture a compact still,
 * contact sheet, or short Mediabunny MP4/WebM clip, persist it to
 * `<runDir>/evidence/`, and return `{ summary, media, ref, diagnostics }`.
 */
export async function captureProjectVisual(projectHandle, options = {}) {
  if (typeof document === 'undefined') {
    throw new Error('Visual inspection requires a browser environment.');
  }
  const plan = normalizeCapturePlan(options);
  const previewBuilder = typeof options.previewBuilder === 'function' ? options.previewBuilder : buildProjectPreview;
  const runDir = options.runDir || null;
  const turn = Number(options.turn) || 0;

  const preview = await previewBuilder(projectHandle, {
    bootstrap: VISUAL_PROBE_BOOTSTRAP,
    ...(options.previewOptions || {}),
  });
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${plan.width}px;height:${plan.height}px;border:0;opacity:0.01;pointer-events:none;`;
  frame.sandbox = 'allow-scripts allow-same-origin allow-forms allow-pointer-lock';

  const hostErrors = [];
  const onMessage = event => {
    if (event.source !== frame.contentWindow) return;
    if (event.data?.type === 'forge-error' || event.data?.type === 'error') {
      hostErrors.push({ kind: 'message', message: String(event.data.message || event.data.error || 'error') });
    }
  };
  window.addEventListener('message', onMessage);

  try {
    document.body.appendChild(frame);
    const loaded = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Visual capture preview load timed out.')), 15_000);
      frame.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
    });
    if (preview.url) frame.src = preview.url;
    else if (preview.html) frame.srcdoc = preview.html;
    else throw new Error('Preview builder returned neither url nor html.');
    await loaded;
    await sleep(plan.settleMs);

    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    const probe = win.__forgeVisualProbe || { errors: [], mainCanvas: () => null };

    // Wait for window.forgeAnimation.ready() if this is a time-contract animation.
    const fa = win.forgeAnimation && typeof win.forgeAnimation.renderAt === 'function' ? win.forgeAnimation : null;
    if (fa) {
      if (typeof fa.ready === 'function') {
        await Promise.race([Promise.resolve(fa.ready()), sleep(10_000)]);
      }
      if (typeof fa.setSize === 'function') {
        try { fa.setSize(plan.width, plan.height, 1); } catch { /* best-effort */ }
      }
    }

    const grabFrame = async () => {
      const snap = document.createElement('canvas');
      snap.width = plan.width;
      snap.height = plan.height;
      const src = probe.mainCanvas?.() || doc.querySelector('canvas');
      let gotCanvas = false;
      if (src && src.width > 0 && src.height > 0) {
        gotCanvas = drawLetterboxed(src, snap);
      }
      if (!gotCanvas) {
        await snapshotDomToCanvas(doc, snap);
      }
      return { canvas: snap, sample: sampleCanvas25(snap) };
    };

    const mainCanvas = probe.mainCanvas?.() || doc.querySelector('canvas');
    const canvasInfo = mainCanvas
      ? { width: mainCanvas.width, height: mainCanvas.height, kind: mainCanvas.__forgeGl ? 'webgl' : (mainCanvas.__forgeGpu ? 'webgpu' : '2d') }
      : null;

    // Run any initial scripted actions before a still capture.
    if (plan.mode === 'still') {
      for (const act of plan.actions) {
        await runAction(win, doc, probe.mainCanvas?.() || doc.querySelector('canvas'), act);
      }
      if (fa) {
        try { fa.renderAt(plan.startSec); } catch (e) { probe.errors.push({ kind: 'renderAt', message: e.message }); }
      }
      const { canvas: snap, sample } = await grabFrame();
      const blob = await canvasToBlob(snap, 'image/webp', plan.quality);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const mimeType = blob.type || 'image/webp';
      const errors = [...(probe.errors || []), ...hostErrors];
      const analysis = analyzeSampledFrames(sample ? [sample] : []);
      const ref = await saveVisualEvidence(runDir, {
        bytes, mimeType, kind: 'still', turn,
        width: snap.width, height: snap.height, label: plan.question || 'still',
        recipe: { mode: 'still', width: plan.width, height: plan.height, startSec: plan.startSec, actions: plan.actions },
        diagnostics: { analysis, errorCount: errors.length, canvasInfo },
      });
      const dataUrl = bytesToDataUrl(bytes, mimeType);
      const summary = formatVisualSummary({ plan, ref, analysis, errors, canvasInfo, source: fa ? 'forgeAnimation' : (canvasInfo ? 'canvas' : 'dom') });
      return {
        summary,
        media: { kind: 'image', dataUrl, mimeType, ref },
        ref,
        diagnostics: { analysis, errors, canvasInfo },
      };
    }

    // Multi-frame capture (clip or contact_sheet).
    const frameCanvases = [];
    const timestamps = [];
    const samples = [];
    const sourceLabel = fa ? 'forgeAnimation' : (canvasInfo ? 'live-canvas' : 'live-dom');

    if (fa) {
      // Deterministic time-contract capture: frame-accurate regardless of machine speed.
      const totalDuration = Number.isFinite(fa.loopLength) && fa.loopLength > 0
        ? fa.loopLength
        : (Number.isFinite(fa.duration) && fa.duration > 0 ? fa.duration : plan.durationSec);
      const span = Math.min(plan.durationSec, Math.max(0.5, totalDuration - plan.startSec));
      const count = plan.mode === 'contact_sheet'
        ? plan.frames
        : Math.max(4, Math.round(span * plan.fps));
      for (let i = 0; i < count; i++) {
        const t = plan.startSec + (count > 1 ? (span * i) / (count - 1) : 0);
        try { fa.renderAt(t); } catch (e) { probe.errors.push({ kind: 'renderAt', message: e.message }); }
        const { canvas: snap, sample } = await grabFrame();
        frameCanvases.push(snap);
        timestamps.push(t);
        if (sample) samples.push(sample);
      }
    } else {
      // Live canvas / interactive capture, optionally driven by scripted actions.
      const count = plan.mode === 'contact_sheet'
        ? plan.frames
        : Math.max(4, Math.round(plan.durationSec * plan.fps));
      const intervalMs = Math.max(40, Math.round((plan.durationSec * 1000) / count));
      let actionIdx = 0;
      const startMs = performance.now();
      for (let i = 0; i < count; i++) {
        if (actionIdx < plan.actions.length && i === Math.floor((actionIdx * count) / Math.max(1, plan.actions.length))) {
          await runAction(win, doc, probe.mainCanvas?.() || doc.querySelector('canvas'), plan.actions[actionIdx]);
          actionIdx++;
        }
        const { canvas: snap, sample } = await grabFrame();
        frameCanvases.push(snap);
        timestamps.push((performance.now() - startMs) / 1000);
        if (sample) samples.push(sample);
        if (i + 1 < count) await sleep(intervalMs);
      }
    }

    const errors = [...(probe.errors || []), ...hostErrors];
    const analysis = analyzeSampledFrames(samples);
    const durationMs = Math.round(plan.durationSec * 1000);

    // Build a compact WebP contact sheet helper (used directly for contact_sheet
    // mode, as primary when preferFormat === 'image' or encoder unavailable, or
    // as in-memory fallbackImageDataUrl for image-only models).
    const buildSheetData = async () => {
      const pickCount = Math.min(plan.frames || 6, frameCanvases.length);
      const picked = [];
      const pickedTimes = [];
      for (let i = 0; i < pickCount; i++) {
        const idx = pickCount === 1 ? 0 : Math.round((i * (frameCanvases.length - 1)) / (pickCount - 1));
        picked.push(frameCanvases[idx]);
        pickedTimes.push(timestamps[idx]);
      }
      const tileW = Math.min(320, plan.width);
      const tileH = Math.max(90, Math.round((tileW * plan.height) / plan.width));
      const sheetCanvas = stitchContactSheet(picked, pickedTimes, {
        cols: plan.cols || 3, tileWidth: tileW, tileHeight: tileH,
      });
      const blob = await canvasToBlob(sheetCanvas, 'image/webp', plan.quality);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      return { bytes, mimeType: blob.type || 'image/webp', width: sheetCanvas.width, height: sheetCanvas.height };
    };

    const wantVideo = plan.mode === 'clip' && plan.preferFormat === 'video';
    const encoded = wantVideo
      ? await encodeClipWithMediabunny(frameCanvases, {
        width: plan.width, height: plan.height, fps: plan.fps, bitrate: plan.bitrate,
      })
      : null;

    if (encoded) {
      const ref = await saveVisualEvidence(runDir, {
        bytes: encoded.bytes,
        mimeType: encoded.mimeType,
        kind: plan.preset === 'turntable' ? 'turntable' : 'clip',
        turn,
        width: plan.width,
        height: plan.height,
        fps: plan.fps,
        durationMs,
        label: plan.question || plan.preset,
        recipe: {
          mode: plan.mode, preset: plan.preset, width: plan.width, height: plan.height,
          fps: plan.fps, durationSec: plan.durationSec, startSec: plan.startSec,
          bitrate: plan.bitrate, codec: encoded.codec, actions: plan.actions,
        },
        diagnostics: { analysis, errorCount: errors.length, canvasInfo },
      });
      // Generate fallback sheet in memory only (not written as a duplicate file on disk)
      // so image-only providers can still consume the observation seamlessly.
      const sheet = await buildSheetData();
      const summary = formatVisualSummary({ plan, ref, analysis, errors, canvasInfo, source: sourceLabel });
      return {
        summary,
        media: {
          kind: 'video',
          dataUrl: bytesToDataUrl(encoded.bytes, encoded.mimeType),
          mimeType: encoded.mimeType,
          fallbackImageDataUrl: bytesToDataUrl(sheet.bytes, sheet.mimeType),
          ref,
        },
        ref,
        diagnostics: { analysis, errors, canvasInfo },
      };
    }

    // Contact-sheet path (requested explicitly, image-only model, or no WebCodecs encoder).
    const sheet = await buildSheetData();
    const ref = await saveVisualEvidence(runDir, {
      bytes: sheet.bytes,
      mimeType: sheet.mimeType,
      kind: 'sheet',
      turn,
      width: sheet.width,
      height: sheet.height,
      durationMs,
      label: plan.question || 'contact-sheet',
      recipe: {
        mode: 'contact_sheet', frames: Math.min(plan.frames || 6, frameCanvases.length),
        durationSec: plan.durationSec, startSec: plan.startSec, actions: plan.actions,
      },
      diagnostics: { analysis, errorCount: errors.length, canvasInfo },
    });
    const summary = formatVisualSummary({
      plan: { ...plan, mode: 'contact_sheet' }, ref, analysis, errors, canvasInfo, source: sourceLabel,
    });
    return {
      summary,
      media: {
        kind: 'image',
        dataUrl: bytesToDataUrl(sheet.bytes, sheet.mimeType),
        mimeType: sheet.mimeType,
        ref,
      },
      ref,
      diagnostics: { analysis, errors, canvasInfo },
    };
  } finally {
    window.removeEventListener('message', onMessage);
    frame.remove();
    preview.revoke?.();
  }
}

/**
 * Default visual inspector for any Forge kernel adapter. Uses the adapter's
 * own preview builder so import maps, vendored libs, and bootstraps match the
 * Forge's real runtime.
 */
export function createAdapterVisualInspector(adapter) {
  return (projectHandle, options = {}) => captureProjectVisual(projectHandle, {
    ...options,
    previewBuilder: typeof adapter?.preview === 'function'
      ? (dir, opts) => adapter.preview(dir, opts)
      : buildProjectPreview,
  });
}
