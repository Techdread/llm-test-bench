// client — the page side of the C game runtime: read a project, compile it,
// and run headless checks, each in a worker so the app never blocks.
//
// One worker stays warm for compiles. Every headless run gets its own worker,
// terminated when it finishes or times out: a game that loops without ever
// calling gf_present cannot be interrupted any other way.

import { readProjectTree } from '../previewer.js';
import { dataFilePaths } from './compile.js';
import { DEFAULT_FRAMES, DEFAULT_PROBE, asciiSketch, compareInputRuns } from './headless.js';
import { checkAudioProject, describeAudio } from './audio/check.js';

const WORKER_URL = new URL('./cgame.worker.js', import.meta.url);
const COMPILE_TIMEOUT_MS = 60_000;
const HEADLESS_TIMEOUT_MS = 30_000;

let compileWorker = null;
let nextId = 0;

function request(worker, message, transfer, timeoutMs, onTimeout) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const cleanup = () => {
      clearTimeout(timer);
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
    };
    const timer = setTimeout(() => {
      cleanup();
      onTimeout?.();
      reject(new Error(`timed out after ${Math.round(timeoutMs / 1000)} s`));
    }, timeoutMs);
    const onMessage = ({ data }) => {
      if (data?.id !== id) return;
      cleanup();
      if (data.ok) resolve(data.result);
      else reject(new Error(data.error));
    };
    const onError = (event) => {
      cleanup();
      reject(new Error(event.message || 'The C runtime worker failed to start.'));
    };
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    worker.postMessage({ ...message, id }, transfer);
  });
}

const fileBytes = async (file) => new Uint8Array(await file.arrayBuffer());

/**
 * Everything the runtime needs from a project directory (or from a Map of
 * File objects the caller already read).
 * @returns {Promise<{ files: Map<string, Uint8Array>, manifest: object|null, manifestError: string|null, paths: string[] }>}
 */
export async function readCGameProject(projectHandle, { files: given = null } = {}) {
  const tree = given || await readProjectTree(projectHandle);
  const files = new Map();
  for (const [path, file] of tree) {
    if (path === 'forge.json') continue;
    files.set(path, file instanceof Uint8Array ? file : await fileBytes(file));
  }
  let manifest = null;
  let manifestError = null;
  if (files.has('forge-project.json')) {
    try { manifest = JSON.parse(new TextDecoder().decode(files.get('forge-project.json'))); } catch (error) { manifestError = error.message; }
  }
  return { files, manifest, manifestError, paths: [...files.keys()].sort() };
}

/** Compile a project's C sources. Never throws for a compile error — that is a result. */
export async function compileCGame(files, { build = null, timeoutMs = COMPILE_TIMEOUT_MS } = {}) {
  if (!compileWorker) compileWorker = new Worker(WORKER_URL, { type: 'module' });
  const worker = compileWorker;
  try {
    return await request(worker, { type: 'compile', files: [...files], build }, [], timeoutMs, () => {
      worker.terminate();
      if (compileWorker === worker) compileWorker = null;
    });
  } catch (error) {
    if (compileWorker === worker && /failed to start/.test(error.message)) compileWorker = null;
    return {
      ok: false, log: `The C compiler did not finish: ${error.message}`, diagnostics: [], command: null,
      sources: [], includeDirs: [], imports: [],
    };
  }
}

/** Run a compiled game headless in a fresh worker. A timeout becomes a result, not a throw. */
export async function runCGameHeadlessInWorker(wasm, dataFiles, options = {}, { timeoutMs = HEADLESS_TIMEOUT_MS } = {}) {
  const worker = new Worker(WORKER_URL, { type: 'module' });
  try {
    return await request(worker, { type: 'headless', wasm, files: [...dataFiles], options }, [], timeoutMs);
  } catch (error) {
    return {
      exitCode: null, trap: null, timedOut: true, frames: 0, hashes: [], changedFrames: 0, texts: [], snapshots: [],
      stopped: null, stdout: '', stderr: '', initialized: false, lastFrame: null, lastStats: null, soundCount: 0,
      error: /timed out/.test(error.message)
        ? `The game ran for ${Math.round(timeoutMs / 1000)} s of real time without finishing its test frames. It is probably stuck in a loop that never calls gf_present() (or gf_sleep/usleep).`
        : error.message,
    };
  } finally {
    worker.terminate();
  }
}

/**
 * Compile, then run twice with the same seed — once untouched, once with the
 * input probe — so "responds to input" is measured, not guessed.
 */
