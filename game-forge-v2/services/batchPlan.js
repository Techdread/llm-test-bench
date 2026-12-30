// Batch plan — the persisted record of one batch build (DOM-free, clock-injected).
//
// A batch used to live only in the page's memory: close the tab and the list
// of what was built, what failed and why was gone. The record below is saved to
// <data-root>/game-forge-v2/batches/<batchId>/batch.json after every
// transition, so a batch can be reviewed at any time, resumed after a reload,
// and its failed games redone days later.
//
// Every game build is still its own append-only run folder; the record only
// points at runs (attempts[].runId), it never holds or replaces their files.
// A retry is a NEW attempt and a NEW run — earlier attempts stay listed.
//
// Batch statuses
//   ready      created, not started yet
//   running    a runner is working through the pending games
//   paused     stopped at a boundary — `pause.reason` says why:
//                user         "Pause after this game"
//                stopped      "Stop now" (the game in flight was cancelled)
//                limit        the executor hit a usage / credit / rate limit
//                breaker      several games in a row failed without writing a file
//                bridge       the serve.py agent bridge stopped answering
//                interrupted  the page went away while the batch was running
//   done       nothing left pending (it may still hold failed games to retry)
//
// Item statuses
//   pending · running · built · failed · limited · skipped · cancelled · interrupted

import { NEEDS_PERSON_KINDS } from '../../shared/services/limitDetection.js';

export const BATCH_SCHEMA_VERSION = 1;
export const ITEM_STATUSES = Object.freeze([
  'pending', 'running', 'built', 'failed', 'limited', 'skipped', 'cancelled', 'interrupted',
]);
/** Statuses "Retry failed" puts back in the queue. */
export const RETRYABLE_STATUSES = Object.freeze(['failed', 'limited', 'cancelled', 'interrupted']);
/** Statuses Resume puts back in the queue on its own: none of them is the game's fault. */
const RESUME_REQUEUES = new Set(['limited', 'cancelled', 'interrupted']);

export const DEFAULT_BATCH_OPTIONS = Object.freeze({
  skipExisting: false,
  delayMs: 0,
  maxTurns: 40,
  // Pause when this many games IN A ROW fail without writing a single file —
  // the shape of an exhausted account, a logged-out CLI or a dead bridge,
  // whatever words the failure came in. 0 turns the guard off.
  breakerFailures: 3,
  // Resume by itself when a limit lifts (its reset time, or a probe backoff
  // when the limit did not say). Off by default: the user resumes.
  autoResume: false,
  // Add-ons every game in the batch is asked for (services/buildOptions.js):
  // { levelEditor, sound, gamepad, quest }. null = the briefs as written,
  // which is also what a batch saved before these existed means.
  buildOptions: null,
});

/** Minutes between automatic probes of a limit that gave no reset time; the last repeats. */
export const LIMIT_PROBE_MINUTES = Object.freeze([15, 30, 60]);
export const RESET_MARGIN_MS = 120_000;
/** A running batch whose heartbeat is older than this has no live runner. */
export const HEARTBEAT_STALE_MS = 90_000;

const nowMs = now => (typeof now === 'function' ? now() : Number.isFinite(now) ? now : Date.now());
const iso = ms => new Date(ms).toISOString();

export function newBatchId(now = Date.now(), random = Math.random) {
  const d = new Date(nowMs(now));
  const pad = n => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return `batch-${stamp}-${Math.floor(random() * 36 ** 4).toString(36).padStart(4, '0')}`;
}

export function executorLabel(executor = {}) {
  if (executor.backend === 'agent') {
    const name = executor.agentLabel || executor.agentId || 'CLI agent';
    const eff = executor.agentEffort ? ` · ${executor.agentEffort}` : '';
    return executor.agentModel ? `${name} · ${executor.agentModel}${eff}` : `${name} (CLI default model${eff})`;
  }
  return executor.modelName || executor.modelId || 'in-app model';
}

function pushHistory(record, now, type, detail = {}) {
  record.history = record.history || [];
  record.history.push({ at: iso(nowMs(now)), type, ...detail });
}

function touch(record, now) {
  record.updatedAt = iso(nowMs(now));
  return record;
}

/**
 * @param {object} p
 * @param {Array}  p.games     library prompts, in build order (each is snapshotted)
 * @param {object} p.executor  { backend, providerId, modelId, modelName, agentId, agentModel, agentLabel }
 * @param {object} [p.options] see DEFAULT_BATCH_OPTIONS
 * @param {object} [p.budgets]
 * @param {Function} [p.slugOf] prompt → artifact slug
 */
