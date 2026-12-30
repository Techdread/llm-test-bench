// Per-game Visual Reference Catalogue for Game Forge V2.
//
// Stores user-curated reference screenshots under the connected data root:
//   <data-root>/game-forge-v2/references/<game-slug>/
//     manifest.json
//     ref-<id>.<ext>
//
// Visual guide ONLY: selected images are passed to the model/CLI agent as
// art-direction and graphics references (staged by serve.py under .agent-inputs/
// for CLI agents and cleaned up on exit, or sent as inline image_url parts for
// vision-capable in-app models). They are NEVER copied into the generated
// game's project directory and NEVER mutate frozen prompt text.
//
// Pure helpers are DOM-free so node:test exercises slug resolution, manifest
// normalization, prompt guide formatting, and disk CRUD with mock handles.

import { ensureAppNamespace, getRoot } from '../../shared/services/data-root-manager.js';
import { dataUrlByteLength } from '../../shared/services/multimodal-parts.js';
import { REFERENCE_HANDOFF_KEY } from '../../shared/forge/services/playtestContract.js';
import { slugify } from './runStore.js';

export const REFERENCE_MANIFEST_SCHEMA_VERSION = 1;
export const REFERENCES_DIR = 'references';
export const MANIFEST_FILE = 'manifest.json';

// Matches serve.py's AGENT_ATTACHMENT_MAX_COUNT (10) and stays safely below
// AGENT_ATTACHMENT_MAX_BYTES (24 MiB) after base64/JSON framing.
export const MAX_BUILD_REFERENCES = 10;
export const RECOMMENDED_MAX_REFERENCES = 4;
export const MAX_TOTAL_PAYLOAD_BYTES = 20 * 1024 * 1024;
export const DEFAULT_MAX_EDGE_PX = 1280;
export const DIRECT_PASS_MAX_BYTES = 3 * 1024 * 1024;

export const REFERENCE_ROLES = Object.freeze([
  Object.freeze({ id: 'gameplay',  label: 'Gameplay',        hint: 'Core playfield, camera, proportions and contrast' }),
  Object.freeze({ id: 'style',     label: 'Style / Palette', hint: 'Overall colour palette, shading and atmosphere' }),
  Object.freeze({ id: 'title-hud', label: 'Title / HUD',     hint: 'Title screen, typography, score bar and menus' }),
  Object.freeze({ id: 'sprites',   label: 'Sprites / Art',   hint: 'Character/enemy silhouettes, scale and detail' }),
  Object.freeze({ id: 'level-env', label: 'Level / Env',     hint: 'Tiles, backgrounds, parallax layers and props' }),
  Object.freeze({ id: 'other',     label: 'Other',           hint: 'General visual reference' }),
]);

const VALID_ROLE_IDS = new Set(REFERENCE_ROLES.map(r => r.id));
const MIME_TO_EXT = Object.freeze({
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
});
const EXT_TO_MIME = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
});

export function normalizeRole(role) {
  const clean = String(role || '').trim().toLowerCase();
  return VALID_ROLE_IDS.has(clean) ? clean : 'gameplay';
}

export function roleLabel(role) {
  return REFERENCE_ROLES.find(r => r.id === normalizeRole(role))?.label || 'Gameplay';
}

export function normalizeImageMime(mimeType, filename = '') {
  const m = String(mimeType || '').trim().toLowerCase();
  if (m === 'image/jpg') return 'image/jpeg';
  if (MIME_TO_EXT[m]) return m;
  const extMatch = /\.([a-z0-9]+)$/i.exec(String(filename || ''));
  if (extMatch) {
    const guessed = EXT_TO_MIME[`.${extMatch[1].toLowerCase()}`];
    if (guessed) return guessed;
  }
  return '';
}

export function extForMime(mimeType) {
  return MIME_TO_EXT[normalizeImageMime(mimeType)] || '.png';
}

