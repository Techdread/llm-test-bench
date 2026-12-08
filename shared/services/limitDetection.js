// Limit detection (spec 343): turn a provider error or a CLI agent's final
// output into "this build was LIMITED, and here is when it can carry on".
//
// A limit is a pause with a reason, never a failure. The shapes this module
// returns are what Showdown Forge's scheduler parks a lane on:
//
//   { kind, scope, resetsAt, resetKnown, detectedFrom, signature }
//
//   kind        'rate-limit' | 'usage-window' | 'quota' | 'overloaded' | 'model-fallback'
//               | 'credit' | 'auth' (only from the decision service: a person has to act)
//   scope       what the limit applies to — 'provider:<id>', 'provider:openrouter:free',
//               'model:<providerId>/<modelId>', 'agent:<agentId>', 'agent:<agentId>/<model>'
//   resetsAt    ISO time the limit lifts, or null when nothing said
//   resetKnown  false means the scheduler probes on a backoff instead of a timer
//
// DOM-free and clock-injected (`now`), so every rule here is unit-tested.
//
// THE AGENT SIGNATURES ARE NOT VERIFIED. Each CLI words its limit differently
// and changes the wording between releases. The table below is a best first
// guess; the real texts are collected as limit samples (Showdown Forge saves
// any suspected limit's output) and each confirmed sample becomes a test
// fixture and flips its signature to `verified: true`. Until then a failed run
// whose tail talks about limits is classified with the generic fallback rather
// than treated as a failure — a wrong guess parks a lane, it never loses one.

export const LIMIT_KINDS = Object.freeze(['rate-limit', 'usage-window', 'quota', 'overloaded', 'model-fallback', 'credit', 'auth']);
/** Kinds that never lift by themselves: a person has to top up or sign in. */
export const NEEDS_PERSON_KINDS = Object.freeze(['credit', 'auth']);

/** Agent limit signatures. `verified` flips once a captured sample proves the pattern. */
export const AGENT_LIMIT_SIGNATURES = Object.freeze([
  Object.freeze({
    id: 'claude-code-usage-limit', agentId: 'claude-code', kind: 'usage-window', verified: false,
    pattern: /usage limit reached|(?:5-hour|five-hour|session|weekly|opus|sonnet)\s+limit reached|hit your (?:usage |session |weekly )?limit|limit will reset|out of extra usage/i,
  }),
  Object.freeze({
    id: 'codex-usage-limit', agentId: 'codex', kind: 'usage-window', verified: false,
    pattern: /you'?ve hit your usage limit|usage limit (?:reached|exceeded)|rate limit reached for/i,
  }),
  // Verified 2026-11-17 against a real Antigravity run (Proving Ground): agy reports
  // "Antigravity stopped (ERROR): Individual quota reached. Please upgrade your
  // subscription to increase your limits. Resets in 1h53m2s." as an `error` event.
  Object.freeze({
    id: 'gemini-quota', agentId: 'antigravity', kind: 'quota', verified: true,
    pattern: /RESOURCE_EXHAUSTED|quota (?:exceeded|exhausted|reached)|exceeded your current quota|individual quota/i,
  }),
  Object.freeze({
    id: 'cursor-usage-limit', agentId: 'cursor', kind: 'usage-window', verified: false,
    pattern: /usage limit|you'?ve hit (?:your|the) (?:usage )?limit|rate limited/i,
  }),
  Object.freeze({
    id: 'grok-rate-limit', agentId: 'grok', kind: 'rate-limit', verified: false,
    pattern: /rate limit(?:ed| exceeded)?|too many requests|usage limit/i,
  }),
  Object.freeze({
    id: 'devin-usage-limit', agentId: 'devin', kind: 'usage-window', verified: false,
    pattern: /usage limit|out of (?:acus|credits)|quota/i,
  }),
  Object.freeze({
    id: 'opencode-rate-limit', agentId: 'opencode', kind: 'rate-limit', verified: false,
    pattern: /rate limit|too many requests|429|quota|insufficient credits/i,
  }),
]);

