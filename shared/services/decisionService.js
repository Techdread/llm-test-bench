// The hub's decision service (serve.py `/__decide`): small typed judgements
// answered by a local decision model (d3-mini on the System One API) or, when
// that is down, an LM Studio chat model. See tools/decision-service/README.md.
//
// Two ways in:
//   askDecision(task, …)  a task registered in serve.py (DECISION_TASKS): fixed
//                         prompt, one verdict. First task: `agent-stop`.
//   askSystemOne({…})     an app's own questions, any number per call, with
//                         optional images/videos. See askSystemOne below.
//
// `agent-stop` — "why did this unattended agent run end?" — read
// when a CLI batch game failed and the limit signatures found nothing. The
// signatures stay first (instant, exact); this catches the wordings they have
// never seen. Every failure path returns null: a decision service that is off
// leaves a batch exactly as it was without one.
//
// DOM-free; `fetchFn` and `now` are injected for tests.

import { parseResetFromText } from './limitDetection.js';

export const DECISION_ENDPOINT = '/__decide';
export const SYSTEMONE_ENDPOINT = '/__decide/systemone';
export const DECISION_STATUS_ENDPOINT = '/__decide/status';
export const AGENT_STOP_VERDICTS = Object.freeze(['usage_limit', 'out_of_credit', 'rate_limited', 'auth', 'none']);
/**
 * Below this probability a d3 answer is not acted on (chat backends give no
 * probability and are taken as is). Measured on 40 labelled stop messages
 * (tools/decision-service/README.md): every real limit scored 0.76 or more,
 * and no ordinary failure gave any limit answer more than 0.43.
 */
export const DECISION_MIN_CONFIDENCE = 0.6;
const DEFAULT_TIMEOUT_MS = 90_000;

const VERDICT_KIND = Object.freeze({
  usage_limit: 'usage-window',
  out_of_credit: 'credit',
  rate_limited: 'rate-limit',
  auth: 'auth',
});

/**
 * POST JSON with a timeout that also follows the caller's signal. Resolves to
 * { status, body }: status 0 when the hub was unreachable or the call timed out.
 * Never throws.
 */
async function postJson(endpoint, payload, { fetchFn = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS, signal = null } = {}) {
  if (typeof fetchFn !== 'function') return { status: 0, body: { error: 'no fetch available' } };
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  const onAbort = () => controller?.abort();
  signal?.addEventListener?.('abort', onAbort, { once: true });
  try {
    const response = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller?.signal,
    });
    let body = null;
    try { body = await response.json(); } catch { body = null; }
    return { status: response?.status || (response?.ok ? 200 : 0), body };
  } catch (error) {
    const aborted = error?.name === 'AbortError' || controller?.signal?.aborted;
    return { status: 0, body: { error: aborted ? 'the decision call was cancelled or timed out' : `the hub did not answer (${error?.message || error})` } };
  } finally {
    if (timer) clearTimeout(timer);
    signal?.removeEventListener?.('abort', onAbort);
  }
}

/**
 * Ask one decision. Resolves to the service's reply or null (off, unreachable,
 * timed out, refused). Never throws.
 */
export async function askDecision(task, { text, context = null, fetchFn = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS, signal = null } = {}) {
  if (typeof fetchFn !== 'function' || !String(text || '').trim()) return null;
  const { status, body } = await postJson(DECISION_ENDPOINT, { task, text: String(text), context }, { fetchFn, timeoutMs, signal });
  return status >= 200 && status < 300 && body && typeof body.verdict === 'string' ? body : null;
}

