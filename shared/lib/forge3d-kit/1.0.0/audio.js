// Forge 3D kit — audio buses (master → music / sfx / voice) over Web Audio,
// driven by the volume settings, with adapters for Tone.js, Howler and ZzFX.
//
//   const out = kit.audio.bus('sfx');                 // a GainNode to connect to
//   kit.audio.useTone(Tone);  synth.connect(kit.audio.toneBus('music'));
//   kit.audio.useZzfx(ZZFX);  zzfx(...params)          // now plays through 'sfx'
//   kit.audio.useHowler(Howler); new Howl({ src, volume: kit.audio.level('sfx') })
//
// The context is created on first use and resumed on the first click or key
// press (browsers refuse to start audio before one).

export const BUSES = Object.freeze(['music', 'sfx', 'voice']);

export function createAudio(settings) {
  let context = null;
  let master = null;
  const buses = {};
  let tone = null;
  let howler = null;
  const toneBuses = {};

  const ensure = () => {
    if (context) return context;
    const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Ctx) return null;
    context = new Ctx();
    master = context.createGain();
    master.connect(context.destination);
    for (const name of BUSES) {
      buses[name] = context.createGain();
      buses[name].connect(master);
    }
    apply();
    return context;
  };
  const apply = () => {
    const volume = settings.get().volume;
    if (master) master.gain.value = volume.master;
    for (const name of BUSES) if (buses[name]) buses[name].gain.value = volume[name];
    if (tone) tone.getDestination().volume.value = tone.gainToDb(volume.master || 0.0001);
    if (howler) howler.volume(volume.master);
  };
  settings.onChange(apply);

  const api = {
    get context() { return ensure(); },
    /** The GainNode for 'master', 'music', 'sfx' or 'voice'. */
    bus(name = 'sfx') { ensure(); return name === 'master' ? master : buses[name] || buses.sfx; },
    /** The current volume of a bus times master (for libraries with their own output, e.g. Howler sounds). */
    level(name = 'sfx') { const v = settings.get().volume; return (v[name] ?? 1) * (howler ? 1 : v.master); },
    /** Resume after the first user gesture; game.js calls this on Start. */
    async unlock() { const ctx = ensure(); if (ctx && ctx.state !== 'running') { try { await ctx.resume(); } catch {} } if (tone) { try { await tone.start(); } catch {} } },
    suspend() { if (context?.state === 'running') context.suspend(); },
    resume() { if (context?.state === 'suspended') context.resume(); },

    /** Share the kit's context with Tone.js. Connect instruments to toneBus(name). */
    useTone(Tone) {
      tone = Tone;
      ensure();
      try { Tone.setContext(context); } catch (error) { console.warn('[forge3d] Tone.setContext failed; Tone plays on its own context.', error); }
      apply();
      return Tone;
    },
    toneBus(name = 'music') {
      if (!tone) throw new Error('Call kit.audio.useTone(Tone) first.');
      if (!toneBuses[name]) {
        toneBuses[name] = new tone.Gain(1);
        tone.connect(toneBuses[name], api.bus(name));
      }
      return toneBuses[name];
    },
    /** Howler keeps its own context: master volume follows settings; use level(bus) per sound. */
    useHowler(Howler) { howler = Howler; apply(); return Howler; },
    /** Route ZzFX through the 'sfx' bus on the kit's context. */
    useZzfx(ZZFX, busName = 'sfx') {
      ensure();
      const out = api.bus(busName);
      ZZFX.audioContext = context;
      ZZFX.playSamples = function playSamples(channels, volumeScale = 1, rate = 1, pan = 0, loop = false) {
        const buffer = context.createBuffer(channels.length, channels[0].length, this.sampleRate);
        channels.forEach((samples, i) => buffer.getChannelData(i).set(samples));
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = rate;
        source.loop = loop;
        const gain = context.createGain();
        gain.gain.value = this.volume * volumeScale;
        const panner = new StereoPannerNode(context, { pan });
        source.connect(panner).connect(gain).connect(out);
        source.gainNode = gain;
        source.start();
        return source;
      };
      return ZZFX;
    },
  };
  return api;
}
