// player — the page that plays a compiled C game (it is what a C project's
// preview iframe loads). The game itself runs in player.worker.js; this page
// owns the canvas, forwards keys and the mouse, plays the sounds the game
// asks for, shows stdout/stderr in a console (with a line input when the game
// reads stdin), and watches for a game that has stopped presenting frames.

import { CAPTURED_CODES, gfKeyFromCode } from './gfApi.js';
import { createAudioOutput } from './audio/output.js';

const WORKER_URL = new URL('./player.worker.js', import.meta.url);
const STUCK_MS = 3000;
const CONSOLE_LIMIT = 200_000;

const STYLE = `
:root { color-scheme: dark; }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; background: #0b0d12; color: #d7dbe4; font: 13px system-ui, sans-serif; }
.gfp { display: flex; flex-direction: column; height: 100%; }
.gfp-bar { display: flex; align-items: center; gap: 8px; padding: 4px 8px; background: #151922; border-bottom: 1px solid #262c38; flex: none; }
.gfp-title { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gfp-status { padding: 1px 8px; border-radius: 10px; background: #262c38; font-size: 12px; white-space: nowrap; }
.gfp-status[data-tone="ok"] { background: #16351f; color: #8fe0a2; }
.gfp-status[data-tone="warn"] { background: #3a3014; color: #f0d27a; }
.gfp-status[data-tone="bad"] { background: #401a1a; color: #ff9b9b; }
.gfp-spacer { flex: 1; }
.gfp-bar button { background: #232937; color: inherit; border: 1px solid #343c4d; border-radius: 4px; padding: 3px 9px; cursor: pointer; font: inherit; }
.gfp-bar button:hover { background: #2d3546; }
.gfp-bar button[aria-pressed="true"] { background: #33405a; }
.gfp-stage { position: relative; flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; background: #000; overflow: hidden; outline: none; }
.gfp-stage canvas { image-rendering: pixelated; image-rendering: crisp-edges; background: #000; }
.gfp-hint { position: absolute; bottom: 10px; left: 50%; transform: translateX(-50%); background: rgba(20,24,33,.85); padding: 4px 12px; border-radius: 12px; font-size: 12px; pointer-events: none; }
.gfp-banner { position: absolute; top: 10px; left: 50%; transform: translateX(-50%); max-width: 90%; background: #3a3014; color: #f0d27a; border: 1px solid #6b5a22; padding: 6px 12px; border-radius: 6px; font-size: 12px; display: flex; gap: 10px; align-items: center; }
.gfp-banner[data-tone="bad"] { background: #401a1a; color: #ffb4b4; border-color: #7a3030; }
.gfp-banner button { background: transparent; color: inherit; border: 1px solid currentColor; border-radius: 4px; cursor: pointer; padding: 2px 8px; font: inherit; }
.gfp-console { flex: none; height: 30%; min-height: 90px; display: flex; flex-direction: column; border-top: 1px solid #262c38; background: #0d1016; }
.gfp-console[hidden] { display: none; }
.gfp.text-mode .gfp-stage { display: none; }
.gfp.text-mode .gfp-console { flex: 1; height: auto; }
.gfp-out { flex: 1; margin: 0; padding: 6px 8px; overflow: auto; font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; word-break: break-word; }
.gfp-out .err { color: #ff9b9b; }
.gfp-out .sys { color: #8a93a6; font-style: italic; }
.gfp-in { display: flex; gap: 6px; padding: 4px 8px; border-top: 1px solid #262c38; }
.gfp-in[hidden] { display: none; }
.gfp-in input { flex: 1; background: #151922; color: inherit; border: 1px solid #343c4d; border-radius: 4px; padding: 4px 6px; font: 12px ui-monospace, monospace; }
`;

