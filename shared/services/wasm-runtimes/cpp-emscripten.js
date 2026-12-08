// C++ runner on the Hub's emscripten lane (spec 347): real C++20 (threads,
// SIMD, exceptions, the standard library), compiled by serve.py's jailed build
// service with the Hub's own emsdk and run in a worker in this page.
//
// A cell can set build options in its first comment lines:
//   // @threads 4          size of the thread pool (auto-detected when omitted)
//   // @flags -O2 -ffast-math
//   // @args 1000000 fast  argv for main()
// <hub/lab.h> gives hub_now_ns() and hub_metric("name", value): metrics come
// back as a table under the output. Returns the runtimeManager RunResult shape.

import { buildNativeProject, runNativeBuild, describeBuild } from '../../forge/services/nativeLanes/client.js';

const RUN_TIMEOUT_MS = 60_000;
const AUTO_THREADS = 4;
const THREAD_USE = /\bstd::(j?thread|async)\b|\bpthread_create\b|<thread>|<future>/;

/** Read `// @threads`, `// @flags`, `// @args` from the leading comment block. */
export function cellBuildOptions(code) {
  const options = { threads: null, flags: [], args: [] };
  for (const raw of String(code || '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (!line.startsWith('//')) break;
    const m = line.match(/^\/\/\s*@(threads|flags|args)\b\s*(.*)$/);
    if (!m) continue;
    const value = m[2].trim();
    if (m[1] === 'threads') options.threads = Math.max(0, Math.min(16, parseInt(value, 10) || 0));
    else if (m[1] === 'flags') options.flags = value.split(/\s+/).filter(Boolean);
    else options.args = value.split(/\s+/).filter(Boolean);
  }
  if (options.threads === null) options.threads = THREAD_USE.test(code) ? AUTO_THREADS : 0;
  return options;
}

function failed(compileLog) {
  return { runtimeKind: 'wasm (emscripten)', compileSucceeded: false, runSucceeded: false, stdout: '', stderr: '', compileLog };
}

export async function runCppEmscripten(code, options = {}) {
  const settings = cellBuildOptions(code);
  options.onStatus?.('Compiling C++ (emscripten)…');
  const record = await buildNativeProject({ 'main.cpp': code }, {
    build: { threads: settings.threads, flags: settings.flags },
  });
  if (!record.ok) return failed(record.log || record.error || 'Compilation failed.');
  options.onStatus?.(`Running (${describeBuild(record)})…`);
  const run = await runNativeBuild(record, {
    args: settings.args,
    stdin: options.stdin || '',
    timeoutMs: Math.max(1000, (options.timeout || RUN_TIMEOUT_MS) - 500),
  });
  const warnings = (record.diagnostics || []).filter(d => d.severity === 'warning');
  let stderr = run.stderr || '';
  let ok = true;
  let problem = '';
  if (run.stopped) problem = run.stopped + (run.timedOut ? ' Is there a loop that never ends?' : '');
  else if (run.trap) problem = `Runtime error: ${run.trap}`;
  else if (run.exitCode !== 0 && run.exitCode !== null && run.exitCode !== undefined) problem = `The program exited with code ${run.exitCode}.`;
  if (problem) {
    ok = false;
    stderr = [run.stdout, stderr, problem].filter(Boolean).join('\n').replace(/\n{2,}/g, '\n');
  }
  return {
    runtimeKind: 'wasm (emscripten)',
    compileSucceeded: true,
    runSucceeded: ok,
    stdout: run.stdout || '',
    stderr,
    compileLog: warnings.length ? record.log : '',
    metrics: run.metrics || [],
    histograms: run.histograms || [],
    build: { key: record.key, cached: record.cached, ms: record.ms, flags: record.flags, summary: describeBuild(record) },
    runMs: run.durationMs,
  };
}
