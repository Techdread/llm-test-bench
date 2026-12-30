// Batches — every batch build ever started, reviewable at any time: while it
// runs, after it pauses on a limit, or days later. Resume, retry the failures
// (or one game), and open any game's run in the Runs view.

import { html } from 'htm/preact';
import { useState, useEffect, useMemo } from 'preact/hooks';
import { getRunHandles, readRunArtifact } from '../services/runStore.js';
import { NEEDS_PERSON_KINDS } from '../../shared/services/limitDetection.js';
import {
  attemptMs, executorLabel, isLive, lastAttempt, summarizeBatch, RETRYABLE_STATUSES,
} from '../services/batchPlan.js';
import { addOnsLabel } from '../services/buildOptions.js';
import { describeZip, downloadRunsZip } from './HtmlDownloadDialog.js';
import { runLabel } from './RunsView.js';

const STATUS = {
  pending: { icon: 'fa-circle', cls: 'gf-muted', label: 'Pending' },
  running: { icon: 'fa-spinner fa-spin', cls: 'gf-accent', label: 'Building' },
  built: { icon: 'fa-circle-check', cls: 'gf-ok', label: 'Built' },
  failed: { icon: 'fa-circle-xmark', cls: 'gf-bad', label: 'Failed' },
  limited: { icon: 'fa-hourglass-half', cls: 'gf-amber', label: 'Limit hit' },
  skipped: { icon: 'fa-forward', cls: 'gf-muted', label: 'Skipped' },
  cancelled: { icon: 'fa-ban', cls: 'gf-muted', label: 'Cancelled' },
  interrupted: { icon: 'fa-plug-circle-xmark', cls: 'gf-amber', label: 'Interrupted' },
};

const BATCH_STATUS = {
  ready: { icon: 'fa-circle', label: 'Ready' },
  running: { icon: 'fa-spinner fa-spin', label: 'Running' },
  paused: { icon: 'fa-pause', label: 'Paused' },
  done: { icon: 'fa-flag-checkered', label: 'Finished' },
};

const PAUSE_TEXT = {
  user: 'Paused by you.',
  stopped: 'Stopped. The game that was in flight was cancelled; Resume builds it again.',
  limit: '',
  breaker: '',
  bridge: 'The serve.py agent bridge stopped answering. Restart the hub with python3 serve.py 8084, then Resume.',
  interrupted: 'The page closed while this batch was running. Resume carries on — a CLI run that is still going (or has finished) on the bridge is picked up, not started again.',
};

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'built', label: 'Built' },
  { id: 'problems', label: 'Needs retry', match: s => RETRYABLE_STATUSES.includes(s) },
  { id: 'pending', label: 'Queued', match: s => s === 'pending' || s === 'running' },
  { id: 'skipped', label: 'Skipped' },
];

