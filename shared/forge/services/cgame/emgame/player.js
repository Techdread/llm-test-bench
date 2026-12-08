// player — the page that plays a C game built by the wasm-game lane (raylib,
// SDL2, SDL3, GLFW + GLES3, or <gf.h> with a UI library). It is what a
// `c-emscripten` project's preview iframe loads.
//
// The game runs on THIS page's main thread (SDL, GLFW and WebGL need the DOM),
// so the page owns: the #canvas (scaled to fit), the console (stdout/stderr),
// the project's data files (written into the program's filesystem before main),
// and a small message protocol a parent uses to check the game headlessly:
//
//   parent → page  { source: 'emgame-probe', id, type: 'ping' | 'sample' | 'input', events }
//   page → parent  { source: 'emgame', type: 'status' | 'reply', … }
//
// A program that loops without ever yielding blocks this thread; the parent
// notices because pings stop being answered.

import { FaeEngine, loadFaeWasm } from '../audio/engine.js';
import { createAudioSession } from '../audio/session.js';
import { createAudioOutput } from '../audio/output.js';

const STYLE = `
:root { color-scheme: dark; }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; background: #0b0d12; color: #d7dbe4; font: 13px system-ui, sans-serif; }
.emp { display: flex; flex-direction: column; height: 100%; }
.emp-bar { display: flex; align-items: center; gap: 8px; padding: 4px 8px; background: #151922; border-bottom: 1px solid #262c38; flex: none; }
.emp-title { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.emp-status { padding: 1px 8px; border-radius: 10px; background: #262c38; font-size: 12px; white-space: nowrap; }
.emp-status[data-tone="ok"] { background: #16351f; color: #8fe0a2; }
.emp-status[data-tone="warn"] { background: #3a3014; color: #f0d27a; }
.emp-status[data-tone="bad"] { background: #401a1a; color: #ff9b9b; }
.emp-libs { color: #8a93a6; font-size: 12px; white-space: nowrap; }
.emp-spacer { flex: 1; }
.emp-bar button { background: #232937; color: inherit; border: 1px solid #343c4d; border-radius: 4px; padding: 3px 9px; cursor: pointer; font: inherit; }
.emp-bar button:hover { background: #2d3546; }
.emp-bar button[aria-pressed="true"] { background: #33405a; }
.emp-stage { position: relative; flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; background: #000; overflow: hidden; }
.emp-stage canvas { display: block; background: #000; outline: none; }
.emp-stage canvas.pixelated { image-rendering: pixelated; image-rendering: crisp-edges; }
.emp-hint { position: absolute; bottom: 10px; left: 50%; transform: translateX(-50%); background: rgba(20,24,33,.85); padding: 4px 12px; border-radius: 12px; font-size: 12px; pointer-events: none; }
.emp-banner { position: absolute; top: 10px; left: 50%; transform: translateX(-50%); max-width: 90%; background: #401a1a; color: #ffb4b4; border: 1px solid #7a3030; padding: 6px 12px; border-radius: 6px; font-size: 12px; white-space: pre-wrap; }
.emp-console { flex: none; height: 28%; min-height: 80px; border-top: 1px solid #262c38; background: #0d1016; display: flex; }
.emp-console[hidden] { display: none; }
.emp-out { flex: 1; margin: 0; padding: 6px 8px; overflow: auto; font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; word-break: break-word; }
.emp-out .err { color: #ff9b9b; }
.emp-out .sys { color: #8a93a6; font-style: italic; }
`;

const CONSOLE_LIMIT = 200_000;
const CAPTURED_CODES = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Tab', 'Backspace']);
const SKETCH_W = 64;
const SKETCH_H = 48;

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children) if (child != null) node.append(child);
  return node;
}

// WebGL clears its drawing buffer after each composite unless asked not to;
// keeping it lets the page sample what the game drew (thumbnails, checks).
function keepDrawingBuffers() {
  const original = HTMLCanvasElement.prototype.getContext;
  if (original.__emgameKeep) return;
  const patched = function getContext(type, attributes) {
    if (/^(webgl2?|experimental-webgl)$/.test(type)) attributes = { ...(attributes || {}), preserveDrawingBuffer: true };
    return original.call(this, type, attributes);
  };
  patched.__emgameKeep = true;
  HTMLCanvasElement.prototype.getContext = patched;
}