/**
 * Ask the decision model your own questions about one input.
 *
 *   const r = await askSystemOne({
 *     app: 'my-app',
 *     state: 'The order arrived damaged and the customer wants a replacement today.',
 *     questions: {
 *       route:   { type: 'choice', instructions: 'Which team handles this?',
 *                  criteria: { returns: 'Refunds and replacements', billing: 'Payments', tech: 'Faults' } },
 *       receipt: { type: 'noul',   instructions: 'Does the customer have a receipt?' },
 *       urgency: { type: 'score',  instructions: 'How urgent is it?', criteria: ['Routine', 'Soon', 'Today'] },
 *     },
 *   });
 *   if (r.ok) r.answers.route.choice;   // 'returns'
 *
 * Question types: `choice` (criteria {option: description or null}, 2+ options),
 * `noul` (yes/no) and `score` (criteria = labels, lowest first). Every answer has
 * `confidence`, the probability of the answer it gives (null from the LM Studio
 * fallback, which has no probabilities); choice → `choice`, noul → `yes`
 * (true/false), score → `level` (index) and `label`. `probabilities` and d3's
 * own fields stay as d3 sent them; d3's "confidence" is under `certainty` (an
 * entropy measure over all options, NOT the answer's probability: a 77 %
 * answer can read 0.56).
 *
 * `images` / `videos` are base64 data URLs (or http(s) URLs the model host can
 * fetch); with them only a d3 backend is asked. `app` names the caller in the
 * decision log (<data-root>/_decisions/); pass `log: false` to keep a request
 * out of it. d3 answers in about 0.2 s; the chat fallback takes several seconds.
 *
 * Never throws. Resolves to
 *   { ok: true, answers, model, backend: 'systemone' | 'chat', ms }
 *   { ok: false, status, error }  status 503 = no decision model is running,
 *                                 400 = the questions are malformed,
 *                                 0 = serve.py unreachable or timed out.
 */
export async function askSystemOne({
  state = '', questions, images, videos, app = null, context = null, log = true,
  fetchFn = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS, signal = null,
} = {}) {
  const payload = { state: String(state ?? ''), questions, app, context, log };
  if (images?.length) payload.images = images;
  if (videos?.length) payload.videos = videos;
  const { status, body } = await postJson(SYSTEMONE_ENDPOINT, payload, { fetchFn, timeoutMs, signal });
  if (status >= 200 && status < 300 && body && typeof body.answers === 'object' && body.answers) {
    return { ok: true, answers: body.answers, model: body.model || null, backend: body.backend || null, ms: body.ms ?? null };
  }
  const error = typeof body?.error === 'string' ? body.error
    : status === 404 ? 'this server has no decision service (run python3 serve.py, not a plain http.server)'
      : `the decision service answered ${status || 'nothing'}`;
  return { ok: false, status, error, ...(body?.tried ? { tried: body.tried } : {}) };
}

/**
 * Which decision backends answer right now: { available, backends, tasks,
 * questionTypes }, or null when serve.py (or its decision service) is not there.
 */
export async function decisionStatus({ fetchFn = globalThis.fetch } = {}) {
  if (typeof fetchFn !== 'function') return null;
  try {
    const response = await fetchFn(DECISION_STATUS_ENDPOINT);
    if (!response?.ok) return null;
    const body = await response.json();
    return body && typeof body.available === 'boolean' ? body : null;
  } catch {
    return null;
  }
}

/**
 * A decision → the limit shape limitDetection returns, or null when the
 * verdict is "none", unknown, or too unsure to pause a batch on.
 */
export function limitFromDecision(decision, { agentId = '', agentModel = '', text = '', now = Date.now() } = {}) {
  const kind = VERDICT_KIND[decision?.verdict];
  if (!kind) return null;
  const confidence = Number.isFinite(decision.confidence) ? decision.confidence : null;
  if (confidence != null && confidence < DECISION_MIN_CONFIDENCE) return null;
  // A reset time is read from the text by the same parser the signatures use:
  // the model decides WHAT happened, never does date arithmetic.
  const reset = ['usage-window', 'rate-limit'].includes(kind)
    ? parseResetFromText(String(text || '').slice(-4000), now)
    : null;
  const who = decision.model || decision.backend || 'decision model';
  const sure = confidence != null ? ` ${Math.round(confidence * 100)}%` : '';
  return {
    kind,
    scope: `agent:${agentId || 'unknown'}`,
    resetsAt: reset?.resetsAt || null,
    resetKnown: !!reset,
    detectedFrom: `decision model ${who}${sure}: ${decision.verdict}${reset ? ` · "${reset.matched}"` : ''}`,
    signature: null,
    heuristic: true,
    decision: {
      verdict: decision.verdict,
      confidence,
      model: decision.model || null,
      backend: decision.backend || null,
    },
    agentModel: agentModel || null,
  };
}

/** Ask `agent-stop` and turn the answer into a limit (or null). */
export async function decideAgentStop({ agentId = '', agentModel = '', text = '', now = Date.now(), fetchFn, timeoutMs, signal } = {}) {
  const tail = String(text || '').slice(-4000);
  if (!tail.trim()) return null;
  const decision = await askDecision('agent-stop', {
    text: tail, context: { agentId: agentId || null, agentModel: agentModel || null }, fetchFn, timeoutMs, signal,
  });
  return decision ? limitFromDecision(decision, { agentId, agentModel, text: tail, now }) : null;
}
