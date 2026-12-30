// Unified hard-disk package export for Model Insights.
//
// Works across every supported app:
// - Forge apps (Game Forge v2, Animation Forge 3D, Simulation Forge 3D, …):
//     full project ZIP, unpacked folder, standalone single-file HTML
//     (with Three.js Forge minification/packing), and Windows/Linux native
//     desktop packages for C games.
// - Prompt Gallery: portable ZIP package or standalone .html.
// - SVG Benchmark: portable ZIP package (SVG + standalone viewer + prompt) or .svg.
// - LLM Mesh Studio: portable ZIP package (source.json + prompt + metadata) or .json.
//
// Pure package-assembly functions never touch the DOM so node:test drives them
// directly. Browser save helpers reuse shared/services/save-file.js.

import { zipSync } from '../../shared/lib/fflate/0.8.2/index.mjs';
import { buildStandaloneHtml, localDay, normalizeHtmlName } from '../../shared/services/html-export.js';
import { projectZipEntries } from '../../shared/forge/services/projectWorkbench.js';
import {
  canPickFolder, downloadBlob, formatSize, writeToHandle,
} from '../../shared/services/save-file.js';

const encoder = new TextEncoder();

export const THREE_FORGE_APPS = new Set([
  'animation-forge-3d',
  'simulation-forge-3d',
  'game-forge-3d',
]);

export const isThreeForgeApp = appId => THREE_FORGE_APPS.has(String(appId || ''));

export const canPickDirectory = () => (
  typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'
);

const FILE_PICKER_TYPES = {
  zip:  { description: 'ZIP archive', accept: { 'application/zip': ['.zip'] } },
  html: { description: 'HTML page', accept: { 'text/html': ['.html', '.htm'] } },
  svg:  { description: 'SVG image', accept: { 'image/svg+xml': ['.svg'] } },
  json: { description: 'JSON file', accept: { 'application/json': ['.json'] } },
  gz:   { description: 'Gzip tar archive', accept: { 'application/gzip': ['.tar.gz', '.tgz'] } },
};

export function slugifyPart(value, max = 48) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
}

/** Sortable, filesystem-safe stem: `<title>_<model>_<YYYY-MM-DD>`. */
export function suggestPackageStem(record = {}) {
  const parts = [slugifyPart(record.title) || slugifyPart(record.subjectSlug) || 'artefact'];
  const model = slugifyPart(String(record.model || record.modelId || '').replace(/\s*[·/]\s*/g, ' '));
  if (model) parts.push(model);
  const ts = record.timestamp || (record.createdAt ? Date.parse(record.createdAt) : 0);
  const day = localDay(ts);
  if (day) parts.push(day);
  return parts.join('_');
}