/**
 * Resolve the shared reference-catalogue slug for a game prompt, variant lane,
 * level depth (Sketch / Brief / Design doc), or saved-run metadata record so
 * every version/lane of the same game shares one visual reference catalogue.
 */
export function referenceSlugForGame(game) {
  if (!game) return '';
  if (typeof game === 'string') return slugify(game);
  const raw = game.basedOn
    || game.derivation?.parentPromptId
    || game.variantOf
    || game.gameId
    || game.id
    || game.gameSlug
    || game.title
    || '';
  // Strip any "--<lane>" suffix when falling back to a lane-derived slug.
  const base = String(raw).split('--')[0] || String(raw);
  return slugify(base);
}

export function emptyManifest(gameSlug, gameTitle = '') {
  return {
    schemaVersion: REFERENCE_MANIFEST_SCHEMA_VERSION,
    gameSlug: String(gameSlug || ''),
    gameTitle: String(gameTitle || gameSlug || ''),
    updatedAt: new Date().toISOString(),
    items: [],
  };
}

export function normalizeReferenceItem(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id || !raw.filename) return null;
  const mimeType = normalizeImageMime(raw.mimeType, raw.filename) || 'image/png';
  return {
    id: String(raw.id),
    filename: String(raw.filename),
    originalName: String(raw.originalName || raw.filename),
    mimeType,
    width: Number.isFinite(Number(raw.width)) ? Math.max(0, Math.round(Number(raw.width))) : null,
    height: Number.isFinite(Number(raw.height)) ? Math.max(0, Math.round(Number(raw.height))) : null,
    bytes: Number.isFinite(Number(raw.bytes)) ? Math.max(0, Math.round(Number(raw.bytes))) : 0,
    sha256: typeof raw.sha256 === 'string' ? raw.sha256 : '',
    label: String(raw.label || '').trim().slice(0, 180),
    role: normalizeRole(raw.role),
    source: String(raw.source || 'upload').slice(0, 48),
    addedAt: String(raw.addedAt || new Date().toISOString()),
  };
}

