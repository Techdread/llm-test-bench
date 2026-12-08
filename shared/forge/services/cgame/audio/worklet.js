// worklet — the AudioWorkletProcessor that plays a game's <forge_audio.h>
// sound: its own Forge Audio Engine (fae.wasm) on the audio thread, so music
// keeps time however slowly the game draws. Commands arrive on the port
// (output.js); the engine's bytes come in processorOptions.
//
// Self-contained on purpose: an AudioWorkletGlobalScope has no URL,
// TextEncoder or fetch, so this file imports nothing (engine.js is the same
// calls for everywhere else).

function utf8(text) {
  const s = String(text ?? '');
  const out = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length) c = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(++i) - 0xdc00);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

class ForgeAudioProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const module = new WebAssembly.Module(options.processorOptions.wasm);
    this.x = new WebAssembly.Instance(module, { env: { emscripten_notify_memory_growth() {} } }).exports;
    this.x._initialize?.();
    this.x.fae_init(sampleRate);
    this.ptr = 0;
    this.frames = 0;
    this.sum = 0;
    this.count = 0;
    this.port.onmessage = (event) => this.command(event.data);
  }

  str(text, fn) {
    const bytes = utf8(text);
    const ptr = this.x.fae_alloc(bytes.length + 1);
    const view = new Uint8Array(this.x.memory.buffer, ptr, bytes.length + 1);
    view.set(bytes);
    view[bytes.length] = 0;
    try { return fn(ptr); } finally { this.x.fae_free(ptr); }
  }

  command(cmd) {
    const x = this.x;
    switch (cmd?.type) {
      case 'load': this.str(cmd.source || 'audio', s => this.str(cmd.text, t => x.fae_load(t, s))); break;
      case 'sfx': this.str(cmd.name, n => x.fae_sfx(n, cmd.volume ?? 1, cmd.pitch ?? 1, cmd.pan ?? 0)); break;
      case 'music': this.str(cmd.name, n => x.fae_music(n, 0.4)); break;
      case 'stop': x.fae_music_stop(0.4); break;
      case 'volume': x.fae_volume(cmd.master ?? 1, cmd.music ?? 0.8, cmd.sfx ?? 1); break;
      case 'reset': if (this.ptr) x.fae_free(this.ptr); x.fae_init(sampleRate); this.ptr = 0; this.frames = 0; break;   // the game restarted
      default: break;
    }
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    const frames = out[0].length;
    if (frames > this.frames) {
      if (this.ptr) this.x.fae_free(this.ptr);
      this.ptr = this.x.fae_alloc(frames * 8);
      this.frames = frames;
    }
    this.x.fae_render(this.ptr, frames);
    const mix = new Float32Array(this.x.memory.buffer, this.ptr, frames * 2);
    const left = out[0];
    const right = out[1] || out[0];
    for (let i = 0; i < frames; i++) {
      left[i] = mix[2 * i];
      if (right !== left) right[i] = mix[2 * i + 1];
      this.sum += mix[2 * i] * mix[2 * i];
    }
    // Twice a second: how loud the output was (RMS), so a page can show it.
    this.count += frames;
    if (this.count >= sampleRate / 2) {
      this.port.postMessage({ type: 'level', rms: Math.sqrt(this.sum / this.count) });
      this.sum = 0;
      this.count = 0;
    }
    return true;
  }
}

registerProcessor('forge-audio', ForgeAudioProcessor);