export function normalizeExtension(name, ext) {
  const cleanExt = ext.startsWith('.') ? ext : `.${ext}`;
  const safe = String(name || '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/^\.+/, '');
  const stem = safe || 'export';
  return stem.toLowerCase().endsWith(cleanExt.toLowerCase()) ? stem : `${stem}${cleanExt}`;
}

export function buildExportManifest(record = {}, extra = {}) {
  return {
    format: 'devtools-hub-export/1',
    exportedAt: extra.exportedAt || new Date().toISOString(),
    appId: record.appId || 'unknown',
    appLabel: record.appLabel || record.appId || 'Unknown App',
    artefactId: record.artefactId || '',
    subjectSlug: record.subjectSlug || '',
    title: record.title || 'Untitled',
    model: record.model || '',
    modelId: record.modelId || '',
    providerType: record.providerType || '',
    providerName: record.providerName || '',
    machine: record.machine || '',
    gpu: record.gpu || null,
    quantization: record.quantization || null,
    paramsLabel: record.paramsLabel || null,
    createdAt: record.createdAt || '',
    outcome: record.outcome || null,
    ...(record.stoppedEarly ? { stoppedEarly: record.stoppedEarly } : {}),
    rating: record.rating || 0,
    qualityScore: record.qualityScore ?? null,
    stats: {
      promptTokens: record.promptTokens ?? null,
      completionTokens: record.completionTokens ?? null,
      reasoningTokens: record.reasoningTokens ?? null,
      tokensPerSecond: record.tokensPerSecond ?? null,
      durationMs: record.durationMs ?? null,
    },
    prompt: record.prompt || '',
    notes: record.notes || '',
    ...extra.fields,
  };
}

export function buildPackageReadme(record = {}, fileList = []) {
  const lines = [
    record.title || 'Untitled Generation',
    '='.repeat(Math.max(8, Math.min(72, (record.title || 'Untitled Generation').length))),
    '',
    `App:      ${record.appLabel || record.appId || 'Unknown'}`,
    `Model:    ${record.model || record.modelId || 'Unknown'}`,
  ];
  if (record.machine) lines.push(`Machine:  ${record.machine}${record.gpu ? ` (${record.gpu})` : ''}`);
  if (record.createdAt) lines.push(`Created:  ${record.createdAt}`);
  if (record.rating > 0) lines.push(`Rating:   ${record.rating}/10`);
  if (record.prompt) {
    lines.push('', 'Prompt', '------', String(record.prompt).trim());
  }
  if (fileList.length) {
    lines.push('', 'Files', '-----', ...fileList.map(path => `- ${path}`));
  }
  lines.push('');
  return lines.join('\n');
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Standalone offline viewer HTML for an SVG artefact (zero external deps). */
export function buildSvgPreviewHtml(title, svg) {
  const safeTitle = escapeHtml(title || 'SVG Preview');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${safeTitle}</title>
  <style>
    * { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #111827; color: #e5e7eb; display: flex; flex-direction: column; }
    header { display: flex; align-items: center; justify-content: space-between; padding: 10px 16px; border-bottom: 1px solid #1f2937; font-size: 13px; }
    .bg-bar { display: flex; gap: 6px; }
    button { background: #1f2937; color: #e5e7eb; border: 1px solid #374151; border-radius: 6px; padding: 4px 10px; cursor: pointer; font: inherit; font-size: 12px; }
    button:hover { background: #374151; }
    main { flex: 1; display: flex; align-items: center; justify-content: center; padding: 24px; overflow: auto; }
    main.checker { background-image: linear-gradient(45deg,#2a2f3a 25%,transparent 25%),linear-gradient(-45deg,#2a2f3a 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#2a2f3a 75%),linear-gradient(-45deg,transparent 75%,#2a2f3a 75%); background-size: 20px 20px; background-position: 0 0,0 10px,10px -10px,-10px 0; background-color: #1e232c; }
    main.light { background: #f8fafc; }
    main.dark { background: #0f172a; }
    main svg { max-width: 100%; max-height: 100%; width: auto; height: auto; }
  </style>
</head>
<body>
  <header>
    <strong>${safeTitle}</strong>
    <div class="bg-bar">
      <button onclick="document.querySelector('main').className='checker'">Checker</button>
      <button onclick="document.querySelector('main').className='light'">Light</button>
      <button onclick="document.querySelector('main').className='dark'">Dark</button>
    </div>
  </header>
  <main class="checker">
${String(svg || '').trim()}
  </main>
</body>
</html>
`;
}

function toBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return encoder.encode(String(value ?? ''));
}

function addIfMissing(entries, path, value) {
  if (!(path in entries)) entries[path] = toBytes(value);
}

/**
 * Assemble a portable file map (`{ path: Uint8Array }`) for any Model Insights artefact.
 * Never overwrites files that already exist inside a Forge project.
 */
export function assembleArtefactPackage({
  record = {},
  payload = null,
  projectEntries = null,
  thinking = '',
  includeMetadata = true,
  includeThinking = true,
  exportedAt = null,
} = {}) {
  const entries = {};
  const kind = payload?.kind || (projectEntries ? 'forge' : 'unknown');
  const stem = slugifyPart(record.title) || slugifyPart(record.subjectSlug) || 'artefact';

  if (kind === 'forge') {
    for (const [path, value] of Object.entries(projectEntries || {})) {
      entries[path] = toBytes(value);
    }
  } else if (kind === 'html') {
    entries['index.html'] = toBytes(payload?.html || '');
    if (record.prompt) entries['prompt.md'] = toBytes(record.prompt);
  } else if (kind === 'svg') {
    const svg = payload?.svg || '';
    entries[`${stem}.svg`] = toBytes(svg);
    entries['preview.html'] = toBytes(buildSvgPreviewHtml(record.title || stem, svg));
    if (record.prompt) entries['prompt.txt'] = toBytes(record.prompt);
  } else if (kind === 'mesh') {
    const sourceText = typeof payload?.source === 'string'
      ? payload.source
      : JSON.stringify(payload?.source ?? {}, null, 2);
    entries['source.json'] = toBytes(sourceText);
    if (record.prompt) entries['prompt.txt'] = toBytes(record.prompt);
  }

  if (includeThinking && typeof thinking === 'string' && thinking.trim()) {
    addIfMissing(entries, 'thinking.txt', thinking);
  }

  if (includeMetadata) {
    const manifest = buildExportManifest(record, {
      ...(exportedAt ? { exportedAt } : {}),
      fields: { kind },
    });
    addIfMissing(entries, 'export-manifest.json', JSON.stringify(manifest, null, 2));
    const listed = Object.keys(entries).sort();
    addIfMissing(entries, 'README.txt', buildPackageReadme(record, listed));
  }

  const totalBytes = Object.values(entries).reduce((sum, b) => sum + b.byteLength, 0);
  return { entries, fileCount: Object.keys(entries).length, totalBytes };
}

/** Compress `{ path: Uint8Array }` into a ZIP buffer. */
export function zipPackageEntries(entries, { level = 6 } = {}) {
  return zipSync(entries, { level });
}

/** Read raw project entries for a Forge payload. */
export async function readForgeProjectEntries(projectHandle) {
  if (!projectHandle) return {};
  return projectZipEntries(projectHandle);
}

/** Build a standalone single-file HTML for a Forge project (with Three.js Forge options when applicable). */
export async function buildForgeStandaloneHtml(projectHandle, { appId = '', includeLargeMedia = false } = {}) {
  const entries = await readForgeProjectEntries(projectHandle);
  let options = { includeLargeMedia };
  if (isThreeForgeApp(appId)) {
    try {
      const { threeExportOptions } = await import('../../shared/forge/three3d/stack.js');
      const resolved = await threeExportOptions(entries, { includeLargeMedia });
      options = resolved?.options || options;
    } catch { /* fall back to standard standalone export */ }
  }
  return buildStandaloneHtml(entries, options);
}

/** Save a single blob either via Chrome's Save File Picker (remembering the folder) or plain download. */
export async function saveBlobToDisk(blob, {
  filename,
  kind = 'zip',
  pickerId = 'model-insights-export',
  toFolder = false,
} = {}) {
  if (toFolder && canPickFolder()) {
    const type = FILE_PICKER_TYPES[kind] || FILE_PICKER_TYPES.zip;
    let handle;
    try {
      handle = await window.showSaveFilePicker({ id: pickerId, suggestedName: filename, types: [type] });
    } catch (error) {
      if (error?.name === 'AbortError') return null;
      throw error;
    }
    await writeToHandle(handle, blob);
    return { filename: handle.name, bytes: blob.size, method: 'picker' };
  }
  downloadBlob(blob, filename);
  return { filename, bytes: blob.size, method: 'download' };
}

async function ensureNestedDir(root, parts) {
  let dir = root;
  for (const part of parts) {
    if (!part || part === '.' || part === '..') continue;
    dir = await dir.getDirectoryHandle(part, { create: true });
  }
  return dir;
}

async function pickUniqueSubdir(parent, baseName) {
  const clean = String(baseName || 'export').replace(/[\\/:*?"<>|]+/g, '-').replace(/^\.+/, '') || 'export';
  let candidate = clean;
  for (let n = 2; ; n++) {
    try {
      await parent.getDirectoryHandle(candidate);
      candidate = `${clean}-${n}`;
    } catch {
      return parent.getDirectoryHandle(candidate, { create: true });
    }
  }
}

/**
 * Write an unpacked package folder directly to the user's hard disk via
 * `showDirectoryPicker()`. Always creates a fresh subfolder (append-only;
 * suffixes `-2`, `-3`, … if a folder of that name already exists).
 */
export async function saveUnpackedPackageToDisk(entries, {
  folderName = 'export',
  pickerId = 'model-insights-folder',
} = {}) {
  if (!canPickDirectory()) {
    throw new Error('Folder export requires Chrome/Edge File System Access support.');
  }
  let parent;
  try {
    parent = await window.showDirectoryPicker({ id: pickerId, mode: 'readwrite' });
  } catch (error) {
    if (error?.name === 'AbortError') return null;
    throw error;
  }
  const targetDir = await pickUniqueSubdir(parent, folderName);
  let files = 0;
  let bytes = 0;
  for (const [relPath, raw] of Object.entries(entries)) {
    const parts = String(relPath).replace(/\\/g, '/').split('/').filter(Boolean);
    if (!parts.length || parts.includes('..')) continue;
    const name = parts.pop();
    const dir = await ensureNestedDir(targetDir, parts);
    const fh = await dir.getFileHandle(name, { create: true });
    const data = toBytes(raw);
    const writer = await fh.createWritable();
    await writer.write(data);
    await writer.close();
    files++;
    bytes += data.byteLength;
  }
  return { folderName: targetDir.name, parentName: parent.name, files, bytes };
}

/** Single-file primary artifact descriptor for non-Forge payloads. */
export function primarySingleFile(record, payload) {
  const stem = suggestPackageStem(record);
  if (payload?.kind === 'html') {
    const text = payload.html || '';
    return {
      kind: 'html',
      ext: '.html',
      mime: 'text/html;charset=utf-8',
      label: 'Standalone HTML (.html)',
      filename: normalizeHtmlName(stem),
      blob: () => new Blob([text], { type: 'text/html;charset=utf-8' }),
      bytes: encoder.encode(text).byteLength,
    };
  }
  if (payload?.kind === 'svg') {
    const text = payload.svg || '';
    return {
      kind: 'svg',
      ext: '.svg',
      mime: 'image/svg+xml;charset=utf-8',
      label: 'SVG file (.svg)',
      filename: normalizeExtension(stem, '.svg'),
      blob: () => new Blob([text], { type: 'image/svg+xml;charset=utf-8' }),
      bytes: encoder.encode(text).byteLength,
    };
  }
  if (payload?.kind === 'mesh') {
    const text = typeof payload.source === 'string'
      ? payload.source
      : JSON.stringify(payload.source ?? {}, null, 2);
    return {
      kind: 'json',
      ext: '.json',
      mime: 'application/json;charset=utf-8',
      label: 'Mesh source (.json)',
      filename: normalizeExtension(stem, '.json'),
      blob: () => new Blob([text], { type: 'application/json;charset=utf-8' }),
      bytes: encoder.encode(text).byteLength,
    };
  }
  return null;
}

export { canPickFolder, formatSize, normalizeHtmlName };

/** Inspect a Forge project handle for C-game native desktop export eligibility. */
export async function readCGameExportInfo(projectHandle) {
  if (!projectHandle) return { isC: false, files: null, manifest: null };
  const [{ readCGameProject }, { isCGameManifest }] = await Promise.all([
    import('../../shared/forge/services/cgame/client.js'),
    import('../../shared/forge/services/cgame/desktopExport.js'),
  ]);
  const project = await readCGameProject(projectHandle);
  return { files: project.files, manifest: project.manifest, isC: isCGameManifest(project.manifest) };
}

/** Build a native Windows (.zip with .exe) or Linux (.tar.gz) package for a C game via serve.py. */
export async function buildCGameDesktopPackage({
  record,
  files,
  manifest,
  target,
  rootHandle = null,
  signal,
}) {
  const { buildDesktopExport, fetchDesktopPackage } = await import('../../shared/forge/services/cgame/desktopExport.js');
  const result = await buildDesktopExport(files, manifest, {
    target,
    title: record?.title || record?.subjectSlug || 'game',
    signal,
  });
  if (!result.ok) return result;
  const packageBytes = await fetchDesktopPackage(result, { signal });
  let savedPath = null;
  if (rootHandle && record?.appId && record?._ref?.slug && record?._ref?.runId) {
    try {
      const safe = v => String(v || 'x').replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 80) || 'x';
      const appDir = await rootHandle.getDirectoryHandle(record.appId, { create: true });
      const exportsDir = await ensureNestedDir(appDir, ['exports', 'desktop', safe(record._ref.slug), safe(record._ref.runId)]);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      let finalName = `${stamp}-${result.fileName}`;
      for (let i = 2; ; i++) {
        try { await exportsDir.getFileHandle(finalName); } catch { break; }
        finalName = `${stamp}-${result.fileName}`.replace(/(\.[^.]+(?:\.gz)?)?$/, m => `-${i}${m}`);
      }
      const fh = await exportsDir.getFileHandle(finalName, { create: true });
      const w = await fh.createWritable();
      await w.write(packageBytes);
      await w.close();
      const metaFh = await exportsDir.getFileHandle(`${finalName}.json`, { create: true });
      const mw = await metaFh.createWritable();
      await mw.write(JSON.stringify({
        kind: 'desktop-export',
        source: 'model-insights',
        appId: record.appId,
        gameSlug: record._ref.slug,
        runId: record._ref.runId,
        target: result.target.id,
        fileName: result.fileName,
        savedAs: finalName,
        bytes: packageBytes.length,
        createdAt: new Date().toISOString(),
      }, null, 2));
      await mw.close();
      savedPath = `${record.appId}/exports/desktop/${safe(record._ref.slug)}/${safe(record._ref.runId)}/${finalName}`;
    } catch { /* saving copy to data root is best-effort; download still works */ }
  }
  return { ...result, packageBytes, savedPath };
}

