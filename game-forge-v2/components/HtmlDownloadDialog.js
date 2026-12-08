// Download a run as one HTML file under a name you choose — to Downloads, or
// into a folder you pick (Chrome remembers that folder, so a collection builds
// up in one place) — and many runs as a ZIP of such files.

import { html } from 'htm/preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { projectZipEntries } from '../services/projectWorkbench.js';
import { getProjectHandle, readMeta } from '../services/runStore.js';
import { runStartedAt } from '../services/runSorting.js';
import { buildStandaloneHtml, normalizeHtmlName, suggestHtmlName } from '../services/htmlExport.js';
import {
  canPickFolder, describeHtmlZip, downloadBlob, formatSize as kb, pickSaveTarget, saveHtmlZip, writeToHandle as writeTo,
} from '../../shared/services/save-file.js';

// One remembered folder for single pages, another for collections.
const PICKER_IDS = { html: 'game-forge-html', zip: 'game-forge-html-zip' };

/**
 * Zip many runs as named HTML files.
 * @param {Array<{ gameSlug, runId, meta?, title?, label? }>} runs
 * @param {{ zipName, labelOf, source?, onProgress? }} options
 *   labelOf(meta) names the model for each file. The save picker opens first,
 *   while the click still counts as a user gesture; packing comes after.
 * @returns {Promise<null | { filename, bytes, report }>} null when cancelled.
 */
export function downloadRunsZip(runs, { zipName, labelOf, source = null, onProgress } = {}) {
  return saveHtmlZip({
    zipName, source, pickerId: PICKER_IDS.zip,
    prepare: async () => {
      const packed = [];
      for (const [index, run] of runs.entries()) {
        onProgress?.(index + 1, runs.length, run);
        try {
          const { projectHandle, runDir } = await getProjectHandle(run.gameSlug, run.runId);
          const meta = run.meta || (await readMeta(runDir)) || {};
          const entries = await projectZipEntries(projectHandle);
          const label = run.label || labelOf?.(meta) || '';
          const title = run.title || meta.taskTitle || meta.gameTitle || run.gameSlug;
          packed.push({
            name: suggestHtmlName({ title, gameSlug: run.gameSlug, label, startedAt: runStartedAt({ runId: run.runId, meta }) }),
            entries, gameSlug: run.gameSlug, runId: run.runId, title, label,
          });
        } catch (error) {
          packed.push({ name: `${run.gameSlug}.html`, entries: {}, gameSlug: run.gameSlug, runId: run.runId, label: `unreadable: ${error.message}` });
        }
      }
      return packed;
    },
  });
}

export const describeZip = describeHtmlZip;

/**
 * @param {{ run: { gameSlug, runId, projectHandle, meta }, title, label, onClose, onOpenFiles? }} props
 */
