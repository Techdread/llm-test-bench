// player.worker — plays a compiled C game for a person.
//
// The game runs here, not on the page: it draws to an OffscreenCanvas the page
// handed over, so a game stuck in a hot loop cannot freeze the page, and the
// page can always end it with worker.terminate(). Input arrives as messages,
// which this worker's event loop delivers whenever the game is suspended in
// gf_present / a sleep / a stdin read.
//
// In:  start { wasm, files: [[path, Uint8Array]], canvas }
//      key { key, down } · char { code } · mouse { x, y, buttons } · blur
//      stdin { text } · stop
// Out: init { width, height, title } · frame { frame } · output { fd, text }
//      sound { wave, from, to, seconds, volume } · audio { cmd } (<forge_audio.h>) · sleep { seconds }
//      stdin-wanted · exit { exitCode, trap, stopped, frames } · fatal { message }

import { mountFiles, prepareAudioSession, runCGame } from './runtime.js';

const FRAME_MS = 1000 / 60;
const HEARTBEAT_MS = 250;

let canvas = null;
let ctx = null;
let image = null;
const down = new Set();
let pressed = new Set();
let pendingPressed = new Set();
const chars = [];
let mouse = { x: 0, y: 0, buttons: 0 };
let mousePressed = 0;
let pendingMouse = 0;
let stopRequested = false;
let stdinWaiter = null;
let lastPresent = 0;
let lastHeartbeat = 0;
const started = performance.now();

const outputBuffer = { 1: '', 2: '' };
let flushTimer = null;
function flushOutput() {
  flushTimer = null;
  for (const fd of [1, 2]) {
    if (!outputBuffer[fd]) continue;
    self.postMessage({ type: 'output', fd, text: outputBuffer[fd] });
    outputBuffer[fd] = '';
  }
}

const raf = () => new Promise(resolve => (typeof self.requestAnimationFrame === 'function'
  ? self.requestAnimationFrame(() => resolve())
  : setTimeout(resolve, FRAME_MS / 2)));

// Pace to 60 Hz whatever the display's rate: on a 144 Hz screen, skip ticks
// rather than run a fixed-step game 2.4x too fast.
async function waitForFrame() {
  const target = lastPresent + FRAME_MS - 1.5;
  do { await raf(); } while (performance.now() < target);
  const now = performance.now();
  lastPresent = now - lastPresent > FRAME_MS * 3 ? now : Math.max(now - FRAME_MS, lastPresent + FRAME_MS);
}

const host = {
  init({ width, height, title }) {
    canvas.width = width;
    canvas.height = height;
    image = new ImageData(width, height);
    self.postMessage({ type: 'init', width, height, title });
  },
  async present({ pixels, width, height, frame }) {
    if (image.width !== width || image.height !== height) image = new ImageData(width, height);
    new Uint32Array(image.data.buffer).set(pixels);
    ctx.putImageData(image, 0, 0);
    flushOutput();
    const now = performance.now();
    if (frame === 1 || now - lastHeartbeat > HEARTBEAT_MS) {
      lastHeartbeat = now;
      self.postMessage({ type: 'frame', frame });
    }
    await waitForFrame();
    pressed = pendingPressed;
    pendingPressed = new Set();
    mousePressed = pendingMouse;
    pendingMouse = 0;
    return !stopRequested;
  },
  // A tap whose keydown and keyup both land between two frames still
  // counts as held for the frame that follows it.
  keyDown: (key) => down.has(key) || pressed.has(key),
  keyPressed: (key) => pressed.has(key),
  nextChar: () => chars.shift() || 0,
  mouse: () => mouse,
  mousePressed: () => mousePressed,
  sound: (spec) => self.postMessage({ type: 'sound', ...spec }),
  time: () => (performance.now() - started) / 1000,
  sleep(seconds) {
    flushOutput();
    if (seconds > 0.5) self.postMessage({ type: 'sleep', seconds });
    return new Promise(resolve => setTimeout(resolve, seconds * 1000));
  },
  readStdin() {
    flushOutput();
    self.postMessage({ type: 'stdin-wanted' });
    return new Promise(resolve => { stdinWaiter = resolve; });
  },
  output(fd, text) {
    outputBuffer[fd] += text;
    if (outputBuffer[fd].length > 16384) flushOutput();
    else if (!flushTimer) flushTimer = setTimeout(flushOutput, 50);
  },
};

async function start({ wasm, files, canvas: offscreen }) {
  canvas = offscreen;
  ctx = canvas.getContext('2d');
  try {
    const module = await WebAssembly.compile(wasm);
    host.audio = await prepareAudioSession(module, files, { output: (cmd) => self.postMessage({ type: 'audio', cmd }) })
      .catch((error) => { self.postMessage({ type: 'output', fd: 2, text: `[audio] ${error.message}\n` }); return null; });
    lastPresent = performance.now();
    const result = await runCGame(module, { host, fs: mountFiles(new Map(files)) });
    flushOutput();
    self.postMessage({ type: 'exit', ...result });
  } catch (error) {
    flushOutput();
    self.postMessage({ type: 'fatal', message: error?.message || String(error) });
  }
}

self.onmessage = ({ data }) => {
  switch (data?.type) {
    case 'start': start(data); break;
    case 'key':
      if (data.down) {
        if (!down.has(data.key)) pendingPressed.add(data.key);
        down.add(data.key);
      } else down.delete(data.key);
      break;
    case 'char': if (chars.length < 64) chars.push(data.code | 0); break;
    case 'mouse': {
      const newly = (data.buttons | 0) & ~mouse.buttons;
      pendingMouse |= newly;
      mouse = { x: data.x | 0, y: data.y | 0, buttons: data.buttons | 0 };
      break;
    }
    case 'blur': down.clear(); mouse = { ...mouse, buttons: 0 }; break;
    case 'stdin':
      if (stdinWaiter) { const resolve = stdinWaiter; stdinWaiter = null; resolve(new TextEncoder().encode(data.text)); }
      break;
    case 'stop':
      stopRequested = true;
      // A game blocked on stdin is told the input has ended.
      if (stdinWaiter) { const resolve = stdinWaiter; stdinWaiter = null; resolve(new Uint8Array(0)); }
      break;
    default: break;
  }
};
