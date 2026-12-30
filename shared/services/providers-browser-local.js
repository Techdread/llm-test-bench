// In-tab model provider adapter ("In this tab").
//
// Offers the small models Browser LLM OS runs in the browser (spec 350:
// wllama for GGUF, Transformers.js for ONNX) as an ordinary provider, so every
// app's model dropdown can pick one and generate with no key and no network.
// The model runs inside the calling app's own tab.
//
// Like the CLI agents, the provider is synthetic: never written to
// providers.json, shown only while serve.py's model service answers
// (`/__models/status`) and at least one model has been downloaded. Downloads
// stay where they are (Browser LLM OS, on the user's OK); this adapter only
// lists and runs what is already on disk.
//
// The engine (runtimes, registry, tool-call parsers) belongs to Browser LLM OS
// and is imported lazily, from computed paths. That keeps it out of every
// page's start-up, and out of the public site's build: the builder follows
// literal import strings, and the public site has no model service, so the
// engine would never run there.
//
// One model is loaded per tab at a time, and calls take turns: a second model
// unloads the first, and parallel calls queue. The model stays loaded for the
// next call until the tab closes, another model is picked, or
// unloadBrowserModel() is called.

import { createRunStats } from './gen-params.js';

export const PROVIDER_TYPE = 'browser-local';
export const PROVIDER_ID = 'browser-local';
export const PROVIDER_NAME = 'In this tab';

/** Context the model is loaded with, unless the model's own window is smaller. */
export const DEFAULT_CTX = 16384;
/** Reply length when the caller sets no max_tokens. */
export const DEFAULT_MAX_TOKENS = 4096;
/** Reasoning budget per reasoning_effort (thinking models: Qwen3.5, LFM3). */
export const THINKING_BUDGETS = { low: 512, medium: 2048, high: 8192 };
const DEFAULT_THINKING_BUDGET = THINKING_BUDGETS.medium;

/** Can this registry model take images here? (GGUF vision models; ONNX is text-only in this runtime.) */
const seesImages = (m) => (m.capabilities || []).includes('vision') && m.runtime === 'wllama';

const ENGINE_DIR = '../../browser-llm-os/';
const STATUS_URL = '/__models/status';

// ── Engine (injectable for tests) ──

function defaultEngine() {
  const base = new URL(ENGINE_DIR, import.meta.url).href;
  const load = (p) => import(base + p);
  return {
    async registry() {
      const res = await fetch(`${base}models/registry.json`);
      if (!res.ok) throw new Error(`Could not read the in-tab model registry (HTTP ${res.status}).`);
      return res.json();
    },
    async status() {
      const res = await fetch(STATUS_URL, { cache: 'no-store' });
      if (!res.ok) throw new Error(res.status === 404 ? 'No model service: run the hub with serve.py' : `HTTP ${res.status}`);
      return res.json();
    },
    async createRuntime(name) {
      if (name === 'wllama') return (await load('services/runtimes/wllama.js')).createWllamaRuntime();
      if (name === 'transformers') return (await load('services/runtimes/transformers.js')).createTransformersRuntime();
      throw new Error(`Unknown in-tab runtime: ${name}`);
    },
    tools: () => load('services/tools.js'),
    thinking: () => load('services/thinking.js'),
    hasWebGpu: () => !!globalThis.navigator?.gpu,
    isPublic: () => globalThis.document?.documentElement?.dataset?.distribution === 'public',
    log: (...a) => console.info('[in-tab model]', ...a),
  };
}

let engine = defaultEngine();

// ── Availability (lazy probe, like the CLI bridge) ──

let probe = null;
let available = false;
let registryCache = null;

async function readRegistry() {
  if (!registryCache) registryCache = engine.registry().catch((e) => { registryCache = null; throw e; });
  return registryCache;
}

/** The registry entries of the models that are fully downloaded. */
async function downloadedModels() {
  const [registry, status] = await Promise.all([readRegistry(), engine.status()]);
  const ready = new Set((status?.models || []).filter(s => s.downloaded).map(s => s.id));
  return (registry?.models || []).filter(m => ready.has(m.id));
}