// Only consulted for a run that already failed: a successful run's prose about
// "rate limits" is the app's subject matter, not the agent's situation.
const GENERIC_LIMIT_PATTERN = /usage limit|rate[- ]limit|quota|limit reached|too many requests|\b429\b|try again (?:in|at|later)|resets? (?:at|in|on)\b|out of credits|insufficient credits|resource_exhausted|overloaded/i;

const DURATION_UNITS = {
  d: 86_400_000, day: 86_400_000, days: 86_400_000,
  h: 3_600_000, hr: 3_600_000, hrs: 3_600_000, hour: 3_600_000, hours: 3_600_000,
  m: 60_000, min: 60_000, mins: 60_000, minute: 60_000, minutes: 60_000,
  s: 1000, sec: 1000, secs: 1000, second: 1000, seconds: 1000,
};
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const nowMs = now => (now instanceof Date ? now.getTime() : Number.isFinite(now) ? now : Date.now());
const iso = ms => new Date(ms).toISOString();

/** `Retry-After`: delta-seconds or an HTTP-date. */
export function parseRetryAfter(value, now = Date.now()) {
  if (value == null || value === '') return null;
  const text = String(value).trim();
  if (/^\d+(?:\.\d+)?$/.test(text)) return iso(nowMs(now) + Math.round(Number(text) * 1000));
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? iso(parsed) : null;
}

/**
 * `X-RateLimit-Reset` and friends disagree on units: epoch milliseconds
 * (OpenRouter), epoch seconds, or seconds from now. Magnitude decides.
 */
export function parseRateLimitReset(value, now = Date.now()) {
  if (value == null || value === '') return null;
  const text = String(value).trim();
  if (!/^\d+(?:\.\d+)?$/.test(text)) {
    const parsed = Date.parse(text);
    return Number.isFinite(parsed) ? iso(parsed) : null;
  }
  const n = Number(text);
  if (n > 1e12) return iso(n);
  if (n > 1e9) return iso(n * 1000);
  return iso(nowMs(now) + n * 1000);
}

/** Offset (ms) of `timeZone` from UTC at `instant`, via Intl. */
function zoneOffsetMs(instant, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(instant));
  const get = type => Number(parts.find(p => p.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/** The instant a wall-clock time names, in `timeZone` (or the local zone). */
function wallTime({ year, month, day, hour, minute }, timeZone = null) {
  if (!timeZone) return new Date(year, month, day, hour, minute, 0, 0).getTime();
  try {
    const guess = Date.UTC(year, month, day, hour, minute);
    const first = guess - zoneOffsetMs(guess, timeZone);
    return guess - zoneOffsetMs(first, timeZone);
  } catch {
    return new Date(year, month, day, hour, minute, 0, 0).getTime();
  }
}

/** Calendar fields of `instant` as seen in `timeZone` (or locally). */
function calendarIn(instant, timeZone = null) {
  if (!timeZone) {
    const d = new Date(instant);
    return { year: d.getFullYear(), month: d.getMonth(), day: d.getDate(), weekday: d.getDay() };
  }
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short',
    }).formatToParts(new Date(instant));
    const get = type => parts.find(p => p.type === type)?.value;
    return {
      year: Number(get('year')), month: Number(get('month')) - 1, day: Number(get('day')),
      weekday: WEEKDAYS.indexOf(String(get('weekday')).slice(0, 3).toLowerCase()),
    };
  } catch {
    return calendarIn(instant, null);
  }
}

function validZone(name) {
  if (!name) return null;
  try { new Intl.DateTimeFormat('en-US', { timeZone: name }); return name; } catch { return null; }
}

function to24h(hour, minute, meridiem) {
  let h = Number(hour);
  const m = Number(minute || 0);
  if (meridiem) {
    const pm = /^p/i.test(meridiem);
    if (h === 12) h = pm ? 12 : 0;
    else if (pm) h += 12;
  }
  return { hour: h, minute: m };
}

