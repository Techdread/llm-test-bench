// compile — build a multi-file C game project into WebAssembly with xcc.
//
// DOM-free and fetch-free: the caller supplies the toolchain bytes (the worker
// fetches them from shared/lib, node tests read them from disk), so the exact
// compile the player runs is the one the tests exercise.

import { MemFs, runWasi } from '../../../services/wasm-runtimes/wasi.js';
import {
  GF_API_VERSION, GF_FUNCTIONS, GF_HEADER, MATH_ADDENDUM, UNISTD_ADDENDUM, FORGE_AUDIO_XCC_SOURCE, missingFunctionHint,
} from './gfApi.js';
import { FORGE_AUDIO_HEADER } from './audio/api.js';

const AUDIO_XCC_SOURCE = '/usr/lib/forge_audio_xcc.c';

export const XCC_DIR = 'xcc/0.1.13-631e318';
export const XCC_LABEL = 'xcc 0.1.13 (WebAssembly)';

const PROJECT_ROOT = '/project';
const OUTPUT = '/tmp/game.wasm';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

// The WASI calls the runtime implements. A program importing anything else
// still runs; the import is stubbed to fail with ENOSYS.
export const WASI_SUPPORTED = Object.freeze(new Set([
  'args_sizes_get', 'args_get', 'environ_sizes_get', 'environ_get', 'fd_prestat_get', 'fd_prestat_dir_name',
  'path_open', 'fd_read', 'fd_write', 'fd_seek', 'fd_close', 'fd_filestat_get', 'path_filestat_get',
  'path_unlink_file', 'random_get', 'clock_time_get', 'proc_exit',
]));

// Folders whose .c files are not part of the game by default: they commonly
// hold a second main() (tests, generators, examples).
const EXCLUDED_DIRS = /^(?:tests?|tools|examples?|scripts|build)\//i;