export function normalizeManifest(raw, gameSlug = '', gameTitle = '') {
  const slug = String(raw?.gameSlug || gameSlug || '');
  const title = String(raw?.gameTitle || gameTitle || slug);
  const seen = new Set();
  const items = [];
  for (const entry of Array.isArray(raw?.items) ? raw.items : []) {
    const item = normalizeReferenceItem(entry);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  return {
    schemaVersion: REFERENCE_MANIFEST_SCHEMA_VERSION,
    gameSlug: slug,
    gameTitle: title,
    updatedAt: String(raw?.updatedAt || new Date().toISOString()),
    items,
  };
}

export function selectReferencesByIds(items = [], selectedIds = [], { maxCount = MAX_BUILD_REFERENCES } = {}) {
  const byId = new Map((items || []).map(item => [item.id, item]));
  const chosen = [];
  const seen = new Set();
  for (const id of selectedIds || []) {
    if (chosen.length >= maxCount) break;
    if (seen.has(id)) continue;
    const item = byId.get(id);
    if (!item) continue;
    seen.add(id);
    chosen.push(item);
  }
  return chosen;
}

/**
 * Compact provenance record persisted in forge.json / spec.json so runs guided
 * by screenshots can be compared fairly against reference-free runs.
 */
export function referenceProvenanceRecord(item, gameSlug = '') {
  return {
    id: item.id,
    filename: item.filename,
    originalName: item.originalName || item.filename,
    label: item.label || '',
    role: normalizeRole(item.role),
    width: item.width ?? null,
    height: item.height ?? null,
    sha256: item.sha256 || '',
    mode: 'visual-guide',
    ...(gameSlug ? { path: `references/${gameSlug}/${item.filename}` } : {}),
  };
}

/**
 * Build the prompt addendum describing attached visual-guide screenshots.
 * Kept strictly outside the frozen prompt text (appended alongside build options).
 */
export function buildVisualReferenceGuideBlock(records = [], { backend = 'model' } = {}) {
  const list = (Array.isArray(records) ? records : []).filter(Boolean);
  if (!list.length) return '';
  const isAgent = backend === 'agent';
  const lines = [
    `[Visual Reference Guide — graphics & style direction ONLY (${list.length} screenshot${list.length === 1 ? '' : 's'})]`,
    isAgent
      ? 'The user attached visual reference screenshot(s) staged in `.agent-inputs/`. Inspect EVERY attached image with your file-reading tool BEFORE writing rendering, palette, sprite, or HUD code.'
      : 'The user attached visual reference screenshot(s) alongside this prompt. Study EVERY image carefully BEFORE writing rendering, palette, sprite, or HUD code.',
    'Use these images strictly as a VISUAL GUIDE for art direction — colour palette, shading/lighting, sprite proportions and silhouette clarity, tile/background density, camera framing, parallax depth, and HUD layout.',
    'IMPORTANT: Do NOT copy, embed, or reference `.agent-inputs/` or external image paths in the game files. Draw all game graphics cleanly inside the project (Canvas 2D, WebGL/Three.js, procedural pixel/sprite art, or C framebuffer/graphics API) inspired by the look and polish shown in these guides.',
    'Attached visual guides (in order):',
  ];
  list.forEach((ref, idx) => {
    const tag = roleLabel(ref.role);
    const caption = String(ref.label || '').trim();
    const fallbackName = String(ref.originalName || ref.filename || `reference-${idx + 1}`).trim();
    const dims = ref.width && ref.height ? ` (${ref.width}×${ref.height})` : '';
    lines.push(`- Image ${idx + 1} [${tag}]: ${caption || fallbackName}${dims}`);
  });
  return lines.join('\n');
}

// ── Binary / hashing / browser conversion helpers ────────────────────────────

export function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength).toString('base64');
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < arr.length; i += chunk) {
    binary += String.fromCharCode.apply(null, arr.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function parseDataUrl(dataUrl) {
  const m = /^data:([^;,]+);base64,(.+)$/i.exec(String(dataUrl || ''));
  if (!m) return null;
  const mimeType = normalizeImageMime(m[1]);
  if (!mimeType) return null;
  return { mimeType, bytes: base64ToBytes(m[2]) };
}

export function bytesToDataUrl(bytes, mimeType = 'image/png') {
  return `data:${normalizeImageMime(mimeType) || 'image/png'};base64,${bytesToBase64(bytes)}`;
}

async function sha256Hex(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', arr);
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  }
  return '';
}

async function measureImageBlob(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob);
      const dims = { width: bmp.width, height: bmp.height };
      bmp.close?.();
      return dims;
    } catch { /* fall through */ }
  }
  if (typeof Image !== 'undefined' && typeof URL?.createObjectURL === 'function') {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve({ width: img.naturalWidth || 0, height: img.naturalHeight || 0 }); };
      img.onerror = () => { URL.revokeObjectURL(url); resolve({ width: null, height: null }); };
      img.src = url;
    });
  }
  return { width: null, height: null };
}

async function resizeBlobForModel(blob, mimeType, { maxEdge = DEFAULT_MAX_EDGE_PX } = {}) {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    const buf = new Uint8Array(await blob.arrayBuffer());
    return { dataUrl: bytesToDataUrl(buf, mimeType), width: null, height: null, bytes: buf.byteLength };
  }
  let bmp;
  try {
    bmp = await createImageBitmap(blob);
  } catch {
    const buf = new Uint8Array(await blob.arrayBuffer());
    return { dataUrl: bytesToDataUrl(buf, mimeType), width: null, height: null, bytes: buf.byteLength };
  }
  try {
    const { width, height } = bmp;
    const longest = Math.max(width, height);
    // Keep crisp native pixels untouched for small/retro screenshots unless huge in bytes.
    if (longest <= maxEdge && blob.size <= DIRECT_PASS_MAX_BYTES && normalizeImageMime(mimeType)) {
      const buf = new Uint8Array(await blob.arrayBuffer());
      return { dataUrl: bytesToDataUrl(buf, mimeType), width, height, bytes: buf.byteLength };
    }
    const scale = longest > maxEdge ? maxEdge / longest : 1;
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, w, h);
    let dataUrl = canvas.toDataURL('image/webp', 0.88);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/png');
    }
    return { dataUrl, width: w, height: h, bytes: dataUrlByteLength(dataUrl) };
  } finally {
    bmp.close?.();
  }
}