export function createBatchRecord({
  batchId, games = [], executor = {}, options = {}, budgets = {}, name = '',
  slugOf = game => game.id, now = Date.now(),
}) {
  const at = iso(nowMs(now));
  const seen = new Set();
  const items = [];
  for (const game of games) {
    if (!game || seen.has(game.id)) continue;
    seen.add(game.id);
    items.push({
      key: game.id,
      gameId: game.id,
      title: game.title || game.id,
      gameSlug: slugOf(game),
      targetStack: game.targetStack || 'web',
      // The prompt as it was when the batch started, so a resume days later
      // builds the same brief even if the library entry has since been edited.
      game,
      status: 'pending',
      attempts: [],
    });
  }
  const record = {
    schemaVersion: BATCH_SCHEMA_VERSION,
    batchId: batchId || newBatchId(now),
    name: String(name || '').trim(),
    createdAt: at,
    updatedAt: at,
    startedAt: null,
    finishedAt: null,
    heartbeatAt: null,
    status: 'ready',
    executor: { ...executor },
    options: { ...DEFAULT_BATCH_OPTIONS, ...options },
    budgets: { ...budgets },
    pause: null,
    limitProbes: 0,
    current: null,
    items,
    history: [],
  };
  pushHistory(record, now, 'created', { games: items.length });
  return record;
}

export function itemIndex(record, key) {
  return record.items.findIndex(item => item.key === key);
}

export function nextItemIndex(record) {
  return record.items.findIndex(item => item.status === 'pending');
}

export function lastAttempt(item) {
  return item?.attempts?.length ? item.attempts[item.attempts.length - 1] : null;
}

/** Start (or restart after a pause) — the caller then hands the record to the runner. */
export function startBatch(record, now = Date.now()) {
  const wasPaused = record.status === 'paused';
  if (wasPaused) {
    const retry = new Set(record.pause?.retryKeys || []);
    for (const item of record.items) {
      if (RESUME_REQUEUES.has(item.status) || retry.has(item.key)) item.status = 'pending';
    }
  }
  record.status = 'running';
  record.startedAt = record.startedAt || iso(nowMs(now));
  record.finishedAt = null;
  record.heartbeatAt = iso(nowMs(now));
  pushHistory(record, now, wasPaused ? 'resumed' : 'started', wasPaused ? { after: record.pause?.reason || null } : {});
  record.pause = null;
  return touch(record, now);
}

/** A new run for item `index` has been created. */
export function beginAttempt(record, index, { runId, now = Date.now() } = {}) {
  const item = record.items[index];
  item.status = 'running';
  item.attempts.push({
    attempt: item.attempts.length + 1,
    runId: runId || null,
    bridgeRunId: null,
    startedAt: iso(nowMs(now)),
    finishedAt: null,
    status: 'running',
  });
  record.current = item.key;
  record.heartbeatAt = iso(nowMs(now));
  return touch(record, now);
}

/** Pick an interrupted attempt back up (its CLI process outlived the page). */
export function reopenAttempt(record, index, now = Date.now()) {
  const item = record.items[index];
  const attempt = lastAttempt(item);
  item.status = 'running';
  if (attempt) { attempt.status = 'running'; attempt.recovered = true; attempt.finishedAt = null; }
  record.current = item.key;
  record.heartbeatAt = iso(nowMs(now));
  return touch(record, now);
}

export function noteBridgeRun(record, index, bridgeRunId, now = Date.now()) {
  const attempt = lastAttempt(record.items[index]);
  if (attempt) attempt.bridgeRunId = bridgeRunId;
  return touch(record, now);
}

/** Compact, JSON-safe numbers from a run's telemetry. */
export function compactTelemetry(telemetry) {
  if (!telemetry) return null;
  const tokens = (telemetry.promptTokens || 0) + (telemetry.completionTokens || 0);
  return {
    filesWritten: telemetry.filesWritten ?? telemetry.files ?? null,
    elapsedMs: telemetry.elapsedMs ?? null,
    costUsd: telemetry.costUsd ?? null,
    turns: telemetry.turns ?? null,
    tokens: tokens || null,
  };
}

/**
 * Close the item's current attempt.
 * @param {object} outcome { status: 'built'|'failed'|'limited'|'cancelled'|'interrupted'|'skipped',
 *                          runId?, stopReason?, error?, limit?, telemetry?, validation? }
 */