export function probeBrowserModels({ refresh = false } = {}) {
  if (!probe || refresh) {
    probe = (engine.isPublic() ? Promise.resolve(false) : downloadedModels().then(list => list.length > 0))
      .then((ok) => { available = ok; return ok; })
      .catch(() => { available = false; return false; });
  }
  return probe;
}

export function isBrowserModelProviderAvailable() {
  return available;
}

export function isBrowserLocalProviderId(providerId) {
  return providerId === PROVIDER_ID;
}

export function createProvider() {
  return {
    id: PROVIDER_ID,
    type: PROVIDER_TYPE,
    name: PROVIDER_NAME,
    enabled: true,
    // Owned by the model service: never persisted to providers.json.
    synthetic: true,
    tags: ['local', 'browser'],
  };
}

/** The provider while models are on offer, else nothing. */
export function listProviders() {
  probeBrowserModels();
  return available ? [createProvider()] : [];
}

export function validateProvider(provider) {
  return provider?.type === PROVIDER_TYPE ? { valid: true } : { valid: false, error: 'Not the in-tab provider' };
}

export async function testConnection() {
  try {
    const list = await downloadedModels();
    if (!list.length) return { ok: false, error: 'No in-tab model is downloaded yet: download one in Browser LLM OS' };
    return { ok: true, modelCount: list.length };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function modelLabel(m) {
  const kind = [String(m.format || '').toUpperCase(), m.quant].filter(Boolean).join(' ');
  return kind ? `${m.title} · ${kind}` : m.title;
}

export async function fetchModels(provider = createProvider()) {
  const list = await downloadedModels();
  return list.map(m => ({
    providerId: provider.id,
    providerType: PROVIDER_TYPE,
    providerName: provider.name,
    modelId: m.id,
    name: modelLabel(m),
    displayLabel: `${provider.name} / ${modelLabel(m)}`,
    supportsStreaming: true,
    contextLength: m.context || null,
    // Free, so freeOnly filters keep it.
    pricing: { prompt: '0', completion: '0' },
    tags: provider.tags || [],
    // model-vision.js reads this; the ONNX runtime is text-only here.
    raw: {
      architecture: { input_modalities: seesImages(m) ? ['text', 'image'] : ['text'] },
      runtime: m.runtime,
      family: m.family,
      params: m.params,
      capabilities: m.capabilities || [],
      licence: m.licence?.name || null,
    },
  }));
}

// ── The loaded model (one per tab) ──

const runtimes = new Map();   // runtime name -> runtime
let current = null;           // { model, runtime, ctx, backend }
let queue = Promise.resolve();

/** Run `fn` after every earlier call has finished: one model, one call at a time. */
function exclusive(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

async function runtimeFor(name) {
  if (!runtimes.has(name)) runtimes.set(name, await engine.createRuntime(name));
  return runtimes.get(name);
}

function announce(detail) {
  try {
    globalThis.dispatchEvent?.(new CustomEvent('browser-local-model', { detail }));
  } catch { /* no DOM events (node) */ }
}

async function ensureLoaded(modelId) {
  const registry = await readRegistry();
  const model = (registry?.models || []).find(m => m.id === modelId);
  if (!model) throw new Error(`${PROVIDER_NAME}: no model called "${modelId}" in the registry`);
  const ctx = Math.min(model.context || DEFAULT_CTX, DEFAULT_CTX);
  if (current?.model.id === modelId && current.ctx >= ctx) return current;

  const ready = await downloadedModels();
  if (!ready.some(m => m.id === modelId)) {
    throw new Error(`${PROVIDER_NAME}: ${model.title} is not downloaded: download it in Browser LLM OS first`);
  }
  // Free the memory before loading another model: one at a time per tab.
  for (const rt of runtimes.values()) { try { await rt.unload(); } catch { /* already gone */ } }
  current = null;

  const runtime = await runtimeFor(model.runtime);
  const backend = engine.hasWebGpu() && (model.backends || ['gpu']).includes('gpu') ? 'gpu' : 'cpu';
  announce({ phase: 'loading', modelId, backend });
  engine.log(`loading ${model.title} (${backend})…`);
  const info = await runtime.load(model, {
    backend, ctx,
    // The runtime's own `phase` (download/read) becomes `step`: the event's phase stays 'progress'.
    onProgress: ({ phase: step, ...p } = {}) => announce({ ...p, step, phase: 'progress', modelId }),
  });
  current = { model, runtime, ctx, backend: info?.backend || backend };
  announce({ phase: 'loaded', modelId, backend: current.backend, loadMs: info?.loadMs ?? null });
  engine.log(`${model.title} loaded on ${current.backend} in ${info?.loadMs ?? '?'} ms`);
  return current;
}

/** Unload the tab's model (frees its memory). */
export async function unloadBrowserModel() {
  return exclusive(async () => {
    for (const rt of runtimes.values()) { try { await rt.unload(); } catch { /* already gone */ } }
    current = null;
    announce({ phase: 'unloaded' });
  });
}

/** Which model this tab has loaded, if any. */
export function loadedBrowserModel() {
  return current ? { modelId: current.model.id, backend: current.backend, ctx: current.ctx } : null;
}

// ── Messages ──

function abortError() {
  return new DOMException('The generation was stopped', 'AbortError');
}

function dataUrlBytes(url) {
  const comma = url.indexOf(',');
  const meta = url.slice(5, comma);
  const body = url.slice(comma + 1);
  if (/;base64/i.test(meta)) {
    const bin = atob(body);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new TextEncoder().encode(decodeURIComponent(body));
}

async function imageBytes(part) {
  const url = typeof part.image_url === 'string' ? part.image_url : part.image_url?.url || '';
  if (url.startsWith('data:')) return dataUrlBytes(url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${PROVIDER_NAME}: could not read the image (HTTP ${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}

async function toRuntimeContent(content, { images }) {
  if (!Array.isArray(content)) return content ?? '';
  const parts = [];
  for (const part of content) {
    if (typeof part === 'string') parts.push({ type: 'text', text: part });
    else if (part?.type === 'text') parts.push({ type: 'text', text: part.text || '' });
    else if (part?.type === 'image_url') {
      if (!images) throw new Error(`${PROVIDER_NAME}: this model takes text only; pick a vision model (for example LFM2.5-VL)`);
      parts.push({ type: 'image', data: await imageBytes(part) });
    }
  }
  // Text only: a plain string suits every chat template.
  if (parts.every(p => p.type === 'text')) return parts.map(p => p.text).join('\n');
  return parts;
}

function textOf(content) {
  if (typeof content === 'string') return content;
  return (content || []).map(p => (typeof p === 'string' ? p : p?.type === 'text' ? p.text : '')).join('\n');
}

function parseArgs(raw) {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || '{}'); } catch { return {}; }
}

/**
 * OpenAI-style messages -> what the runtime takes. With a native tool format the
 * chat template renders tool calls and results itself; otherwise they become the
 * plain-text JSON protocol the system prompt describes.
 */
export async function toRuntimeMessages(messages, { native = true, images = false } = {}) {
  const out = [];
  for (const m of messages || []) {
    const role = m?.role || 'user';
    if (role === 'tool') {
      out.push(native
        ? { role: 'tool', content: textOf(m.content), ...(m.tool_call_id ? { tool_call_id: m.tool_call_id } : {}) }
        : { role: 'user', content: `Result of ${m.name || 'the tool'}:\n${textOf(m.content)}` });
      continue;
    }
    if (role === 'assistant' && m.tool_calls?.length) {
      if (native) {
        out.push({ role: 'assistant', content: textOf(m.content), tool_calls: m.tool_calls });
      } else {
        const calls = m.tool_calls.map(c => JSON.stringify({ tool: c.function?.name, arguments: parseArgs(c.function?.arguments) }));
        out.push({ role: 'assistant', content: [textOf(m.content), ...calls].filter(Boolean).join('\n') });
      }
      continue;
    }
    out.push({ role, content: await toRuntimeContent(m.content, { images }) });
  }
  return out;
}

function withSystemText(messages, extra) {
  if (!extra) return messages;
  const [first, ...rest] = messages;
  if (first?.role === 'system' && typeof first.content === 'string') {
    return [{ role: 'system', content: `${first.content}\n\n${extra}` }, ...rest];
  }
  return [{ role: 'system', content: extra }, ...messages];
}

/** OpenAI tool schemas -> the { name, description, parameters } shape Browser LLM OS uses. */
function plainTools(tools) {
  return (tools || []).map(t => ({
    name: t.function?.name || t.name,
    description: t.function?.description || t.description || '',
    parameters: t.function?.parameters || t.parameters || { type: 'object', properties: {} },
  }));
}

let callSeq = 0;
function toOpenAiCalls(calls) {
  return calls.map(c => ({
    id: `call_${(++callSeq).toString(36)}`,
    type: 'function',
    function: { name: c.name, arguments: JSON.stringify(c.arguments ?? {}) },
  }));
}

/** Thinking switch and budget from the hub's canonical params. */
export function thinkingOptions(params = {}, maxTokens = DEFAULT_MAX_TOKENS) {
  const effort = params.reasoning_effort ?? params.reasoning?.effort;
  if (params.enable_thinking === false || effort === 'minimal' || effort === 'none') return { thinking: false };
  // The budget must leave room for the answer: max_tokens counts reasoning too.
  const budget = Math.min(THINKING_BUDGETS[effort] || DEFAULT_THINKING_BUDGET, Math.max(16, Math.floor(maxTokens / 2)));
  return { thinking: params.enable_thinking === true ? true : undefined, thinkingBudget: budget };
}

// ── Generation ──

async function generate({ modelId, messages, tools, params = {}, signal, telemetry, onText, onReasoning }) {
  const stats = createRunStats(undefined, telemetry);
  const result = await exclusive(async () => {
    if (signal?.aborted) throw abortError();
    const { model, runtime } = await ensureLoaded(modelId);
    telemetry?.mark?.('sessionReady');
    if (signal?.aborted) throw abortError();

    const [toolsMod, thinkingMod] = await Promise.all([engine.tools(), engine.thinking()]);
    const format = toolsMod.toolFormat(model);
    const native = toolsMod.isNative(format);
    const wantTools = !!tools?.length;
    const images = seesImages(model);
    let msgs = await toRuntimeMessages(messages, { native, images });
    if (wantTools && !native) msgs = withSystemText(msgs, toolsMod.jsonProtocolPrompt(plainTools(tools)));

    const maxTokens = Number(params.max_tokens) > 0 ? Number(params.max_tokens) : DEFAULT_MAX_TOKENS;
    // Transformers.js streams <think>…</think> inside the text; llama.cpp streams it apart.
    const splitter = runtime.name === 'transformers' ? new thinkingMod.ThinkSplitter() : null;
    let text = '';
    let thinkingText = '';
    const addAnswer = (t) => { if (!t) return; stats.markFirstToken(); text += t; onText?.(text); };
    const addThought = (t = '') => {
      const piece = typeof t === 'string' ? t : '';
      stats.markReasoning(piece);
      if (piece) thinkingText += piece;
      onReasoning?.(thinkingText, text);
    };

    const res = await runtime.generate(msgs, {
      maxTokens,
      temperature: params.temperature ?? 0.7,
      signal,
      ...thinkingOptions(params, maxTokens),
      tools: wantTools && native ? tools : undefined,
      sampling: pickSampling(params),
      onToken: (delta) => {
        if (!splitter) { addAnswer(delta); return; }
        for (const part of splitter.push(delta)) {
          if (part.kind === 'think') addThought(part.text); else addAnswer(part.text);
        }
      },
      onThinking: addThought,
    });
    if (signal?.aborted) throw abortError();

    let content = thinkingStrip(res?.text ?? text);
    let calls = [];
    if (res?.toolCalls?.length) {
      calls = res.toolCalls.filter(c => c.arguments).map(c => ({ name: c.name, arguments: c.arguments }));
    } else if (wantTools) {
      const names = plainTools(tools).map(t => t.name);
      const parsed = toolsMod.parseToolCalls(content, format, { names });
      if (parsed.calls.length) { calls = parsed.calls; content = parsed.content; }
    }
    const s = res?.stats || {};
    stats.setUsage({
      prompt_tokens: s.promptTokens ?? null,
      completion_tokens: s.outputTokens ?? null,
      total_tokens: s.promptTokens != null && s.outputTokens != null ? s.promptTokens + s.outputTokens : null,
    });
    const finishReason = calls.length ? 'tool_calls' : (s.outputTokens ?? 0) >= maxTokens ? 'length' : 'stop';
    stats.setFinishReason(finishReason);
    return { content, toolCalls: toOpenAiCalls(calls), finishReason, usage: s, model };
  });
  return { ...result, stats };
}

function thinkingStrip(text) {
  return String(text ?? '').replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').trim();
}

const SAMPLING_KEYS = ['top_p', 'top_k', 'min_p', 'seed', 'presence_penalty', 'frequency_penalty'];
function pickSampling(params = {}) {
  const out = {};
  for (const k of SAMPLING_KEYS) if (params[k] !== undefined && params[k] !== null && params[k] !== '') out[k] = params[k];
  if (params.repeat_penalty != null && params.repeat_penalty !== '') out.repeat_penalty = params.repeat_penalty;
  return Object.keys(out).length ? out : undefined;
}

function toOpenAiResponse({ content, toolCalls, finishReason, usage }) {
  const message = { role: 'assistant', content: content || (toolCalls.length ? null : '') };
  if (toolCalls.length) message.tool_calls = toolCalls;
  return {
    choices: [{ index: 0, message, finish_reason: finishReason }],
    usage: {
      prompt_tokens: usage?.promptTokens ?? null,
      completion_tokens: usage?.outputTokens ?? null,
    },
  };
}

// ── Generation API (the shape every provider adapter implements) ──

export async function streamChat({ modelId, systemPrompt, userPrompt, onChunk, onReasoning, signal, params, onStats, telemetry }) {
  const messages = [
    ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
    { role: 'user', content: userPrompt || '' },
  ];
  const r = await generate({
    modelId, messages, params, signal, telemetry,
    onText: onChunk ? t => onChunk(t) : null,
    onReasoning: onReasoning ? (thought) => onReasoning(thought) : null,
  });
  if (onChunk && r.content) onChunk(r.content);
  onStats?.(r.stats.finish());
  return r.content;
}

export async function completeChat({ modelId, systemPrompt, userPrompt, telemetry }) {
  return streamChat({ modelId, systemPrompt, userPrompt, onChunk: null, telemetry });
}

export async function chatCompletion({ modelId, messages, tools, telemetry }) {
  return toOpenAiResponse(await generate({ modelId, messages, tools, telemetry }));
}

export async function streamChatCompletion({ modelId, messages, tools, onChunk, returnResponse = false, signal, params, telemetry }) {
  const meta = (content, extra = {}) => ({ content, toolCalls: [], ...extra });
  const r = await generate({
    modelId, messages, tools, params, signal, telemetry,
    onText: onChunk ? t => onChunk(t, meta(t)) : null,
    // A heartbeat while the model thinks, so a caller's idle timer does not fire.
    onReasoning: onChunk ? (_thought, t) => onChunk(t, meta(t, { reasoning: true })) : null,
  });
  if (onChunk) onChunk(r.content, { content: r.content, toolCalls: r.toolCalls, finishReason: r.finishReason });
  return returnResponse ? toOpenAiResponse(r) : r.content;
}

// ── Tests ──

/** Swap the engine (registry, status, runtimes) — node tests only. Resets all state. */
export function _setEngineForTests(partial) {
  engine = partial ? { ...defaultEngine(), ...partial } : defaultEngine();
  probe = null;
  available = false;
  registryCache = null;
  runtimes.clear();
  current = null;
  queue = Promise.resolve();
}
