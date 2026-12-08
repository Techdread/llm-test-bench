// emrun — run one program built by the Hub's emscripten lane (spec 347).
//
// DOM-free: the browser worker (emrun.worker.js) and node tests both call
// runEmscriptenModule with the program's module factory. The build service
// always links with MODULARIZE + EXPORT_ES6 + INVOKE_RUN=0 + EXIT_RUNTIME and
// exports FS and callMain (native_lanes.py EMSCRIPTEN_LINK), which is what
// lets this file mount input files, run main() with arguments, and read the
// declared evidence files back after exit.

export const METRIC_PREFIX = '\u001ehub ';
const MAX_STREAM_CHARS = 400_000;

/** Split `\x1ehub {json}` metric and histogram lines out of program output. */
export function splitMetrics(text) {
  const metrics = [];
  const histograms = [];
  const kept = [];
  for (const line of String(text || '').split('\n')) {
    if (line.startsWith(METRIC_PREFIX)) {
      try {
        const parsed = JSON.parse(line.slice(METRIC_PREFIX.length));
        if (parsed && typeof parsed.metric === 'string') { metrics.push(parsed); continue; }
        if (parsed && typeof parsed.histogram === 'string') { histograms.push(parsed); continue; }
      } catch { /* not ours after all: keep it visible */ }
    }
    kept.push(line);
  }
  return { text: kept.join('\n'), metrics, histograms };
}

function capped() {
  let text = '';
  let dropped = 0;
  return {
    add(line) {
      if (text.length < MAX_STREAM_CHARS) text += line + '\n';
      else dropped += line.length + 1;
    },
    value() {
      return dropped ? `${text}… [${dropped} more characters not kept]\n` : text;
    },
  };
}

function mkdirs(FS, path) {
  const parts = path.split('/').slice(0, -1);
  let at = '';
  for (const part of parts) {
    at = at ? `${at}/${part}` : part;
    try { FS.mkdir(at); } catch { /* exists */ }
  }
}

/**
 * @param {Function} factory  the program's default export (from program.mjs)
 * @param {object} options
 *   args: string[]             argv after the program name
 *   stdin: string              all of stdin (EOF after it)
 *   files: Map|Object          input files mounted at their relative paths (cwd is /)
 *   evidence: string[]         paths to read back after exit
 *   onOutput(fd, line)         streamed output (metric lines included, raw)
 *   locateFile(path, prefix)   where program.wasm lives (browser: next to program.mjs)
 * @returns {{exitCode, trap, stdout, stderr, metrics, evidence, durationMs, startMs}}
 */
export async function runEmscriptenModule(factory, options = {}) {
  const stdout = capped();
  const stderr = capped();
  const stdinBytes = new TextEncoder().encode(options.stdin || '');
  let stdinAt = 0;
  let exitCode = null;
  const t0 = performance.now();
  let module;
  try {
    module = await factory({
      print: (line) => { stdout.add(line); options.onOutput?.(1, line); },
      printErr: (line) => { stderr.add(line); options.onOutput?.(2, line); },
      stdin: () => (stdinAt < stdinBytes.length ? stdinBytes[stdinAt++] : null),
      // Emscripten's default quit() sets process.exitCode under node, which
      // would mark a test run failed whenever a program returned non-zero.
      quit: (status, toThrow) => { exitCode = status; throw toThrow; },
      onExit: (status) => { exitCode = status; },
      ...(options.locateFile ? { locateFile: options.locateFile } : {}),
    });
  } catch (error) {
    return { exitCode: null, trap: `The program failed to start: ${error?.message || error}`, stdout: '', stderr: stderr.value(), metrics: [], evidence: {}, durationMs: 0 };
  }
  const FS = module.FS;
  const files = options.files instanceof Map ? options.files : new Map(Object.entries(options.files || {}));
  for (const [path, data] of files) {
    mkdirs(FS, path);
    FS.writeFile(path, typeof data === 'string' ? new TextEncoder().encode(data) : data);
  }
  // A program writing its declared evidence (out/summary.txt) needs the folder.
  for (const path of options.evidence || []) mkdirs(FS, path);
  let trap = null;
  const startMs = performance.now();
  try {
    const returned = module.callMain(options.args || []);
    if (exitCode === null && typeof returned === 'number') exitCode = returned;
  } catch (error) {
    if (error && (error.name === 'ExitStatus' || typeof error.status === 'number')) {
      exitCode = error.status ?? exitCode;
    } else if (error === 'unwind') {
      // emscripten_exit_with_live_runtime / a main that returns into the loop
    } else {
      trap = explainTrap(error);
    }
  }
  const durationMs = performance.now() - startMs;
  const evidence = {};
  for (const path of options.evidence || []) {
    try { evidence[path] = FS.readFile(path); } catch { evidence[path] = null; }
  }
  const out = splitMetrics(stdout.value());
  return {
    exitCode,
    trap,
    stdout: out.text,
    stderr: stderr.value(),
    metrics: out.metrics,
    histograms: out.histograms,
    evidence,
    durationMs,
    startupMs: startMs - t0,
  };
}

export function explainTrap(error) {
  const message = error?.message || String(error);
  if (/out of bounds/i.test(message)) return `${message} — a read or write past the end of a buffer, or through a bad pointer.`;
  if (/unreachable/i.test(message)) return `${message} — usually abort(), a failed assert, or undefined behaviour the compiler turned into a trap.`;
  if (/divide by zero|integer divide/i.test(message)) return `${message} — an integer division by zero.`;
  if (/call stack/i.test(message)) return `${message} — recursion too deep (the stack is small in WebAssembly), or never ending.`;
  if (/OOM|memory/i.test(message)) return `${message} — the program ran out of memory.`;
  return message;
}