export function finishAttempt(record, index, outcome, now = Date.now()) {
  const item = record.items[index];
  const at = iso(nowMs(now));
  let attempt = lastAttempt(item);
  if (!attempt || attempt.status !== 'running') {
    attempt = { attempt: item.attempts.length + 1, runId: outcome.runId || null, bridgeRunId: null, startedAt: at };
    item.attempts.push(attempt);
  }
  Object.assign(attempt, {
    status: outcome.status,
    finishedAt: at,
    runId: outcome.runId || attempt.runId || null,
    stopReason: outcome.stopReason || null,
    error: outcome.error || null,
    limit: outcome.limit || null,
    telemetry: compactTelemetry(outcome.telemetry),
    validation: outcome.validation || null,
  });
  item.status = outcome.status;
  if (record.current === item.key) record.current = null;
  if (outcome.status === 'built') record.limitProbes = 0;
  record.heartbeatAt = at;
  return touch(record, now);
}

/** Skip without a run (an earlier batch or build already made this game). */
export function markSkipped(record, index, { runId = null, reason = 'already built', now = Date.now() } = {}) {
  const item = record.items[index];
  item.status = 'skipped';
  item.skip = { runId, reason, at: iso(nowMs(now)) };
  return touch(record, now);
}

/**
 * When an auto-resume should fire for a limit: the reset time plus a margin,
 * or a growing probe interval when the limit never said.
 */
export function autoResumeAt(limit, probes = 0, now = Date.now()) {
  const base = nowMs(now);
  // Out of credit / signed out never lifts by itself: waiting would only spend
  // another game finding that out. A person tops up or signs in, then resumes.
  if (NEEDS_PERSON_KINDS.includes(limit?.kind)) return null;
  if (limit?.resetKnown && limit.resetsAt) {
    const reset = Date.parse(limit.resetsAt);
    if (Number.isFinite(reset)) return iso(Math.max(base, reset + RESET_MARGIN_MS));
  }
  const minutes = LIMIT_PROBE_MINUTES[Math.min(probes, LIMIT_PROBE_MINUTES.length - 1)];
  return iso(base + minutes * 60_000);
}

export function pauseBatch(record, { reason, message = '', limit = null, retryKeys = null } = {}, now = Date.now()) {
  const at = iso(nowMs(now));
  record.status = 'paused';
  record.current = null;
  record.pause = { reason, at, message, limit: limit || null, retryKeys: retryKeys || null, resumeAt: null };
  if (reason === 'limit' || reason === 'breaker') {
    record.pause.resumeAt = record.options?.autoResume ? autoResumeAt(limit, record.limitProbes || 0, now) : null;
    record.limitProbes = (record.limitProbes || 0) + 1;
  }
  pushHistory(record, now, 'paused', { reason, message: message || null, limitKind: limit?.kind || null });
  return touch(record, now);
}

/** Turn auto-resume on or off for a paused batch (and recompute when it fires). */
export function setAutoResume(record, enabled, now = Date.now()) {
  record.options = { ...record.options, autoResume: !!enabled };
  if (record.status === 'paused' && ['limit', 'breaker'].includes(record.pause?.reason)) {
    record.pause.resumeAt = enabled
      ? autoResumeAt(record.pause.limit, Math.max(0, (record.limitProbes || 1) - 1), now)
      : null;
  }
  return touch(record, now);
}

export function completeBatch(record, now = Date.now()) {
  record.status = 'done';
  record.current = null;
  record.pause = null;
  record.finishedAt = iso(nowMs(now));
  pushHistory(record, now, 'done', summaryCounts(record));
  return touch(record, now);
}

/**
 * Put games back in the queue. `keys` narrows it to particular games;
 * otherwise every failed / limited / cancelled / interrupted game goes back.
 * Returns how many were queued. The batch is left paused (or ready) so the
 * caller starts it with startBatch.
 */
export function queueRetry(record, { keys = null, statuses = RETRYABLE_STATUSES } = {}, now = Date.now()) {
  const wanted = keys ? new Set(keys) : null;
  const allowed = new Set(statuses);
  let queued = 0;
  for (const item of record.items) {
    if (item.status === 'running' || item.status === 'pending') continue;
    if (wanted ? !wanted.has(item.key) : !allowed.has(item.status)) continue;
    item.status = 'pending';
    queued++;
  }
  if (queued) {
    if (record.status === 'done') {
      record.status = 'paused';
      record.pause = { reason: 'user', at: iso(nowMs(now)), message: '', limit: null, retryKeys: null, resumeAt: null };
    }
    pushHistory(record, now, 'retry-queued', { games: queued, keys: keys || null });
  }
  return queued;
}

