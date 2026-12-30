// Shared DOM-free telemetry, formatting, and machine provenance helpers.
// Used across Prompt Gallery, SVG Benchmark, Model Insights, and future labs.

export const MACHINE_LABELS_KEY = 'devtools-hub-machine-labels';

export function completionTokenCount(stats) {
  const value = stats?.completionTokens ?? stats?.responseTokens ?? stats?.outputTokens;
  return Number.isFinite(Number(value)) ? Math.max(0, Math.round(Number(value))) : null;
}

export function estimatedTokenCount(text) {
  return Math.max(0, Math.round(String(text || '').length / 4));
}

/**
 * Reasoning token count from provider stats (exact) or streamed text (estimated).
 * Returns `{ count, estimated }` or `null` when no reasoning was observed.
 */
export function reasoningTokenCount(stats, reasoningText = '') {
  const exact = stats?.reasoningTokens;
  if (exact != null && exact !== '' && Number.isFinite(Number(exact)) && Number(exact) > 0) {
    return { count: Math.round(Number(exact)), estimated: false };
  }
  const estStat = stats?.estimatedReasoningTokens;
  if (estStat != null && estStat !== '' && Number.isFinite(Number(estStat)) && Number(estStat) > 0) {
    return { count: Math.round(Number(estStat)), estimated: true };
  }
  if (reasoningText && String(reasoningText).length > 0) {
    return { count: Math.max(1, estimatedTokenCount(reasoningText)), estimated: true };
  }
  return null;
}

/** Prefer provider telemetry; otherwise estimate speed from the live stream. */
export function tokensPerSecond(stats, tokenCount, timing, now = Date.now()) {
  const reportedValue = stats?.tokensPerSecond;
  const reported = Number(reportedValue);
  if (reportedValue != null && reportedValue !== '' && Number.isFinite(reported) && reported >= 0) {
    return reported;
  }

  const startedAt = Number(timing?.startedAt);
  const endedAt = Number(timing?.endedAt);
  const tokens = Number(tokenCount);
  if (!Number.isFinite(startedAt) || startedAt <= 0 || !Number.isFinite(tokens) || tokens <= 0) return null;
  const effectiveEnd = Number.isFinite(endedAt) && endedAt >= startedAt ? endedAt : Number(now);
  const elapsedMs = effectiveEnd - startedAt;
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return null;
  return Number((tokens / (elapsedMs / 1000)).toFixed(1));
}

export function formatTokensPerSecond(value) {
  if (!Number.isFinite(value)) return '— tokens/s';
  return `${value.toLocaleString(undefined, { maximumFractionDigits: 1 })} tokens/s`;
}

export function formatElapsed(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return sec ? `${min}m ${sec}s` : `${min}m`;
}