// Terminal escapes are noise in a console pane: keep "clear screen" (games
// redraw with it), drop colours and cursor moves.
const CLEAR_RE = /\x1b\[[0-9;]*[23]J|\x1bc/;
const ESC_RE = /\x1b\[[0-9;?]*[A-Za-z]|\x1b[()][A-Za-z0-9]|\x1b[=>78DEHMc]/g;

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

/**
 * @param {object} config
 * @param {string} config.wasmUrl          the compiled game
 * @param {Array<{path, url}>} [config.files]   data files the game may fopen
 * @param {string} [config.title]
 * @param {object} [config.compile]        { command, warnings: [] } for the console
 * @param {HTMLElement} [mount]
 */
export function bootCGamePlayer(config, mount = document.body) {
  if (!document.getElementById('gfp-style')) document.head.append(el('style', { id: 'gfp-style' }, STYLE));
  const status = el('span', { class: 'gfp-status' }, 'Loading…');
  const title = el('span', { class: 'gfp-title' }, config.title || 'C game');
  const consoleButton = el('button', { type: 'button', title: 'Show or hide stdout/stderr', 'aria-pressed': 'false' }, 'Console');
  const restartButton = el('button', { type: 'button', title: 'Start the game again from main()' }, 'Restart');
  const stopButton = el('button', { type: 'button', title: 'End the game now' }, 'Stop');
  const stage = el('div', { class: 'gfp-stage', tabindex: '0' });
  const hint = el('div', { class: 'gfp-hint' }, 'Click the game to give it the keyboard');
  const out = el('pre', { class: 'gfp-out' });
  const input = el('input', { type: 'text', placeholder: 'Type a line for the program and press Enter', autocomplete: 'off', spellcheck: 'false' });
  const inputRow = el('form', { class: 'gfp-in', hidden: true }, input, el('button', { type: 'submit' }, 'Send'));
  const consolePane = el('div', { class: 'gfp-console', hidden: true }, out, inputRow);
  const root = el('div', { class: 'gfp' },
    el('div', { class: 'gfp-bar' }, title, status, el('span', { class: 'gfp-spacer' }), consoleButton, restartButton, stopButton),
    stage, consolePane);
  mount.append(root);

  let worker = null;
  let canvas = null;
  let screen = null;
  let running = false;
  let lastBeat = 0;
  let quietUntil = 0;
  let waitingForStdin = false;
  let banner = null;
  let audio = null;
  let forgeAudio = null;   // <forge_audio.h>: the AudioWorklet, made when a game first uses it
  let consoleChars = 0;
  let wasmBytes = null;
  let fileBytes = null;

  const setStatus = (text, tone = '') => { status.textContent = text; status.dataset.tone = tone; };
  const showConsole = (show) => {
    consolePane.hidden = !show;
    consoleButton.setAttribute('aria-pressed', String(show));
    fit();
  };
  const appendOut = (text, kind = '') => {
    if (CLEAR_RE.test(text)) {
      out.textContent = '';
      consoleChars = 0;
      text = text.split(CLEAR_RE).pop();
    }
    text = text.replace(ESC_RE, '');
    if (!text) return;
    const stick = out.scrollTop + out.clientHeight >= out.scrollHeight - 4;
    out.append(kind ? el('span', { class: kind }, text) : document.createTextNode(text));
    consoleChars += text.length;
    while (consoleChars > CONSOLE_LIMIT && out.firstChild) {
      consoleChars -= out.firstChild.textContent.length;
      out.firstChild.remove();
    }
    if (stick) out.scrollTop = out.scrollHeight;
  };
  const setBanner = (message, tone = 'warn', actions = []) => {
    banner?.remove();
    banner = null;
    if (!message) return;
    banner = el('div', { class: 'gfp-banner', 'data-tone': tone }, el('span', {}, message),
      ...actions.map(([label, fn]) => el('button', { type: 'button', onclick: fn }, label)));
    stage.append(banner);
  };

  function fit() {
    if (!canvas || !screen) return;
    const box = stage.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const exact = Math.min(box.width / screen.width, box.height / screen.height);
    const scale = exact >= 1 ? Math.floor(exact) : exact;
    canvas.style.width = `${Math.max(1, Math.floor(screen.width * scale))}px`;
    canvas.style.height = `${Math.max(1, Math.floor(screen.height * scale))}px`;
  }
  new ResizeObserver(fit).observe(stage);

  function playSound({ wave, from, to, seconds, volume }) {
    if (!audio || audio.state !== 'running') return;
    const t = audio.currentTime;
    const gain = audio.createGain();
    gain.gain.setValueAtTime(volume * 0.5, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    gain.connect(audio.destination);
    let source;
    if (wave === 'noise') {
      const length = Math.max(1, Math.floor(audio.sampleRate * seconds));
      const buffer = audio.createBuffer(1, length, audio.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      source = audio.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.setValueAtTime(Math.max(0.1, from / 1000), t);
      source.playbackRate.linearRampToValueAtTime(Math.max(0.1, to / 1000), t + seconds);
    } else {
      source = audio.createOscillator();
      source.type = wave;
      source.frequency.setValueAtTime(from, t);
      if (to !== from) source.frequency.exponentialRampToValueAtTime(to, t + seconds);
    }
    source.connect(gain);
    source.start(t);
    source.stop(t + seconds + 0.02);
  }
  const unlockAudio = () => {
    forgeAudio?.unlock();
    try {
      if (!audio) audio = new AudioContext();
      if (audio.state === 'suspended') audio.resume();
    } catch { /* no audio device: the game plays silently */ }
  };

  const toScreen = (event) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.floor(((event.clientX - rect.left) / rect.width) * screen.width),
      y: Math.floor(((event.clientY - rect.top) / rect.height) * screen.height),
    };
  };
  const sendMouse = (event) => {
    if (!worker || !canvas || !screen) return;
    const { x, y } = toScreen(event);
    worker.postMessage({ type: 'mouse', x, y, buttons: event.buttons & 7 });
  };

  function onMessage({ data }) {
    switch (data.type) {
      case 'init':
        screen = { width: data.width, height: data.height };
        root.classList.remove('text-mode');
        if (data.title) { title.textContent = data.title; document.title = data.title; }
        fit();
        break;
      case 'frame':
        lastBeat = performance.now();
        if (running && !waitingForStdin) setStatus('Running', 'ok');
        if (banner && banner.dataset.tone !== 'bad') setBanner(null);
        break;
      case 'output':
        appendOut(data.text, data.fd === 2 ? 'err' : '');
        // Output before any gf_init means a text-mode program: the console is its screen.
        if (!screen) root.classList.add('text-mode');
        if (consolePane.hidden && (!screen || data.fd === 2)) showConsole(true);
        break;
      case 'sound': playSound(data); break;
      case 'audio':
        if (!forgeAudio) {
          forgeAudio = createAudioOutput();
          window.forgeAudio = { state: () => forgeAudio.state(), level: () => forgeAudio.level() };
        }
        forgeAudio.send(data.cmd);
        break;
      case 'sleep': quietUntil = performance.now() + data.seconds * 1000 + STUCK_MS; break;
      case 'stdin-wanted':
        waitingForStdin = true;
        showConsole(true);
        inputRow.hidden = false;
        setStatus('Waiting for input', 'warn');
        input.focus();
        break;
      case 'exit': finish(data); break;
      case 'fatal':
        running = false;
        setStatus('Could not start', 'bad');
        appendOut(`\n${data.message}\n`, 'err');
        showConsole(true);
        break;
      default: break;
    }
  }

  function finish({ exitCode, trap, frames }) {
    running = false;
    waitingForStdin = false;
    inputRow.hidden = true;
    if (trap) {
      setStatus('Crashed', 'bad');
      appendOut(`\nRuntime error: ${trap}\n`, 'err');
      showConsole(true);
      setBanner(`The game crashed: ${trap}`, 'bad', [['Restart', restart]]);
    } else {
      setStatus(`Exited (code ${exitCode ?? '?'})`, exitCode ? 'bad' : '');
      appendOut(`\n[the program exited with code ${exitCode ?? '?'} after ${frames} frame${frames === 1 ? '' : 's'}]\n`, 'sys');
      if (!screen) { root.classList.add('text-mode'); showConsole(true); }
    }
  }

  function stop(message = 'Stopped') {
    if (!worker) return;
    const current = worker;
    current.postMessage({ type: 'stop' });
    // A game that honours gf_present's 0 exits on its own; one that doesn't is ended.
    setTimeout(() => {
      if (worker === current && running) {
        current.terminate();
        forgeAudio?.send({ type: 'reset' });
        running = false;
        setBanner(null);
        setStatus(message);
        appendOut(`\n[${message.toLowerCase()}]\n`, 'sys');
      }
    }, 400);
  }

  async function restart() {
    worker?.terminate();
    forgeAudio?.send({ type: 'reset' });
    running = false;
    setBanner(null);
    out.textContent = '';
    consoleChars = 0;
    inputRow.hidden = true;
    waitingForStdin = false;
    screen = null;
    canvas?.remove();
    // A canvas can hand its drawing to only one OffscreenCanvas, so every start gets a new one.
    canvas = el('canvas', { width: '320', height: '240' });
    canvas.addEventListener('pointerdown', (event) => { stage.focus(); unlockAudio(); hint.remove(); sendMouse(event); });
    canvas.addEventListener('pointerup', sendMouse);
    canvas.addEventListener('pointermove', sendMouse);
    canvas.addEventListener('contextmenu', event => event.preventDefault());
    stage.prepend(canvas);
    root.classList.remove('text-mode');
    for (const warning of config.compile?.warnings || []) appendOut(`warning: ${warning}\n`, 'sys');
    try {
      if (!wasmBytes) {
        setStatus('Loading…');
        wasmBytes = await (await fetch(config.wasmUrl)).arrayBuffer();
        fileBytes = await Promise.all((config.files || []).map(async ({ path, url }) => [path, new Uint8Array(await (await fetch(url)).arrayBuffer())]));
      }
    } catch (error) {
      setStatus('Could not load', 'bad');
      appendOut(`Could not load the compiled game: ${error.message}\n`, 'err');
      showConsole(true);
      return;
    }
    const offscreen = canvas.transferControlToOffscreen();
    worker = new Worker(WORKER_URL, { type: 'module' });
    worker.onmessage = onMessage;
    worker.onerror = (event) => onMessage({ data: { type: 'fatal', message: event.message || 'The game worker failed to start.' } });
    running = true;
    lastBeat = performance.now();
    quietUntil = 0;
    setStatus('Starting…');
    worker.postMessage({ type: 'start', wasm: wasmBytes.slice(0), files: fileBytes, canvas: offscreen }, [offscreen]);
  }

  // A running game that has stopped presenting frames is either computing for
  // a very long time or stuck in a loop that never calls gf_present.
  setInterval(() => {
    if (!running || waitingForStdin || !screen) return;
    const now = performance.now();
    if (now < quietUntil) return;
    const quiet = now - lastBeat;
    if (quiet > STUCK_MS) {
      setStatus('Not responding', 'warn');
      setBanner(`No new frame for ${Math.round(quiet / 1000)} s — the game may be stuck in a loop that never calls gf_present().`, 'warn', [['Stop', () => stop('Stopped')], ['Restart', restart]]);
    }
  }, 500);

  const forwardKey = (event, down) => {
    if (!worker || !running || event.target === input) return;
    const key = gfKeyFromCode(event.code);
    if (CAPTURED_CODES.has(event.code)) event.preventDefault();
    if (key) worker.postMessage({ type: 'key', key, down });
    if (down && event.key.length === 1 && !event.ctrlKey && !event.metaKey) worker.postMessage({ type: 'char', code: event.key.charCodeAt(0) });
    else if (down && (event.key === 'Enter' || event.key === 'Backspace')) worker.postMessage({ type: 'char', code: event.key === 'Enter' ? 13 : 8 });
    if (down) { unlockAudio(); hint.remove(); }
  };
  window.addEventListener('keydown', event => forwardKey(event, true));
  window.addEventListener('keyup', event => forwardKey(event, false));
  window.addEventListener('blur', () => worker?.postMessage({ type: 'blur' }));
  stage.addEventListener('focus', () => hint.remove());
  stage.append(hint);

  inputRow.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!worker || !waitingForStdin) return;
    appendOut(`${input.value}\n`, 'sys');
    worker.postMessage({ type: 'stdin', text: `${input.value}\n` });
    input.value = '';
    waitingForStdin = false;
    inputRow.hidden = true;
    setStatus('Running', 'ok');
    stage.focus();
  });
  consoleButton.addEventListener('click', () => showConsole(consolePane.hidden));
  restartButton.addEventListener('click', restart);
  stopButton.addEventListener('click', () => stop('Stopped'));
  window.addEventListener('pagehide', () => worker?.terminate());

  restart();
  return { restart, stop };
}
