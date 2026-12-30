// Generic OpenAI-compatible provider adapter.
//
// Talks plain `/v1/models` + `/v1/chat/completions` to any server that speaks
// the OpenAI wire format — llama.cpp's llama-server, vLLM, TGI's OpenAI shim,
// Ollama's /v1, LiteLLM, ninfer, or a hand-rolled gateway.
//
// CORS: most of these servers answer curl happily but send no
// `Access-Control-Allow-Origin` and 404 the OPTIONS preflight, which makes them
// unreachable from a browser tab. So by default this adapter routes through the
// hub's own same-origin proxy at `/__llm/<base64url-target>/...` (see serve.py),
// where CORS does not apply at all. Set `useProxy: false` on the provider to
// call the endpoint directly instead — correct when the server does send CORS
// headers, and required when the page is not served by serve.py.

import { readErrorBody, withHttpDetails } from './provider-errors.js';
import { applyParams, withUsageReporting, createRunStats } from './gen-params.js';
import { localNetworkFetch } from './local-network.js';
import { NO_TIME_LIMIT } from './call-limits.js';
import { isPublicDistribution } from './distribution.js';

export const PROVIDER_TYPE = 'openai-compatible';

/** Same-origin proxy mount in serve.py. Keep in sync with LLM_PROXY_PREFIX. */
export const HUB_PROXY_PREFIX = '/__llm';

const DEFAULT_TIMEOUT = 30000;
// No time limit on a generation unless the provider's settings or the caller set one (see call-limits.js).
const DEFAULT_STREAM_INACTIVITY_TIMEOUT = NO_TIME_LIMIT;
const DEFAULT_GENERATION_TIMEOUT = NO_TIME_LIMIT;

function normalizeBaseUrl(url) {
  return String(url || '').replace(/\/+$/, '');
}