export function formatBytes(bytes) {
  if (bytes == null || bytes === '') return '—';
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Format saved/completed generation stats into a readable summary string.
 */
export function formatStatsLine(stats, { compact = false } = {}) {
  if (!stats) return null;
  const bits = [];
  if (stats.tokensPerSecond != null && Number.isFinite(Number(stats.tokensPerSecond))) {
    bits.push(`${Number(stats.tokensPerSecond).toLocaleString(undefined, { maximumFractionDigits: 1 })} tok/s`);
  }
  if (!compact && stats.ttftMs != null && Number.isFinite(Number(stats.ttftMs))) {
    bits.push(`${(Number(stats.ttftMs) / 1000).toFixed(1)}s TTFT`);
  }
  const completion = completionTokenCount(stats);
  const promptTok = stats.promptTokens != null && Number.isFinite(Number(stats.promptTokens))
    ? Math.round(Number(stats.promptTokens)) : null;
  if (completion != null) {
    if (!compact && promptTok != null) {
      bits.push(`${promptTok.toLocaleString()} in · ${completion.toLocaleString()} out tok`);
    } else {
      bits.push(`${completion.toLocaleString()} tok`);
    }
  }
  const reason = reasoningTokenCount(stats);
  if (stats.thought || reason) {
    const tokPart = reason ? `${reason.estimated ? '~' : ''}${reason.count.toLocaleString()}` : '';
    const timePart = !compact && stats.thinkingMs != null && Number.isFinite(Number(stats.thinkingMs)) && stats.thinkingMs >= 1000
      ? formatElapsed(stats.thinkingMs) : '';
    const detail = [tokPart, timePart].filter(Boolean).join(', ');
    bits.push(detail ? `thought (${detail})` : 'thought');
  }
  if (stats.finishReason && stats.finishReason !== 'stop') {
    bits.push(stats.finishReason);
  }
  return bits.length ? bits.join(' · ') : null;
}

/** Read user-configured machine/GPU labels from localStorage (DOM-safe). */
export function readMachineLabels(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(MACHINE_LABELS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function hostFromUrl(url) {
  if (!url) return '';
  try { return new URL(url).hostname || ''; } catch { return ''; }
}

function inferProviderType(providerId = '', providerType = '', modelLabel = '') {
  const type = String(providerType || '').toLowerCase();
  if (['lmstudio', 'openai-compatible', 'lemonade', 'unsloth-studio', 'local'].includes(type)) return 'local';
  if (type === 'cli-agent') return 'cli-agent';
  if (type === 'browser-local') return 'browser-local';
  if (type === 'openrouter' || type === 'api') return 'api';

  const id = String(providerId || '').toLowerCase();
  if (id.startsWith('cli-agent:')) return 'cli-agent';
  if (id.startsWith('browser-local')) return 'browser-local';
  if (id === 'openrouter') return 'api';
  if (/(lmstudio|lemonade|unsloth|openai-compat|local|ollama|llama)/i.test(id)) return 'local';

  const lbl = String(modelLabel || '');
  if (/\bCLI\b/i.test(lbl)) return 'cli-agent';
  if (/^openrouter\s*\//i.test(lbl)) return 'api';
  if (/^(lm studio|lemonade|unsloth|local|3090|4090|5090|mac|studio)/i.test(lbl)) return 'local';
  return 'unknown';
}

/**
 * Resolve machine, GPU, providerType, quantization, and contextLength from:
 *   1. explicit `hardware` block on the artefact/run
 *   2. `devtools-hub-machine-labels` keyed by `providerId`
 *   3. registered provider config (`providers` array or map)
 *   4. display-label prefix fallback (e.g. "3090 / Qwen3" -> machine "3090")
 */
export function resolveMachineProvenance({
  hardware = null,
  providerId = '',
  providerType = '',
  providerName = '',
  model = '',
  providers = [],
  machineLabels = {},
} = {}) {
  const providerList = Array.isArray(providers) ? providers : Object.values(providers || {});
  const provider = providerId ? providerList.find(p => p?.id === providerId) || null : null;
  const labelEntry = providerId && machineLabels ? (machineLabels[providerId] || null) : null;

  const resolvedType = inferProviderType(
    providerId,
    providerType || provider?.type || (hardware?.runtime ? 'local' : ''),
    model,
  );

  let machine = hardware?.machine || labelEntry?.machine || '';
  if (!machine && resolvedType === 'local') {
    machine = providerName || provider?.name || hostFromUrl(provider?.baseUrl) || '';
  }
  if (!machine && resolvedType === 'local' && typeof model === 'string' && model.includes(' / ')) {
    machine = model.split(' / ')[0].trim();
  }
  if (!machine) {
    if (resolvedType === 'cli-agent') machine = 'CLI Agent';
    else if (resolvedType === 'api') machine = 'Cloud API';
    else if (resolvedType === 'browser-local') machine = 'In-Tab';
    else if (providerName || provider?.name) machine = providerName || provider.name;
    else machine = 'Unknown';
  }

  return {
    providerType: resolvedType,
    machine,
    gpu: hardware?.gpu || labelEntry?.gpu || null,
    quantization: hardware?.quantization || null,
    contextLength: hardware?.contextLength ?? null,
    runtime: hardware?.runtime || provider?.type || null,
  };
}