/**
 * The next occurrence of a clock time — today if still ahead, else the next
 * matching day. `weekday` (0–6) and an explicit month/day narrow it.
 */
function nextClockTime(now, { hour, minute, weekday = null, month = null, day = null, timeZone = null }) {
  const base = nowMs(now);
  if (month != null && day != null) {
    const { year } = calendarIn(base, timeZone);
    let at = wallTime({ year, month, day, hour, minute }, timeZone);
    if (at <= base) at = wallTime({ year: year + 1, month, day, hour, minute }, timeZone);
    return at;
  }
  for (let offset = 0; offset < 8; offset++) {
    const cal = calendarIn(base + offset * 86_400_000, timeZone);
    if (weekday != null && cal.weekday !== weekday) continue;
    const at = wallTime({ ...cal, hour, minute }, timeZone);
    if (at > base) return at;
  }
  return null;
}

/**
 * Find when a limit lifts in free text. Returns `{ resetsAt, matched }` or null.
 *
 * Understands: an epoch after a pipe (`usage limit reached|1736700000`),
 * durations (`try again in 2h 13m`, `retry in 27.5s`, `in 2 days 3 hours`),
 * clock times (`resets 3pm`, `resets at 15:00`, `try again at 3:05 PM`),
 * a weekday or date (`resets Mon 9am`, `resets Oct 24, 9am`), an optional IANA
 * zone in brackets (`resets 5pm (Europe/London)`), and ISO timestamps.
 */