/** base64url of the target origin, so a full URL survives one path segment. */
export function encodeProxyTarget(baseUrl) {
  const bytes = new TextEncoder().encode(normalizeBaseUrl(baseUrl));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * True when this provider's traffic goes through the hub proxy (the default).
 * The public static build has no serve.py behind it, so `/__llm` would only
 * 404 there — always call the endpoint directly, whatever the saved flag says.
 */
export function usesProxy(provider, documentRef = globalThis.document) {
  if (isPublicDistribution(documentRef)) return false;
  return provider?.useProxy !== false;
}

/**
 * Absolute (direct) or same-origin (proxied) URL for an endpoint path.
 * @param {Object} provider
 * @param {string} path - Leading-slash path, e.g. `/v1/models`.
 */
export function endpointUrl(provider, path) {
  const baseUrl = normalizeBaseUrl(provider.baseUrl);
  if (!usesProxy(provider)) return `${baseUrl}${path}`;
  return `${HUB_PROXY_PREFIX}/${encodeProxyTarget(baseUrl)}${path}`;
}

// Proxied calls are same-origin, so Chrome's Local Network Access machinery
// (and its targetAddressSpace hint) does not apply to them — only direct calls
// need localNetworkFetch's handling.
function endpointFetch(provider, path, init) {
  const url = endpointUrl(provider, path);
  if (usesProxy(provider)) return fetch(url, init);
  return localNetworkFetch(url, init);
}

function requestHeaders(provider) {
  const headers = { 'Content-Type': 'application/json' };
  if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`;
  return headers;
}

// A proxied 404 with no body is what a plain static server returns for
// `/__llm/*`, so say so rather than blaming the model server.
function proxyUnavailableHint(provider, res) {
  if (!usesProxy(provider) || res.status !== 404) return '';
  return ' — the hub proxy at /__llm is not answering. Serve this page with serve.py,'
    + ' or turn off "Route through this hub" and enable CORS on the endpoint.';
}

function formatModelName(id) {
  const raw = String(id || '');
  let name = raw.startsWith('/') ? raw.slice(raw.lastIndexOf('/') + 1) : raw.replace(/^[^/]*\//, '');
  name = name.replace(/\.(gguf|bin|safetensors)$/i, '');
  return name.replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function parseSseLine(line) {
  const trimmed = line.trim();
  if (!trimmed || !trimmed.startsWith('data:')) return null;
  const data = trimmed.slice(5).trim();
  if (data === '[DONE]') return { done: true };
  try {
    return { parsed: JSON.parse(data) };
  } catch {
    return null;
  }
}

function addToolCallDelta(toolCallParts, delta) {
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

function normalizedToolCalls(toolCallParts) {
  return toolCallParts.filter(Boolean).map((call, index) => ({
    id: call.id || `call_${index}`,
    type: call.type || 'function',
    function: {
      name: call.function?.name || '',
      arguments: call.function?.arguments || '',
    },
  }));
}

function messagesForPrompt(systemPrompt, userPrompt) {
  const messages = [];
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
  messages.push({ role: 'user', content: userPrompt });
  return messages;
}

function providerError(provider, message) {
  return new Error(`${provider.name}: ${message}`);
}

// The provider's own error message (or the HTTP status), plus the status, limit headers and
// error metadata a rate-limited caller needs to know when to carry on.
async function httpFailure(provider, res) {
  const { message, metadata, body } = await readErrorBody(res);
  const text = body ? (message || `HTTP ${res.status}`) : `HTTP ${res.status}: ${res.statusText}`;
  return withHttpDetails(providerError(provider, `${text}${proxyUnavailableHint(provider, res)}`), res, { metadata });
}

/** Validate an OpenAI-compatible provider config. */
export function validateProvider(provider) {
  if (!provider || provider.type !== PROVIDER_TYPE) {
    return { valid: false, error: 'Not an OpenAI-compatible provider' };
  }
  if (!provider.baseUrl) {
    return { valid: false, error: 'baseUrl is required (the origin serving /v1)' };
  }
  try {
    const url = new URL(provider.baseUrl);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('unsupported protocol');
  } catch {
    return { valid: false, error: 'baseUrl is not a valid HTTP URL' };
  }
  return { valid: true };
}

/** Test the endpoint by fetching its model list. */
export async function testConnection(provider) {
  const timeout = provider.timeoutMs || DEFAULT_TIMEOUT;
  try {
    const res = await endpointFetch(provider, '/v1/models', {
      headers: requestHeaders(provider),
      signal: AbortSignal.timeout(Math.min(timeout, 10000)),
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}: ${res.statusText}${proxyUnavailableHint(provider, res)}` };
    }
    const data = await res.json();
    const count = Array.isArray(data.data) ? data.data.length : 0;
    // A server with no catalogue is still usable when a model id is pinned.
    if (!count && manualModels(provider).length) {
      return { ok: true, modelCount: manualModels(provider).length };
    }
    return { ok: true, modelCount: count };
  } catch (e) {
    if (e.name === 'TimeoutError' || e.name === 'AbortError') {
      return { ok: false, error: 'Connection timed out' };
    }
    return { ok: false, error: e.message };
  }
}

// Servers that expose no catalogue (or one that omits the served model) still
// work when the user pins model ids by hand. `modelIds` is a comma-separated
// string or an array; `defaultModel` is the single-model shorthand.
function manualModels(provider) {
  const raw = provider.modelIds || provider.defaultModel || '';
  const ids = Array.isArray(raw) ? raw : String(raw).split(',');
  return ids.map(id => String(id).trim()).filter(Boolean);
}

function toModelEntry(provider, model) {
  const id = typeof model === 'string' ? model : model.id;
  const name = (typeof model === 'string' ? '' : model.name) || formatModelName(id);
  return {
    providerId: provider.id,
    providerType: PROVIDER_TYPE,
    providerName: provider.name,
    modelId: id,
    name,
    displayLabel: `${provider.name} / ${name}`,
    supportsStreaming: true,
    contextLength: typeof model === 'string'
      ? null
      : (model.context_length || model.context_window || model.meta?.n_ctx || null),
    pricing: null,
    tags: provider.tags || [],
    raw: typeof model === 'string' ? { id } : model,
  };
}

/** Fetch and normalize the endpoint's model catalogue. */
export async function fetchModels(provider) {
  const timeout = provider.timeoutMs || DEFAULT_TIMEOUT;
  const manual = manualModels(provider);
  let listed = [];
  try {
    const res = await endpointFetch(provider, '/v1/models', {
      headers: requestHeaders(provider),
      signal: AbortSignal.timeout(timeout),
    });
    if (!res.ok) throw providerError(provider, `HTTP ${res.status}${proxyUnavailableHint(provider, res)}`);
    const data = await res.json();
    listed = Array.isArray(data.data) ? data.data : [];
  } catch (e) {
    // Pinned ids are the whole point for a server with no /v1/models.
    if (!manual.length) throw e;
  }

  const entries = listed.map(model => toModelEntry(provider, model));
  const seen = new Set(entries.map(entry => entry.modelId));
  for (const id of manual) {
    if (!seen.has(id)) entries.push(toModelEntry(provider, id));
  }
  return entries;
}

/**
 * Resolve one watchdog duration. An explicit per-call value wins over the
 * provider setting, and **0 means no watchdog at all** — the caller's
 * AbortSignal (a stop button) is then the only bound. Local servers can spend
 * many minutes on prompt processing before the first token, so a fixed
 * wall-clock number is a guess, not a safety property.
 */
function pickTimeout(explicit, configured, fallback) {
  const value = [explicit, configured, fallback].find(v => Number.isFinite(Number(v)));
  return Math.max(0, Number(value) || 0);
}

/**
 * POST the chat request and hand back a live handle rather than a bare
 * Response. The caller keeps the handle for the whole body read so that
 *   - the external signal stays wired to the fetch (aborting mid-stream really
 *     tears the connection down), and
 *   - `arm()` re-arms the inactivity watchdog on every chunk instead of the
 *     timer only ever covering time-to-first-byte.
 * `release()` must be called once the body is finished with.
 */
async function postChat(provider, body, { stream = false, signal, timeouts = {}, telemetry = null } = {}) {
  const limitMs = stream
    ? pickTimeout(timeouts.streamMs, provider.streamTimeoutMs, DEFAULT_STREAM_INACTIVITY_TIMEOUT)
    : pickTimeout(timeouts.generationMs, provider.generationTimeoutMs, DEFAULT_GENERATION_TIMEOUT);
  const controller = new AbortController();
  let externalAbortHandler;
  let timer = null;
  let released = false;

  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    externalAbortHandler = () => controller.abort(signal.reason);
    signal.addEventListener('abort', externalAbortHandler, { once: true });
  }

  const arm = () => {
    if (!limitMs || released) return;
    clearTimeout(timer);
    timer = setTimeout(
      () => controller.abort(new DOMException(stream ? 'Stream inactivity timeout' : 'Request timeout', 'TimeoutError')),
      limitMs,
    );
  };
  const release = () => {
    released = true;
    clearTimeout(timer);
    if (signal && externalAbortHandler) signal.removeEventListener('abort', externalAbortHandler);
  };

  arm();
  try {
    telemetry?.mark('dispatched');
    const res = await endpointFetch(provider, '/v1/chat/completions', {
      method: 'POST',
      headers: requestHeaders(provider),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (res.ok) telemetry?.mark('sessionReady');
    return { res, arm, release, signal, telemetry };
  } catch (e) {
    release();
    if (e.name === 'AbortError' || e.name === 'TimeoutError') {
      // A caller-initiated stop is not a provider fault: keep it an AbortError
      // so the run records "cancelled" instead of "the endpoint timed out".
      if (signal?.aborted) throw new DOMException('Request aborted by caller', 'AbortError');
      throw providerError(provider, stream ? 'Stream timed out' : 'Connection timed out');
    }
    throw e;
  }
}

/** Stream a standard system/user completion. */
export async function streamChat({ provider, modelId, systemPrompt, userPrompt, onChunk, onReasoning, params, onStats, signal, telemetry }) {
  const stats = createRunStats(undefined, telemetry);
  let body = applyParams({
    model: modelId,
    messages: messagesForPrompt(systemPrompt, userPrompt),
    stream: !!onChunk,
  }, params, PROVIDER_TYPE);
  if (onChunk) body = withUsageReporting(body, PROVIDER_TYPE);

  const call = await postChat(provider, body, { stream: !!onChunk, signal, telemetry });
  const { res } = call;
  if (!res.ok) {
    call.release();
    throw await httpFailure(provider, res);
  }

  if (!onChunk) {
    try {
      const data = await res.json();
      const message = data.choices?.[0]?.message;
      const reasoning = message?.reasoning_content || message?.reasoning || '';
      if (reasoning) {
        stats.markReasoning(reasoning);
        onReasoning?.(reasoning);
      }
      stats.setFinishReason(data.choices?.[0]?.finish_reason);
      stats.setUsage(data.usage);
      onStats?.(stats.finish());
      return message?.content || '';
    } finally {
      call.release();
    }
  }

  return readStreamingResponse(call, provider, onChunk, onStats, stats, { onReasoning });
}

async function readStreamingResponse(call, provider, onChunk, onStats, stats, { returnResponse = false, onReasoning = null } = {}) {
  const { res, arm = () => {}, release = () => {}, signal } = call;
  const reader = res.body?.getReader();
  if (!reader) { release(); throw providerError(provider, 'Response has no readable body'); }
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  let reasoningFull = '';
  let finishReason = null;
  let answeredBy = null;
  let usage = null;
  const toolCallParts = [];

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      arm(); // data arrived: restart the inactivity watchdog
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const event = parseSseLine(line);
        if (!event) continue;
        if (event.done) break;
        const choice = event.parsed?.choices?.[0] || {};
        const delta = choice.delta || {};
        if (choice.finish_reason) { finishReason = choice.finish_reason; stats.setFinishReason(finishReason); }
        const reasoningDelta = delta.reasoning_content || delta.reasoning || '';
        if (reasoningDelta) {
          stats.markReasoning(reasoningDelta);
          reasoningFull += reasoningDelta;
          onReasoning?.(reasoningFull);
        }
        if (delta.tool_calls) {
          call.telemetry?.mark('firstTool');
          delta.tool_calls.forEach(part => addToolCallDelta(toolCallParts, part));
        }
        if (event.parsed?.usage) { stats.setUsage(event.parsed.usage); usage = event.parsed.usage; }
        if (event.parsed?.model) answeredBy = event.parsed.model;
        if (delta.content) {
          stats.markFirstToken();
          full += delta.content;
        }
        if (delta.content || delta.tool_calls) {
          const toolCalls = normalizedToolCalls(toolCallParts);
          onChunk?.(full, { content: full, toolCalls, finishReason });
        }
      }
    }
  } catch (e) {
    if (e.name === 'AbortError' || e.name === 'TimeoutError') {
      // A caller-initiated stop must never look like a finished turn, however
      // much text had already streamed — otherwise a hard stop just becomes a
      // short answer and the agent loop marches on to the next turn.
      if (signal?.aborted) throw new DOMException('Request aborted by caller', 'AbortError');
      if (full) return returnResponse ? openAiResponse(full, toolCallParts, finishReason, { model: answeredBy, usage }) : full;
      throw providerError(provider, 'Stream timed out');
    }
    throw e;
  } finally {
    release();
  }

  onStats?.(stats.finish());
  if (!returnResponse) return full;
  return openAiResponse(full, toolCallParts, finishReason, { model: answeredBy, usage });
}

// `model` is which model actually answered (a router can substitute one) and
// `usage` the final usage chunk; both are absent when the server sent neither.
function openAiResponse(content, toolCallParts, finishReason, { model = null, usage = null } = {}) {
  const message = { role: 'assistant', content: content || null };
  const toolCalls = normalizedToolCalls(toolCallParts);
  if (toolCalls.length) message.tool_calls = toolCalls;
  const response = { choices: [{ message, finish_reason: finishReason || 'stop' }] };
  if (model) response.model = model;
  if (usage) response.usage = usage;
  return response;
}

/** Raw non-streaming completion, including tools. */
export async function chatCompletion({ provider, modelId, messages, tools, toolChoice, params, timeouts, telemetry }) {
  const body = applyParams({ model: modelId, messages, stream: false }, params, PROVIDER_TYPE);
  if (tools?.length) {
    body.tools = tools;
    if (toolChoice) body.tool_choice = toolChoice;
  }
  const call = await postChat(provider, body, { timeouts, telemetry });
  const { res } = call;
  try {
    if (!res.ok) throw await httpFailure(provider, res);
    const data = await res.json();
    if (telemetry) createRunStats(undefined, telemetry).setUsage(data?.usage);
    return data;
  } finally {
    call.release();
  }
}

/** Raw streaming completion, including tools. */
export async function streamChatCompletion({
  provider, modelId, messages, tools, toolChoice, onChunk, returnResponse = false, signal, params, timeouts, telemetry,
}) {
  let body = applyParams({ model: modelId, messages, stream: true }, params, PROVIDER_TYPE);
  body = withUsageReporting(body, PROVIDER_TYPE);
  if (tools?.length) {
    body.tools = tools;
    if (toolChoice) body.tool_choice = toolChoice;
  }
  const call = await postChat(provider, body, { stream: true, signal, timeouts, telemetry });
  if (!call.res.ok) {
    call.release();
    throw await httpFailure(provider, call.res);
  }
  return readStreamingResponse(call, provider, onChunk, null, createRunStats(undefined, telemetry), { returnResponse });
}

export async function completeChat({ provider, modelId, systemPrompt, userPrompt, appTitle, telemetry }) {
  return streamChat({ provider, modelId, systemPrompt, userPrompt, onChunk: null, appTitle, telemetry });
}

/** Create an OpenAI-compatible provider entry for the Settings registry. */
export function createProvider({
  id, name, baseUrl, apiKey = '', modelIds = '', tags = [],
  timeoutMs = DEFAULT_TIMEOUT, useProxy = true,
}) {
  return {
    id: id || `openai-compatible-${Date.now()}`,
    type: PROVIDER_TYPE,
    name: name || 'OpenAI-Compatible',
    baseUrl,
    apiKey,
    modelIds,
    enabled: true,
    useProxy,
    tags,
    timeoutMs,
  };
}
