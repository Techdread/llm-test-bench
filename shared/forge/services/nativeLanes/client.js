// nativeLanes client — talks to serve.py's /__native/* build service (spec 347)
// and runs what it builds.
//
//   const tools = await fetchNativeToolchains();
//   const built = await buildNativeProject({ 'src/main.cpp': source }, { build: { threads: 2 } });
//   if (built.ok) { const run = await runNativeBuild(built, { timeoutMs: 20000 }); }
//
// Needs serve.py (a plain static server 404s /__native/*). Every failure comes
// back as a result with a plain message; nothing here throws for a bad program.

export const NATIVE_PREFIX = '/__native';
const DEFAULT_RUN_TIMEOUT_MS = 30_000;

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const asBytes = (value) => (typeof value === 'string' ? new TextEncoder().encode(value) : value);

async function readJson(response) {
  const text = await response.text();
  try { return JSON.parse(text); } catch { return { ok: false, error: text.slice(0, 300) || `HTTP ${response.status}` }; }
}

const SERVER_MISSING = 'The native build service is not reachable. Start the hub with `python3 serve.py 8084` '
  + '(a plain static server has no /__native endpoints).';

/** What this machine can build with. { lanes: { 'wasm-emscripten': { available, reason, emcc } }, host } */
export async function fetchNativeToolchains({ refresh = false, fetchImpl = globalThis.fetch } = {}) {
  try {
    const response = await fetchImpl(`${NATIVE_PREFIX}/toolchains${refresh ? '?refresh=1' : ''}`);
    if (response.status === 404) return { reachable: false, error: SERVER_MISSING, lanes: {} };
    const body = await readJson(response);
    return response.ok ? { reachable: true, ...body } : { reachable: false, error: body.error || SERVER_MISSING, lanes: {} };
  } catch {
    return { reachable: false, error: SERVER_MISSING, lanes: {} };
  }
}

/**
 * Compile a project. `files`: Map or object of path → string | Uint8Array.
 * Resolves to the build record: { ok, key, log, diagnostics, sources, flags, cached, ms, artifacts }.
 */
export async function buildNativeProject(files, { runtime = 'wasm-emscripten', build = null, signal, fetchImpl = globalThis.fetch } = {}) {
  const entries = files instanceof Map ? [...files] : Object.entries(files || {});
  const payload = { runtime, build, files: Object.fromEntries(entries.map(([path, data]) => [path, toBase64(asBytes(data))])) };
  let response;
  try {
    response = await fetchImpl(`${NATIVE_PREFIX}/build`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    return { ok: false, error: SERVER_MISSING, log: SERVER_MISSING, diagnostics: [] };
  }
  if (response.status === 404) return { ok: false, error: SERVER_MISSING, log: SERVER_MISSING, diagnostics: [] };
  const body = await readJson(response);
  if (!body.log && body.error) body.log = body.error;
  return { diagnostics: [], ...body };
}

export function artifactUrl(buildRecord, name = 'program.mjs', origin = globalThis.location?.origin) {
  return new URL(`${NATIVE_PREFIX}/artifact/${buildRecord.key}/${name}`, origin).href;
}

/**
 * Run a successful build in a fresh worker (browser). Resolves to
 * { exitCode, trap, stdout, stderr, metrics, evidence, durationMs, timedOut }.
 */
export function runNativeBuild(buildRecord, { args = [], stdin = '', files = new Map(), evidence = [], timeoutMs = DEFAULT_RUN_TIMEOUT_MS, onOutput, signal } = {}) {
  if (!buildRecord?.ok || !buildRecord.key) {
    return Promise.resolve({ exitCode: null, trap: 'Nothing to run: the build failed.', stdout: '', stderr: '', metrics: [], evidence: {}, durationMs: 0 });
  }
  const worker = new Worker(new URL('./emrun.worker.js', import.meta.url), { type: 'module' });
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      worker.terminate();
      resolve(result);
    };
    const stopped = (why) => ({ exitCode: null, trap: null, stopped: why, stdout: '', stderr: '', metrics: [], evidence: {}, durationMs: timeoutMs, timedOut: why.startsWith('Timed out') });
    const timer = setTimeout(() => finish(stopped(`Timed out after ${Math.round(timeoutMs / 1000)} s: the program was still running.`)), timeoutMs);
    const onAbort = () => finish(stopped('Stopped.'));
    signal?.addEventListener('abort', onAbort);
    worker.onmessage = ({ data }) => {
      if (data.type === 'output') onOutput?.(data.fd, data.text);
      else if (data.type === 'done') finish({ ...data.result, timedOut: false });
      else if (data.type === 'fatal') finish({ exitCode: null, trap: data.message, stdout: '', stderr: '', metrics: [], evidence: {}, durationMs: 0, timedOut: false });
    };
    worker.onerror = (event) => finish({ exitCode: null, trap: event.message || 'The runner worker failed.', stdout: '', stderr: '', metrics: [], evidence: {}, durationMs: 0, timedOut: false });
    const fileList = (files instanceof Map ? [...files] : Object.entries(files)).map(([path, data]) => [path, asBytes(data)]);
    worker.postMessage({ type: 'run', url: artifactUrl(buildRecord), args, stdin, files: fileList, evidence });
  });
}

