// The catalogue tab (shared byte for byte by Understory Studio v1 and v2):
// pick briefs, run them with the toolbar model, pause or stop, and read the
// results. Runs are only ever started here, by the user.

import { html } from 'htm/preact';
import { useMemo, useState } from 'preact/hooks';
import { briefFolder, briefSettings, summarizeRun } from '../services/catalogueRuns.js';
import { referenceUrl } from '../services/catalogueStore.js';

const STATUS_ICON = {
  complete: 'fa-circle-check', failed: 'fa-circle-xmark', stopped: 'fa-circle-stop',
  paused: 'fa-circle-pause', interrupted: 'fa-circle-question', running: 'fa-spinner fa-spin',
};

function shortDate(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function RunCell({ summary, selected, onSelect }) {
  const score = summary.score;
  return html`
    <button class=${`us-cat-run us-cat-${summary.status} ${selected ? 'selected' : ''}`} onClick=${onSelect}
            title=${`${summary.model} · ${summary.status}${summary.contract != null ? ` · contract ${summary.contract}` : ''}`}>
      <span class="us-cat-run-top">
        <i class=${`fas ${STATUS_ICON[summary.status] || 'fa-circle'}`}></i>
        <span class="us-cat-model">${summary.model}</span>
      </span>
      <span class="us-cat-run-meta">
        ${shortDate(summary.startedAt)}
        ${summary.contract != null && html` · v${summary.contract}`}
        ${score && html` · ${score.met}/${score.total}`}
        ${summary.approved && html` · <i class="fas fa-check" title="Approved by its own review"></i>`}
      </span>
    </button>`;
}

function RunDetail({ summary, brief, onReview, onOpenProject, busy }) {
  const userIds = new Set((brief?.constraints || []).filter(c => c.check === 'user').map(c => c.id));
  const text = id => brief?.constraints?.find(c => c.id === id)?.text || id;
  return html`
    <div class="us-cat-detail">
      <div class="us-cat-detail-head">
        <strong>${summary.model}</strong>
        <span>${summary.status}${summary.contract != null ? ` · design contract ${summary.contract}` : ''}
          ${summary.versions ? ` · ${summary.versions} version${summary.versions === 1 ? '' : 's'}` : ''}
          ${summary.triangles ? ` · ${summary.triangles.toLocaleString()} triangles at master` : ''}</span>
        ${summary.projectId && html`
          <button class="us-btn us-btn-sm" disabled=${busy} onClick=${() => onOpenProject(summary.projectId)}>
            <i class="fas fa-folder-open"></i> Open project
          </button>`}
      </div>
      ${summary.checks ? html`
        <ol class="us-cat-checks">
          ${summary.checks.map(check => html`
            <li class=${check.met === true ? 'met' : check.met === false ? 'unmet' : 'open'}>
              <span class="us-cat-check-text">${text(check.id)}</span>
              <span class="us-cat-check-how">${check.met === null ? 'not checked' : check.met ? 'met' : 'not met'} · ${check.how}${check.detail ? ` — ${check.detail}` : ''}</span>
              ${userIds.has(check.id) && html`
                <span class="us-cat-check-marks">
                  <button class="us-btn us-btn-sm" onClick=${() => onReview(summary, { [check.id]: true })}>Met</button>
                  <button class="us-btn us-btn-sm" onClick=${() => onReview(summary, { [check.id]: false })}>Not met</button>
                </span>`}
            </li>`)}
        </ol>` : html`<p class="us-note">This run never finished (the page closed or reloaded during it). Its folder is kept.</p>`}
    </div>`;
}

export function CatalogueView({
  catalogue, runs, error, rootReady, modelLabel, canRun, queue,
  onRun, onPause, onResume, onStop, onReview, onOpenProject, onReload,
}) {
  const [chosen, setChosen] = useState(() => new Set());
  const [selected, setSelected] = useState('');
  const briefs = catalogue?.briefs?.filter(brief => !brief.archived) || [];

  // Runs grouped by brief folder, oldest → newest (newest on the right).
  const byBrief = useMemo(() => {
    const map = new Map();
    for (const entry of runs || []) {
      const summary = summarizeRun(entry);
      if (!map.has(entry.folder)) map.set(entry.folder, []);
      map.get(entry.folder).push(summary);
    }
    return map;
  }, [runs]);

  const toggle = key => setChosen(current => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const running = Boolean(queue);
  const picked = briefs.filter(brief => chosen.has(briefFolder(brief)));

  return html`
    <div class="us-catalogue">
      <header class="us-cat-header">
        <div>
          <h2><i class="fas fa-list-check"></i> Catalogue</h2>
          <p class="us-note">
            A fixed set of briefs, the same in Understory Studio and v2, for comparing models and the two apps.
            Each run builds a <strong>new project</strong> with the toolbar model and records it
            under <code>catalogue-runs/</code> in the data root. Runs only start when you press Run.
          </p>
        </div>
        <div class="us-cat-controls">
          <span class="us-cat-model-label">${modelLabel || 'No model selected'}</span>
          ${running ? html`
            ${queue.paused
              ? html`<button class="us-btn" onClick=${onResume}><i class="fas fa-play"></i> Resume</button>`
              : html`<button class="us-btn" onClick=${onPause} title="Pauses before the next model call"><i class="fas fa-pause"></i> Pause</button>`}
            <button class="us-btn us-danger" onClick=${onStop}><i class="fas fa-stop"></i> Stop</button>
          ` : html`
            <button class="us-btn us-primary" disabled=${!canRun || !picked.length || !rootReady}
                    onClick=${() => onRun(picked)}>
              <i class="fas fa-play"></i> Run ${picked.length || ''} selected
            </button>
            <button class="us-btn us-btn-sm" onClick=${onReload} title="Reload the catalogue and runs"><i class="fas fa-rotate"></i></button>
          `}
        </div>
      </header>

      ${!rootReady && html`<div class="us-cat-warning">Connect a data root to run the catalogue: every run is recorded there.</div>`}
      ${error && html`<div class="us-cat-warning">${error}</div>`}
      ${running && html`
        <div class="us-cat-progress">
          <i class=${`fas ${queue.paused ? 'fa-pause' : 'fa-spinner fa-spin'}`}></i>
          ${queue.paused ? 'Paused' : 'Running'} ${queue.index + 1} of ${queue.total}: <strong>${queue.title}</strong>
          ${queue.paused && ' — it carries on from the next model call when you resume.'}
        </div>`}

      <div class="us-cat-list">
        ${briefs.map(brief => {
          const key = briefFolder(brief);
          let settings = null;
          try { settings = briefSettings(brief); } catch { /* shown as invalid */ }
          const briefRuns = byBrief.get(key) || [];
          const selectedRun = briefRuns.find(run => run.runId === selected);
          return html`
            <section class="us-cat-brief">
              <label class="us-cat-pick">
                <input type="checkbox" checked=${chosen.has(key)} disabled=${running || !settings} onChange=${() => toggle(key)} />
                ${settings && html`<img src=${String(referenceUrl(settings.references[0]))} alt="" />`}
                <span class="us-cat-title">
                  <strong>${brief.title}</strong>
                  <span>${key} · ${brief.tier}${settings ? ` · ${settings.subject}${settings.rigging !== 'none' ? ` (${settings.rigging})` : ''} · ${settings.rounds} refinement${settings.rounds === 1 ? '' : 's'}` : ' · invalid inputs'}${brief.frozenAt ? ` · frozen ${brief.frozenAt}` : ''}</span>
                  <em>${brief.brief}</em>
                </span>
              </label>
              <div class="us-cat-runs">
                ${briefRuns.length
                  ? briefRuns.map(summary => html`<${RunCell} summary=${summary} selected=${summary.runId === selected}
                      onSelect=${() => setSelected(current => (current === summary.runId ? '' : summary.runId))} />`)
                  : html`<span class="us-note">No runs yet.</span>`}
              </div>
              ${selectedRun && html`<${RunDetail} summary=${selectedRun} brief=${brief} busy=${running}
                onReview=${onReview} onOpenProject=${onOpenProject} />`}
            </section>`;
        })}
      </div>
    </div>`;
}
