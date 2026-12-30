// Catalogue runs — the parts every app's runner shares (docs/agents/llm-progress-tracking.md).
//
// Moved here from Sprite Stack Studio's catalogueRuns.js when Trading Systems
// Lab became the second app with a runner: run ids, the run record
// (hub-catalogue-run/1), reviews laid over a run, usage, the hardware block for
// local models, and who answered (describeModel). DOM-free apart from
// describeModel/hardwareFor, which load the provider layer when called.
import { briefKey } from './prompt-catalogue.js';

export const RUN_FORMAT = 'hub-catalogue-run/1';
export const REVIEW_FORMAT = 'hub-catalogue-review/1';
export const RUNS_DIR = 'catalogue-runs';
// The model picker's "CLI default" row (same value as providers-cli-agent.js).
// It is a placeholder, not a model id: the CLI is started without --model.
export const CLI_DEFAULT_MODEL = '__cli_default__';
export const agentModelArg = (modelId) => (!modelId || modelId === CLI_DEFAULT_MODEL ? '' : String(modelId));
/** What to show for a run's model: "CLI default" becomes the model the CLI reported. */
export const modelLabel = (model) => (model?.modelId === CLI_DEFAULT_MODEL ? (model.reportedModel ? model.reportedModel + ' (CLI default)' : 'CLI default') : model?.modelId || '?');

export const MACHINE_LABELS_KEY = 'devtools-hub-machine-labels';

export function newRunId(now = new Date(), rand = Math.random()) {
  const stamp = now.toISOString().slice(0, 19).replace(/:/g, '-') + 'Z';
  return stamp + '-' + Math.floor(rand * 36 ** 4).toString(36).padStart(4, '0');
}


// ── reviews: later decisions, merged over run.json in time order ─────────
export function buildReview({ constraints = {}, note = '', rating = null, now = new Date() } = {}) {
  const clean = {};
  for (const [id, v] of Object.entries(constraints)) {
    if (v && (v.met === true || v.met === false || v.met === null)) clean[id] = { met: v.met, how: 'user', ...(v.note ? { note: String(v.note) } : {}) };
  }
  return { format: REVIEW_FORMAT, at: now.toISOString(), constraints: clean, note: String(note || ''), rating: rating == null ? null : Number(rating) };
}

export function reviewFileName(now = new Date()) {
  return 'review-' + now.toISOString().replace(/[:.]/g, '-') + '.json';
}

/** run.json's constraint checks with every later review laid over them. */
export function effectiveChecks(run, reviews = []) {
  const base = new Map((run?.checks?.constraints || []).map((c) => [c.id, { ...c }]));
  const sorted = [...reviews].sort((a, b) => String(a.at).localeCompare(String(b.at)));
  for (const r of sorted) {
    for (const [id, v] of Object.entries(r.constraints || {})) base.set(id, { ...(base.get(id) || { id }), ...v, at: r.at });
  }
  return [...base.values()];
}

export function scoreChecks(checks) {
  const total = checks.length;
  const met = checks.filter((c) => c.met === true).length;
  const unmet = checks.filter((c) => c.met === false).length;
  return { total, met, unmet, open: total - met - unmet };
}


// ── run record ────────────────────────────────────────────────────────────
/** How a run ended, from the error that ended it (or none). */
export function classifyEnd({ error = null, aborted = false, artefact = '', limit = null, missing = null } = {}) {
  if (aborted) return { status: 'stopped', stopReason: { kind: 'user', message: 'Stopped by the user' } };
  if (limit) return { status: 'failed', stopReason: { kind: limit.kind || 'limit', message: limit.message || String(error?.message || '') } };
  if (error) return { status: 'failed', stopReason: { kind: 'error', message: String(error.message || error) } };
  if (!artefact) return { status: 'failed', stopReason: missing || { kind: 'no-html', message: 'The reply held no complete HTML document' } };
  return { status: 'complete', stopReason: null };
}

const nul = (v) => (v === undefined || v === '' ? null : v);