export function parseResetFromText(text, now = Date.now()) {
  const source = String(text || '');
  if (!source) return null;
  const base = nowMs(now);

  const epoch = source.match(/\|\s*(\d{10,13})\b/);
  if (epoch) {
    const n = Number(epoch[1]);
    return { resetsAt: iso(n > 1e12 ? n : n * 1000), matched: epoch[0] };
  }

  const isoStamp = source.match(/(?:reset|retry|try again|available)[^\n]{0,60}?(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)/i);
  if (isoStamp) {
    const parsed = Date.parse(isoStamp[1].replace(' ', 'T'));
    if (Number.isFinite(parsed)) return { resetsAt: iso(parsed), matched: isoStamp[0] };
  }

  // `(?![a-z])` rather than `\b`, so a compact "1h53m2s" (Antigravity) reads as one duration.
  const duration = source.match(/(?:try again|retry|available again|resets?|wait)\s+(?:in|after)\s+((?:\d+(?:\.\d+)?\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z])[\s,]*(?:and\s+)?)+)/i);
  if (duration) {
    let total = 0;
    for (const [, amount, unit] of duration[1].matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)/gi)) {
      total += Number(amount) * (DURATION_UNITS[unit.toLowerCase()] || 0);
    }
    if (total > 0) return { resetsAt: iso(base + Math.round(total)), matched: duration[0] };
  }

  const zone = validZone(source.match(/\(\s*([A-Za-z_]+\/[A-Za-z_\/+-]+|UTC|GMT)\s*\)/)?.[1]);

  const dated = source.match(/(?:resets?|try again|available)\s+(?:on\s+|at\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (dated) {
    const { hour, minute } = to24h(dated[3], dated[4], dated[5]);
    const at = nextClockTime(base, {
      hour, minute, month: MONTHS.indexOf(dated[1].slice(0, 3).toLowerCase()), day: Number(dated[2]), timeZone: zone,
    });
    if (at) return { resetsAt: iso(at), matched: dated[0] };
  }

  const weekly = source.match(/(?:resets?|try again|available)\s+(?:on\s+)?(sun|mon|tue|wed|thu|fri|sat)[a-z]*\.?,?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (weekly) {
    const { hour, minute } = to24h(weekly[2], weekly[3], weekly[4]);
    const at = nextClockTime(base, { hour, minute, weekday: WEEKDAYS.indexOf(weekly[1].toLowerCase()), timeZone: zone });
    if (at) return { resetsAt: iso(at), matched: weekly[0] };
  }

  const clock = source.match(/(?:resets?|try again|available again|retry)\s+(?:at\s+|after\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?(?![\d.])/i);
  if (clock && (clock[2] != null || clock[3])) {
    const { hour, minute } = to24h(clock[1], clock[2], clock[3]?.replace(/\./g, ''));
    if (hour < 24 && minute < 60) {
      const at = nextClockTime(base, { hour, minute, timeZone: zone });
      if (at) return { resetsAt: iso(at), matched: clock[0] };
    }
  }
  return null;
}

function headerValue(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === 'function') return headers.get(name);
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) if (key.toLowerCase() === wanted) return value;
  return null;
}

/** Earliest known reset among the headers a provider error carried. */
function resetFromHeaders(headers, now) {
  const retryAfter = parseRetryAfter(headerValue(headers, 'retry-after'), now);
  if (retryAfter) return { resetsAt: retryAfter, from: 'Retry-After' };
  for (const name of ['x-ratelimit-reset', 'x-ratelimit-reset-requests', 'x-ratelimit-reset-tokens', 'ratelimit-reset']) {
    const value = headerValue(headers, name);
    if (value == null) continue;
    // "1m30s" / "6m0s" (OpenAI style) is a duration, not a number.
    if (/[a-z]/i.test(String(value)) && !/^\d{4}-/.test(String(value))) {
      const parsed = parseResetFromText(`retry in ${String(value).replace(/(\d)([a-z]+)/gi, '$1 $2 ')}`, now);
      if (parsed) return { resetsAt: parsed.resetsAt, from: name };
      continue;
    }
    const parsed = parseRateLimitReset(value, now);
    if (parsed) return { resetsAt: parsed, from: name };
  }
  return null;
}

/**
 * A provider error → a limit, or null when the error is something else.
 * Reads the structured fields `provider-errors.js` attaches (status, headers,
 * metadata) and falls back to the message for adapters that only give text.
 */
export function providerLimitFromError(error, { providerId = '', modelId = '', now = Date.now() } = {}) {
  if (!error) return null;
  if (error.name === 'AbortError') return null;
  const status = Number(error.status || error.statusCode || 0) || null;
  const message = String(error.message || error || '');
  const metadataText = error.metadata ? JSON.stringify(error.metadata) : '';
  const text = `${message} ${metadataText}`;

  let kind = null;
  if (status === 402 || /insufficient credits|out of credits|requires more credits|payment required|billing/i.test(text)) kind = 'quota';
  else if (status === 429) kind = /quota|per[- ]day|daily|credits/i.test(text) ? 'quota' : 'rate-limit';
  else if (status === 503 || status === 529 || /\boverloaded\b|over capacity|temporarily unavailable/i.test(text)) kind = 'overloaded';
  else if (/rate[- ]limit|too many requests|\b429\b/i.test(text)) kind = 'rate-limit';
  else if (/quota (?:exceeded|exhausted|reached)|resource_exhausted|usage limit/i.test(text)) kind = 'quota';
  if (!kind) return null;

  const fromHeaders = resetFromHeaders(error.headers, now)
    || resetFromHeaders(error.metadata?.headers, now);
  const fromText = fromHeaders ? null : parseResetFromText(text, now);
  const resetsAt = fromHeaders?.resetsAt || fromText?.resetsAt || null;

  let scope = providerId ? `provider:${providerId}` : 'provider:unknown';
  if (providerId === 'openrouter' || /openrouter/i.test(providerId)) {
    if (/free-models-per|free model/i.test(text)) scope = 'provider:openrouter:free';
    else if (kind === 'rate-limit' && /provider returned|upstream|rate-limited upstream/i.test(text) && modelId) scope = `model:${providerId}/${modelId}`;
  }
  return {
    kind,
    scope,
    resetsAt,
    resetKnown: !!resetsAt,
    detectedFrom: [
      status ? `HTTP ${status}` : null,
      fromHeaders ? `${fromHeaders.from}` : null,
      `"${message.slice(0, 200)}"`,
    ].filter(Boolean).join(' · '),
    signature: null,
  };
}

/**
 * A CLI agent's run → a limit, or null.
 *
 * `failed` says the run did not finish cleanly (non-zero exit, error event, or
 * a stream with no completion). Known signatures are checked either way —
 * some CLIs exit 0 after printing their limit notice — but the generic
 * fallback only applies to a failed run.
 */
export function agentLimitFromOutput({ agentId = '', agentModel = '', text = '', failed = false, now = Date.now() } = {}) {
  const tail = String(text || '').slice(-4000);
  if (!tail.trim()) return null;
  const signature = AGENT_LIMIT_SIGNATURES.find(item => item.agentId === agentId && item.pattern.test(tail))
    || (failed ? AGENT_LIMIT_SIGNATURES.find(item => item.agentId !== agentId && item.verified && item.pattern.test(tail)) : null);
  const generic = !signature && failed && GENERIC_LIMIT_PATTERN.test(tail);
  if (!signature && !generic) return null;
  const reset = parseResetFromText(tail, now);
  const kind = signature?.kind
    || (/quota|credits|resource_exhausted/i.test(tail) ? 'quota'
      : /overloaded/i.test(tail) ? 'overloaded'
        : /rate[- ]limit|too many requests|429/i.test(tail) ? 'rate-limit' : 'usage-window');
  return {
    kind,
    scope: `agent:${agentId || 'unknown'}`,
    resetsAt: reset?.resetsAt || null,
    resetKnown: !!reset,
    detectedFrom: signature
      ? `signature ${signature.id}${signature.verified ? '' : ' (unverified)'}${reset ? ` · "${reset.matched}"` : ''}`
      : `heuristic: failed run mentions a limit${reset ? ` · "${reset.matched}"` : ''}`,
    signature: signature?.id || null,
    heuristic: !signature,
    agentModel: agentModel || null,
  };
}

/** Normalise a model id for comparison: provider prefix, tags, dates and "-latest" dropped. */
export function normalizeModelId(id) {
  return String(id || '')
    .toLowerCase()
    .trim()
    .replace(/^.*\//, '')
    .replace(/:[a-z0-9-]+$/, '')
    .replace(/-(?:20\d{6}|\d{4}-\d{2}-\d{2})$/, '')
    .replace(/-latest$/, '')
    .replace(/\./g, '-');
}

/**
 * Does the model that answered match the contestant that was asked for?
 * Unknown on either side is NOT a mismatch — only a clearly different model is.
 * An alias without digits ("opus") matches a full id containing it as a token.
 */
export function modelMatches(requested, reported) {
  if (!requested || !reported) return true;
  const a = normalizeModelId(requested);
  const b = normalizeModelId(reported);
  if (!a || !b) return true;
  if (a === b || a.startsWith(b) || b.startsWith(a)) return true;
  if (!/\d/.test(a) && b.split(/[-_]/).includes(a)) return true;
  return false;
}

/** The limit a silent model substitution is parked as (spec 343 § 6). */
export function modelFallbackLimit({ scope, requested, reported, now = Date.now() }) {
  return {
    kind: 'model-fallback',
    scope,
    resetsAt: null,
    resetKnown: false,
    detectedFrom: `asked for ${requested}, answered by ${reported}`,
    signature: null,
    requested,
    reported,
    at: iso(nowMs(now)),
  };
}

/** Does a lane fall under a limit scope? (Holds apply account-wide, not only to the limited lane.) */
export function laneInScope(lane, scope) {
  if (!lane || !scope) return false;
  if (lane.backend === 'agent') {
    if (scope === `agent:${lane.agentId}`) return true;
    return scope.startsWith(`agent:${lane.agentId}/`) && modelMatches(scope.slice(`agent:${lane.agentId}/`.length), lane.agentModel || '');
  }
  if (scope === `provider:${lane.providerId}`) return true;
  if (scope === `model:${lane.providerId}/${lane.modelId}`) return true;
  if (scope === 'provider:openrouter:free') return lane.providerId === 'openrouter' && /:free$/.test(lane.modelId || '');
  return false;
}