export function HtmlDownloadDialog({ run, title, label, onClose, onOpenFiles }) {
  const [built, setBuilt] = useState(null);       // buildStandaloneHtml result, or { error }
  const [name, setName] = useState(() => suggestHtmlName({
    title, gameSlug: run.gameSlug, label, startedAt: runStartedAt(run),
  }));
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef(null);

  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') onClose(); };
    addEventListener('keydown', onKey);
    let live = true;
    projectZipEntries(run.projectHandle)
      .then(entries => { if (live) setBuilt(buildStandaloneHtml(entries)); })
      .catch(error => { if (live) setBuilt({ error: error.message }); });
    return () => { live = false; removeEventListener('keydown', onKey); };
  }, [run.projectHandle]);

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(0, el.value.replace(/\.html?$/i, '').length);
  }, []);

  const filename = normalizeHtmlName(name);
  const ready = built?.ok && !busy;

  const save = async toFolder => {
    if (!ready) return;
    setBusy(true); setMessage('');
    try {
      const blob = new Blob([built.html], { type: 'text/html;charset=utf-8' });
      if (toFolder) {
        const handle = await pickSaveTarget('html', filename, PICKER_IDS.html);
        if (!handle) return;
        await writeTo(handle, blob);
        setMessage(`Saved ${handle.name} (${kb(blob.size)}).`);
      } else {
        downloadBlob(blob, filename);
        setMessage(`Downloaded ${filename} (${kb(blob.size)}) to your Downloads folder.`);
      }
    } catch (error) {
      setMessage(`Save failed: ${error.message}`);
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = event => {
    if (event.key === 'Enter') { event.preventDefault(); save(canPickFolder()); }
  };

  return html`
    <div class="gf-modal-backdrop">
      <div class="gf-modal gf-html-download" onClick=${event => event.stopPropagation()} data-testid="html-download">
        <div class="gf-workbench-head">
          <div>
            <h2><i class="fas fa-file-code"></i> Download HTML</h2>
            <div class="gf-muted">${title || run.gameSlug}${label ? ` · ${label}` : ''}</div>
          </div>
          <button class="gf-icon-btn" title="Close" onClick=${onClose}><i class="fas fa-xmark"></i></button>
        </div>
        <label>File name
          <input ref=${input} value=${name} onInput=${event => setName(event.target.value)} onKeyDown=${onKeyDown}
            spellcheck="false" aria-label="File name" />
        </label>
        ${filename !== name.trim() && html`<div class="gf-muted gf-html-name-note">Saves as <code>${filename}</code></div>`}
        <${BuildSummary} built=${built} onOpenFiles=${onOpenFiles} />
        ${message && html`<div class="gf-muted" role="status">${message}</div>`}
        <div class="gf-modal-actions">
          <button class="gf-btn" onClick=${onClose}>Close</button>
          <button class=${`gf-btn ${canPickFolder() ? '' : 'gf-primary'}`} disabled=${!ready} onClick=${() => save(false)}
            title="Save to your browser's Downloads folder">
            <i class="fas fa-download"></i> Download
          </button>
          ${canPickFolder() && html`
            <button class="gf-btn gf-primary" disabled=${!ready} onClick=${() => save(true)}
              title="Choose the folder and name; the next save opens in the same folder">
              <i class=${`fas ${busy ? 'fa-spinner fa-spin' : 'fa-folder-open'}`}></i> Save to folder…
            </button>`}
        </div>
      </div>
    </div>`;
}

function BuildSummary({ built, onOpenFiles }) {
  if (!built) return html`<div class="gf-muted"><i class="fas fa-spinner fa-spin"></i> Reading the run's files…</div>`;
  if (built.error) return html`<div class="gf-warn">Could not read this run: ${built.error}</div>`;
  if (!built.ok) return html`<div class="gf-warn">${built.reason}</div>`;
  const size = kb(new Blob([built.html]).size);
  return html`
    <div class="gf-html-summary">
      ${built.singleFile
        ? html`<div><i class="fas fa-circle-check gf-ok"></i> This game is one page: <code>${built.entry}</code> as it is, ${size}.</div>`
        : html`<div><i class="fas fa-circle-check gf-ok"></i> ${built.inlined.length} file${built.inlined.length === 1 ? '' : 's'} put inside <code>${built.entry}</code> so it opens on its own, ${size}.
            <details><summary>Which files</summary><div class="gf-html-files">${built.inlined.map(path => html`<code>${path}</code>`)}</div></details>
          </div>`}
      ${built.missing.length > 0 && html`
        <div class="gf-warn">
          The page still refers to ${built.missing.length} file${built.missing.length === 1 ? '' : 's'} that can't go inside one HTML file
          (${built.missing.slice(0, 4).join(', ')}${built.missing.length > 4 ? ', …' : ''}), so it may not work on its own.
          ${onOpenFiles && html` <button class="gf-link-btn" onClick=${onOpenFiles}>Download the whole project as a ZIP instead</button>`}
        </div>`}
    </div>`;
}
