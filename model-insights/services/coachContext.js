// Aggregated context passed to the shared AI Coach (Ask / Quiz / Explain).

import { modelLeaderboard, summaryKpis, machineComparisonSeries, reliabilityByModelSeries } from './analytics.js';

export const COACH_SYSTEM_PROMPT = `You are an AI model evaluation coach inside DevTools Hub's Model Insights dashboard.
Help the user understand how their local, API, and CLI-agent models are evolving across Prompt Gallery, Game Forge v2, SVG Benchmark, Animation Forge 3D, Simulation Forge 3D, and LLM Mesh Studio.
Base every statement strictly on the provided metrics (never invent numbers, never treat null/missing values as zero).
Be concise, analytical, and highlight concrete trade-offs between speed (tok/s), thinking tokens, output size, truncation rate, and quality.
Runs "stopped early" were cut short by a usage limit, a service error or a cancel. They are not model failures: they are never part of averages or clean rates, and hiddenStopped says how many are currently hidden.`;

export function buildCoachContext({ records, filters, view, selected, hiddenStopped = 0 }) {
  const kpis = summaryKpis(records);
  const leaderboard = modelLeaderboard(records, { mergeMachines: false }).slice(0, 20).map(r => ({
    model: r.model,
    machine: r.machine,
    quantization: r.quantization,
    apps: r.apps,
    count: r.count,
    stoppedCount: r.stoppedCount,
    medianTps: r.medianTps != null ? Number(r.medianTps.toFixed(1)) : null,
    medianTtftMs: r.medianTtftMs != null ? Math.round(r.medianTtftMs) : null,
    medianThinkingTokens: r.medianThinkingTokens != null ? Math.round(r.medianThinkingTokens) : null,
    medianSizeKb: r.medianSizeBytes != null ? Number((r.medianSizeBytes / 1024).toFixed(1)) : null,
    cleanRate: r.cleanRate != null ? Math.round(r.cleanRate * 100) : null,
    truncatedRate: r.truncatedRate != null ? Math.round(r.truncatedRate * 100) : null,
    avgRating: r.avgRating != null ? Number(r.avgRating.toFixed(2)) : null,
    avgQuality: r.avgQuality != null ? Math.round(r.avgQuality) : null,
  }));

  return {
    view,
    filters,
    kpis,
    hiddenStopped,
    models: leaderboard,
    machines: machineComparisonSeries(records).rows.slice(0, 10),
    reliability: reliabilityByModelSeries(records, { topN: 10 }).rows,
    selectedArtefact: selected ? {
      uid: selected.uid,
      app: selected.appLabel,
      title: selected.title,
      model: selected.model,
      machine: selected.machine,
      quantization: selected.quantization,
      paramsLabel: selected.paramsLabel,
      tokensPerSecond: selected.tokensPerSecond,
      ttftMs: selected.ttftMs,
      thinkingMs: selected.thinkingMs,
      promptTokens: selected.promptTokens,
      completionTokens: selected.completionTokens,
      reasoningTokens: selected.reasoningTokens,
      finishReason: selected.finishReason,
      outputBytes: selected.outputBytes,
      rating: selected.rating,
      qualityScore: selected.qualityScore,
      outcome: selected.outcome,
      stoppedEarly: selected.stoppedEarly || null,
    } : null,
  };
}
