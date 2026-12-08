// render — a Forge Audio sound or song as a WAV file, rendered offline by the
// engine (no AudioContext): what the Sound Bank stores and what a person can
// download and play anywhere. DOM-free.

import { FaeEngine, loadFaeWasm } from './engine.js';

const RATE = 48000;

/** 16-bit stereo PCM WAV from interleaved floats. */
export function encodeWav(samples, rate = RATE) {
  const frames = samples.length / 2;
  const bytes = new Uint8Array(44 + frames * 4);
  const view = new DataView(bytes.buffer);
  const tag = (at, s) => { for (let i = 0; i < 4; i++) bytes[at + i] = s.charCodeAt(i); };
  tag(0, 'RIFF'); view.setUint32(4, 36 + frames * 4, true); tag(8, 'WAVE');
  tag(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 4, true); view.setUint16(32, 4, true); view.setUint16(34, 16, true);
  tag(36, 'data'); view.setUint32(40, frames * 4, true);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(v * 32767), true);
  }
  return bytes;
}

/**
 * Render one sound or song by name. `texts`: [[source, text]] (every file it
 * needs). A looping song plays one pass and fades out; `maxSeconds` caps it.
 * -> { wav, seconds, kind, messages }
 */
export async function renderToWav(texts, name, { wasm = null, maxSeconds = 180, fade = 1.5 } = {}) {
  const engine = new FaeEngine(wasm || await loadFaeWasm(), RATE);
  for (const [source, text] of texts) engine.load(text, source);
  const kind = engine.kind(name);
  if (!kind) throw new Error(`no sound or song called ${name}`);
  const report = engine.report();
  const item = kind === 3 ? report.songs.find(s => s.name === name) : report.sounds.find(s => s.name === name);
  const isSong = kind === 3;
  const seconds = Math.min(maxSeconds, (item?.seconds || 1) + (isSong ? (item?.loops ? fade : 1.0) : 0.1));
  const frames = Math.ceil(seconds * RATE);
  const out = new Float32Array(frames * 2);
  engine.volume(1, 1, 1);
  if (isSong) engine.music(name, 0); else engine.sfx(name, 1, 1, 0);
  const block = 1024;
  for (let at = 0; at < frames; at += block) {
    const n = Math.min(block, frames - at);
    if (isSong && item?.loops && at >= (seconds - fade) * RATE && at - block < (seconds - fade) * RATE) engine.stopMusic(fade);
    out.set(engine.render(n), at * 2);
  }
  return { wav: encodeWav(out), seconds, kind: isSong ? 'song' : kind === 1 ? 'sfx' : 'instrument', messages: engine.messages() };
}
