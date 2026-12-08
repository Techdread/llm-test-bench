// headless — run a compiled C game with no screen and report what it did.
//
// Deterministic: the clock is virtual (frame / 60 s, plus a microsecond per
// clock read so a busy-wait still advances), random bytes are seeded, and input
// comes from a script. Two runs that differ only in input therefore differ only
// because the game responded to it — that is how "responds to input" is
// measured, without a model having to see the screen.

import { GameStop, mountFiles, prepareAudioSession, runCGame, seededBytes } from './runtime.js';
import { GF_KEYS } from './gfApi.js';

const FPS = 60;
const EPOCH_NS = 1_750_000_000n * 1_000_000_000n;
const OUTPUT_KEEP = 4000;
const MAX_TEXTS = 60;
const MAX_EOF_READS = 50;

const KEY = (name) => {
  if (GF_KEYS[`GF_KEY_${name}`] !== undefined) return GF_KEYS[`GF_KEY_${name}`];
  return String(name).toUpperCase().charCodeAt(0);
};

/**
 * The default input probe: what a curious player does in the first four
 * seconds. Start keys first (most games open on a title screen), then the
 * arrows, WASD, the usual fire buttons and a click in the middle.
 * Each step: { at, key, hold } or { at, click: [fx, fy] } (fractions of the screen).
 */
export const DEFAULT_PROBE = Object.freeze([
  { at: 20, key: 'ENTER', hold: 4 },
  { at: 30, key: 'SPACE', hold: 4 },
  { at: 40, click: [0.5, 0.5] },
  { at: 50, key: 'RIGHT', hold: 60 },
  { at: 70, key: 'Z', hold: 4 },
  { at: 110, key: 'LEFT', hold: 40 },
  { at: 120, key: 'SPACE', hold: 4 },
  { at: 128, key: 'X', hold: 4 },
  { at: 150, key: 'UP', hold: 25 },
  { at: 175, key: 'D', hold: 25 },
  { at: 200, key: 'A', hold: 15 },
  { at: 215, key: 'DOWN', hold: 20 },
  { at: 222, key: 'SPACE', hold: 4 },
  { at: 228, key: 'W', hold: 8 },
]);

export const DEFAULT_FRAMES = 240;

