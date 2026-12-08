// runtime — run a compiled C game: WASI for stdio and files, <gf.h> for the
// screen, input, sound and time.
//
// The imports that wait (gf_present, the sleeps, interactive stdin) are wrapped
// in WebAssembly.Suspending and _start in WebAssembly.promising (JSPI), so the
// C side keeps a plain blocking game loop while the JavaScript event loop keeps
// running underneath it: frames are paced, key events arrive, a Stop lands.
//
// DOM-free. A `host` supplies the outside world — the live player worker draws
// to an OffscreenCanvas, the headless runner records evidence — so both run
// exactly this code.

import { MemFs, WasiExit, createWasi } from '../../../services/wasm-runtimes/wasi.js';
import { GF_LIMITS, GF_SUSPENDING, WAVE_NAMES, normalizeGfKey } from './gfApi.js';
import { WASI_SUPPORTED } from './compile.js';
import { drawText } from './font5x7.js';
import { AUDIO_FUNCTIONS } from './audio/api.js';
import { FaeEngine, loadFaeWasm } from './audio/engine.js';
import { createAudioSession } from './audio/session.js';

const ENOSYS = 52;
const MAX_TEXTS_PER_FRAME = 4000;
const decoder = new TextDecoder();

/** Does this compiled game call <forge_audio.h>? */
export function usesForgeAudio(module) {
  return WebAssembly.Module.imports(module).some(item => item.module === 'env' && AUDIO_FUNCTIONS.includes(item.name));
}

/**
 * The audio session a host gives runCGame (host.audio) when the game uses
 * <forge_audio.h>: a mirror engine for the game's questions, `output` for
 * the sound (none: silent, e.g. the validator). null when it does not.
 */
export async function prepareAudioSession(module, files, { output = null, wasm = null } = {}) {
  if (!usesForgeAudio(module)) return null;
  const engine = new FaeEngine(wasm || await loadFaeWasm(), 48000);
  return createAudioSession({ engine, files: files instanceof Map ? files : new Map(files || []), output });
}

/** Thrown by a host to end a run (headless frame limit, Stop). Not a crash. */
export class GameStop extends Error {
  constructor(reason) { super(reason); this.name = 'GameStop'; this.reason = reason; }
}

export function jspiAvailable() {
  return typeof WebAssembly.Suspending === 'function' && typeof WebAssembly.promising === 'function';
}

// Trap messages say what the machine saw; add what it usually means in C.
const TRAP_HINTS = [
  [/out of bounds/i, 'an array index or pointer went past the end of its buffer'],
  [/unreachable/i, 'often a call through a bad function pointer, or a function that fell off its end without returning'],
  [/divide by zero/i, 'an integer division or % by zero'],
  [/unrepresentable/i, 'a NaN or huge float was converted to an int; check divisions by zero and sqrt/pow of negatives'],
  [/call stack/i, 'recursion that never ends, or a very large local array (move big arrays to static storage)'],
  [/indirect call/i, 'a function pointer called with the wrong signature, or a null function pointer'],
];

export function explainTrap(error) {
  const message = error?.message || String(error);
  const hint = TRAP_HINTS.find(([pattern]) => pattern.test(message));
  return hint ? `${message} (${hint[1]})` : message;
}

/**
 * @param {WebAssembly.Module} module   a compiled game
 * @param {object} options
 * @param {object} options.host         see the host methods used below
 * @param {MemFs} [options.fs]          files the game may fopen
 * @returns {Promise<{ exitCode: number|null, trap: string|null, stopped: string|null, frames: number, screen: object|null }>}
 */