export function buildRunRecord({
  runId, app, brief, promptSha256, sentSha256, harness, model, hardware = null,
  startedAt, finishedAt, pausedMs = 0, status, stopReason = null, usage = {},
  artefacts = [], checks = null, batchId = null, agentRun = null, notes = '', truncated = false, studio = null,
}) {
  return {
    format: RUN_FORMAT,
    runId,
    app,
    brief: { id: brief.id, version: brief.version, target: brief.target, tier: brief.tier, title: brief.title, frozenAt: brief.frozenAt || null, promptSha256 },
    harness: { id: harness, sentSha256 },
    model: {
      providerId: model.providerId,
      providerType: nul(model.providerType),
      providerName: nul(model.providerName),
      modelId: model.modelId,
      reportedModel: nul(model.reportedModel),
      agent: model.agent || null,
    },
    hardware,
    startedAt,
    finishedAt,
    pausedMs: Math.max(0, Math.round(pausedMs || 0)),
    status,
    stopReason,
    usage: {
      inputTokens: nul(usage.inputTokens) ?? null,
      outputTokens: nul(usage.outputTokens) ?? null,
      reasoningTokens: nul(usage.reasoningTokens) ?? null,
      costUsd: nul(usage.costUsd) ?? null,
      turns: nul(usage.turns) ?? null,
      finishReason: nul(usage.finishReason) ?? null,
    },
    truncated: !!truncated,
    artefacts,
    checks: checks || { consoleErrors: { count: null, first: [] }, constraints: (brief.constraints || []).map((c) => ({ id: c.id, met: null, how: c.check, detail: 'not checked: no artefact' })) },
    agentRun,
    ...(studio ? { studio } : {}),
    batchId,
    notes,
  };
}


/** Usage from the shared run stats (API/local models). Nothing is estimated. */
export function usageFromStats(stats) {
  if (!stats) return {};
  return {
    inputTokens: stats.promptTokens ?? null,
    outputTokens: stats.completionTokens ?? null,
    reasoningTokens: stats.reasoningTokens ?? null,
    costUsd: stats.cost ?? null,
    finishReason: stats.finishReason ?? null,
  };
}

/** Usage from a CLI agent's done event. */
export function usageFromAgentDone(done) {
  if (!done) return {};
  return {
    inputTokens: done.tokenUsage?.inputTokens ?? null,
    outputTokens: done.tokenUsage?.outputTokens ?? null,
    costUsd: done.costUsd ?? null,
    turns: done.numTurns ?? null,
  };
}

// ── hardware (local models) ──────────────────────────────────────────────
const REMOTE_TYPES = new Set(['openrouter', 'cli-agent', 'ensemble']);
export const isLocalProviderType = (type) => !!type && !REMOTE_TYPES.has(type);

export function readMachineLabels(storage = globalThis.localStorage) {
  try { const v = JSON.parse(storage?.getItem(MACHINE_LABELS_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
export function writeMachineLabel(providerId, label, storage = globalThis.localStorage) {
  const all = readMachineLabels(storage);
  all[providerId] = { machine: String(label.machine || '').trim(), gpu: String(label.gpu || '').trim() };
  storage?.setItem(MACHINE_LABELS_KEY, JSON.stringify(all));
  return all;
}

/** The hardware block for a local model. Unknown fields stay null. */
export function buildHardware({ providerType, label = {}, lmModel = null, host = null }) {
  if (!isLocalProviderType(providerType)) return null;
  return {
    machine: label.machine || null,
    gpu: label.gpu || null,
    runtime: providerType,
    host: host || null,
    quantization: lmModel?.quantization ?? null,
    contextLength: lmModel?.loaded_context_length ?? null,
    maxContextLength: lmModel?.max_context_length ?? null,
    arch: lmModel?.arch ?? null,
    format: lmModel?.compatibility_type ?? null,
    modelFile: null,
  };
}

// ── who is answering (browser: loads the provider layer when called) ──
async function providers() { return import('./model-providers.js'); }

/** Provider, model and (for CLI agents) the agent and its effort. The CLI's version is not reported, so it stays null. */
export async function describeModel(providerId, modelId) {
  const mp = await providers();
  const provider = mp.getProvider(providerId);
  if (!provider) throw new Error('Provider "' + providerId + '" is not set up. Pick a model in the toolbar.');
  const out = { providerId, providerType: provider.type || null, providerName: provider.name || null, modelId, agent: null, provider };
  if (provider.type === 'cli-agent') {
    const { getAgentModelEffort } = await import('./agent-backend.js');
    const agentId = provider.agentId;
    out.agentModel = agentModelArg(modelId);
    out.agent = { id: agentId, version: null, effort: getAgentModelEffort(agentId, out.agentModel, '') || null };
  }
  return out;
}

/** LM Studio's own record of a loaded model (quantisation, context), or null. */
export async function lmStudioModelInfo(provider, modelId) {
  if (provider?.type !== 'lmstudio' || !provider.baseUrl) return null;
  try {
    const { localNetworkFetch } = await import('./local-network.js');
    const base = String(provider.baseUrl).replace(/\/+$/, '').replace(/\/(api\/v0|v1)$/, '');
    const res = await localNetworkFetch(base + '/api/v0/models/' + encodeURIComponent(modelId), { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}

export async function hardwareFor(model) {
  if (!isLocalProviderType(model.providerType)) return null;
  const label = readMachineLabels()[model.providerId] || {};
  const lmModel = await lmStudioModelInfo(model.provider, model.modelId);
  return buildHardware({ providerType: model.providerType, label, lmModel, host: model.provider?.baseUrl || null });
}

export const runFolder = (brief) => briefKey(brief);