/** Luma sketch + simple statistics of what is on the canvas now. */
export function sampleCanvas(canvas) {
  const w = canvas.width | 0;
  const h = canvas.height | 0;
  if (!w || !h) return { width: w, height: h, luma: null, distinctColors: 0, dominantShare: 1 };
  const probe = document.createElement('canvas');
  probe.width = SKETCH_W; probe.height = SKETCH_H;
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  try { ctx.drawImage(canvas, 0, 0, SKETCH_W, SKETCH_H); } catch { return { width: w, height: h, luma: null, distinctColors: 0, dominantShare: 1 }; }
  const data = ctx.getImageData(0, 0, SKETCH_W, SKETCH_H).data;
  const luma = new Array(SKETCH_W * SKETCH_H);
  const counts = new Map();
  for (let i = 0; i < SKETCH_W * SKETCH_H; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    luma[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    const key = (r >> 3) << 10 | (g >> 3) << 5 | (b >> 3);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const dominant = Math.max(...counts.values());
  return { width: w, height: h, sketchWidth: SKETCH_W, sketchHeight: SKETCH_H, luma, distinctColors: counts.size, dominantShare: dominant / (SKETCH_W * SKETCH_H) };
}

function dispatchInput(canvas, event) {
  if (event.kind === 'key') {
    const init = { code: event.code, key: event.key, keyCode: event.keyCode || 0, which: event.keyCode || 0, bubbles: true, cancelable: true };
    // Once, on the canvas: it bubbles to document and window, where GLFW, SDL
    // and sokol listen (dispatching to each would deliver every key three times).
    canvas.dispatchEvent(new KeyboardEvent(event.down ? 'keydown' : 'keyup', init));
    if (event.down && event.key?.length === 1) {
      canvas.dispatchEvent(new KeyboardEvent('keypress', { ...init, charCode: event.key.charCodeAt(0) }));
    }
  } else if (event.kind === 'mouse') {
    const rect = canvas.getBoundingClientRect();
    const clientX = rect.left + rect.width * (event.x ?? 0.5);
    const clientY = rect.top + rect.height * (event.y ?? 0.5);
    const init = { clientX, clientY, screenX: clientX, screenY: clientY, button: 0, buttons: event.type === 'mousedown' ? 1 : 0, bubbles: true, cancelable: true };
    canvas.dispatchEvent(new MouseEvent('mousemove', init));
    canvas.dispatchEvent(new MouseEvent(event.type, init));
    if (event.type === 'mouseup') canvas.dispatchEvent(new MouseEvent('click', init));
  }
}

/**
 * @param {object} config
 * @param {string} config.moduleUrl            the ES module factory (program.mjs) from the build service
 * @param {Array<{path, base64}>} [config.files]  project data files to write before main
 * @param {string} [config.title]
 * @param {string} [config.librariesLabel]     e.g. "raylib 6.2 + raygui 5.0"
 * @param {object} [config.compile]            { command, warnings: [] }
 */
export function bootEmGamePlayer(config, mount = document.body) {
  if (!document.getElementById('emp-style')) document.head.append(el('style', { id: 'emp-style' }, STYLE));
  keepDrawingBuffers();
  const status = el('span', { class: 'emp-status' }, 'Loading…');
  const consoleButton = el('button', { type: 'button', title: 'Show or hide stdout/stderr', 'aria-pressed': 'false' }, 'Console');
  const restartButton = el('button', { type: 'button', title: 'Reload the game and start again from main()' }, 'Restart');
  const canvas = el('canvas', { id: 'canvas', tabindex: '0', width: '640', height: '480' });
  const stage = el('div', { class: 'emp-stage' }, canvas);
  const hint = el('div', { class: 'emp-hint' }, 'Click the game to give it the keyboard');
  const out = el('pre', { class: 'emp-out' });
  const consolePane = el('div', { class: 'emp-console', hidden: true }, out);
  stage.append(hint);
  mount.append(el('div', { class: 'emp' },
    el('div', { class: 'emp-bar' },
      el('span', { class: 'emp-title' }, config.title || 'C game'),
      config.librariesLabel ? el('span', { class: 'emp-libs' }, config.librariesLabel) : null,
      status, el('span', { class: 'emp-spacer' }), consoleButton, restartButton),
    stage, consolePane));

  const state = { phase: 'loading', errors: [], stdout: '', stderr: '', startedAt: performance.now(), exitCode: null };
  const post = (message) => { try { window.parent?.postMessage({ source: 'emgame', ...message }, '*'); } catch { /* no parent */ } };
  const setStatus = (text, tone = '') => { status.textContent = text; status.dataset.tone = tone; };

  let consoleChars = 0;
  function write(text, cls = '') {
    consoleChars += text.length;
    const span = el('span', cls ? { class: cls } : {}, text);
    out.append(span);
    while (consoleChars > CONSOLE_LIMIT && out.firstChild) { consoleChars -= out.firstChild.textContent.length; out.firstChild.remove(); }
    out.scrollTop = out.scrollHeight;
  }
  const showConsole = (show) => { consolePane.hidden = !show; consoleButton.setAttribute('aria-pressed', String(show)); fit(); };
  consoleButton.addEventListener('click', () => showConsole(consolePane.hidden));
  restartButton.addEventListener('click', () => location.reload());

  function fail(message) {
    const text = String(message || 'unknown error');
    if (state.errors.length < 50) state.errors.push(text);
    state.phase = 'error';
    setStatus('Crashed', 'bad');
    write(`${text}\n`, 'err');
    showConsole(true);
    if (!stage.querySelector('.emp-banner')) stage.append(el('div', { class: 'emp-banner' }, text.slice(0, 400)));
    post({ type: 'status', phase: 'error', error: text });
  }
  window.addEventListener('error', (event) => fail(event.error?.stack || event.message));
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    if (reason === 'unwind' || reason?.name === 'ExitStatus') return;
    fail(reason?.stack || reason?.message || String(reason));
  });

  // Fit the canvas into the stage at its aspect ratio; whole-number scaling for small pixel-art sizes.
  function fit() {
    const w = canvas.width || 1;
    const h = canvas.height || 1;
    const box = stage.getBoundingClientRect();
    let scale = Math.min(box.width / w, box.height / h);
    if (!(scale > 0)) scale = 1;
    const pixelated = w <= 480 && scale >= 2;
    if (pixelated) scale = Math.floor(scale);
    canvas.classList.toggle('pixelated', pixelated);
    canvas.style.setProperty('width', `${Math.max(1, Math.floor(w * scale))}px`, 'important');
    canvas.style.setProperty('height', `${Math.max(1, Math.floor(h * scale))}px`, 'important');
  }
  new ResizeObserver(fit).observe(stage);
  new MutationObserver(fit).observe(canvas, { attributes: true, attributeFilter: ['width', 'height', 'style'] });

  let audioSession = null;
  let audioOut = null;
  // Browsers start sound only after a real key press or click on the page.
  const unlockSound = (event) => { if (event.isTrusted) audioOut?.unlock(); };
  window.addEventListener('keydown', unlockSound, true);
  window.addEventListener('pointerdown', unlockSound, true);
  const focusGame = () => { canvas.focus({ preventScroll: true }); hint.remove(); };
  canvas.addEventListener('mousedown', focusGame);
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  window.addEventListener('keydown', (event) => { if (CAPTURED_CODES.has(event.code)) event.preventDefault(); }, true);
  window.addEventListener('focus', () => hint.remove());

  // Frame counter: how often the canvas is redrawn is not observable for
  // WebGL, so count display frames while the game is running.
  let frames = 0;
  const tick = () => { if (state.phase === 'running') frames++; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);

  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || data.source !== 'emgame-probe') return;
    const reply = (body) => event.source?.postMessage({ source: 'emgame', type: 'reply', id: data.id, ...body }, '*');
    if (data.type === 'ping') reply({ phase: state.phase });
    else if (data.type === 'sample') {
      reply({
        phase: state.phase, frames, errors: state.errors.slice(), exitCode: state.exitCode,
        stdout: state.stdout.slice(-4000), stderr: state.stderr.slice(-4000),
        audio: audioSession ? { ...audioSession.tally, errors: audioSession.errors() } : null,
        elapsedMs: Math.round(performance.now() - state.startedAt), sample: sampleCanvas(canvas),
      });
    } else if (data.type === 'screenshot') {
      let dataUrl = null;
      try { dataUrl = canvas.width && canvas.height ? canvas.toDataURL('image/png') : null; } catch { dataUrl = null; }
      reply({ dataUrl });
    } else if (data.type === 'input') {
      for (const item of data.events || []) dispatchInput(canvas, item);
      reply({ phase: state.phase });
    }
  });

  if (config.compile?.warnings?.length) write(`${config.compile.warnings.length} compiler warning(s):\n${config.compile.warnings.join('\n')}\n`, 'sys');

  (async () => {
    let factory;
    try {
      ({ default: factory } = await import(config.moduleUrl));
    } catch (error) {
      fail(`The compiled game could not be loaded: ${error.message}`);
      return;
    }
    const files = [];
    for (const file of config.files || []) {
      try {
        if (typeof file.base64 === 'string') {
          const binary = atob(file.base64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          files.push([file.path, bytes]);
        } else {
          files.push([file.path, new Uint8Array(await (await fetch(file.url)).arrayBuffer())]);
        }
      } catch (error) {
        write(`could not load ${file.path}: ${error.message}\n`, 'err');
      }
    }
    // <forge_audio.h>: a mirror engine answers the game's questions at once;
    // the sound itself plays in an AudioWorklet once the player touches the page.
    try {
      const faeBytes = await loadFaeWasm();
      audioOut = createAudioOutput({ wasmBytes: faeBytes });
      audioSession = createAudioSession({
        engine: new FaeEngine(await WebAssembly.compile(faeBytes), 48000),
        files: new Map(files), output: (cmd) => audioOut.send(cmd),
      });
      // For a person (or a test) looking at the page: what the game asked for, and the speakers' state.
      window.forgeAudio = { tally: audioSession.tally, state: () => audioOut.state(), level: () => audioOut.level() };
    } catch (error) {
      write(`[audio] the sound engine did not load: ${error.message}\n`, 'sys');
    }
    let module;
    try {
      module = await factory({
        canvas,
        forgeAudio: audioSession,
        print: (text) => { state.stdout += `${text}\n`; write(`${text}\n`); },
        printErr: (text) => {
          state.stderr += `${text}\n`;
          // emscripten's own one-time notices are not the game's errors.
          write(`${text}\n`, /^(warning: |Calling stub instead of|\[sokol\]|INFO: |emscripten_set_main_loop_timing: )/.test(text) ? 'sys' : 'err');
        },
        locateFile: (path) => new URL(path, config.moduleUrl).href,
        onAbort: (what) => fail(`Aborted: ${what}`),
        onExit: (code) => {
          state.exitCode = code;
          if (state.phase === 'running') { state.phase = 'exited'; setStatus(`Exited (${code})`, code ? 'bad' : 'warn'); }
          post({ type: 'status', phase: 'exited', exitCode: code });
        },
      });
    } catch (error) {
      fail(`The game failed to start: ${error?.message || error}`);
      return;
    }
    try {
      for (const [path, bytes] of files) {
        const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
        if (dir) module.FS.mkdirTree(`/${dir}`);
        module.FS.writeFile(`/${path}`, bytes);
      }
      module.FS.chdir('/');
    } catch (error) {
      write(`could not prepare the data files: ${error.message}\n`, 'err');
    }
    state.phase = 'running';
    state.startedAt = performance.now();
    setStatus('Running', 'ok');
    post({ type: 'status', phase: 'running' });
    fit();
    try {
      const result = module.callMain([]);
      if (result && typeof result.then === 'function') {
        result.then((code) => {
          // The runtime outlives main (EXIT_RUNTIME=0): sokol_app's main and an
          // emscripten_set_main_loop program return 0 and keep running on
          // browser frames. Only a non-zero return is the program giving up.
          if (state.phase !== 'running' || typeof code !== 'number') return;
          state.exitCode = code;
          if (code) {
            state.phase = 'exited'; setStatus(`Exited (${code})`, 'bad');
            post({ type: 'status', phase: 'exited', exitCode: code });
          } else {
            write('main() returned 0; the program keeps running on browser frames.\n', 'sys');
          }
        }, (error) => {
          if (error === 'unwind' || error?.name === 'ExitStatus') return;
          fail(error?.stack || error?.message || String(error));
        });
      }
    } catch (error) {
      if (error === 'unwind' || error?.name === 'ExitStatus') return;
      fail(error?.stack || error?.message || String(error));
    }
  })();
}
