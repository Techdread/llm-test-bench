// Save a file the way a person collecting things wants: straight to Downloads,
// or into a folder they pick — and Chrome reopens the picker in that same
// folder next time (one remembered folder per `pickerId`). Used by the
// one-HTML-file downloads in Game Forge V2 and Prompt Gallery.
//
// Browser-only, but nothing runs at import time.

export const SAVE_TYPES = {
  html: { description: 'HTML page', accept: { 'text/html': ['.html', '.htm'] } },
  zip: { description: 'ZIP archive', accept: { 'application/zip': ['.zip'] } },
};

/** True where the save picker exists (Chrome, Edge); elsewhere only Download works. */
export const canPickFolder = () => typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function';

/**
 * Ask where to save. Resolves to a file handle, or null when the person cancels.
 * Must be called while the click still counts as a user gesture — before any
 * slow work like packing a ZIP.
 */
export async function pickSaveTarget(kind, suggestedName, pickerId) {
  try {
    return await window.showSaveFilePicker({ id: pickerId, suggestedName, types: [SAVE_TYPES[kind]] });
  } catch (error) {
    if (error?.name === 'AbortError') return null;
    throw error;
  }
}

export async function writeToHandle(handle, blob) {
  const writable = await handle.createWritable();
  await writable.write(blob);
  await writable.close();
}

/** Plain browser download into the Downloads folder. */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const formatSize = bytes => (bytes < 1024 * 1024
  ? `${Math.max(1, Math.round(bytes / 1024))} KB`
  : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** One sentence about a finished HTML ZIP: how many pages, folders and skips. */
export function describeHtmlZip({ filename, bytes, report }) {
  const count = kind => report.filter(row => row.kind === kind).length;
  const pages = count('single-file') + count('inlined');
  const folders = count('folder');
  const skipped = count('skipped');
  return [
    `Saved ${filename} (${formatSize(bytes)}): ${pages} HTML page${pages === 1 ? '' : 's'}`,
    folders ? `, ${folders} kept as folder${folders === 1 ? ' because it loads' : 's because they load'} other files` : '',
    skipped ? `, ${skipped} skipped (no page)` : '',
    '.',
  ].join('');
}

/**
 * Zip already-prepared HTML runs and save the ZIP.
 * `prepare(onProgress)` resolves to the runs for buildHtmlZip(); it runs after
 * the picker, so the picker still opens inside the click.
 * @returns {Promise<null | { filename, bytes, report }>} null when cancelled.
 */
export async function saveHtmlZip({ zipName, pickerId, prepare, source = null, app }) {
  const filename = zipName.endsWith('.zip') ? zipName : `${zipName}.zip`;
  const target = canPickFolder() ? await pickSaveTarget('zip', filename, pickerId) : undefined;
  if (target === null) return null;
  const runs = await prepare();
  const [{ zipSync }, { buildHtmlZip }] = await Promise.all([
    import('../lib/fflate/0.8.2/index.mjs'),
    import('./html-export.js'),
  ]);
  const { files, report } = buildHtmlZip(runs, { source, ...(app ? { app } : {}) });
  const bytes = zipSync(files, { level: 6 });
  const blob = new Blob([bytes], { type: 'application/zip' });
  if (target) await writeToHandle(target, blob);
  else downloadBlob(blob, filename);
  return { filename: target?.name || filename, bytes: bytes.length, report };
}