// ── Data-root persistence (injectable appRootHandle for node:test) ───────────

async function resolveAppRoot({ appRootHandle = null, silent = false } = {}) {
  if (appRootHandle) return appRootHandle;
  if (silent) {
    const root = await getRoot({ silent: true }).catch(() => null);
    if (!root) return null;
    try {
      return await root.getDirectoryHandle('game-forge-v2');
    } catch {
      return null;
    }
  }
  return ensureAppNamespace('game-forge-v2');
}

async function getReferencesRoot({ appRootHandle = null, create = false, silent = false } = {}) {
  const appRoot = await resolveAppRoot({ appRootHandle, silent: silent && !create });
  if (!appRoot) return null;
  try {
    return await appRoot.getDirectoryHandle(REFERENCES_DIR, { create });
  } catch {
    return null;
  }
}

async function getGameRefDir(gameSlug, { appRootHandle = null, create = false, silent = false } = {}) {
  const slug = slugify(gameSlug);
  if (!slug) throw new Error('A game slug is required for visual references.');
  const refsRoot = await getReferencesRoot({ appRootHandle, create, silent });
  if (!refsRoot) return null;
  try {
    return await refsRoot.getDirectoryHandle(slug, { create });
  } catch {
    return null;
  }
}

async function writeManifest(dirHandle, manifest) {
  manifest.updatedAt = new Date().toISOString();
  const fh = await dirHandle.getFileHandle(MANIFEST_FILE, { create: true });
  const writer = await fh.createWritable();
  await writer.write(JSON.stringify(manifest, null, 2));
  await writer.close();
}

export async function loadReferenceManifest(gameSlug, { gameTitle = '', appRootHandle = null } = {}) {
  const slug = slugify(gameSlug);
  if (!slug) return emptyManifest('', gameTitle);
  const dir = await getGameRefDir(slug, { appRootHandle, create: false, silent: true });
  if (!dir) return emptyManifest(slug, gameTitle);
  try {
    const fh = await dir.getFileHandle(MANIFEST_FILE);
    const parsed = JSON.parse(await (await fh.getFile()).text());
    return normalizeManifest(parsed, slug, gameTitle);
  } catch {
    return emptyManifest(slug, gameTitle);
  }
}

/**
 * Cheaply count saved reference screenshots per game slug across the data root
 * without reading image bytes — used for Library card badges.
 */
export async function listReferenceCounts({ appRootHandle = null } = {}) {
  const counts = new Map();
  const refsRoot = await getReferencesRoot({ appRootHandle, create: false, silent: true });
  if (!refsRoot) return counts;
  for await (const [slug, handle] of refsRoot) {
    if (handle.kind !== 'directory') continue;
    try {
      const fh = await handle.getFileHandle(MANIFEST_FILE);
      const parsed = JSON.parse(await (await fh.getFile()).text());
      const n = Array.isArray(parsed?.items) ? parsed.items.length : 0;
      if (n > 0) counts.set(slug, n);
    } catch { /* ignore empty or malformed dir */ }
  }
  return counts;
}

/**
 * Read a game's reference items along with preview object URLs (in the browser).
 * Call `revoke()` on the returned object when unmounting to free blob URLs.
 */
