// agentTerminalClient — the browser side of serve.py's /__term/* (spec 349):
// real terminals for Claude Code, Codex, Antigravity and a plain Shell.
//
// DOM-free: the request helpers take a `fetchImpl` (default: the page's fetch,
// looked up at call time), and everything else is pure: key-bar sequences,
// sticky modifiers, layout and labels. The terminal itself is
// shared/components/AgentTerminal.js.

const BASE = '/__term';

async function call(path, { method = 'GET', body, fetchImpl } = {}) {
  const doFetch = fetchImpl || globalThis.fetch;
  const res = await doFetch(BASE + path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  let json = null;
  try { json = await res.json(); } catch { /* not JSON: a 404 page from the wrong server */ }
  if (!res.ok) {
    const why = json?.error || (res.status === 404
      ? 'This server has no terminal service: start the hub with `python3 serve.py 8084`.'
      : `HTTP ${res.status}`);
    const err = new Error(why);
    err.status = res.status;
    throw err;
  }
  return json;
}

export const terminalStatus = (o) => call('/status', o);
export const liveSessions = (o) => call('/sessions', o).then(r => r.sessions || []);
export const sessionHistory = ({ hidden = false, limit = 200, ...o } = {}) =>
  call(`/history?limit=${limit}${hidden ? '&hidden=1' : ''}`, o).then(r => r.sessions || []);
export const createSession = (options, o) => call('/sessions', { method: 'POST', body: options, ...o });
export const browseFolders = (path, o) => call(`/browse${path ? `?path=${encodeURIComponent(path)}` : ''}`, o);
export const setAllowedFolders = ({ add, remove }, o) => call('/folders', { method: 'POST', body: { add, remove }, ...o });
export const hideSession = (id, hidden = true, o) => call(`/${encodeURIComponent(id)}/hide`, { method: 'POST', body: { hidden }, ...o });
/** pause | resume | stop | claim | resize | input | record-input */
export const sessionAction = (id, action, body = {}, o) =>
  call(`/${encodeURIComponent(id)}/${action}`, { method: 'POST', body, ...o });
export const streamUrl = (id, { from = 0, client = '' } = {}) =>
  `${BASE}/${encodeURIComponent(id)}/stream?from=${from}&client=${encodeURIComponent(client)}`;
export const castUrl = (id) => `${BASE}/${encodeURIComponent(id)}/cast`;

// ── The key bar (the Quest keyboard has none of these) ──────────────────────

/** Keys the CLIs' TUIs need, as the bytes a terminal sends. */
export const KEY_BAR = [
  { id: 'esc', label: 'Esc', seq: '\x1b', title: 'Escape: cancel, close a menu' },
  { id: 'tab', label: 'Tab', seq: '\t', title: 'Tab: complete' },
  { id: 'stab', label: '⇧Tab', seq: '\x1b[Z', title: 'Shift+Tab: switch mode (Claude Code: plan / accept edits)' },
  { id: 'ctrl', label: 'Ctrl', sticky: 'ctrl', title: 'Ctrl: applies to the next key you type' },
  { id: 'alt', label: 'Alt', sticky: 'alt', title: 'Alt: applies to the next key you type' },
  { id: 'up', label: '↑', seq: '\x1b[A', title: 'Up: previous choice or history' },
  { id: 'down', label: '↓', seq: '\x1b[B', title: 'Down: next choice' },
  { id: 'left', label: '←', seq: '\x1b[D', title: 'Left' },
  { id: 'right', label: '→', seq: '\x1b[C', title: 'Right' },
  { id: 'pgup', label: 'PgUp', seq: '\x1b[5~', title: 'Page up' },
  { id: 'pgdn', label: 'PgDn', seq: '\x1b[6~', title: 'Page down' },
  { id: 'ctrlc', label: '^C', seq: '\x03', title: 'Ctrl+C: interrupt' },
  { id: 'ctrld', label: '^D', seq: '\x04', title: 'Ctrl+D: end of input' },
  { id: 'slash', label: '/', seq: '/', title: 'Slash: start a / command' },
  { id: 'enter', label: '⏎', seq: '\r', title: 'Enter' },
];

/** Apply sticky Ctrl/Alt to typed data (only the first character is modified). */
export function withModifiers(data, { ctrl = false, alt = false } = {}) {
  if (!data || (!ctrl && !alt)) return data;
  let first = data[0];
  const rest = data.slice(1);
  if (ctrl) {
    const code = first.toUpperCase().charCodeAt(0);
    if (code >= 64 && code <= 95) first = String.fromCharCode(code - 64);   // @, A–Z, [ \ ] ^ _
    else if (first === ' ') first = '\x00';
    else if (first === '?') first = '\x7f';
  }
  return (alt ? '\x1b' : '') + first + rest;
}

// ── Layout and labels ───────────────────────────────────────────────────────

export const isHeadset = (userAgent = '') => /OculusBrowser|Quest|Pico/i.test(userAgent);

/** Split panes on a wide desk screen; one pane at a time on a narrow or headset screen. */
export function layoutFor({ width = 1400, userAgent = '', preferred = null } = {}) {
  if (preferred === 'split' || preferred === 'tabs') return preferred;
  return width < 1000 || isHeadset(userAgent) ? 'tabs' : 'split';
}

export const defaultFontSize = ({ userAgent = '' } = {}) => (isHeadset(userAgent) ? 17 : 14);

export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`;
}

/** "exited (status 3)", "stopped (SIGHUP)", "running", "lost (the hub restarted)" … */
export function describeEnd(session) {
  if (!session) return '';
  if (session.state === 'running' || session.state === 'starting') return session.paused ? 'paused' : 'running';
  if (session.state === 'lost') return 'lost (the hub restarted while it ran)';
  if (session.signal) return `ended by ${session.signal}`;
  if (session.exitCode === 0) return 'finished';
  if (session.exitCode != null) return `exited (status ${session.exitCode})`;
  return session.state || '';
}

/** The last path part, for a pane header (the full path goes in its tooltip). */
export const folderName = (p = '') => String(p).replace(/\/+$/, '').split('/').pop() || p;

/** Folder relative to the data root, for lists: "game-forge-v2/projects/…" or the absolute path. */
export function shortFolder(p, dataRoot) {
  const root = String(dataRoot || '').replace(/\/+$/, '');
  const path = String(p || '').replace(/\/+$/, '') || p || '';
  if (root && path === root) return 'data root';
  if (root && path.startsWith(root + '/')) return path.slice(root.length + 1);
  return p || '';
}

/** One line describing what launches: "Codex · gpt-6.2-sol · high". */
export function sessionLabel(session) {
  if (!session) return '';
  return [session.label || session.agent, session.model, session.effort].filter(Boolean).join(' · ');
}

// ── Transcripts, recordings, compares (phases 2–3) ──────────────────────────

/** What the agent did, from its own log. {found:false, reason} until it has written one. */
export const getTranscript = (id, { summary = false, ...o } = {}) =>
  call(`/${encodeURIComponent(id)}/transcript${summary ? '?summary=1' : ''}`, o);
export const getSessionRecord = (id, o) => call(`/${encodeURIComponent(id)}/session`, o);
export const createCompare = (payload, o) => call('/compare', { method: 'POST', body: payload, ...o });
export const listCompares = (o) => call('/compares', o).then(r => r.compares || []);
export const getCompare = (id, o) => call(`/compare/${encodeURIComponent(id)}`, o);
export const getCompareDiff = (id, lane, path, o) =>
  call(`/compare/${encodeURIComponent(id)}/diff?lane=${lane}&path=${encodeURIComponent(path)}`, o);

/** An asciicast v2 recording -> { header, events: [[seconds, 'o'|'i'|'r'|'m', data]], duration }. */
export function parseCast(text) {
  const lines = String(text || '').split('\n').filter(Boolean);
  let header = {};
  const events = [];
  for (let i = 0; i < lines.length; i++) {
    let row;
    try { row = JSON.parse(lines[i]); } catch { continue; }
    if (i === 0 && row && !Array.isArray(row)) { header = row; continue; }
    if (Array.isArray(row) && row.length >= 3 && typeof row[0] === 'number') events.push(row);
  }
  return { header, events, duration: events.length ? events[events.length - 1][0] : 0 };
}

/** Index of the first event after `seconds` (events are in time order). */
export function castIndexAt(events, seconds) {
  let lo = 0, hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid][0] <= seconds) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** Seconds into a recording for a transcript event's ISO time (null if unknown). */
export function secondsInto(header, iso) {
  const at = Date.parse(iso || '');
  if (!header?.timestamp || Number.isNaN(at)) return null;
  return Math.max(0, at / 1000 - header.timestamp);
}

export function formatCount(n) {
  const v = Number(n) || 0;
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(v >= 1e4 ? 0 : 1)}k`;
  return String(v);
}

