// Host-lane runners (spec 347 phase 2): C++ with g++ -O3 -march=native and Java
// on the machine's own JVM, compiled and run by serve.py's build service inside
// a jail, pinned to the core pool, one cold run plus timed repeats.
//
// Cell options in the first comment lines:
//   C++:  // @flags -O2 -ffast-math   // @args 1000000   // @repeats 5
//   Java: // @jvm -Xmx2g -XX:+UseZGC   // @args 1000000   // @repeats 5
// Returns the runtimeManager RunResult shape, plus metricSummary, histograms
// and runInfo for Notebook Lab's tables and charts.

import { buildNativeProject, runHostBuild, hostRunProblem, describeBuild } from '../../forge/services/nativeLanes/client.js';
import { runInfoText } from '../../forge/services/nativeLanes/report.js';

const DEFAULT_REPEATS = 3;
const RUN_TIMEOUT_SEC = 60;

/** Read `// @key value` lines from the leading comment block. */
export function cellDirectives(code) {
  const found = {};
  for (const raw of String(code || '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (!line.startsWith('//')) break;
    const m = line.match(/^\/\/\s*@([a-z]+)\b\s*(.*)$/);
    if (m) found[m[1]] = m[2].trim();
  }
  const words = (key) => (found[key] ? found[key].split(/\s+/).filter(Boolean) : []);
  const repeats = parseInt(found.repeats, 10);
  return {
    flags: words('flags'),
    args: words('args'),
    jvm: words('jvm'),
    lane: found.lane || null,
    threads: found.threads,
    repeats: Number.isFinite(repeats) ? Math.max(1, Math.min(50, repeats)) : DEFAULT_REPEATS,
  };
}

const TYPE = '(?:class|interface|enum|record)';
/** File name and main class for a single-file Java cell. */
export function javaLayout(code) {
  const pkg = (code.match(/^\s*package\s+([\w.]+)\s*;/m) || [])[1] || '';
  const publicType = (code.match(new RegExp(`\\bpublic\\s+(?:final\\s+|abstract\\s+|sealed\\s+|non-sealed\\s+|strictfp\\s+)*${TYPE}\\s+(\\w+)`)) || [])[1];
  const mainHolder = (() => {
    const at = code.search(/\bstatic\s+(?:public\s+)?void\s+main\s*\(|\bpublic\s+static\s+void\s+main\s*\(/);
    if (at < 0) return null;
    const before = code.slice(0, at);
    const types = [...before.matchAll(new RegExp(`\\b${TYPE}\\s+(\\w+)`, 'g'))];
    return types.length ? types[types.length - 1][1] : null;
  })();
  const fileType = publicType || mainHolder || 'Main';
  const mainClass = mainHolder || publicType || 'Main';
  const dir = pkg ? `${pkg.replace(/\./g, '/')}/` : '';
  return { path: `${dir}${fileType}.java`, main: pkg ? `${pkg}.${mainClass}` : mainClass };
}

function compileFailure(runtimeKind, record) {
  return { runtimeKind, compileSucceeded: false, runSucceeded: false, stdout: '', stderr: '', compileLog: record.log || record.error || 'Compilation failed.' };
}

function toRunResult(runtimeKind, record, result) {
  const problem = hostRunProblem(result);
  const last = result.runs?.length ? result.runs[result.runs.length - 1] : result.cold;
  const stdout = last?.stdout || '';
  let stderr = last?.stderr || '';
  if (problem) stderr = [stdout, stderr, problem].filter(Boolean).join('\n').replace(/\n{2,}/g, '\n');
  const warnings = (record.diagnostics || []).filter(d => d.severity === 'warning');
  return {
    runtimeKind,
    compileSucceeded: true,
    runSucceeded: !problem,
    stdout,
    stderr,
    compileLog: warnings.length ? record.log : '',
    metricSummary: result.summary || [],
    histograms: last?.histograms || [],
    runInfo: result.error ? '' : runInfoText(result, record),
    build: { key: record.key, cached: record.cached, ms: record.ms, lane: record.lane, summary: describeBuild(record) },
  };
}

async function buildAndRun(runtimeKind, files, build, directives, options, jvmFlags = []) {
  options.onStatus?.(`Compiling (${runtimeKind})…`);
  const record = await buildNativeProject(files, { runtime: build.runtime, build: build.spec });
  if (!record.ok) return compileFailure(runtimeKind, record);
  options.onStatus?.(`Running on this machine: 1 cold + ${directives.repeats} timed run(s)…`);
  const result = await runHostBuild(record, {
    args: directives.args,
    stdin: options.stdin || '',
    repeats: directives.repeats,
    timeoutSec: RUN_TIMEOUT_SEC,
    jvmFlags,
  });
  return toRunResult(runtimeKind, record, result);
}

export function runCppHost(code, options = {}) {
  const directives = cellDirectives(code);
  return buildAndRun('native (g++, this machine)', { 'main.cpp': code },
    { runtime: 'native-host', spec: { flags: directives.flags } }, directives, options);
}

export function runJavaHost(code, options = {}) {
  const directives = cellDirectives(code);
  const layout = javaLayout(code);
  return buildAndRun('native (OpenJDK, this machine)', { [layout.path]: code },
    { runtime: 'jvm-host', spec: { main: layout.main } }, directives, options, directives.jvm);
}
