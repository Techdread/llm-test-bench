// Unsloth Studio provider adapter.
// Unsloth Studio exposes an OpenAI-compatible API, but unlike most LAN-only
// LM Studio setups it normally requires a bearer token.

import { applyParams, withUsageReporting, createRunStats } from './gen-params.js';
import { localNetworkFetch } from './local-network.js';
import { NO_TIME_LIMIT, limitMs, timeoutSignal } from './call-limits.js';

export const PROVIDER_TYPE = 'unsloth-studio';

const DEFAULT_TIMEOUT = 30000;
// No time limit on a generation unless the provider's settings set one (see call-limits.js).
const DEFAULT_GENERATION_TIMEOUT = NO_TIME_LIMIT;
const DEFAULT_STREAM_INACTIVITY_TIMEOUT = NO_TIME_LIMIT;
const KEY_PREFIX = 'devtools-hub-unsloth-studio-key:';

function storage() {
  try {
    const store = globalThis.localStorage || null;
    return store && typeof store.getItem === 'function' ? store : null;
  } catch {
    return null;
  }
}

function providerId(providerOrId) {
  return typeof providerOrId === 'string' ? providerOrId : providerOrId?.id;
}

export function getApiKey(providerOrId) {
  const id = providerId(providerOrId);
  if (!id) return '';
  return storage()?.getItem(`${KEY_PREFIX}${id}`) || '';
}

export function saveApiKey(providerOrId, key) {
  const id = providerId(providerOrId);
  if (!id) return;
  const store = storage();
  if (!store) return;
  const storageKey = `${KEY_PREFIX}${id}`;
  if (key?.trim()) store.setItem(storageKey, key.trim());
  else store.removeItem(storageKey);
}

export function hasApiKey(providerOrId) {
  return !!getApiKey(providerOrId);
}

function normalizeBaseUrl(url) {
  return String(url || '').replace(/\/+$/, '');
}

function authHeaders(provider, extra = {}) {
  const key = getApiKey(provider);
  return {
    ...extra,
    ...(key ? { Authorization: `Bearer ${key}` } : {}),
  };
}

function parseErrorBody(body, fallback) {
  return body?.error?.message || body?.message || fallback;
}

async function errorMessage(res) {
  try {
    return parseErrorBody(await res.json(), `HTTP ${res.status}`);
  } catch {
    return `HTTP ${res.status}: ${res.statusText}`;
  }
}

