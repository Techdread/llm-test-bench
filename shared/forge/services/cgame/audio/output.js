// output — a page's speakers for <forge_audio.h>: an AudioContext with the
// forge-audio AudioWorklet (worklet.js). Browsers start audio only after the
// player touches the page, so commands wait in a queue until then; the latest
// song request is kept, effects asked for before that moment are dropped (a
// late jump sound would be worse than none).

import { FAE_WASM_URL } from './engine.js';

const WORKLET_URL = new URL('./worklet.js', import.meta.url).href;

/** -> { send(cmd), unlock(), close(), state() } */
export function createAudioOutput({ wasmBytes = null } = {}) {
  let context = null;
  let node = null;
  let starting = null;
  let failed = null;
  const pending = [];   // loads and volume, in order
  let wantSong = null;  // { type: 'music' } | { type: 'stop' } | null
  let level = null;     // the worklet's last output RMS

  async function start() {
    if (starting) return starting;
    starting = (async () => {
      const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AudioCtx) throw new Error('this browser has no Web Audio');
      context = new AudioCtx({ latencyHint: 'interactive' });
      const bytes = wasmBytes || new Uint8Array(await (await fetch(FAE_WASM_URL)).arrayBuffer());
      await context.audioWorklet.addModule(WORKLET_URL);
      node = new AudioWorkletNode(context, 'forge-audio', {
        numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { wasm: bytes },
      });
      node.connect(context.destination);
      node.port.onmessage = (event) => { if (event.data?.type === 'level') level = event.data.rms; };
      for (const cmd of pending.splice(0)) node.port.postMessage(cmd);
      if (wantSong) node.port.postMessage(wantSong);
      wantSong = null;
    })().catch((error) => { failed = error; console.warn('[forge-audio] no sound:', error.message); });
    return starting;
  }

  return {
    send(cmd) {
      // Once the worklet exists everything goes to it (a suspended context
      // still takes loads and songs); effects only while sound is running.
      if (node) { if (cmd.type !== 'sfx' || context.state === 'running') node.port.postMessage(cmd); return; }
      if (cmd.type === 'reset') { pending.length = 0; wantSong = null; return; }
      if (cmd.type === 'load' || cmd.type === 'volume') pending.push(cmd);
      else if (cmd.type === 'music' || cmd.type === 'stop') wantSong = cmd;
    },
    /** Call from a key or click handler: starts (or resumes) the sound. */
    async unlock() {
      await start();
      if (context && context.state !== 'running') await context.resume().catch(() => {});
    },
    close() { try { context?.close(); } catch { /* already closed */ } },
    state: () => (failed ? `failed: ${failed.message}` : context ? context.state : 'waiting for the first key or click'),
    /** Output loudness (RMS, 0..1) over the last half second, or null before sound starts. */
    level: () => level,
  };
}