/** "1.2k in · 340 out · 68k cached" — input is the uncached part for every agent. */
export function describeTokens(t) {
  if (!t) return '';
  const parts = [`${formatCount(t.input)} in`, `${formatCount(t.output)} out`];
  const cached = (t.cacheRead || 0) + (t.cacheWrite || 0);
  if (cached) parts.push(`${formatCount(cached)} cached`);
  return parts.join(' · ');
}

/** One line for a pane header: tokens, tool calls, files. */
export function describeSummary(s) {
  if (!s) return '';
  const bits = [describeTokens(s.tokens)];
  if (s.toolCalls) bits.push(`${s.toolCalls} tool call${s.toolCalls === 1 ? '' : 's'}`);
  if (s.files?.length) bits.push(`${s.files.length} file${s.files.length === 1 ? '' : 's'}`);
  if (s.errors) bits.push(`${s.errors} failed`);
  return bits.filter(Boolean).join(' · ');
}

/** The transcript as plain text for the AI Coach (newest material kept when it must be cut). */
export function transcriptForCoach(transcript, session, maxChars = 24000) {
  if (!transcript?.found) return 'No agent log was found for this session.';
  const s = transcript.summary || {};
  const head = [
    `Agent: ${session?.label || transcript.agent} ${session?.version || ''}`.trim(),
    `Model: ${(s.models || []).join(', ') || session?.model || 'default'}${session?.effort ? ` (effort ${session.effort})` : ''}`,
    `Folder: ${session?.cwd || ''}`,
    `Duration: ${s.seconds ?? '?'} s · Tokens: ${describeTokens(s.tokens)} · Tool calls: ${s.toolCalls} · Failed: ${s.errors}`,
    `Files changed by file tools: ${(s.files || []).map(f => `${f.path} (${f.ops.join('/')})`).join(', ') || 'none'}`,
  ].join('\n');
  const body = (transcript.events || []).map((e) => {
    switch (e.kind) {
      case 'prompt': return `USER: ${e.text}`;
      case 'reply': return `AGENT: ${e.text}`;
      case 'thinking': return e.text ? `THINKING: ${e.text.slice(0, 800)}` : '';
      case 'shell': return `SHELL${e.exitCode != null ? ` (exit ${e.exitCode})` : ''}: ${e.command}${e.output ? `\n  → ${e.output.slice(0, 600)}` : ''}`;
      case 'file': return `FILE ${e.op}: ${e.path}${e.diff ? `\n${e.diff.slice(0, 800)}` : ''}`;
      case 'tool': return `TOOL ${e.name}${e.ok === false ? ' (failed)' : ''}: ${e.input}${e.output ? `\n  → ${e.output.slice(0, 400)}` : ''}`;
      default: return '';
    }
  }).filter(Boolean).join('\n\n');
  const room = maxChars - head.length - 200;
  const kept = body.length > room ? `[… earlier part cut …]\n${body.slice(body.length - room)}` : body;
  return `${head}\n\n${kept}`;
}
