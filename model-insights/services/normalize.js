// Canonical ArtefactRecord normalization, transparent composite quality score,
// and optional Generation Observatory telemetry join (DOM-free).

import {
  completionTokenCount,
  reasoningTokenCount,
  resolveMachineProvenance,
} from '../../shared/services/artefact-telemetry.js';
import { appMeta } from './apps.js';

function finiteOrNull(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Compute a transparent 0–100 composite quality score strictly from signals
 * actually present on this record. Returns `{ score, breakdown }` where
 * `score` is `null` if no quality signal exists.
 */
export function computeQuality(rec) {
  // Cut short by a limit or a service error: there is no work to score.
  if (rec.stoppedEarly) return { score: null, breakdown: [] };
  const parts = [];
  if (rec.rating > 0) {
    parts.push({ key: 'rating', label: `Rating ${rec.rating}/10`, score: clamp(rec.rating * 10, 0, 100), weight: 0.45 });
  }
  if (rec.autoScore != null) {
    parts.push({ key: 'autoScore', label: `Auto-score ${Math.round(rec.autoScore * 100)}%`, score: clamp(rec.autoScore * 100, 0, 100), weight: 0.35 });
  }
  if (rec.constraintsTotal > 0 && rec.constraintsMet != null) {
    const pct = clamp((rec.constraintsMet / rec.constraintsTotal) * 100, 0, 100);
    parts.push({ key: 'constraints', label: `Constraints ${rec.constraintsMet}/${rec.constraintsTotal}`, score: pct, weight: 0.35 });
  }
  if (rec.verifiedStatus) {
    const map = { passed: 100, warned: 60, no_progress: 30, failed: 15 };
    if (rec.verifiedStatus in map) {
      parts.push({ key: 'verified', label: `Verified: ${rec.verifiedStatus}`, score: map[rec.verifiedStatus], weight: 0.25 });
    }
  }
  if (rec.validationOk !== null && rec.validationOk !== undefined) {
    parts.push({ key: 'validation', label: rec.validationOk ? 'Valid' : 'Invalid', score: rec.validationOk ? 100 : 10, weight: 0.25 });
  }
  if (rec.consoleErrors != null) {
    const errScore = rec.consoleErrors === 0 ? 100 : Math.max(0, 100 - rec.consoleErrors * 25);
    parts.push({ key: 'consoleErrors', label: `${rec.consoleErrors} runtime error${rec.consoleErrors === 1 ? '' : 's'}`, score: errScore, weight: 0.2 });
  }
  if (rec.motionMoves !== null && rec.motionMoves !== undefined) {
    parts.push({ key: 'motion', label: rec.motionMoves ? 'Animates' : 'Static', score: rec.motionMoves ? 100 : 20, weight: 0.2 });
  }

  if (!parts.length) return { score: null, breakdown: [] };
  const totalWeight = parts.reduce((sum, p) => sum + p.weight, 0);
  const weighted = parts.reduce((sum, p) => sum + p.score * p.weight, 0) / totalWeight;
  return { score: Math.round(weighted), breakdown: parts };
}

/**
 * Clean pass status for reliability charts:
 *   'stopped' | 'truncated' | 'error' | 'healed' | 'clean'
 * 'stopped' means cut short from outside (see stoppedEarly.js), so it is not a model failure.
 */
export function classifyOutcome(rec) {
  if (rec.stoppedEarly) return 'stopped';
  if (rec.finishReason === 'length') return 'truncated';
  if (rec.validationOk === false || rec.verifiedStatus === 'failed' || (rec.consoleErrors != null && rec.consoleErrors > 0) || rec.status === 'failed' || rec.status === 'error') {
    return 'error';
  }
  if (rec.healed || (rec.repairRounds != null && rec.repairRounds > 0)) return 'healed';
  return 'clean';
}

/**
 * Normalize an adapter's raw artefact into the canonical ArtefactRecord.
 */
export function normalizeArtefact(raw, { providers = [], machineLabels = {} } = {}) {
  const app = appMeta(raw.appId);
  const stats = raw.stats || null;
  const prov = resolveMachineProvenance({
    hardware: raw.hardware || null,
    providerId: raw.providerId || '',
    providerType: raw.providerType || '',
    providerName: raw.providerName || '',
    model: raw.model || raw.modelId || '',
    providers,
    machineLabels,
  });

  const reason = reasoningTokenCount(stats);
  const completionTokens = completionTokenCount(stats) ?? finiteOrNull(raw.responseTokens);
  const promptTokens = finiteOrNull(stats?.promptTokens ?? raw.promptTokens);
  const reasoningTokens = reason ? reason.count : finiteOrNull(raw.reasoningTokens);
  const reasoningTokensEstimated = reason ? reason.estimated : false;
  const thought = Boolean(stats?.thought || raw.thought || (reasoningTokens != null && reasoningTokens > 0));

  // Normalize rating to 0–10
  let rating = 0;
  if (finiteOrNull(raw.rating) != null && Number(raw.rating) > 0) {
    const r = Number(raw.rating);
    rating = raw.ratingScale === 5 ? Math.min(10, Math.round(r * 2)) : Math.min(10, Math.round(r));
  }

  const base = {
    uid: `${raw.appId}::${raw.artefactId}`,
    appId: raw.appId,
    appLabel: app.label,
    appShort: app.short,
    appColor: app.color,
    appIcon: app.icon,
    artefactId: String(raw.artefactId || ''),
    subjectSlug: String(raw.subjectSlug || 'untitled'),
    title: String(raw.title || raw.subjectSlug || 'Untitled'),
    prompt: String(raw.prompt || ''),
    promptSet: String(raw.promptSet || 'core'),
    createdAt: raw.createdAt || '',
    timestamp: raw.createdAt ? (Date.parse(raw.createdAt) || 0) : 0,
    batchId: raw.batchId || '',
    groupId: raw.groupId || '',
    openInAppHref: raw.openInAppHref || `../${raw.appId}/`,
    status: raw.status || 'saved',

    // Provenance
    model: String(raw.model || raw.modelId || 'unknown'),
    modelId: String(raw.modelId || raw.model || 'unknown'),
    providerId: String(raw.providerId || ''),
    providerType: prov.providerType,
    machine: prov.machine,
    gpu: prov.gpu,
    quantization: prov.quantization,
    contextLength: prov.contextLength,
    runtime: prov.runtime,
    agentId: raw.agentId || null,
    effort: raw.effort || null,
    paramsLabel: raw.paramsLabel || null,

    // Speed & Thinking
    tokensPerSecond: finiteOrNull(stats?.tokensPerSecond ?? raw.tokensPerSecond),
    ttftMs: finiteOrNull(stats?.ttftMs ?? raw.ttftMs),
    thinkingMs: finiteOrNull(stats?.thinkingMs ?? raw.thinkingMs),
    durationMs: finiteOrNull(stats?.durationMs ?? raw.durationMs),
    promptTokens,
    completionTokens,
    reasoningTokens,
    reasoningTokensEstimated,
    thought,
    finishReason: stats?.finishReason || raw.finishReason || null,
    costUsd: finiteOrNull(stats?.cost ?? raw.costUsd),
    turns: finiteOrNull(raw.turns),
    hasThinking: !!raw.hasThinking,
    statsSource: stats ? 'artefact' : null,

    // Size & Complexity
    outputBytes: finiteOrNull(raw.outputBytes),
    fileCount: finiteOrNull(raw.fileCount) ?? 1,
    complexity: {
      svgElements: finiteOrNull(raw.complexity?.svgElements),
      meshTriangles: finiteOrNull(raw.complexity?.meshTriangles),
      meshLodCount: finiteOrNull(raw.complexity?.meshLodCount),
      linesOfCode: finiteOrNull(raw.complexity?.linesOfCode),
    },

    // Quality
    rating,
    autoScore: finiteOrNull(raw.autoScore),
    verifiedStatus: raw.verifiedStatus || null,
    validationOk: raw.validationOk ?? null,
    consoleErrors: finiteOrNull(raw.consoleErrors),
    stoppedEarly: raw.stoppedEarly || null,
    healed: !!raw.healed,
    repairRounds: finiteOrNull(raw.repairRounds) ?? 0,
    motionMoves: raw.motionMoves ?? null,
    constraintsMet: finiteOrNull(raw.constraintsMet),
    constraintsTotal: finiteOrNull(raw.constraintsTotal),

    // Extra metadata for adapters/viewers
    hasPreview: raw.hasPreview !== false,
    hasThumbnail: !!raw.hasThumbnail,
    notes: String(raw.notes || ''),
    _ref: raw._ref || null,
  };

  const q = computeQuality(base);
  base.qualityScore = q.score;
  base.qualityBreakdown = q.breakdown;
  base.outcome = classifyOutcome(base);
  return base;
}

/**
 * Enrich artefacts that lack embedded stats using Generation Observatory records.
 * Matches by appId + modelId + timestamp proximity (<= 90s) without mutating inputs.
 */
export function enrichWithTelemetry(records = [], telemetryRecords = []) {
  if (!records.length || !telemetryRecords.length) return records;

  const byApp = new Map();
  for (const t of telemetryRecords) {
    if (!t?.app || !t?.at) continue;
    const ts = Date.parse(t.at);
    if (!Number.isFinite(ts)) continue;
    if (!byApp.has(t.app)) byApp.set(t.app, []);
    byApp.get(t.app).push({ ...t, _ts: ts });
  }

  const WINDOW_MS = 90_000;
  return records.map((rec) => {
    if (rec.tokensPerSecond != null && rec.ttftMs != null && rec.completionTokens != null) return rec;
    const pool = byApp.get(rec.appId);
    if (!pool?.length || !rec.timestamp) return rec;

    const wantModel = rec.modelId.toLowerCase();
    let best = null;
    let bestDelta = Infinity;
    for (const cand of pool) {
      const candModel = String(cand.modelId || '').toLowerCase();
      if (wantModel && candModel && candModel !== wantModel && !candModel.endsWith('/' + wantModel) && !wantModel.endsWith('/' + candModel)) {
        continue;
      }
      const delta = Math.abs(rec.timestamp - cand._ts);
      if (delta <= WINDOW_MS && delta < bestDelta) {
        bestDelta = delta;
        best = cand;
      }
    }
    if (!best) return rec;

    const next = { ...rec };
    let enriched = false;
    const fill = (key, val) => {
      if (next[key] == null && val != null && Number.isFinite(Number(val))) {
        next[key] = Number(val);
        enriched = true;
      }
    };
    fill('tokensPerSecond', best.durations?.tokensPerSecond);
    fill('ttftMs', best.durations?.waitFirstWordMs);
    fill('thinkingMs', best.durations?.thinkMs);
    fill('durationMs', best.durations?.totalMs);
    fill('promptTokens', best.usage?.promptTokens);
    fill('completionTokens', best.usage?.completionTokens);
    if (next.reasoningTokens == null && best.thinkingTokens > 0) {
      next.reasoningTokens = Math.round(best.thinkingTokens);
      next.thought = true;
      enriched = true;
    }
    if (!next.finishReason && best.finishReason) { next.finishReason = best.finishReason; enriched = true; }
    if (next.costUsd == null && best.cost?.usd != null) { next.costUsd = best.cost.usd; enriched = true; }
    if (enriched && !next.statsSource) next.statsSource = 'telemetry-join';
    next.outcome = classifyOutcome(next);
    return next;
  });
}
