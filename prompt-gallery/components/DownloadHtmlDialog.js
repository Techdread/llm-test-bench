// Download a generation as a plain .html file under a name you choose — to
// Downloads, or into a folder you pick (Chrome reopens the picker in that
// folder next time, so a collection builds up in one place). Also the ZIP
// download for a batch run or a project's variants.

import { html } from 'htm/preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { normalizeHtmlName } from '../../shared/services/html-export.js';
import {
  canPickFolder, describeHtmlZip, downloadBlob, formatSize, pickSaveTarget, saveHtmlZip, writeToHandle,
} from '../../shared/services/save-file.js';
import { generationFileName, PICKER_IDS, zipRunsFor } from '../services/htmlDownload.js';
import { modelLabel } from '../services/gallery.js';
import { deriveSubject } from '../services/runs.js';

/**
 * Zip generations as named .html files. The picker opens first, inside the
 * click; pages are read after (a few at a time).
 * @param {{ generations, loadHtml, zipName, source?, onProgress? }} options
 * @returns {Promise<null | { filename, bytes, report }>} null when cancelled.
 */
export function downloadGenerationsZip({ generations, loadHtml, zipName, source = null, onProgress }) {
  return saveHtmlZip({
    zipName, source, app: 'prompt-gallery', pickerId: PICKER_IDS.zip,
    prepare: async () => {
      const items = new Array(generations.length);
      let next = 0;
      let done = 0;
      const worker = async () => {
        while (next < generations.length) {
          const index = next++;
          const generation = generations[index];
          let page = generation.response || generation.html || '';
          if (!page && loadHtml) { try { page = await loadHtml(generation.id); } catch { page = ''; } }
          items[index] = { generation, html: page };
          onProgress?.(++done, generations.length);
        }
      };
      await Promise.all(Array.from({ length: Math.min(6, generations.length) }, worker));
      return zipRunsFor(items);
    },
  });
}

export { describeHtmlZip };

/**
 * @param {{ generation, loadHtml, onClose }} props
 */
export function DownloadHtmlDialog({ generation, loadHtml, onClose }) {
  const [page, setPage] = useState(generation.response || null);   // null while loading
  const [name, setName] = useState(() => generationFileName(generation));
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef(null);

  useEffect(() => {
    if (page != null) return undefined;
    let live = true;
    Promise.resolve(loadHtml ? loadHtml(generation.id) : '')
      .then(text => { if (live) setPage(text || ''); })
      .catch(() => { if (live) setPage(''); });
    return () => { live = false; };
  }, [generation.id]);

  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') onClose(); };
    addEventListener('keydown', onKey);
    const el = input.current;
    if (el) { el.focus(); el.setSelectionRange(0, el.value.replace(/\.html?$/i, '').length); }
    return () => removeEventListener('keydown', onKey);
  }, []);

  const filename = normalizeHtmlName(name, 'generation.html');
  const ready = !!page && !busy;

  const save = async toFolder => {
    if (!ready) return;
    setBusy(true); setMessage('');
    try {
      const blob = new Blob([page], { type: 'text/html;charset=utf-8' });
      if (toFolder) {
        const handle = await pickSaveTarget('html', filename, PICKER_IDS.html);
        if (!handle) return;
        await writeToHandle(handle, blob);
        setMessage(`Saved ${handle.name} (${formatSize(blob.size)}).`);
      } else {
        downloadBlob(blob, filename);
        setMessage(`Downloaded ${filename} (${formatSize(blob.size)}) to your Downloads folder.`);
      }
    } catch (error) {
      setMessage(`Save failed: ${error.message}`);
    } finally {
      setBusy(false);
    }
  };

  return html`
    <div class="modal-overlay">
      <div class="modal download-html-dialog" onClick=${event => event.stopPropagation()} data-testid="download-html">
        <div class="modal-header">
          <h2><i class="fa-solid fa-file-code"></i> Download HTML</h2>
          <button class="btn-icon" onClick=${onClose} title="Close"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="modal-body">
          <div class="download-html-source">${deriveSubject(generation)} · ${modelLabel(generation)}</div>
          <div class="form-group">
            <label for="download-html-name">File name</label>
            <input id="download-html-name" ref=${input} class="form-input" value=${name} spellcheck="false"
              onInput=${event => setName(event.target.value)}
              onKeyDown=${event => { if (event.key === 'Enter') { event.preventDefault(); save(canPickFolder()); } }} />
            ${filename !== name.trim() && html`<span class="download-html-note">Saves as <code>${filename}</code></span>`}
          </div>
          <div class="download-html-status">
            ${page == null
              ? html`<span><i class="fa-solid fa-spinner fa-spin"></i> Reading the page…</span>`
              : page
                ? html`<span><i class="fa-solid fa-circle-check"></i> One self-contained page, ${formatSize(new Blob([page]).size)}. Nothing in the gallery changes.</span>`
                : html`<span class="download-html-missing"><i class="fa-solid fa-triangle-exclamation"></i> This generation has no saved HTML.</span>`}
          </div>
          ${message && html`<div class="download-html-message" role="status">${message}</div>`}
        </div>
        <div class="modal-footer">
          <button class="btn" onClick=${onClose}>Close</button>
          <button class=${`btn ${canPickFolder() ? '' : 'btn-primary'}`} disabled=${!ready} onClick=${() => save(false)}
            title="Save to your browser's Downloads folder">
            <i class="fa-solid fa-download"></i> Download
          </button>
          ${canPickFolder() && html`
            <button class="btn btn-primary" disabled=${!ready} onClick=${() => save(true)}
              title="Choose the folder and name; the next save opens in the same folder">
              <i class=${`fa-solid ${busy ? 'fa-spinner fa-spin' : 'fa-folder-open'}`}></i> Save to folder…
            </button>`}
        </div>
      </div>
    </div>`;
}