function fmtDuration(ms) {
  if (ms == null || !Number.isFinite(ms)) return '—';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function fmtWhen(isoText) {
  if (!isoText) return '—';
  const d = new Date(isoText);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function fmtCost(usd) {
  return usd == null ? null : `$${usd < 1 ? usd.toFixed(3) : usd.toFixed(2)}`;
}

function useNow(active) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

/** The validator's screenshot of a run, loaded on demand. */
function RunThumb({ gameSlug, runId }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let live = true;
    let objectUrl = null;
    (async () => {
      try {
        const { runDir } = await getRunHandles(gameSlug, runId);
        const file = await readRunArtifact(runDir, 'preview.png');
        if (file && live) { objectUrl = URL.createObjectURL(file); setUrl(objectUrl); }
      } catch { /* no screenshot */ }
    })();
    return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [gameSlug, runId]);
  return url
    ? html`<img class="gf-bt-thumb" src=${url} alt="" loading="lazy" />`
    : html`<span class="gf-bt-thumb gf-bt-thumb-empty"></span>`;
}

function detectedLabel(limit) {
  if (limit.decision) {
    const sure = limit.decision.confidence != null ? `, ${Math.round(limit.decision.confidence * 100)}% sure` : '';
    return `the local decision model (${limit.decision.model || limit.decision.backend}${sure})`;
  }
  if (limit.signature) return 'the CLI\'s limit notice';
  return limit.heuristic ? 'a failed run that mentions a limit' : 'the provider error';
}

function PauseBanner({ batch, onResume, onAutoResume, busy }) {
  const pause = batch.pause;
  const now = useNow(!!pause?.resumeAt);
  if (!pause) return null;
  const limit = pause.limit;
  const isLimit = pause.reason === 'limit' || pause.reason === 'breaker';
  const needsPerson = NEEDS_PERSON_KINDS.includes(limit?.kind);
  const resumeIn = pause.resumeAt ? Date.parse(pause.resumeAt) - now : null;
  return html`
    <div class=${`gf-bt-banner ${isLimit ? 'gf-bt-banner-limit' : ''}`} data-testid="batch-pause-banner">
      <i class=${`fas ${isLimit ? 'fa-hourglass-half' : pause.reason === 'bridge' ? 'fa-plug-circle-xmark' : 'fa-pause'}`}></i>
      <div class="gf-bt-banner-body">
        <div><b>${pause.message || PAUSE_TEXT[pause.reason] || 'Paused.'}</b></div>
        ${pause.message && PAUSE_TEXT[pause.reason] && html`<div>${PAUSE_TEXT[pause.reason]}</div>`}
        ${limit && html`<div class="gf-muted">
          ${limit.resetsAt ? html`Resets ${fmtWhen(limit.resetsAt)}. ` : 'The limit did not say when it resets. '}
          <span title=${limit.detectedFrom || ''}>Detected from ${detectedLabel(limit)}.</span>
        </div>`}
        ${needsPerson && html`<div>${limit.kind === 'credit'
          ? 'Top up the account, then Resume. Waiting will not bring it back.'
          : 'Sign the CLI in again (run it once in a terminal), then Resume.'}</div>`}
        ${pause.reason === 'breaker' && html`<div class="gf-muted">Resume retries those games too.</div>`}
        ${isLimit && !needsPerson && html`
          <label class="gf-bt-auto">
            <input type="checkbox" checked=${!!batch.options?.autoResume} disabled=${busy}
              onChange=${e => onAutoResume(e.target.checked)} />
            Resume automatically ${limit?.resetKnown ? 'when the limit resets' : 'on a backoff (15 → 30 → 60 min)'}
            ${resumeIn != null && html`<span class="gf-accent"> — in ${fmtDuration(Math.max(0, resumeIn))}</span>`}
          </label>`}
      </div>
      <button class="gf-btn gf-primary" disabled=${busy} onClick=${onResume}><i class="fas fa-play"></i> Resume</button>
    </div>`;
}

function AttemptsTip(item) {
  return (item.attempts || []).map(a => `#${a.attempt} ${a.status}${a.stopReason ? ` (${a.stopReason})` : ''}${a.error ? ` — ${a.error.slice(0, 120)}` : ''}`).join('\n');
}

function BatchDetail({
  batch, isRunning, otherRunning, pauseRequested, live,
  onResume, onRetry, onPauseAfter, onStopNow, onAutoResume, onOpenRun,
}) {
  const [filter, setFilter] = useState('all');
  const summary = summarizeBatch(batch);
  const c = summary.counts;
  const elsewhere = !isRunning && isLive(batch);
  const busy = isRunning || otherRunning || elsewhere;
  const items = batch.items.filter(item => {
    const f = FILTERS.find(x => x.id === filter);
    if (!f || f.id === 'all') return true;
    return f.match ? f.match(item.status) : item.status === f.id;
  });
  const status = BATCH_STATUS[batch.status] || BATCH_STATUS.ready;

  // The games this batch built (or found already built), one HTML file each.
  const builtRuns = batch.items.map(item => {
    const runId = item.status === 'built' ? lastAttempt(item)?.runId
      : item.status === 'skipped' ? item.skip?.runId : null;
    return runId ? { gameSlug: item.gameSlug, runId, title: item.title } : null;
  }).filter(Boolean);
  const [zip, setZip] = useState(null); // { busy, text }
  const downloadZip = async () => {
    if (zip?.busy || !builtRuns.length) return;
    setZip({ busy: true, text: 'Choose where to save the ZIP…' });
    try {
      const base = String(batch.name || batch.batchId).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || batch.batchId;
      const result = await downloadRunsZip(builtRuns, {
        zipName: `${base}-html`, labelOf: runLabel, source: { batchId: batch.batchId, name: batch.name || null },
        onProgress: (n, total, run) => setZip({ busy: true, text: `Packing ${run.title || run.gameSlug} (${n} of ${total})…` }),
      });
      setZip(result ? { busy: false, text: describeZip(result) } : null);
    } catch (error) {
      setZip({ busy: false, text: `ZIP failed: ${error.message}` });
    }
  };

  return html`
    <div class="gf-bt-detail">
      <div class="gf-bt-head">
        <div>
          <h2><i class=${`fas ${status.icon}`}></i> ${batch.name || `Batch · ${fmtWhen(batch.createdAt)}`}</h2>
          <div class="gf-muted gf-bt-sub">
            ${executorLabel(batch.executor)} · ${batch.items.length} games · ${addOnsLabel(batch.options?.buildOptions) ? `with ${addOnsLabel(batch.options.buildOptions)} · ` : ''}started ${fmtWhen(batch.startedAt || batch.createdAt)}
            ${batch.finishedAt ? ` · finished ${fmtWhen(batch.finishedAt)}` : ''}
          </div>
        </div>
        <div class="gf-bt-actions">
          <button class="gf-btn" disabled=${!builtRuns.length || zip?.busy} onClick=${downloadZip}
            title="Every game this batch built, each as its own named HTML file, in one ZIP">
            <i class=${`fas ${zip?.busy ? 'fa-spinner fa-spin' : 'fa-file-zipper'}`}></i> HTML ZIP${builtRuns.length ? ` (${builtRuns.length})` : ''}
          </button>
          ${isRunning && html`
            <button class=${`gf-btn ${pauseRequested ? 'gf-primary' : ''}`} onClick=${onPauseAfter}
              title="Let the game in flight finish, then pause">
              <i class="fas fa-pause"></i> ${pauseRequested ? 'Pausing after this game… (undo)' : 'Pause after this game'}
            </button>
            <button class="gf-btn gf-danger" onClick=${onStopNow} title="Cancel the game in flight and pause; Resume rebuilds it">
              <i class="fas fa-stop"></i> Stop now
            </button>`}
          ${!isRunning && batch.status !== 'done' && !batch.pause && html`
            <button class="gf-btn gf-primary" disabled=${busy} onClick=${onResume}><i class="fas fa-play"></i> Start</button>`}
          ${!isRunning && summary.retryable > 0 && html`
            <button class="gf-btn" disabled=${busy} onClick=${() => onRetry(null)}
              title="Build every failed, limited, cancelled or interrupted game again — each as a new run; earlier runs are kept">
              <i class="fas fa-rotate-right"></i> Retry ${summary.retryable} that need it
            </button>`}
        </div>
      </div>
      ${zip && html`<div class="gf-muted gf-bt-note gf-zip-status" role="status">${zip.text}
        ${!zip.busy && html`<button class="gf-icon-btn" title="Dismiss" onClick=${() => setZip(null)}><i class="fas fa-xmark"></i></button>`}</div>`}
      ${elsewhere && html`<div class="gf-bt-banner"><i class="fas fa-window-restore"></i><div class="gf-bt-banner-body">This batch is running in another tab.</div></div>`}
      ${otherRunning && !isRunning && html`<div class="gf-muted gf-bt-note">Another batch is running — one batch runs at a time.</div>`}
      ${batch.status === 'paused' && html`<${PauseBanner} batch=${batch} busy=${busy}
        onResume=${onResume} onAutoResume=${onAutoResume} />`}

      <div class="gf-bt-progress">
        <div class="gf-batch-bar"><div class="gf-batch-fill" style=${{ width: `${summary.progress * 100}%` }}></div></div>
        <div class="gf-bt-stats">
          <span class="gf-ok"><i class="fas fa-circle-check"></i> ${c.built} built</span>
          <span class="gf-bad"><i class="fas fa-circle-xmark"></i> ${c.failed} failed</span>
          ${c.limited > 0 && html`<span class="gf-amber"><i class="fas fa-hourglass-half"></i> ${c.limited} limit</span>`}
          ${c.interrupted + c.cancelled > 0 && html`<span class="gf-muted"><i class="fas fa-ban"></i> ${c.interrupted + c.cancelled} stopped</span>`}
          ${c.skipped > 0 && html`<span class="gf-muted"><i class="fas fa-forward"></i> ${c.skipped} skipped</span>`}
          <span class="gf-muted">${c.pending + c.running} to go</span>
          <span class="gf-muted">· ${fmtDuration(summary.elapsedMs)} building</span>
          ${summary.etaMs != null && (c.pending + c.running) > 0 && html`<span class="gf-muted">· ~${fmtDuration(summary.etaMs)} left</span>`}
          ${summary.costUsd != null && html`<span class="gf-muted">· ${fmtCost(summary.costUsd)}</span>`}
          ${summary.attempts > batch.items.length && html`<span class="gf-muted">· ${summary.attempts} attempts</span>`}
        </div>
      </div>

      ${isRunning && live?.lines?.length > 0 && html`
        <div class="gf-bt-live" data-testid="batch-live">
          <div class="gf-muted"><i class="fas fa-satellite-dish"></i> ${batch.items.find(i => i.key === live.key)?.title || ''}</div>
          ${live.lines.map(line => html`<div class="gf-bt-live-line">${line}</div>`)}
        </div>`}

      <div class="gf-bt-filters">
        ${FILTERS.map(f => {
          const n = f.id === 'all' ? batch.items.length
            : batch.items.filter(item => (f.match ? f.match(item.status) : item.status === f.id)).length;
          return html`<button class=${`gf-chip ${filter === f.id ? 'active' : ''}`} onClick=${() => setFilter(f.id)}>${f.label} ${n}</button>`;
        })}
      </div>

      <div class="gf-bt-items" data-testid="batch-items">
        ${items.map(item => {
          const st = STATUS[item.status] || STATUS.pending;
          const attempt = lastAttempt(item);
          const runId = attempt?.runId || item.skip?.runId || null;
          const t = attempt?.telemetry;
          return html`
            <div class=${`gf-bt-row gf-bt-${item.status}`} key=${item.key}>
              ${attempt?.validation?.screenshot && runId
                ? html`<${RunThumb} gameSlug=${item.gameSlug} runId=${runId} />`
                : html`<span class="gf-bt-thumb gf-bt-thumb-empty"><i class=${`fas ${st.icon} ${st.cls}`}></i></span>`}
              <div class="gf-bt-main">
                <div class="gf-bt-title">
                  <i class=${`fas ${st.icon} ${st.cls}`} title=${st.label}></i>
                  <span>${item.title}</span>
                  <span class="gf-stack">${item.targetStack}</span>
                  ${item.attempts.length > 1 && html`<span class="gf-badge warn" title=${AttemptsTip(item)}>×${item.attempts.length}</span>`}
                </div>
                <div class="gf-muted gf-bt-meta">
                  ${st.label}
                  ${attempt?.validation && attempt.validation.status !== 'passed' ? ` · validation ${attempt.validation.status} (${attempt.validation.errorCount} errors)` : ''}
                  ${t?.filesWritten != null ? ` · ${t.filesWritten} files` : ''}
                  ${attempt?.finishedAt && attemptMs(attempt) != null ? ` · ${fmtDuration(attemptMs(attempt))}` : ''}
                  ${t?.costUsd != null ? ` · ${fmtCost(t.costUsd)}` : ''}
                  ${attempt?.finishedAt ? ` · ${fmtWhen(attempt.finishedAt)}` : ''}
                  ${item.skip ? ` · ${item.skip.reason}` : ''}
                </div>
                ${attempt?.error && !['built'].includes(item.status) && html`<div class="gf-bad gf-bt-err" title=${attempt.error}>${attempt.error}</div>`}
              </div>
              <div class="gf-bt-rowactions">
                ${runId && html`<button class="gf-btn" title="Open this run (files, preview, trace) in Runs" onClick=${() => onOpenRun(item.gameSlug, runId)}>
                  <i class="fas fa-up-right-from-square"></i> ${item.status === 'running' ? 'Watch' : 'Open'}
                </button>`}
                ${!busy && !['pending', 'running'].includes(item.status) && html`
                  <button class="gf-btn" title="Build this game again as a new run" onClick=${() => onRetry([item.key])}>
                    <i class="fas fa-rotate-right"></i>
                  </button>`}
              </div>
            </div>`;
        })}
        ${items.length === 0 && html`<div class="gf-muted gf-bt-note">Nothing here.</div>`}
      </div>
    </div>`;
}

export function BatchesView({ controller, onNewBatch, onOpenRun, focusBatchId = null }) {
  const {
    batches, loading, runningId, pauseRequested, live, error, clearError,
    refresh, resume, retry, pauseAfterCurrent, stopNow, toggleAutoResume,
  } = controller;
  const [selectedId, setSelectedId] = useState(focusBatchId);
  useEffect(() => { if (focusBatchId) setSelectedId(focusBatchId); }, [focusBatchId]);
  const selected = useMemo(
    () => batches.find(b => b.batchId === selectedId) || batches.find(b => b.batchId === runningId) || batches[0] || null,
    [batches, selectedId, runningId],
  );

  return html`
    <div class="gf-bt">
      <aside class="gf-bt-list">
        <div class="gf-bt-list-head">
          <button class="gf-btn gf-primary" onClick=${onNewBatch}><i class="fas fa-plus"></i> New batch</button>
          <button class="gf-icon-btn" title="Reload batches from disk" onClick=${refresh}>
            <i class=${`fas fa-arrows-rotate ${loading ? 'fa-spin' : ''}`}></i>
          </button>
        </div>
        ${batches.length === 0 && !loading && html`<div class="gf-muted gf-bt-note">No batches yet. A batch builds many library games in a row with one model or CLI agent.</div>`}
        ${batches.map(b => {
          const s = summarizeBatch(b);
          const st = BATCH_STATUS[b.status] || BATCH_STATUS.ready;
          const limited = b.pause && ['limit', 'breaker'].includes(b.pause.reason);
          return html`
            <button class=${`gf-bt-card ${selected?.batchId === b.batchId ? 'active' : ''}`} key=${b.batchId}
              onClick=${() => setSelectedId(b.batchId)}>
              <div class="gf-bt-card-top">
                <i class=${`fas ${limited ? 'fa-hourglass-half gf-amber' : st.icon}`}></i>
                <span class="gf-bt-card-name">${b.name || fmtWhen(b.createdAt)}</span>
                <span class="gf-muted">${s.finished}/${s.total}</span>
              </div>
              <div class="gf-muted gf-bt-card-sub">${executorLabel(b.executor)}</div>
              <div class="gf-bt-card-sub">
                <span class="gf-ok">${s.counts.built}✓</span>
                ${s.retryable > 0 && html` <span class="gf-bad">${s.retryable}✗</span>`}
                <span class="gf-muted"> · ${limited ? 'limit hit' : st.label.toLowerCase()}</span>
              </div>
              <div class="gf-batch-bar"><div class="gf-batch-fill" style=${{ width: `${s.progress * 100}%` }}></div></div>
            </button>`;
        })}
      </aside>
      <section class="gf-bt-main-pane">
        ${error && html`<div class="gf-bt-banner gf-bt-banner-error"><i class="fas fa-triangle-exclamation"></i><div class="gf-bt-banner-body">${error}</div><button class="gf-icon-btn" onClick=${clearError}><i class="fas fa-xmark"></i></button></div>`}
        ${selected
          ? html`<${BatchDetail} key=${selected.batchId}
              batch=${selected}
              isRunning=${runningId === selected.batchId}
              otherRunning=${!!runningId && runningId !== selected.batchId}
              pauseRequested=${pauseRequested}
              live=${live?.batchId === selected.batchId ? live : null}
              onResume=${() => resume(selected.batchId)}
              onRetry=${keys => retry(selected.batchId, keys)}
              onPauseAfter=${pauseAfterCurrent}
              onStopNow=${stopNow}
              onAutoResume=${enabled => toggleAutoResume(selected.batchId, enabled)}
              onOpenRun=${onOpenRun} />`
          : html`<div class="gf-muted gf-bt-note">Select a batch.</div>`}
      </section>
    </div>`;
}