function formatModelName(id) {
  return String(id || 'Unsloth Studio')
    .replace(/^[^/]*\//, '')
    .replace(/\.(gguf|bin|safetensors)$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
}

function modelListFromResponse(data, provider) {
  const rawModels = Array.isArray(data?.data) ? data.data : [];
  if (rawModels.length > 0) return rawModels;
  const fallback = provider.defaultModel || provider.modelId || 'unsloth-studio';
  return [{ id: fallback, object: 'model' }];
}

function normaliseToolCalls(toolCallParts) {
  return toolCallParts.filter(Boolean).map((tc, index) => ({
    id: tc.id || `call_${index}`,
    type: tc.type || 'function',
    function: {
      name: tc.function?.name || '',
      arguments: tc.function?.arguments || '',
    },
  }));
}

function applyToolCallDelta(toolCallParts, delta) {
  if (!delta) return;
  const index = Number.isInteger(delta.index) ? delta.index : toolCallParts.length;
  const current = toolCallParts[index] || {
    id: '',
    type: 'function',
    function: { name: '', arguments: '' },
  };
  if (delta.id) current.id = delta.id;
  if (delta.type) current.type = delta.type;
  if (delta.function?.name) current.function.name += delta.function.name;
  if (delta.function?.arguments) current.function.arguments += delta.function.arguments;
  toolCallParts[index] = current;
}

function chatBody({ modelId, messages, tools, stream }) {
  const body = { messages, stream };
  if (modelId) body.model = modelId;
  if (tools?.length) body.tools = tools;
  return body;
}

export function validateProvider(provider) {
  if (!provider || provider.type !== PROVIDER_TYPE) {
    return { valid: false, error: 'Not an Unsloth Studio provider' };
  }
  if (!provider.baseUrl) {
    return { valid: false, error: 'baseUrl is required for Unsloth Studio providers' };
  }
  try {
    new URL(provider.baseUrl);
  } catch {
    return { valid: false, error: 'baseUrl is not a valid URL' };
  }
  return { valid: true };
}

export async function testConnection(provider) {
  const baseUrl = normalizeBaseUrl(provider.baseUrl);
  const timeout = provider.timeoutMs || DEFAULT_TIMEOUT;
  try {
    const res = await localNetworkFetch(`${baseUrl}/v1/models`, {
      headers: authHeaders(provider),
      signal: AbortSignal.timeout(Math.min(timeout, 10000)),
    });
    if (!res.ok) return { ok: false, error: await errorMessage(res) };
    const data = await res.json();
    return { ok: true, modelCount: modelListFromResponse(data, provider).length };
  } catch (e) {
    if (e.name === 'TimeoutError' || e.name === 'AbortError') {
      return { ok: false, error: 'Connection timed out' };
    }
    return { ok: false, error: e.message };
  }
}

export async function fetchModels(provider) {
  const baseUrl = normalizeBaseUrl(provider.baseUrl);
  const timeout = provider.timeoutMs || DEFAULT_TIMEOUT;
  const res = await localNetworkFetch(`${baseUrl}/v1/models`, {
    headers: authHeaders(provider),
    signal: AbortSignal.timeout(timeout),
  });

  if (!res.ok) {
    throw new Error(`Unsloth Studio ${provider.name}: ${await errorMessage(res)}`);
  }

  const data = await res.json();
  return modelListFromResponse(data, provider).map(m => ({
    providerId: provider.id,
    providerType: PROVIDER_TYPE,
    providerName: provider.name,
    modelId: m.id,
    name: m.name || formatModelName(m.id),
    displayLabel: `${provider.name} / ${m.name || formatModelName(m.id)}`,
    supportsStreaming: true,
    contextLength: m.context_length || null,
    pricing: null,
    tags: provider.tags || [],
    raw: m,
  }));
}

export async function streamChat({ provider, modelId, systemPrompt, userPrompt, onChunk, onReasoning, appTitle, params, onStats, signal, telemetry }) {
  const messages = [];
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
  messages.push({ role: 'user', content: userPrompt });
  if (onChunk) {
    return streamChatCompletion({ provider, modelId, messages, onChunk, onReasoning, params, onStats, signal, telemetry });
  }
  const stats = createRunStats(undefined, telemetry);
  const response = await chatCompletion({ provider, modelId, messages, params, signal, telemetry });
  const message = response?.choices?.[0]?.message;
  const reasoning = message?.reasoning_content || message?.reasoning || '';
  if (reasoning) {
    stats.markReasoning(reasoning);
    onReasoning?.(reasoning);
  }
  stats.setFinishReason(response?.choices?.[0]?.finish_reason);
  stats.setUsage(response?.usage);
  onStats?.(stats.finish());
  return message?.content || '';
}

export async function completeChat({ provider, modelId, systemPrompt, userPrompt, appTitle, telemetry }) {
  return streamChat({ provider, modelId, systemPrompt, userPrompt, onChunk: null, appTitle, telemetry });
}

export async function chatCompletion({ provider, modelId, messages, tools, params, signal, telemetry }) {
  const baseUrl = normalizeBaseUrl(provider.baseUrl);
  const timeout = limitMs(provider.generationTimeoutMs, DEFAULT_GENERATION_TIMEOUT);
  const body = applyParams(chatBody({ modelId, messages, tools, stream: false }), params, PROVIDER_TYPE);
  telemetry?.mark('dispatched');
  const res = await localNetworkFetch(`${baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: authHeaders(provider, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
    signal: signal || timeoutSignal(timeout),
  });

  if (!res.ok) {
    throw new Error(`Unsloth Studio ${provider.name}: ${await errorMessage(res)}`);
  }
  telemetry?.mark('sessionReady');
  const data = await res.json();
  if (telemetry) {
    const stats = createRunStats(undefined, telemetry);
    const reasoning = data?.choices?.[0]?.message?.reasoning_content || data?.choices?.[0]?.message?.reasoning || '';
    if (reasoning) stats.markReasoning(reasoning);
    stats.setFinishReason(data?.choices?.[0]?.finish_reason);
    stats.setUsage(data?.usage);
  }
  return data;
}

export async function streamChatCompletion({ provider, modelId, messages, tools, onChunk, onReasoning, returnResponse = false, signal, params, onStats, telemetry }) {
  const baseUrl = normalizeBaseUrl(provider.baseUrl);
  const stats = createRunStats(undefined, telemetry);
  const streamTimeout = limitMs(provider.streamTimeoutMs, DEFAULT_STREAM_INACTIVITY_TIMEOUT);
  const controller = new AbortController();
  let inactivityTimer = null;
  let externalAbortHandler = null;

  function resetInactivityTimer() {
    if (inactivityTimer) clearTimeout(inactivityTimer);
    if (!streamTimeout) return;
    inactivityTimer = setTimeout(() => {
      controller.abort(new DOMException('Unsloth Studio stream inactivity timeout', 'TimeoutError'));
    }, streamTimeout);
  }

  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    externalAbortHandler = () => controller.abort(signal.reason);
    signal.addEventListener('abort', externalAbortHandler, { once: true });
  }

  let body = applyParams(chatBody({ modelId, messages, tools, stream: true }), params, PROVIDER_TYPE);
  body = withUsageReporting(body, PROVIDER_TYPE);

  resetInactivityTimer();
  let res;
  try {
    telemetry?.mark('dispatched');
    res = await localNetworkFetch(`${baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: authHeaders(provider, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (e) {
    clearTimeout(inactivityTimer);
    if (signal && externalAbortHandler) signal.removeEventListener('abort', externalAbortHandler);
    if (e.name === 'AbortError' || e.name === 'TimeoutError') {
      if (signal?.aborted) throw new DOMException('Request aborted by caller', 'AbortError');
      throw new Error(`Unsloth Studio ${provider.name}: Stream timed out`);
    }
    throw e;
  }

  if (!res.ok) {
    clearTimeout(inactivityTimer);
    if (signal && externalAbortHandler) signal.removeEventListener('abort', externalAbortHandler);
    throw new Error(`Unsloth Studio ${provider.name}: ${await errorMessage(res)}`);
  }
  telemetry?.mark('sessionReady');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let full = '';
  let reasoningFull = '';
  let buffer = '';
  let finishReason = null;
  let usage = null;
  const toolCallParts = [];

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      resetInactivityTimer();

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data:')) continue;
        const data = trimmed.replace(/^data:\s*/, '');
        if (data === '[DONE]') break;
        let parsed, choice, delta;
        try {
          parsed = JSON.parse(data);
          choice = parsed.choices?.[0] || {};
          delta = choice.delta || {};
        } catch {
          continue; // Ignore malformed SSE lines.
        }
        if (choice.finish_reason) { finishReason = choice.finish_reason; stats.setFinishReason(finishReason); }
        if (parsed.usage) { usage = parsed.usage; stats.setUsage(parsed.usage); }
        const reasoningDelta = delta.reasoning_content || delta.reasoning || '';
        if (reasoningDelta) {
          stats.markReasoning(reasoningDelta);
          reasoningFull += reasoningDelta;
          onReasoning?.(reasoningFull);
        }
        if (delta.content) {
          stats.markFirstToken();
          full += delta.content;
        }
        if (delta.tool_calls) {
          telemetry?.mark('firstTool');
          delta.tool_calls.forEach(tc => applyToolCallDelta(toolCallParts, tc));
        }
        if (delta.content || delta.tool_calls) {
          onChunk?.(full, {
            content: full,
            toolCalls: normaliseToolCalls(toolCallParts),
            finishReason,
          });
        }
      }
    }
  } catch (e) {
    if (e.name === 'AbortError' || e.name === 'TimeoutError') {
      if (signal?.aborted) throw new DOMException('Request aborted by caller', 'AbortError');
      if (!full) throw new Error(`Unsloth Studio ${provider.name}: Stream timed out`);
      if (!returnResponse) return full;
    } else {
      throw e;
    }
  } finally {
    clearTimeout(inactivityTimer);
    if (signal && externalAbortHandler) signal.removeEventListener('abort', externalAbortHandler);
  }

  onStats?.(stats.finish());
  if (!returnResponse) return full;
  const message = { role: 'assistant', content: full || null };
  const calls = normaliseToolCalls(toolCallParts);
  if (calls.length > 0) message.tool_calls = calls;
  return {
    choices: [{ message, finish_reason: finishReason || 'stop' }],
    ...(usage ? { usage } : {}),
  };
}

export function createProvider({ id, name, baseUrl = 'http://127.0.0.1:8888', tags = [], timeoutMs = DEFAULT_TIMEOUT }) {
  return {
    id: id || `unsloth-studio-${Date.now()}`,
    type: PROVIDER_TYPE,
    name: name || 'Unsloth Studio',
    baseUrl,
    enabled: true,
    tags,
    timeoutMs,
  };
}