function fromBase64(text) {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/**
 * @param {ArrayBuffer|Uint8Array} ccBytes   cc.wasm
 * @param {object} sysroot                   sysroot.json, parsed
 */
export async function createToolchain(ccBytes, sysroot) {
  const files = new Map(Object.entries(sysroot).map(([path, b64]) => [path, fromBase64(b64)]));
  const append = (path, text) => {
    const current = files.get(path) ? decoder.decode(files.get(path)) : '';
    files.set(path, encoder.encode(`${current}\n${text}`));
  };
  append('/usr/include/math.h', MATH_ADDENDUM);
  append('/usr/include/unistd.h', UNISTD_ADDENDUM);
  files.set('/usr/include/gf.h', encoder.encode(GF_HEADER));
  files.set('/usr/include/forge_audio.h', encoder.encode(FORGE_AUDIO_HEADER));
  files.set(AUDIO_XCC_SOURCE, encoder.encode(FORGE_AUDIO_XCC_SOURCE));
  return { cc: await WebAssembly.compile(ccBytes), files, label: XCC_LABEL };
}

const toBytes = (value) => (value instanceof Uint8Array ? value
  : value instanceof ArrayBuffer ? new Uint8Array(value)
    : encoder.encode(String(value ?? '')));

const cleanPath = (path) => String(path || '').replace(/^\.?\/+/, '').replace(/\\/g, '/');

/**
 * Which files are compiled, and which folders are searched for headers.
 * `build.sources` / `build.includeDirs` in forge-project.json override the
 * defaults (every .c outside test/tool folders; every folder holding a .h).
 */
export function selectSources(paths, build = null) {
  const all = paths.map(cleanPath);
  const declared = Array.isArray(build?.sources) ? build.sources.map(cleanPath).filter(Boolean) : [];
  const sources = declared.length
    ? declared
    : all.filter(path => /\.c$/i.test(path) && !EXCLUDED_DIRS.test(path)).sort();
  const includeDirs = new Set(['.']);
  for (const path of all) {
    if (!/\.h$/i.test(path)) continue;
    const slash = path.lastIndexOf('/');
    includeDirs.add(slash < 0 ? '.' : path.slice(0, slash));
  }
  for (const dir of Array.isArray(build?.includeDirs) ? build.includeDirs : []) {
    const clean = cleanPath(dir).replace(/\/+$/, '');
    if (clean) includeDirs.add(clean);
  }
  const missing = declared.filter(path => !all.includes(path));
  return { sources, includeDirs: [...includeDirs].sort(), missing };
}

// xcc reports `/project/src/main.c(18): message`, then the source line and a
// caret line. Keep the message, attach the code excerpt, drop the noise.
export function parseDiagnostics(log) {
  const lines = String(log || '').split('\n');
  const diagnostics = [];
  const pattern = new RegExp(`^(?:${PROJECT_ROOT}/)?(.+?)\\((\\d+)\\):\\s*(.*)$`);
  for (let i = 0; i < lines.length; i++) {
    const match = pattern.exec(lines[i]);
    if (!match) continue;
    const message = match[3].trim();
    const warning = /^warning\b/i.test(message) || /\bwarning:/i.test(message);
    const excerpt = [];
    while (i + 1 < lines.length && !pattern.test(lines[i + 1]) && excerpt.length < 2) excerpt.push(lines[++i]);
    diagnostics.push({
      path: match[1],
      line: Number(match[2]),
      severity: warning ? 'warning' : 'error',
      message: message.replace(/^warning:\s*/i, ''),
      excerpt: excerpt.join('\n').trimEnd(),
    });
  }
  return diagnostics;
}

const tidyLog = (text) => String(text || '').replaceAll(`${PROJECT_ROOT}/`, '').trimEnd();

/**
 * @param {object} toolchain   from createToolchain()
 * @param {Map<string, string|Uint8Array|ArrayBuffer>} projectFiles   project-relative path → contents
 * @param {{ build?: object }} [options]   the manifest's `build` block
 * @returns {Promise<{ ok, wasm?, log, diagnostics, command, sources, includeDirs, imports, compileMs, apiVersion }>}
 */
export async function compileCProject(toolchain, projectFiles, { build = null } = {}) {
  const started = Date.now();
  const paths = [...projectFiles.keys()];
  const { sources, includeDirs, missing } = selectSources(paths, build);
  const base = { sources, includeDirs, apiVersion: GF_API_VERSION, compiler: toolchain.label };
  const cflags = Array.isArray(build?.cflags)
    ? build.cflags.map(String).filter(flag => /^-(?:D[A-Za-z_][\w=]*|O[0-3s]?|std=[\w+]+|W[\w-]*)$/.test(flag))
    : [];
  const command = ['cc', ...cflags, ...includeDirs.map(dir => `-I${dir}`), '-o', 'game.wasm', ...sources].join(' ');
  const fail = (log, diagnostics = parseDiagnostics(log)) => ({
    ok: false, ...base, command, log, diagnostics, imports: [], compileMs: Date.now() - started,
  });

  if (missing.length) return fail(`forge-project.json build.sources lists missing files: ${missing.join(', ')}`, []);
  if (!sources.length) return fail('No .c source files to compile. A C game needs at least one .c file containing main().', []);

  const fs = new MemFs();
  for (const [path, bytes] of toolchain.files) fs.files.set(path, { data: bytes });
  for (const [path, contents] of projectFiles) fs.write(`${PROJECT_ROOT}/${cleanPath(path)}`, toBytes(contents));

  const args = [
    'cc', '-Wl,--allow-undefined', ...cflags,
    ...includeDirs.map(dir => `-I${dir === '.' ? PROJECT_ROOT : `${PROJECT_ROOT}/${dir}`}`),
    '-o', OUTPUT, ...sources.map(path => `${PROJECT_ROOT}/${path}`), AUDIO_XCC_SOURCE,
  ];
  const compiled = await runWasi(toolchain.cc, { args, fs, cwd: PROJECT_ROOT });
  if (compiled.exitCode !== 0) {
    const log = tidyLog(`${compiled.stderr}\n${compiled.stdout}`)
      || (compiled.trap ? `The compiler crashed: ${compiled.trap.message}` : 'Compilation failed.');
    return fail(log);
  }

  const wasm = fs.read(OUTPUT);
  let module;
  try {
    module = await WebAssembly.compile(wasm);
  } catch (error) {
    return fail(`The compiler produced an invalid module: ${error.message}`, []);
  }
  const imports = WebAssembly.Module.imports(module).map(({ module: from, name }) => `${from}.${name}`);
  const undefinedFunctions = WebAssembly.Module.imports(module)
    .filter(item => item.module === 'env' && !GF_FUNCTIONS.has(item.name))
    .map(item => item.name);
  if (undefinedFunctions.length) {
    const log = undefinedFunctions.map(name => `undefined function '${name}': ${missingFunctionHint(name)}`).join('\n');
    return {
      ...fail(log, undefinedFunctions.map(name => ({
        path: null, line: null, severity: 'error', message: `undefined function '${name}'`, hint: missingFunctionHint(name), excerpt: '',
      }))),
      imports,
    };
  }
  const warningLog = tidyLog(`${compiled.stderr}\n${compiled.stdout}`);
  return {
    ok: true, ...base, command, wasm, log: warningLog, diagnostics: parseDiagnostics(warningLog), imports,
    compileMs: Date.now() - started,
  };
}

/** Project files a running game can open with fopen (levels, data), not its sources. */
export function dataFilePaths(paths) {
  return paths.map(cleanPath).filter(path => !/\.(?:c|h|o|wasm)$/i.test(path)
    && !/^(?:forge\.json|forge-project\.json)$/.test(path) && !/(?:^|\/)Makefile$/.test(path));
}