export async function checkCGameProject(projectHandle, { files: given = null, frames = DEFAULT_FRAMES, seed = 1 } = {}) {
  const project = await readCGameProject(projectHandle, { files: given });
  const build = project.manifest?.build && typeof project.manifest.build === 'object' ? project.manifest.build : null;
  const compile = await compileCGame(project.files, { build });
  const report = { project: { paths: project.paths, manifestError: project.manifestError }, compile: withoutWasm(compile), idle: null, probed: null, input: null };
  report.audio = await checkAudioProject(project.files).catch(error => ({ error: error.message, paths: [], refs: { sfx: [], music: [] }, report: { sounds: [], songs: [] }, problems: [] }));
  if (!compile.ok) return report;
  const data = new Map(dataFilePaths(project.paths).map(path => [path, project.files.get(path)]));
  const options = { frames, seed, snapshotFrames: [1, Math.round(frames / 2)] };
  report.idle = await runCGameHeadlessInWorker(compile.wasm, data, { ...options, probe: [] });
  report.probed = await runCGameHeadlessInWorker(compile.wasm, data, { ...options, probe: DEFAULT_PROBE });
  if (report.idle.hashes?.length && report.probed.hashes?.length) report.input = compareInputRuns(report.idle, report.probed);
  return report;
}

function withoutWasm(compile) {
  const { wasm, ...rest } = compile;
  return { ...rest, wasmBytes: wasm ? wasm.length : 0 };
}

const pct = (value) => `${Math.round((value || 0) * 100)}%`;

/** What run_project hands back to a model: compact, actionable, no pictures. */
export function describeCGameReport(report) {
  const lines = [];
  const { compile } = report;
  lines.push(`COMPILE ${compile.ok ? 'ok' : 'FAILED'}: ${compile.command || 'cc (no command)'}`);
  if (!compile.ok) {
    lines.push(compile.log || 'no compiler output');
    lines.push('', 'Fix these, then call run_project again.');
    return lines.join('\n');
  }
  const warnings = (compile.diagnostics || []).filter(d => d.severity === 'warning');
  if (warnings.length) lines.push(`${warnings.length} warning(s):`, ...warnings.slice(0, 10).map(d => `  ${d.path}:${d.line}: ${d.message}`));

  const describeRun = (label, run) => {
    if (!run) return;
    lines.push('', `RUN (${label})`);
    if (run.error) { lines.push(`  ${run.error}`); return; }
    const ending = run.trap ? `CRASHED: ${run.trap}`
      : run.stopped ? 'still running when the test ended (good for a game)'
        : run.exitCode === null ? 'ended' : `exited with code ${run.exitCode}`;
    lines.push(`  ${ending}`);
    lines.push(`  screen: ${run.initialized ? `${run.width}x${run.height} "${run.title || ''}"` : 'gf_init was never called (text-only program)'}; frames presented ${run.frames}/${run.framesRequested}; frames that changed ${run.changedFrames}`);
    if (run.lastStats) lines.push(`  last frame: ${run.lastStats.distinctColors} colours, commonest colour covers ${pct(run.lastStats.dominantShare)}`);
    if (run.texts?.length) lines.push(`  gf_text drawn: ${run.texts.slice(0, 20).map(t => JSON.stringify(t)).join(', ')}`);
    if (run.soundCount) lines.push(`  sounds played: ${run.soundCount}`);
    if (run.stdout?.trim()) lines.push('  stdout:', ...run.stdout.trimEnd().split('\n').slice(-15).map(l => `    ${l}`));
    if (run.stderr?.trim()) lines.push('  stderr:', ...run.stderr.trimEnd().split('\n').slice(-15).map(l => `    ${l}`));
  };
  describeRun('no input', report.idle);
  describeRun('scripted input: Enter, Space, a click, arrows, WASD, Z/X', report.probed);
  if (report.input) {
    lines.push('', report.input.respondsToInput
      ? `INPUT: the screen responded to input (first difference at frame ${report.input.firstDifferentFrame}).`
      : 'INPUT: the screen was identical with and without input — keys are not read, or not acted on.');
  }
  const frame = report.probed?.lastFrame || report.idle?.lastFrame;
  if (frame) lines.push('', `LAST FRAME (scripted run), contrast-stretched luma sketch:`, asciiSketch(frame, 48));
  const audio = describeAudio(report.audio, report.probed?.audio);
  if (audio) lines.push(audio);
  return lines.join('\n');
}

/** For run_project: compile + both headless runs, as text. */
export async function runCGameForAgent(projectHandle, { seed = null } = {}) {
  const report = await checkCGameProject(projectHandle, { seed: Number.isFinite(seed) ? seed : 1 });
  return describeCGameReport(report);
}

/** A PNG of a headless frame (browser only), scaled up so it reads as a thumbnail. */
export async function frameToPng(frame, scale = 2) {
  if (!frame || typeof OffscreenCanvas === 'undefined') return null;
  const source = new OffscreenCanvas(frame.width, frame.height);
  source.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(frame.pixels.buffer, frame.pixels.byteOffset, frame.pixels.length * 4), frame.width, frame.height), 0, 0);
  const s = Math.max(1, Math.min(4, Math.floor(800 / frame.width) || 1, scale));
  const out = new OffscreenCanvas(frame.width * s, frame.height * s);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(source, 0, 0, out.width, out.height);
  return out.convertToBlob({ type: 'image/png' });
}