function fnv1a(words) {
  let h = 0x811c9dc5;
  for (let i = 0; i < words.length; i++) {
    h ^= words[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Distinct colours (capped), the commonest colour's share, and non-black coverage. */
export function frameStats(pixels) {
  const counts = new Map();
  let lit = 0;
  for (let i = 0; i < pixels.length; i++) {
    const p = pixels[i] & 0xffffff;
    if (p !== 0) lit++;
    if (counts.size < 4096 || counts.has(p)) counts.set(p, (counts.get(p) || 0) + 1);
  }
  let top = 0;
  for (const n of counts.values()) if (n > top) top = n;
  return {
    distinctColors: counts.size,
    dominantShare: pixels.length ? Math.round((top / pixels.length) * 1000) / 1000 : 0,
    litShare: pixels.length ? Math.round((lit / pixels.length) * 1000) / 1000 : 0,
  };
}

function keyTimeline(probe) {
  // frame → list of { key, down } transitions, applied before that frame runs
  const events = new Map();
  const push = (frame, event) => {
    if (!events.has(frame)) events.set(frame, []);
    events.get(frame).push(event);
  };
  for (const step of probe || []) {
    const at = Math.max(0, step.at | 0);
    const hold = Math.max(1, step.hold | 0 || 4);
    if (step.key) {
      push(at, { key: KEY(step.key), down: true });
      push(at + hold, { key: KEY(step.key), down: false });
    } else if (step.click) {
      push(at, { click: step.click, down: true });
      push(at + Math.max(2, hold), { click: step.click, down: false });
    }
  }
  return events;
}

/**
 * @param {WebAssembly.Module} module
 * @param {object} [options]
 * @param {Map<string, Uint8Array>} [options.files]   data files to mount
 * @param {number} [options.frames]                   stop after this many presented frames
 * @param {Array} [options.probe]                     input script ([] = no input)
 * @param {number} [options.seed]
 * @param {number[]} [options.snapshotFrames]         also keep these frames' pixels
 * @param {string} [options.stdin]                    text fed to stdin, then EOF
 */
export async function runCGameHeadless(module, {
  files = new Map(), frames = DEFAULT_FRAMES, probe = DEFAULT_PROBE, seed = 1,
  snapshotFrames = [], stdin = '',
} = {}) {
  const limit = Math.max(1, frames | 0);
  const timeline = keyTimeline(probe);
  const down = new Set();
  let pressed = new Set();
  let pending = new Set();
  let mouse = { x: 0, y: 0, buttons: 0 };
  let mousePressed = 0;
  let pendingMouse = 0;
  let frame = 0;
  let clockReads = 0;
  let sleptNs = 0n;
  let eofReads = 0;
  let screen = null;
  let stopAsked = false;
  const hashes = [];
  const snapshots = [];
  const wanted = new Set(snapshotFrames);
  let last = null;
  const texts = new Set();
  const sounds = [];
  let soundCount = 0;
  const output = { 1: { head: '', tail: '', total: 0 }, 2: { head: '', tail: '', total: 0 } };
  const stdinQueue = stdin ? [new TextEncoder().encode(stdin)] : [];

  const virtualNs = () => EPOCH_NS + BigInt(frame) * 16_666_667n + sleptNs + BigInt(clockReads) * 1000n;
  const applyInput = (f) => {
    for (const event of timeline.get(f) || []) {
      if (event.key !== undefined) {
        if (event.down) { down.add(event.key); pending.add(event.key); } else down.delete(event.key);
      } else if (event.click && screen) {
        mouse = { x: Math.round(event.click[0] * (screen.width - 1)), y: Math.round(event.click[1] * (screen.height - 1)), buttons: event.down ? 1 : 0 };
        if (event.down) pendingMouse |= 1;
      }
    }
  };
  applyInput(0);

  const host = {
    init(info) { screen = info; },
    present({ pixels, width, height, frame: n, texts: drawn }) {
      for (const item of drawn) {
        const clean = String(item.text).trim();
        if (clean && texts.size < MAX_TEXTS) texts.add(clean);
      }
      hashes.push(fnv1a(pixels));
      if (!last || last.pixels.length !== pixels.length) last = { width, height, pixels: new Uint32Array(pixels.length) };
      last.pixels.set(pixels);
      last.width = width;
      last.height = height;
      last.frame = n;
      if (wanted.has(n)) snapshots.push({ frame: n, width, height, pixels: new Uint32Array(pixels) });
      frame = n;
      if (stopAsked) throw new GameStop(`stopped after ${limit} frames`);
      if (n >= limit) { stopAsked = true; return false; }
      applyInput(n); // the probe's frame-n events reach the game's next frame
      pressed = pending;
      pending = new Set();
      mousePressed = pendingMouse;
      pendingMouse = 0;
      return true;
    },
    // A tap whose keydown and keyup both land between two frames still
    // counts as held for the frame that follows it.
    keyDown: (key) => down.has(key) || pressed.has(key),
    keyPressed: (key) => pressed.has(key),
    nextChar: () => 0,
    mouse: () => mouse,
    mousePressed: () => mousePressed,
    sound(spec) {
      soundCount++;
      if (sounds.length < 12) sounds.push({ frame, ...spec });
    },
    time() {
      clockReads++;
      return Number(virtualNs() - EPOCH_NS) / 1e9;
    },
    sleep(seconds) {
      sleptNs += BigInt(Math.round(seconds * 1e9));
      if (Number(virtualNs() - EPOCH_NS) / 1e9 > limit / FPS + 1) throw new GameStop(`stopped after ${Math.round(limit / FPS)} s of game time`);
    },
    readStdin() {
      if (stdinQueue.length) return stdinQueue.shift();
      if (++eofReads > MAX_EOF_READS) throw new GameStop('stopped: the program kept reading stdin after it ran out');
      return new Uint8Array(0);
    },
    output(fd, text) {
      const record = output[fd];
      record.total += text.length;
      if (record.head.length < OUTPUT_KEEP) record.head += text.slice(0, OUTPUT_KEEP - record.head.length);
      record.tail = (record.tail + text).slice(-OUTPUT_KEEP);
    },
  };

  host.audio = await prepareAudioSession(module, files).catch(() => null);
  const started = Date.now();
  const result = await runCGame(module, {
    host, fs: mountFiles(files), stdin: '', randomBytes: seededBytes(seed),
    clockNs: () => { clockReads++; return virtualNs(); },
  });

  // The head holds the first OUTPUT_KEEP characters and the tail the last;
  // stitch them back without repeating the overlap.
  const joinOutput = ({ head, tail, total }) => {
    if (total <= head.length) return head;
    if (total <= OUTPUT_KEEP * 2) return head + tail.slice(tail.length - (total - head.length));
    return `${head}\n…\n${tail}`;
  };

  let changedFrames = 0;
  for (let i = 1; i < hashes.length; i++) if (hashes[i] !== hashes[i - 1]) changedFrames++;

  return {
    ...result,
    elapsedMs: Date.now() - started,
    framesRequested: limit,
    initialized: !!screen,
    width: screen?.width ?? null,
    height: screen?.height ?? null,
    title: screen?.title ?? null,
    hashes,
    changedFrames,
    distinctFrames: new Set(hashes).size,
    lastFrame: last,
    lastStats: last ? frameStats(last.pixels) : null,
    snapshots,
    texts: [...texts],
    soundCount,
    sounds,
    audio: host.audio ? { ...host.audio.tally, errors: host.audio.errors() } : null,
    stdout: joinOutput(output[1]),
    stderr: joinOutput(output[2]),
    stdoutBytes: output[1].total,
    gameSeconds: Math.round((Number(virtualNs() - EPOCH_NS) / 1e9) * 100) / 100,
  };
}

/**
 * Did input change what the game showed? Compare an idle run with a probed
 * run of the same seed, frame by frame, from the first input onwards.
 */
export function compareInputRuns(idle, probed) {
  const firstInput = Math.min(...DEFAULT_PROBE.map(step => step.at));
  const n = Math.min(idle.hashes.length, probed.hashes.length);
  let firstDifference = null;
  let differing = 0;
  for (let i = firstInput; i < n; i++) {
    if (idle.hashes[i] !== probed.hashes[i]) {
      differing++;
      if (firstDifference === null) firstDifference = i + 1;
    }
  }
  const lengthsDiffer = idle.hashes.length !== probed.hashes.length;
  return {
    respondsToInput: differing > 0 || lengthsDiffer,
    firstDifferentFrame: firstDifference,
    differingFrames: differing,
    comparedFrames: Math.max(0, n - firstInput),
  };
}

/**
 * A coarse luma sketch of a frame for a model that cannot see. Contrast is
 * stretched to the frame's own range, so a dark scene still shows its shapes;
 * the darkest colour is a space.
 */
export function asciiSketch(frame, columns = 48) {
  if (!frame) return '';
  const ramp = ' .:-=+*#%@';
  const cols = Math.max(8, Math.min(columns, frame.width));
  const rows = Math.max(4, Math.round((cols * frame.height) / frame.width / 2));
  const values = [];
  let lo = Infinity;
  let hi = -Infinity;
  // Each character is the mean luma of its whole block, so thin features
  // (one-pixel text, 8-pixel tiles) still register instead of being skipped.
  for (let r = 0; r < rows; r++) {
    const y0 = Math.floor((r * frame.height) / rows);
    const y1 = Math.max(y0 + 1, Math.floor(((r + 1) * frame.height) / rows));
    for (let c = 0; c < cols; c++) {
      const x0 = Math.floor((c * frame.width) / cols);
      const x1 = Math.max(x0 + 1, Math.floor(((c + 1) * frame.width) / cols));
      let sum = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const p = frame.pixels[y * frame.width + x];
          sum += 0.2126 * (p & 0xff) + 0.7152 * ((p >>> 8) & 0xff) + 0.0722 * ((p >>> 16) & 0xff);
        }
      }
      const luma = sum / ((y1 - y0) * (x1 - x0));
      values.push(luma);
      if (luma < lo) lo = luma;
      if (luma > hi) hi = luma;
    }
  }
  const span = hi - lo || 1;
  const lines = [];
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) {
      const t = (values[r * cols + c] - lo) / span;
      line += ramp[Math.min(ramp.length - 1, Math.round(t * (ramp.length - 1)))];
    }
    lines.push(line.replace(/\s+$/, ''));
  }
  return lines.join('\n');
}
