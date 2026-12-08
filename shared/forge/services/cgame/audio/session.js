// session — what a running C game's <forge_audio.h> calls do in a browser or in
// node (the validator). One per game run.
//
// A "mirror" FaeEngine beside the game answers at once (how many sounds,
// does a name exist, what is wrong with the files); every call that makes a
// sound is also handed to `output` (the page's AudioWorklet: output.js), which
// runs its own engine with the same files. The session also keeps a tally of
// what the game played, for the boot check and run_project's report.

import { audioFilePaths } from './api.js';

const decoder = new TextDecoder();
const asText = (data) => (typeof data === 'string' ? data : decoder.decode(data));
const finite = (v, fallback) => (Number.isFinite(v) ? v : fallback);

/**
 * @param {object} options
 * @param {import('./engine.js').FaeEngine} options.engine   the mirror (no sound)
 * @param {Map<string, Uint8Array|string>|null} [options.files]   project files (data/audio/*.txt are loaded)
 * @param {(cmd: object) => void} [options.output]   where sound commands go (none: silent)
 */
export function createAudioSession({ engine, files = null, output = null } = {}) {
  const tally = { init: 0, loaded: 0, sfx: {}, music: [], unknown: {}, calls: 0, errors: '' };
  let initialised = false;
  const send = (cmd) => { try { output?.(cmd); } catch { /* the sound is optional; the game goes on */ } };
  const note = (kind, name) => {
    tally.calls++;
    if (!engine.kind(name)) { tally.unknown[name] = (tally.unknown[name] || 0) + 1; return false; }
    if (kind === 'sfx') tally.sfx[name] = (tally.sfx[name] || 0) + 1;
    else if (tally.music[tally.music.length - 1] !== name && tally.music.length < 50) tally.music.push(name);
    return true;
  };

  const session = {
    tally,
    /** audio_init: loads every data/audio/*.txt (once; later calls just answer). */
    init() {
      tally.init++;
      if (!initialised) {
        initialised = true;
        const paths = files ? audioFilePaths(files.keys()) : [];
        for (const path of paths) {
          const text = asText(files.get(path));
          tally.loaded += engine.load(text, path);
          send({ type: 'load', text, source: path });
        }
        tally.errors = engine.messages();
      }
      return engine.count();
    },
    load(text) {
      const added = engine.load(String(text ?? ''), 'audio_load');
      tally.loaded += added;
      tally.errors = engine.messages();
      send({ type: 'load', text: String(text ?? ''), source: 'audio_load' });
      return added;
    },
    sfx(name, volume = 1, pitch = 1, pan = 0) {
      if (!note('sfx', name)) return;
      send({ type: 'sfx', name, volume: finite(volume, 1), pitch: finite(pitch, 1), pan: finite(pan, 0) });
    },
    music(name) {
      if (!note('music', name)) return;
      engine.music(name, 0.4);
      send({ type: 'music', name });
    },
    stopMusic() { tally.calls++; engine.stopMusic(0.4); send({ type: 'stop' }); },
    volume(master, music, sfx) {
      send({ type: 'volume', master: finite(master, 1), music: finite(music, 0.8), sfx: finite(sfx, 1) });
    },
    exists(name) { return engine.kind(name) ? 1 : 0; },
    errors() { return engine.messages(); },
  };
  return session;
}

/** A tally in a few words, for run_project and the validator. */
export function describeAudioTally(tally) {
  if (!tally || (!tally.init && !tally.calls)) return 'no <forge_audio.h> calls';
  const sfx = Object.entries(tally.sfx).map(([n, c]) => `${n}×${c}`).join(', ');
  const unknown = Object.entries(tally.unknown).map(([n, c]) => `${n}×${c}`).join(', ');
  return [
    `audio_init ${tally.init ? `called (${tally.loaded} sounds/songs loaded)` : 'NOT called'}`,
    `effects played: ${sfx || 'none'}`,
    `music: ${tally.music.length ? tally.music.join(' → ') : 'none'}`,
    unknown && `names with no sound: ${unknown}`,
  ].filter(Boolean).join('; ');
}