export async function runCGame(module, {
  host, fs = new MemFs(), args = ['game'], stdin = '', clockNs = null, randomBytes = null,
} = {}) {
  if (!jspiAvailable()) {
    throw new Error('This browser cannot run C games: it lacks WebAssembly JavaScript Promise Integration (JSPI). Use a current Chrome.');
  }
  let memory = null;
  let screen = null;            // { width, height, title, rgba: Uint32Array }
  let texts = [];
  let frames = 0;
  const streams = { 1: new TextDecoder(), 2: new TextDecoder() };

  const wasi = createWasi({
    args, fs, stdin, cwd: '/', clockNs, randomBytes, keepOutput: false, dotPreopen: true,
    onOutput: (fd, bytes) => host.output?.(fd, streams[fd].decode(bytes, { stream: true })),
    readStdin: typeof host.readStdin === 'function' ? (max) => host.readStdin(max) : null,
  });

  const bytes = () => new Uint8Array(memory.buffer);
  const cstr = (ptr, max = 65536) => {
    const view = bytes();
    let end = ptr;
    while (end < view.length && view[end] !== 0 && end - ptr < max) end++;
    return decoder.decode(view.subarray(ptr, end));
  };
  const clampSize = (value, max, fallback) => {
    const n = Number(value) | 0;
    if (n <= 0) return fallback;
    return Math.max(GF_LIMITS.minSize, Math.min(max, n));
  };

  const gf = {
    gf_init(width, height, titlePtr) {
      const w = clampSize(width, GF_LIMITS.maxWidth, GF_LIMITS.defaultWidth);
      const h = clampSize(height, GF_LIMITS.maxHeight, GF_LIMITS.defaultHeight);
      if (w !== width || h !== height) {
        host.output?.(2, `gf_init: ${width}x${height} is outside ${GF_LIMITS.minSize}..${GF_LIMITS.maxWidth}x${GF_LIMITS.maxHeight}; using ${w}x${h}.\n`);
      }
      const title = titlePtr ? cstr(titlePtr, 200) : '';
      screen = { width: w, height: h, title, rgba: new Uint32Array(w * h) };
      host.init?.({ width: w, height: h, title });
    },
    async gf_present(ptr) {
      if (!screen) throw new Error('gf_present() was called before gf_init(width, height, title).');
      const { width, height, rgba } = screen;
      const count = width * height;
      const end = ptr + count * 4;
      if (ptr <= 0 || end > memory.buffer.byteLength) {
        throw new RangeError(`gf_present: the pixel buffer at ${ptr} is not ${width}x${height} uint32_t pixels inside memory (is it a NULL or too-small buffer?)`);
      }
      const src = ptr % 4 === 0
        ? new Uint32Array(memory.buffer, ptr, count)
        : new Uint32Array(bytes().slice(ptr, end).buffer);
      for (let i = 0; i < count; i++) {
        const p = src[i];
        rgba[i] = 0xff000000 | ((p & 0xff) << 16) | (p & 0xff00) | ((p >>> 16) & 0xff);
      }
      for (const t of texts) drawText(rgba, width, height, t.x, t.y, t.text, t.color, t.scale);
      const drawn = texts;
      texts = [];
      frames++;
      const keep = await host.present({ pixels: rgba, width, height, frame: frames, texts: drawn });
      return keep === false ? 0 : 1;
    },
    gf_text(x, y, ptr, color, scale) {
      if (!ptr || texts.length >= MAX_TEXTS_PER_FRAME) return;
      texts.push({ x, y, text: cstr(ptr, 4096), color: color >>> 0, scale: scale | 0 || 1 });
    },
    gf_key_down: (key) => (host.keyDown?.(normalizeGfKey(key)) ? 1 : 0),
    gf_key_pressed: (key) => (host.keyPressed?.(normalizeGfKey(key)) ? 1 : 0),
    gf_char: () => host.nextChar?.() | 0,
    gf_mouse(xPtr, yPtr) {
      const mouse = host.mouse?.() || { x: 0, y: 0, buttons: 0 };
      const view = new DataView(memory.buffer);
      if (xPtr) view.setInt32(xPtr, mouse.x | 0, true);
      if (yPtr) view.setInt32(yPtr, mouse.y | 0, true);
      return mouse.buttons | 0;
    },
    gf_mouse_pressed: () => host.mousePressed?.() | 0,
    gf_sound(wave, freq, seconds, volume) {
      gf.gf_sound_slide(wave, freq, freq, seconds, volume);
    },
    gf_sound_slide(wave, from, to, seconds, volume) {
      if (!Number.isFinite(from) || !Number.isFinite(to) || !(seconds > 0)) return;
      host.sound?.({
        wave: WAVE_NAMES[wave] || 'square',
        from: Math.max(10, Math.min(20000, from)),
        to: Math.max(10, Math.min(20000, to)),
        seconds: Math.min(10, seconds),
        volume: Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.3)),
      });
    },
    audio_init: () => host.audio?.init() | 0,
    audio_load: (ptr) => (ptr ? host.audio?.load(cstr(ptr, 1 << 20)) | 0 : 0),
    audio_sfx(ptr) { if (ptr) host.audio?.sfx(cstr(ptr, 64)); },
    audio_sfx_ex(ptr, volume, pitch, pan) { if (ptr) host.audio?.sfx(cstr(ptr, 64), volume, pitch, pan); },
    audio_music(ptr) { if (ptr) host.audio?.music(cstr(ptr, 64)); },
    audio_music_stop() { host.audio?.stopMusic(); },
    audio_volume(master, music, sfx) { host.audio?.volume(master, music, sfx); },
    audio_exists: (ptr) => (ptr ? host.audio?.exists(cstr(ptr, 64)) | 0 : 0),
    __fa_errors(buffer, capacity) {
      if (!buffer || capacity <= 0) return 0;
      const text = new TextEncoder().encode(host.audio?.errors() || '').subarray(0, capacity - 1);
      bytes().set(text, buffer);
      bytes()[buffer + text.length] = 0;
      return text.length;
    },
    gf_time: () => host.time?.() ?? 0,
    async gf_sleep(seconds) { await host.sleep?.(Math.max(0, Math.min(60, seconds || 0))); },
    async usleep(usec) { await host.sleep?.(Math.min(60, (usec >>> 0) / 1e6)); return 0; },
    async sleep(sec) { await host.sleep?.(Math.min(60, sec >>> 0)); return 0; },
  };

  const env = {};
  for (const [name, fn] of Object.entries(gf)) {
    env[name] = GF_SUSPENDING.has(name) ? new WebAssembly.Suspending(fn) : fn;
  }
  const wasiImports = { ...wasi.imports.wasi_snapshot_preview1 };
  if (typeof host.readStdin === 'function') wasiImports.fd_read = new WebAssembly.Suspending(wasiImports.fd_read);
  for (const item of WebAssembly.Module.imports(module)) {
    if (item.module === 'wasi_snapshot_preview1' && !WASI_SUPPORTED.has(item.name)) wasiImports[item.name] = () => ENOSYS;
  }

  const instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: wasiImports, env });
  memory = instance.exports.memory;
  wasi.attach(memory);

  let exitCode = 0;
  let trap = null;
  let stopped = null;
  try {
    await WebAssembly.promising(instance.exports._start)();
  } catch (error) {
    if (error instanceof WasiExit) exitCode = error.code;
    else if (error instanceof GameStop || error?.name === 'GameStop') { exitCode = null; stopped = error.reason || error.message; }
    else { exitCode = null; trap = explainTrap(error); }
  }
  for (const fd of [1, 2]) {
    const tail = streams[fd].decode();
    if (tail) host.output?.(fd, tail);
  }
  return {
    exitCode, trap, stopped, frames,
    screen: screen ? { width: screen.width, height: screen.height, title: screen.title } : null,
  };
}

/** A small seeded generator, so a headless run's "random" bytes repeat. */
export function seededBytes(seed = 1) {
  let state = (seed >>> 0) || 1;
  return (buffer) => {
    for (let i = 0; i < buffer.length; i++) {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      buffer[i] = ((t ^ (t >>> 14)) >>> 0) & 0xff;
    }
  };
}

/** Files the game may fopen, mounted read-write at their project paths under /. */
export function mountFiles(files) {
  const fs = new MemFs();
  for (const [path, data] of files || []) fs.write(`/${String(path).replace(/^\/+/, '')}`, data);
  return fs;
}
