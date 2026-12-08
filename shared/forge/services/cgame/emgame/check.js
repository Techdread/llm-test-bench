// check — compile a wasm-game C project and boot it in a hidden page of this
// browser tab, so the validator and a model's run_project see what the player
// would: crashes, a frozen loop, a blank or static canvas, input that does
// nothing. Browser only (it needs a document for the iframe).
//
// The game cannot run in a worker (SDL, GLFW and WebGL need the DOM), so the
// boot is an iframe; a game that never yields freezes that frame's event loop,
// which shows up here as pings that stop being answered.

import { readCGameProject } from '../client.js';
import { buildEmGamePreview } from './preview.js';
import { describeEmGameReport, emGameIssues } from './report.js';
import { checkAudioProject } from '../audio/check.js';

const BOOT_TIMEOUT_MS = 20_000;   // load + compile the wasm + reach main
const SETTLE_MS = 2000;           // untouched, before the input probe
const STUCK_MS = 4000;            // no answer to a ping for this long = frozen

const KEY = (code, key, keyCode) => ({ code, key, keyCode });
const PROBE_KEYS = [
  KEY('Enter', 'Enter', 13), KEY('Space', ' ', 32),
  KEY('ArrowRight', 'ArrowRight', 39), KEY('ArrowLeft', 'ArrowLeft', 37), KEY('ArrowUp', 'ArrowUp', 38), KEY('ArrowDown', 'ArrowDown', 40),
  KEY('KeyD', 'd', 68), KEY('KeyA', 'a', 65), KEY('KeyW', 'w', 87), KEY('KeyS', 's', 83),
  KEY('KeyZ', 'z', 90), KEY('KeyX', 'x', 88), KEY('Enter', 'Enter', 13), KEY('Escape', 'Escape', 27),
];

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function frameChannel(frame) {
  let nextId = 0;
  const waiting = new Map();
  const status = [];
  const onMessage = (event) => {
    if (event.source !== frame.contentWindow) return;
    const data = event.data;
    if (!data || data.source !== 'emgame') return;
    if (data.type === 'reply' && waiting.has(data.id)) { waiting.get(data.id)(data); waiting.delete(data.id); }
    else if (data.type === 'status') status.push(data);
  };
  window.addEventListener('message', onMessage);
  const ask = (type, extra = {}, timeoutMs = STUCK_MS) => new Promise((resolve) => {
    const id = ++nextId;
    const timer = setTimeout(() => { waiting.delete(id); resolve(null); }, timeoutMs);
    waiting.set(id, (data) => { clearTimeout(timer); resolve(data); });
    frame.contentWindow?.postMessage({ source: 'emgame-probe', id, type, ...extra }, '*');
  });
  return { ask, status, close: () => window.removeEventListener('message', onMessage) };
}

/** Boot a built preview page hidden in this document and probe it. */
export async function bootEmGame(url, { signal } = {}) {
  if (typeof document === 'undefined') return null;
  const frame = document.createElement('iframe');
  // No allow-same-origin: an opaque-origin frame gets its own process, so a
  // game stuck in a loop freezes only itself and the pings below time out.
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  // On screen and not fully transparent (Chrome throttles an opacity-0
  // cross-origin frame to a few frames a second), but invisible and inert.
  Object.assign(frame.style, { position: 'fixed', left: '0', top: '0', width: '640px', height: '520px', opacity: '0.01', pointerEvents: 'none', zIndex: '-1', border: '0' });
  const result = { started: false, stuck: false, loadError: null, errors: [], exitCode: null, frames: 0, stdout: '', stderr: '', samples: [] };
  const channel = frameChannel(frame);
  document.body.append(frame);
  frame.src = url;
  const take = async (label) => {
    const reply = await channel.ask('sample');
    if (!reply) { result.stuck = true; return null; }
    result.samples.push({ label, at: reply.elapsedMs, sample: reply.sample });
    Object.assign(result, { frames: reply.frames, stdout: reply.stdout, stderr: reply.stderr, exitCode: reply.exitCode, audio: reply.audio || null });
    result.errors = reply.errors || [];
    return reply;
  };
  try {
    const deadline = Date.now() + BOOT_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      const error = channel.status.find(s => s.phase === 'error');
      if (error) { result.errors = [error.error]; break; }
      if (channel.status.some(s => s.phase === 'running' || s.phase === 'exited')) { result.started = true; break; }
      await sleep(100);
    }
    if (!result.started && !result.errors.length) {
      const ping = await channel.ask('ping', {}, 1500);
      if (!ping) result.stuck = true;
      else result.loadError = `The game did not reach main() within ${BOOT_TIMEOUT_MS / 1000} s (last state: ${ping.phase}).`;
    }
    if (result.started) {
      await sleep(300);
      if (await take('start')) {
        await sleep(SETTLE_MS);
        if (await take('before-input')) {
          // Clicks first (a title screen may wait for one), then each key pressed and released.
          await channel.ask('input', { events: [{ kind: 'mouse', type: 'mousedown', x: 0.5, y: 0.5 }, { kind: 'mouse', type: 'mouseup', x: 0.5, y: 0.5 }] });
          for (const key of PROBE_KEYS) {
            if (!(await channel.ask('input', { events: [{ kind: 'key', down: true, ...key }] }))) { result.stuck = true; break; }
            await sleep(120);
            await channel.ask('input', { events: [{ kind: 'key', down: false, ...key }] });
            await sleep(60);
          }
          if (!result.stuck) {
            // Hold right for a moment: movement is usually held, not tapped.
            await channel.ask('input', { events: [{ kind: 'key', down: true, ...PROBE_KEYS[2] }] });
            await sleep(500);
            await channel.ask('input', { events: [{ kind: 'key', down: false, ...PROBE_KEYS[2] }] });
            await sleep(200);
            await take('after-input');
            const shot = await channel.ask('screenshot');
            if (shot?.dataUrl) {
              try { result.screenshot = await (await fetch(shot.dataUrl)).blob(); } catch { result.screenshot = null; }
            }
          }
        }
      }
    }
    const late = channel.status.find(s => s.phase === 'error');
    if (late && !result.errors.includes(late.error)) result.errors.push(late.error);
    return result;
  } finally {
    channel.close();
    frame.remove();
  }
}

/** Compile + boot. -> { project, compile, boot } */
export async function checkEmGameProject(projectHandle, { files = null, signal } = {}) {
  const project = await readCGameProject(projectHandle, { files });
  const preview = await buildEmGamePreview(projectHandle, { files: files || null, signal });
  const report = { project: { paths: project.paths, manifestError: project.manifestError }, compile: preview.compile, boot: null };
  report.audio = await checkAudioProject(project.files).catch(error => ({ error: error.message, paths: [], refs: { sfx: [], music: [] }, report: { sounds: [], songs: [] }, problems: [] }));
  if (!preview.ok) return report;
  try {
    report.boot = await bootEmGame(preview.url, { signal });
  } finally {
    preview.revoke?.();
  }
  return report;
}

/** For run_project: compile + boot, as text. */
export async function runEmGameForAgent(projectHandle) {
  return describeEmGameReport(await checkEmGameProject(projectHandle));
}

export { emGameIssues };