const HOST_LANES = new Set(['native-host', 'jvm-host']);
export const isHostLane = (lane) => HOST_LANES.has(lane);

/**
 * Run a host-lane build (native-host / jvm-host) on this machine, jailed and
 * pinned to the core pool: one cold run, then `repeats` timed runs.
 * Resolves to serve.py's run record:
 *   { ok, runs, cold, summary: [{metric, median, min, max, spreadPercent, unit, n}], coldMetrics,
 *     deterministic, evidence: {path: base64|null}, machine, warnings, stopped, error }
 * Aborting `signal` asks the server to kill the running program.
 */
export async function runHostBuild(buildRecord, {
  args = [], stdin = '', files = new Map(), evidence = [], repeats = 5, timeoutSec = 30, jvmFlags = [],
  signal, fetchImpl = globalThis.fetch,
} = {}) {
  if (!buildRecord?.ok || !buildRecord.key) return { ok: false, error: 'Nothing to run: the build failed.' };
  const runId = `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const entries = files instanceof Map ? [...files] : Object.entries(files || {});
  const onAbort = () => { fetchImpl(`${NATIVE_PREFIX}/cancel/${runId}`, { method: 'POST' }).catch(() => {}); };
  signal?.addEventListener('abort', onAbort);
  try {
    const response = await fetchImpl(`${NATIVE_PREFIX}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        key: buildRecord.key, runId, args, stdin, evidence, repeats, timeoutSec, jvmFlags,
        files: Object.fromEntries(entries.map(([path, data]) => [path, toBase64(asBytes(data))])),
      }),
    });
    if (response.status === 404 && !(await response.clone().text()).includes('build')) return { ok: false, error: SERVER_MISSING };
    return readJson(response);
  } catch {
    return { ok: false, error: SERVER_MISSING };
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}

/** What went wrong with a host run, in one line (or '' when it ran cleanly). */
export function hostRunProblem(result) {
  if (!result) return 'no result';
  if (result.error) return result.error;
  if (result.stopped) return result.stopped;
  const last = result.runs?.length ? result.runs[result.runs.length - 1] : result.cold;
  if (!last) return 'the program did not run';
  if (last.timedOut) return 'Timed out: the program was still running at the time limit. Is there a loop that never ends?';
  if (last.signal) return `The program was stopped by ${last.signal}${last.signalMeaning ? ` — ${last.signalMeaning}` : ''}.`;
  if (last.exitCode !== 0) return `The program exited with code ${last.exitCode}.`;
  return '';
}

/** One-line summary of a build for logs and model reports. */
export function describeBuild(record) {
  if (!record) return 'no build';
  if (!record.ok) {
    const errors = (record.diagnostics || []).filter(d => d.severity === 'error');
    const first = errors[0];
    return first
      ? `COMPILE FAILED (${errors.length} error${errors.length === 1 ? '' : 's'}): ${first.path ? `${first.path}:${first.line}:${first.column}: ` : ''}${first.message}`
      : `COMPILE FAILED: ${(record.error || record.log || '').split('\n')[0]}`;
  }
  const f = record.flags || {};
  const tail = `${record.cached ? ' (cached)' : ''} in ${record.ms} ms`;
  if (record.lane === 'jvm-host') {
    return `compiled ${record.sources?.length || 0} Java file(s) with ${(record.toolchain?.javac || 'javac')}, main class ${record.main}${tail}`;
  }
  if (record.lane === 'native-host') {
    const gxx = (record.toolchain?.gxx || 'g++').replace(/^g\+\+ \(.*?\) /, 'g++ ');
    return `compiled ${record.sources?.length || 0} file(s) natively with ${gxx} ${f.opt || ''} ${f.march || ''} ${f.cxxStd || ''}${tail}`;
  }
  return `compiled ${record.sources?.length || 0} file(s) with ${record.toolchain?.version ? `emscripten ${record.toolchain.version}` : 'emscripten'} `
    + `${f.opt || ''} ${f.cxxStd || ''}${f.threads ? `, ${f.threads} threads` : ''}${tail}`;
}
