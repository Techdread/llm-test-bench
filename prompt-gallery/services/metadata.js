// Metadata service for reading/writing JSON metadata files alongside HTML generations
// New format: each folder has one prompt.md (shared) and multiple variant files:
//   {sanitizedModel}_{shortId}.html  +  {sanitizedModel}_{shortId}.json
// Legacy format (auto-detected): response.html + metadata.json
// Either may have a gallery thumbnail beside it: {variantKey}.thumb.jpg (or
// response.thumb.jpg), a picture of the page so the gallery need not run it.
import * as fs from '../../shared/services/fs.js';
import { mapPool } from '../../shared/services/async-pool.js';
import { STANDARD_SUBFOLDERS } from '../../shared/services/data-root-manager.js';

// Bootstrapped by the data-root contract inside every app namespace, so they
// sit next to the generation folders without ever being one.
const RESERVED_FOLDERS = new Set(STANDARD_SUBFOLDERS);

function shortId() {
  return Math.random().toString(36).substring(2, 8);
}

function sanitizeModelName(model) {
  return (model || 'unknown')
    .replace(/[<>:"/\\|?*]+/g, '')
    .replace(/\s+/g, '-')
    .toLowerCase()
    .substring(0, 40);
}

function makeVariantKey(model) {
  return `${sanitizeModelName(model)}_${shortId()}`;
}

const THUMB_SUFFIX = '.thumb.jpg';
const THINKING_SUFFIX = '.thinking.txt';
export const MAX_THINKING_CHARS = 512 * 1024;

/** The thumbnail file that sits beside a variant (or a legacy response.html). */
export function thumbnailFileName(variantKey) {
  return `${variantKey || 'response'}${THUMB_SUFFIX}`;
}

/** The optional thinking/reasoning trace file beside a variant. */
export function thinkingFileName(variantKey) {
  return `${variantKey || 'response'}${THINKING_SUFFIX}`;
}

function capThinkingText(text) {
  const s = String(text || '');
  if (!s.trim()) return '';
  if (s.length <= MAX_THINKING_CHARS) return s;
  return `${s.slice(0, MAX_THINKING_CHARS)}\n\n… [truncated at ${MAX_THINKING_CHARS.toLocaleString()} chars of ${s.length.toLocaleString()}]`;
}

/** Split a composite ID like "folder/variantKey" into parts */
function parseId(id) {
  const idx = id.indexOf('/');
  if (idx === -1) return { folderId: id, variantKey: null };
  return { folderId: id.substring(0, idx), variantKey: id.substring(idx + 1) };
}

export function createMetadata(model, tags = [], notes = '') {
  return {
    model: model || 'unknown',
    rating: 0,
    tags,
    createdAt: new Date().toISOString(),
    notes,
    promptTokens: 0,
    responseTokens: 0,
  };
}

/**
 * Save a generation as a new variant in a folder.
 * - If the folder exists and prompt matches, adds a new variant.
 * - If the folder exists and prompt differs, creates a new folder with a numeric suffix.
 * - If tags are empty and existing variants have tags, inherits them.
 * Returns { id, folderId, variantKey, redirectedFolder } 
 */
export async function saveGeneration(rootHandle, folderName, prompt, response, metadata, { thinking = '' } = {}) {
  // Whatever this writes replaces what the cache may hold for that id.
  forgetResponse();
  forgetThinking();
  let dirHandle;
  let actualFolder = folderName;

  // Check if folder already exists
  try {
    dirHandle = await rootHandle.getDirectoryHandle(folderName);
    // Read existing prompt
    let existingPrompt = null;
    try {
      const pf = await dirHandle.getFileHandle('prompt.md');
      existingPrompt = await (await pf.getFile()).text();
    } catch (e) { /* no prompt yet */ }

    if (existingPrompt !== null && existingPrompt.trim() !== prompt.trim()) {
      // Prompt differs — find an available folder name
      let suffix = 2;
      while (true) {
        actualFolder = `${folderName}-${suffix}`;
        try {
          await rootHandle.getDirectoryHandle(actualFolder);
          suffix++;
        } catch (e) {
          break; // folder doesn't exist, we can use it
        }
      }
      dirHandle = await rootHandle.getDirectoryHandle(actualFolder, { create: true });
    }
  } catch (e) {
    // Folder doesn't exist — create it
    dirHandle = await rootHandle.getDirectoryHandle(folderName, { create: true });
    actualFolder = folderName;
  }

  // Write prompt.md (shared per folder)
  const promptFile = await dirHandle.getFileHandle('prompt.md', { create: true });
  const pw = await promptFile.createWritable();
  await pw.write(prompt);
  await pw.close();

  // Inherit tags from existing variants if none provided
  const meta = { ...metadata };
  if (!meta.tags || meta.tags.length === 0) {
    for await (const [fileName, fileHandle] of dirHandle) {
      if (fileHandle.kind === 'file' && fileName.endsWith('.json') && fileName !== 'metadata.json') {
        try {
          const existing = JSON.parse(await (await fileHandle.getFile()).text());
          if (existing.tags?.length > 0) {
            meta.tags = [...existing.tags];
            break;
          }
        } catch (e) { /* skip */ }
      }
    }
  }

  // Generate variant key from model name + short ID
  const variantKey = makeVariantKey(meta.model);

  // Write response as {variantKey}.html
  const responseFile = await dirHandle.getFileHandle(`${variantKey}.html`, { create: true });
  const rw = await responseFile.createWritable();
  await rw.write(response);
  await rw.close();

  // Write metadata as {variantKey}.json
  const metaFile = await dirHandle.getFileHandle(`${variantKey}.json`, { create: true });
  const mw = await metaFile.createWritable();
  await mw.write(JSON.stringify(meta, null, 2));
  await mw.close();

  // Optional thinking trace as {variantKey}.thinking.txt (only when non-empty)
  const cappedThinking = capThinkingText(thinking);
  if (cappedThinking) {
    const tf = await dirHandle.getFileHandle(thinkingFileName(variantKey), { create: true });
    const tw = await tf.createWritable();
    await tw.write(cappedThinking);
    await tw.close();
  }

  return {
    id: `${actualFolder}/${variantKey}`,
    folderId: actualFolder,
    variantKey,
    hasThinking: !!cappedThinking,
    redirectedFolder: actualFolder !== folderName ? actualFolder : null,
  };
}

/**
 * Load a generation by composite ID ("folder/variantKey") or legacy ID ("folder").
 */
export async function loadGeneration(rootHandle, id) {
  const { folderId, variantKey } = parseId(id);
  try {
    const dirHandle = await rootHandle.getDirectoryHandle(folderId);
    let prompt = '';
    try {
      const pf = await dirHandle.getFileHandle('prompt.md');
      prompt = await (await pf.getFile()).text();
    } catch (e) { /* no prompt */ }

    let response = '', metadata = null;

    if (variantKey) {
      // New format
      try {
        const rf = await dirHandle.getFileHandle(`${variantKey}.html`);
        response = await (await rf.getFile()).text();
      } catch (e) { /* no response */ }
      try {
        const mf = await dirHandle.getFileHandle(`${variantKey}.json`);
        metadata = JSON.parse(await (await mf.getFile()).text());
      } catch (e) { /* no metadata */ }
    } else {
      // Legacy format
      try {
        const rf = await dirHandle.getFileHandle('response.html');
        response = await (await rf.getFile()).text();
      } catch (e) { /* no response */ }
      try {
        const mf = await dirHandle.getFileHandle('metadata.json');
        metadata = JSON.parse(await (await mf.getFile()).text());
      } catch (e) { /* no metadata */ }
    }

    let hasThinking = false;
    try {
      await dirHandle.getFileHandle(thinkingFileName(variantKey));
      hasThinking = true;
    } catch (e) { /* no thinking trace */ }

    return { id, folderId, variantKey, prompt, response, metadata, hasThinking };
  } catch (e) {
    return null;
  }
}

/**
 * Update metadata for a specific variant (or legacy generation).
 */
export async function updateMetadata(rootHandle, id, metadata) {
  const { folderId, variantKey } = parseId(id);
  const dirHandle = await rootHandle.getDirectoryHandle(folderId);
  const fileName = variantKey ? `${variantKey}.json` : 'metadata.json';
  const metaFile = await dirHandle.getFileHandle(fileName, { create: true });
  const mw = await metaFile.createWritable();
  await mw.write(JSON.stringify(metadata, null, 2));
  await mw.close();
}

// A generation's page is the big part of it: 180 folders here hold 2,271 HTML
// files, 59 MB. Reading them all to draw a list was free from a local folder
// and is anything but over the network (the Quest), so the scan reads metadata
// only and the page is fetched when something actually shows it. Keyed by
// `${folderId}/${variantKey}`, dropped whenever that generation is written.
const responseCache = new Map();
const thinkingCache = new Map();

export function forgetResponse(id) {
  if (id === undefined) responseCache.clear();
  else responseCache.delete(id);
}

export function forgetThinking(id) {
  if (id === undefined) thinkingCache.clear();
  else thinkingCache.delete(id);
}

/** The optional thinking trace for one generation, from cache or disk. '' when absent. */
export async function loadThinking(rootHandle, id) {
  if (thinkingCache.has(id)) return thinkingCache.get(id);
  const { folderId, variantKey } = parseId(id);
  let text = '';
  try {
    const dirHandle = await rootHandle.getDirectoryHandle(folderId);
    const fileName = thinkingFileName(variantKey);
    text = await (await (await dirHandle.getFileHandle(fileName)).getFile()).text();
  } catch (e) { /* no thinking trace saved for this one */ }
  thinkingCache.set(id, text);
  return text;
}

/** The page for one generation, from cache or disk. '' when it has none. */
export async function loadResponse(rootHandle, id) {
  if (responseCache.has(id)) return responseCache.get(id);
  const { folderId, variantKey } = parseId(id);
  let html = '';
  try {
    const dirHandle = await rootHandle.getDirectoryHandle(folderId);
    const fileName = variantKey ? `${variantKey}.html` : 'response.html';
    html = await (await (await dirHandle.getFileHandle(fileName)).getFile()).text();
  } catch (e) { /* no page saved for this one */ }
  responseCache.set(id, html);
  return html;
}

/** `generation` with its page filled in (the same object when it already is). */
export async function ensureResponse(rootHandle, generation) {
  if (!generation || generation.response) return generation;
  if (generation.hasResponse === false) return generation;
  return { ...generation, response: await loadResponse(rootHandle, generation.id) };
}

export async function ensureResponses(rootHandle, generations = []) {
  return Promise.all(generations.map(g => ensureResponse(rootHandle, g)));
}

/**
 * List all generations across all folders.
 * Each variant appears as a separate entry.
 * Handles both new (variant) and legacy formats.
 *
 * Pages are NOT read here — `generation.response` is '' and `hasResponse` says
 * whether there is one. Use loadResponse/ensureResponse to get it.
 */
export async function listGenerations(rootHandle) {
  const generations = [];

  // Folders are independent, so they are read a few at a time. Serially, one
  // round trip per file over the server data root added up to minutes.
  const folders = [];
  for await (const [name, handle] of rootHandle) {
    if (handle.kind === 'directory') folders.push([name, handle]);
  }

  const perFolder = await mapPool(folders, async ([name, handle]) => {
    const found = [];
    // Folders starting with "_" are reserved app data (e.g. _library), not generations
    if (name.startsWith('_')) return found;
    // …as are the data-root contract's own subfolders. Without this, the JSON
    // the hub writes into config/ reads as a variant and a phantom "Config"
    // project shows up in the gallery and the compare picker.
    if (RESERVED_FOLDERS.has(name)) return found;

    // prompt.md belongs to the folder, so read it once and attach it to every
    // variant. This keeps gallery search and grouping prompt-aware without
    // changing the on-disk format.
    let prompt = '';
    try {
      const promptHandle = await handle.getFileHandle('prompt.md');
      prompt = await (await promptHandle.getFile()).text();
    } catch (e) { /* legacy folders may not have a prompt */ }

    // Scan folder for variant .json files and legacy metadata.json
    const variantJsons = [];
    const pages = new Set();
    const thumbs = new Set();
    const thinkings = new Set();
    let hasLegacyMeta = false;

    for await (const [fileName, fileHandle] of handle) {
      if (fileHandle.kind !== 'file') continue;
      if (fileName === 'metadata.json') {
        hasLegacyMeta = true;
      } else if (fileName.endsWith('.json')) {
        variantJsons.push({ key: fileName.replace(/\.json$/, ''), handle: fileHandle });
      } else if (fileName.endsWith('.html')) {
        pages.add(fileName);
      } else if (fileName.endsWith(THUMB_SUFFIX)) {
        thumbs.add(fileName);
      } else if (fileName.endsWith(THINKING_SUFFIX)) {
        thinkings.add(fileName);
      }
    }

    if (variantJsons.length > 0) {
      // New format — each .json is a variant
      for (const vj of variantJsons) {
        try {
          const mFile = await vj.handle.getFile();
          const metadata = JSON.parse(await mFile.text());
          const id = `${name}/${vj.key}`;
          found.push({
            id,
            folderId: name,
            variantKey: vj.key,
            prompt,
            response: responseCache.get(id) || '',
            hasResponse: pages.has(`${vj.key}.html`),
            hasThumbnail: thumbs.has(thumbnailFileName(vj.key)),
            hasThinking: thinkings.has(thinkingFileName(vj.key)),
            metadata,
          });
        } catch (e) { /* skip invalid */ }
      }
    } else if (hasLegacyMeta) {
      // Legacy format — single response.html + metadata.json
      try {
        const mf = await handle.getFileHandle('metadata.json');
        const metadata = JSON.parse(await (await mf.getFile()).text());
        found.push({
          id: name,
          folderId: name,
          variantKey: null,
          prompt,
          response: responseCache.get(name) || '',
          hasResponse: pages.has('response.html'),
          hasThumbnail: thumbs.has(thumbnailFileName(null)),
          hasThinking: thinkings.has(thinkingFileName(null)),
          metadata,
        });
      } catch (e) { /* not a valid generation folder */ }
    }
    return found;
  });
  for (const list of perFolder) generations.push(...list);

  return generations;
}

/**
 * Delete a variant (or a legacy generation).
 * If the last variant is removed, the whole folder is deleted.
 */
export async function deleteGeneration(rootHandle, id) {
  const { folderId, variantKey } = parseId(id);
  forgetResponse(id);
  forgetThinking(id);

  if (!variantKey) {
    // Legacy — delete entire folder
    await rootHandle.removeEntry(folderId, { recursive: true });
    return;
  }

  const dirHandle = await rootHandle.getDirectoryHandle(folderId);
  // Remove variant files
  try { await dirHandle.removeEntry(`${variantKey}.html`); } catch (e) { /* ok */ }
  try { await dirHandle.removeEntry(`${variantKey}.json`); } catch (e) { /* ok */ }
  try { await dirHandle.removeEntry(thumbnailFileName(variantKey)); } catch (e) { /* none */ }
  try { await dirHandle.removeEntry(thinkingFileName(variantKey)); } catch (e) { /* none */ }

  // Check if any variants remain (anything besides prompt.md)
  let remaining = 0;
  for await (const [fileName] of dirHandle) {
    if (fileName !== 'prompt.md') remaining++;
  }

  if (remaining === 0) {
    // No variants left — remove the whole folder
    await rootHandle.removeEntry(folderId, { recursive: true });
  }
}

/**
 * Write a generation's gallery thumbnail (JPEG bytes). Additive: an existing
 * thumbnail is kept unless `replace` is set. Returns true if it was written.
 */
export async function saveThumbnail(rootHandle, id, bytes, { replace = false } = {}) {
  const { folderId, variantKey } = parseId(id);
  const dirHandle = await rootHandle.getDirectoryHandle(folderId);
  const name = thumbnailFileName(variantKey);
  if (!replace) {
    try { await dirHandle.getFileHandle(name); return false; } catch (e) { /* none yet */ }
  }
  const file = await dirHandle.getFileHandle(name, { create: true });
  const w = await file.createWritable();
  await w.write(bytes);
  await w.close();
  return true;
}

/** A generation's thumbnail as a Blob, or null when it has none. */
export async function loadThumbnail(rootHandle, id) {
  const { folderId, variantKey } = parseId(id);
  try {
    const dirHandle = await rootHandle.getDirectoryHandle(folderId);
    const file = await (await dirHandle.getFileHandle(thumbnailFileName(variantKey))).getFile();
    return new Blob([await file.arrayBuffer()], { type: 'image/jpeg' });
  } catch (e) {
    return null;
  }
}
