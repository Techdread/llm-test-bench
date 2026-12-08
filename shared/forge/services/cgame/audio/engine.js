// engine — the Forge Audio Engine (shared/native/audio/fae.c, built to
// fae.wasm by tools/build-forge-audio.mjs) behind a small JS class.
//
// Runs anywhere WebAssembly does, synchronously once created: in the
// AudioWorklet that plays a game's sound (worklet.js), beside the game to
// answer audio_exists / audio_errors at once (session.js), and in node for the
// validator (parse errors, offline renders). No DOM, no fetch at module level.

export const FAE_WASM_URL = new URL('../../../../native/audio/fae.wasm', import.meta.url).href;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** The engine's bytes: fetched in a page or worker, read from disk in node. */
export async function loadFaeWasm() {
  if (typeof process !== 'undefined' && process.versions?.node && FAE_WASM_URL.startsWith('file:')) {
    const { readFile } = await import('node:fs/promises');
    return new Uint8Array(await readFile(new URL(FAE_WASM_URL)));
  }
  const response = await fetch(FAE_WASM_URL);
  if (!response.ok) throw new Error(`could not load the audio engine (${response.status})`);
  return new Uint8Array(await response.arrayBuffer());
}

export class FaeEngine {
  /** Synchronous: `bytes` is fae.wasm (a Uint8Array or a WebAssembly.Module). */
  constructor(bytes, sampleRate = 48000) {
    const module = bytes instanceof WebAssembly.Module ? bytes : new WebAssembly.Module(bytes);
    const instance = new WebAssembly.Instance(module, {
      env: { emscripten_notify_memory_growth() {} },
    });
    this.x = instance.exports;
    this.x._initialize?.();
    this.sampleRate = sampleRate;
    this.renderPtr = 0;
    this.renderFrames = 0;
    this.x.fae_init(sampleRate);
  }

  get memory() { return this.x.memory; }

  cstring(ptr) {
    if (!ptr) return '';
    const bytes = new Uint8Array(this.memory.buffer);
    let end = ptr;
    while (bytes[end]) end++;
    return decoder.decode(bytes.subarray(ptr, end));
  }

  withString(text, fn) {
    const bytes = encoder.encode(String(text ?? ''));
    const ptr = this.x.fae_alloc(bytes.length + 1);
    const view = new Uint8Array(this.memory.buffer, ptr, bytes.length + 1);
    view.set(bytes);
    view[bytes.length] = 0;
    try { return fn(ptr); } finally { this.x.fae_free(ptr); }
  }

  /** Every definition goes (also the live mix). */
  reset() { this.x.fae_init(this.sampleRate); this.renderPtr = 0; this.renderFrames = 0; }

  /** Definitions added; problems accumulate in messages(). */
  load(text, source = 'audio') {
    return this.withString(source, sourcePtr => this.withString(text, textPtr => this.x.fae_load(textPtr, sourcePtr)));
  }

  messages() { return this.cstring(this.x.fae_messages()); }
  count() { return this.x.fae_count(); }
  /** 0 none, 1 sfx, 2 instrument, 3 song. */
  kind(name) { return this.withString(name, ptr => this.x.fae_kind(ptr)); }
  sfx(name, volume = 1, pitch = 1, pan = 0) { return !!this.withString(name, ptr => this.x.fae_sfx(ptr, volume, pitch, pan)); }
  music(name, fade = 0.4) { return !!this.withString(name, ptr => this.x.fae_music(ptr, fade)); }
  stopMusic(fade = 0.4) { this.x.fae_music_stop(fade); }
  volume(master = 1, music = 0.8, sfx = 1) { this.x.fae_volume(master, music, sfx); }
  currentSong() { return this.cstring(this.x.fae_current_song()); }

  /** Renders `frames` stereo frames; the Float32Array (interleaved L R) is valid until the next call. */
  render(frames) {
    if (frames > this.renderFrames) {
      if (this.renderPtr) this.x.fae_free(this.renderPtr);
      this.renderPtr = this.x.fae_alloc(frames * 8);
      this.renderFrames = frames;
    }
    this.x.fae_render(this.renderPtr, frames);
    return new Float32Array(this.memory.buffer, this.renderPtr, frames * 2);
  }

  /** Each definition rendered on its own: { sounds: [...], songs: [...], messages }. */
  report() { return JSON.parse(this.cstring(this.x.fae_report())); }
}