/**
 * A batch read back from disk. One still marked running whose heartbeat has
 * gone stale lost its page: mark it interrupted so it can be resumed. A fresh
 * heartbeat means another tab is running it — leave it alone.
 */
export function restoreBatch(record, now = Date.now()) {
  if (record.status !== 'running') return false;
  const beat = Date.parse(record.heartbeatAt || record.updatedAt || 0);
  if (Number.isFinite(beat) && nowMs(now) - beat < HEARTBEAT_STALE_MS) return false;
  for (const item of record.items) {
    if (item.status !== 'running') continue;
    item.status = 'interrupted';
    const attempt = lastAttempt(item);
    if (attempt?.status === 'running') attempt.status = 'interrupted';
  }
  pauseBatch(record, { reason: 'interrupted' }, now);
  return true;
}

/** Is a runner (here or in another tab) still working this batch? */
export function isLive(record, now = Date.now()) {
  if (record?.status !== 'running') return false;
  const beat = Date.parse(record.heartbeatAt || record.updatedAt || 0);
  return Number.isFinite(beat) && nowMs(now) - beat < HEARTBEAT_STALE_MS;
}

/**
 * True when the last `threshold` finished attempts all failed without writing
 * a file. A built game anywhere in that window resets the streak.
 */
export function breakerStreak(record, threshold) {
  if (!threshold || threshold < 1) return null;
  const finished = [];
  for (const item of record.items) {
    for (const attempt of item.attempts || []) {
      if (attempt.finishedAt && attempt.status !== 'cancelled') finished.push({ item, attempt });
    }
  }
  finished.sort((a, b) => Date.parse(a.attempt.finishedAt) - Date.parse(b.attempt.finishedAt));
  const tail = finished.slice(-threshold);
  if (tail.length < threshold) return null;
  const empty = tail.every(({ attempt }) => attempt.status === 'failed'
    && !(attempt.telemetry?.filesWritten > 0));
  return empty ? [...new Set(tail.map(({ item }) => item.key))] : null;
}

/** Wall-clock time of one attempt (generation + validation), else the run's own figure. */
export function attemptMs(attempt) {
  const start = Date.parse(attempt?.startedAt || '');
  const end = Date.parse(attempt?.finishedAt || '');
  if (Number.isFinite(start) && Number.isFinite(end) && end >= start) return end - start;
  return attempt?.telemetry?.elapsedMs ?? null;
}

export function summaryCounts(record) {
  const counts = Object.fromEntries(ITEM_STATUSES.map(status => [status, 0]));
  for (const item of record.items) counts[item.status] = (counts[item.status] || 0) + 1;
  return counts;
}

export function summarizeBatch(record) {
  const counts = summaryCounts(record);
  let costUsd = 0, tokens = 0, elapsedMs = 0, attempts = 0, costKnown = false;
  for (const item of record.items) {
    for (const attempt of item.attempts || []) {
      attempts++;
      elapsedMs += attemptMs(attempt) || 0;
      const t = attempt.telemetry;
      if (!t) continue;
      if (t.costUsd != null) { costUsd += t.costUsd; costKnown = true; }
      tokens += t.tokens || 0;
    }
  }
  const total = record.items.length;
  const finished = total - counts.pending - counts.running;
  const retryable = RETRYABLE_STATUSES.reduce((sum, status) => sum + (counts[status] || 0), 0);
  const builtMs = record.items
    .map(item => lastAttempt(item))
    .filter(attempt => attempt?.status === 'built' && attemptMs(attempt))
    .map(attemptMs);
  const avgMs = builtMs.length ? builtMs.reduce((a, b) => a + b, 0) / builtMs.length : null;
  return {
    total, finished, counts, attempts, retryable,
    costUsd: costKnown ? costUsd : null,
    tokens, elapsedMs,
    etaMs: avgMs != null ? avgMs * (counts.pending + counts.running) : null,
    progress: total ? finished / total : 0,
  };
}

/**
 * The outcome an item takes from one build. A game that validates counts as
 * built even when a limit arrived right after it (the batch still pauses).
 */
export function itemStatusFor({ validationStatus, stopReason, limit, bridgeDown = false }) {
  if (validationStatus === 'passed' || validationStatus === 'warned') return 'built';
  if (limit) return 'limited';
  if (stopReason === 'cancelled') return 'cancelled';
  if (bridgeDown) return 'interrupted';
  return 'failed';
}