export async function listGameReferences(gameSlug, { gameTitle = '', appRootHandle = null } = {}) {
  const slug = slugify(gameSlug);
  const manifest = await loadReferenceManifest(slug, { gameTitle, appRootHandle });
  const dir = manifest.items.length
    ? await getGameRefDir(slug, { appRootHandle, create: false, silent: true })
    : null;
  const urls = [];
  const items = [];
  for (const item of manifest.items) {
    let previewUrl = '';
    if (dir && typeof URL?.createObjectURL === 'function') {
      try {
        const fh = await dir.getFileHandle(item.filename);
        const file = await fh.getFile();
        previewUrl = URL.createObjectURL(file);
        urls.push(previewUrl);
      } catch { /* missing file on disk — keep entry visible so user can remove it */ }
    }
    items.push({ ...item, previewUrl });
  }
  return {
    gameSlug: slug,
    gameTitle: manifest.gameTitle,
    items,
    revoke() {
      for (const u of urls) {
        try { URL.revokeObjectURL(u); } catch {}
      }
      urls.length = 0;
    },
  };
}

/**
 * Append a new reference image to a game's visual catalogue (never overwrites).
 * Accepts a browser `File`/`Blob`, raw `Uint8Array`, or `dataUrl`.
 */
export async function addGameReference(gameSlug, {
  file = null,
  bytes = null,
  dataUrl = '',
  mimeType = '',
  originalName = '',
  label = '',
  role = 'gameplay',
  source = 'upload',
  gameTitle = '',
  width = null,
  height = null,
  appRootHandle = null,
} = {}) {
  const slug = slugify(gameSlug);
  if (!slug) throw new Error('Select a game before adding visual references.');

  let rawBytes = null;
  let resolvedMime = '';
  let resolvedName = originalName || file?.name || '';

  if (file) {
    resolvedMime = normalizeImageMime(mimeType || file.type, resolvedName);
    rawBytes = new Uint8Array(await file.arrayBuffer());
  } else if (dataUrl) {
    const parsed = parseDataUrl(dataUrl);
    if (!parsed) throw new Error('Unsupported image data URL (use PNG, JPEG, WebP, or GIF).');
    resolvedMime = parsed.mimeType;
    rawBytes = parsed.bytes;
  } else if (bytes) {
    rawBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    resolvedMime = normalizeImageMime(mimeType, resolvedName);
  }

  if (!rawBytes?.byteLength) throw new Error('Image file is empty.');
  if (!resolvedMime) throw new Error('Unsupported image format — use PNG, JPEG, WebP, or GIF.');

  let dims = { width, height };
  if ((dims.width == null || dims.height == null) && typeof Blob !== 'undefined') {
    dims = await measureImageBlob(new Blob([rawBytes], { type: resolvedMime }));
  }
  const sha256 = await sha256Hex(rawBytes);

  const dir = await getGameRefDir(slug, { appRootHandle, create: true });
  const manifest = await loadReferenceManifest(slug, { gameTitle, appRootHandle });
  if (gameTitle && !manifest.gameTitle) manifest.gameTitle = gameTitle;

  const id = `ref-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const ext = extForMime(resolvedMime);
  const filename = `${id}${ext}`;

  const imgFh = await dir.getFileHandle(filename, { create: true });
  const writer = await imgFh.createWritable();
  await writer.write(rawBytes);
  await writer.close();

  const item = normalizeReferenceItem({
    id,
    filename,
    originalName: resolvedName || filename,
    mimeType: resolvedMime,
    width: dims.width,
    height: dims.height,
    bytes: rawBytes.byteLength,
    sha256,
    label: label || (resolvedName ? resolvedName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ') : ''),
    role,
    source,
    addedAt: new Date().toISOString(),
  });
  manifest.items.push(item);
  await writeManifest(dir, manifest);
  return item;
}

export async function updateGameReference(gameSlug, refId, patch = {}, { appRootHandle = null } = {}) {
  const slug = slugify(gameSlug);
  const dir = await getGameRefDir(slug, { appRootHandle, create: false });
  if (!dir) throw new Error('Reference catalogue folder not found.');
  const manifest = await loadReferenceManifest(slug, { appRootHandle });
  const idx = manifest.items.findIndex(item => item.id === refId);
  if (idx < 0) throw new Error(`Reference ${refId} not found.`);
  const current = manifest.items[idx];
  const updated = normalizeReferenceItem({
    ...current,
    ...(patch.label !== undefined ? { label: String(patch.label) } : {}),
    ...(patch.role !== undefined ? { role: normalizeRole(patch.role) } : {}),
  });
  manifest.items[idx] = updated;
  await writeManifest(dir, manifest);
  return updated;
}

export async function removeGameReference(gameSlug, refId, { appRootHandle = null } = {}) {
  const slug = slugify(gameSlug);
  const dir = await getGameRefDir(slug, { appRootHandle, create: false });
  if (!dir) return false;
  const manifest = await loadReferenceManifest(slug, { appRootHandle });
  const idx = manifest.items.findIndex(item => item.id === refId);
  if (idx < 0) return false;
  const [removed] = manifest.items.splice(idx, 1);
  if (removed?.filename) {
    try { await dir.removeEntry(removed.filename); } catch { /* already gone */ }
  }
  await writeManifest(dir, manifest);
  return true;
}

/**
 * Load and prepare selected visual-guide references for a Build or Improve run.
 * Returns payloads ready for BOTH CLI agents (`attachments`) and in-app models
 * (`taskImages`), plus compact provenance (`records`) for forge.json/spec.json.
 */
export async function prepareReferencePayloads(gameSlug, selectedIds = [], {
  maxEdge = DEFAULT_MAX_EDGE_PX,
  maxCount = MAX_BUILD_REFERENCES,
  maxTotalBytes = MAX_TOTAL_PAYLOAD_BYTES,
  appRootHandle = null,
} = {}) {
  const slug = slugify(gameSlug);
  if (!slug || !Array.isArray(selectedIds) || !selectedIds.length) {
    return { attachments: [], taskImages: [], records: [], skipped: [] };
  }
  const manifest = await loadReferenceManifest(slug, { appRootHandle });
  const chosen = selectReferencesByIds(manifest.items, selectedIds, { maxCount });
  if (!chosen.length) return { attachments: [], taskImages: [], records: [], skipped: [] };
  const dir = await getGameRefDir(slug, { appRootHandle, create: false, silent: true });
  if (!dir) return { attachments: [], taskImages: [], records: [], skipped: [] };

  const attachments = [];
  const taskImages = [];
  const records = [];
  const skipped = [];
  let totalBytes = 0;

  for (const item of chosen) {
    let file;
    try {
      const fh = await dir.getFileHandle(item.filename);
      file = await fh.getFile();
    } catch {
      skipped.push({ id: item.id, reason: 'file missing on disk' });
      continue;
    }

    const encoded = await resizeBlobForModel(file, item.mimeType, { maxEdge });
    if (totalBytes + encoded.bytes > maxTotalBytes) {
      skipped.push({ id: item.id, reason: 'exceeds 20 MiB visual-guide payload cap' });
      continue;
    }
    totalBytes += encoded.bytes;

    const record = referenceProvenanceRecord({
      ...item,
      width: encoded.width ?? item.width,
      height: encoded.height ?? item.height,
    }, slug);

    attachments.push({ dataUrl: encoded.dataUrl });
    taskImages.push({
      dataUrl: encoded.dataUrl,
      evidenceRef: {
        path: record.path,
        label: record.label || record.originalName,
        role: record.role,
        width: record.width,
        height: record.height,
        sha256: record.sha256,
        bytes: encoded.bytes,
      },
    });
    records.push(record);
  }

  return { attachments, taskImages, records, skipped };
}

/** Read and clear a pending screenshot reference sent from Arcade Playtest Lab. */
export function consumeReferenceHandoff() {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(REFERENCE_HANDOFF_KEY);
    if (!raw) return null;
    localStorage.removeItem(REFERENCE_HANDOFF_KEY);
    const parsed = JSON.parse(raw);
    if (!parsed?.imageDataUrl) return null;
    return parsed;
  } catch {
    return null;
  }
}
