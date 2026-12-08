// Forge 3D kit — the game core: everything except the browser.
//
// createGameCore runs the same game logic in a page (game.js adds renderer,
// devices, menus, audio, the tuning bridge and the debug overlay) and headless
// in Node (tests, fast replays, experiments). Game code receives `ctx`:
//
//   ctx.config     the tunable config (live object; read values each step)
//   ctx.state      your game state — put everything snapshot.save needs here
//   ctx.rng        seeded random numbers (never Math.random)
//   ctx.input      actions: down / pressed / released / axis / look
//   ctx.time       { frame, t, step } — simulation time, not wall-clock time
//   ctx.events     the event bus mechanics use to talk
//   ctx.mechanics  the mechanics registry
//   ctx.settings   player settings; ctx.saves  save slots

import { createEvents } from './events.js';
import { createInput, DEFAULT_BINDINGS } from './input.js';
import { createLoop } from './loop.js';
import { createMechanics } from './mechanics.js';
import { checkRecording, compareCheckpoints, createRecorder, recordingFrames } from './record.js';
import { createRng } from './rng.js';
import { createSaves } from './save.js';
import { createSettings } from './settings.js';
import { checkSnapshot, hashState, makeSnapshot } from './snapshot.js';
import { safeStorage } from './storage.js';
import { collectTunables, configDiff, mergeConfig, setTunable } from './tune.js';

export const KIT_VERSION = '1.0.0';

export function createGameCore(options = {}) {
  const {
    id, version = 1, seed = 1, step = 1 / 60, maxSteps = 8,
    config: defaults = {}, actions = DEFAULT_BINDINGS, settings: settingDefaults = {},
    mechanics: mechanicDefs = [], mechanicsOrder = 'before', checkpointEvery = 60,
    setup, update, teardown, snapshot: snapshotHooks = {}, onConfig,
  } = options;
  if (!id || !/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error('createGame needs an id: lower-case letters, digits and dashes.');

  const storage = options.storage ?? safeStorage();
  // Two buses: ctx.events for gameplay (cleared on restart, because setup runs
  // again and re-adds its listeners) and game.events for the game's lifecycle.
  const events = createEvents();
  const lifecycle = createEvents();
  const settings = createSettings({ id, storage, defaults: settingDefaults });
  const input = createInput({ actions, lookScale: settings.get().sensitivity, invertY: settings.get().invertY });
  input.loadBindings(settings.get().bindings);
  const rng = createRng(seed);
  const recorder = createRecorder({ checkpointEvery });
  let frameSource = null;
  // What "changed" is measured against: the config once mechanics have added their defaults.
  let baseline = null;
  let booted = false;
  let playing = false;

  const ctx = {
    id, version, seed,
    config: mergeConfig(defaults, options.overrides || {}),
    state: {},
    rng, input, events, settings,
    saves: createSaves({ id, version, storage }),
    time: null,
    mechanics: null,
    game: null,
  };
  ctx.mechanics = createMechanics(ctx);

  // The state after a step. Inside a step the loop has not yet counted it, so the
  // recorder passes the frame the step is about to become.
  const stateHash = (frame = loop.frame) => hashState({ frame, rng: rng.getState(), state: snapshotHooks.save ? snapshotHooks.save(ctx) : null });

  const runStep = dt => {
    const frame = frameSource ? frameSource() : input.sample();
    input.apply(frame);
    if (mechanicsOrder === 'before') ctx.mechanics.update(dt);
    update?.(ctx, dt);
    if (mechanicsOrder === 'after') ctx.mechanics.update(dt);
    recorder.push(frame, () => stateHash(loop.frame + 1));
  };
  const loop = createLoop({ step, maxSteps, update: runStep, render: alpha => game.render?.(alpha) });
  loop.pause();
  ctx.time = { get frame() { return loop.frame; }, get t() { return loop.time; }, step };

  settings.onChange(next => {
    input.lookScale = next.sensitivity;
    input.invertY = next.invertY;
    input.resetBindings();
    input.loadBindings(next.bindings);
  });

  const resetState = () => {
    for (const key of Object.keys(ctx.state)) delete ctx.state[key];
    rng.reseed(seed);
    loop.setFrame(0);
    input.apply(null); input.apply(null);
  };

  const game = {
    kitVersion: KIT_VERSION,
    id, version, ctx, loop,
    events: lifecycle,
    render: null,                       // set by game.js; headless runs have none
    get config() { return ctx.config; },
    get frame() { return loop.frame; },
    get time() { return loop.time; },
    get paused() { return loop.paused; },
    get playing() { return playing; },
    get booted() { return booted; },

    async boot() {
      if (booted) return game;
      for (const def of mechanicDefs) ctx.mechanics.add(def);
      await setup?.(ctx);
      ctx.mechanics.setup();
      baseline = structuredClone(ctx.config);
      booted = true;
      lifecycle.emit('boot');
      return game;
    },
    /** Begin (or continue) simulation. */
    start() { playing = true; loop.resume(); lifecycle.emit('start'); },
    pause(reason = 'menu') { if (!loop.paused) { loop.pause(); lifecycle.emit('pause', reason); } },
    resume() { if (loop.paused && playing) { loop.resume(); lifecycle.emit('resume'); } },
    /** Run n fixed steps now, paused or not. */
    advance(n = 1) { loop.advance(n); },
    tick(nowMs) { return loop.tick(nowMs); },

    /** Back to frame 0 with a fresh state: teardown, then setup again. */
    async restart() {
      ctx.mechanics.teardown();
      await teardown?.(ctx);
      events.clear();
      resetState();
      await setup?.(ctx);
      ctx.mechanics.setup();
      lifecycle.emit('restart');
    },

    // ── snapshots ──
    snapshot(label = '') {
      return makeSnapshot({ game: id, version, frame: loop.frame, rng: rng.getState(), label, state: snapshotHooks.save ? structuredClone(snapshotHooks.save(ctx)) : null });
    },
    restore(snap) {
      const check = checkSnapshot(snap, { game: id, version });
      if (!check.ok) return check;
      if (!snapshotHooks.load) return { ok: false, reason: 'this game does not implement snapshot.load' };
      snapshotHooks.load(ctx, structuredClone(snap.state));
      rng.setState(snap.rng);
      loop.setFrame(snap.frame);
      input.apply(null); input.apply(null);
      lifecycle.emit('restore', snap);
      return { ok: true };
    },
    stateHash: () => stateHash(),

    // ── saves (a save is a snapshot in a slot) ──
    saveGame(slot = 'auto', label = '') { return ctx.saves.save(slot, game.snapshot(label), { label }); },
    loadGame(slot = 'auto') {
      const loaded = ctx.saves.load(slot);
      return loaded.ok ? game.restore(loaded.data) : loaded;
    },

    // ── recording and replay ──
    startRecording(label = '') {
      recorder.start({ snapshot: snapshotHooks.save && snapshotHooks.load ? game.snapshot('recording start') : null, game: id, version, label });
      lifecycle.emit('record.start');
    },
    stopRecording() {
      const recording = recorder.stop({ hashFinal: () => stateHash() });
      lifecycle.emit('record.stop', recording);
      return recording;
    },
    get recording() { return recorder.active; },
    /**
     * Replay a recording as fast as possible and compare state hashes.
     * Starts from its snapshot, or from a restart when it has none.
     * @returns {Promise<{ ok, steps, checkpoints, firstDivergence, reason? }>}
     */
    async replay(recording) {
      const check = checkRecording(recording, { game: id, version });
      if (!check.ok) return { ok: false, ...check, checkpoints: [], firstDivergence: null };
      if (recorder.active) return { ok: false, reason: 'stop recording before replaying', checkpoints: [], firstDivergence: null };
      const wasPaused = loop.paused;
      loop.pause();
      if (recording.snapshot) {
        const restored = game.restore(recording.snapshot);
        if (!restored.ok) return { ...restored, checkpoints: [], firstDivergence: null };
      } else await game.restart();
      const frames = recordingFrames(recording);
      const actual = [];
      frameSource = () => frames.next().value || { a: [], l: [0, 0], w: 0, v: {} };
      try {
        for (let n = 1; n <= recording.steps; n++) {
          loop.advance(1);
          if (n % recording.checkpointEvery === 0 || n === recording.steps) actual.push([n, stateHash()]);
        }
      } finally {
        frameSource = null;
        if (!wasPaused) loop.resume();
      }
      const result = compareCheckpoints(recording.checkpoints, actual);
      lifecycle.emit('replay', result);
      return { ...result, steps: recording.steps };
    },
    /** Feed frames from elsewhere (a visible replay); null returns to live input. */
    setFrameSource(fn) { frameSource = fn; },

    // ── config and tuning ──
    tunables: () => collectTunables(ctx.config),
    changedConfig: () => configDiff(baseline || defaults, ctx.config),
    /** Change one value. Hot values apply at once; cold ones restart from a snapshot. */
    setConfig(path, value) {
      const result = setTunable(ctx.config, path, value);
      if (!result.ok) return result;
      onConfig?.(ctx, result.path, result.value, result.hot);
      lifecycle.emit('config', result);
      if (!result.hot) game.restartFromSnapshot();
      return result;
    },
    /** Restart and, when the game supports snapshots, put it back where it was. */
    async restartFromSnapshot() {
      const snap = snapshotHooks.save && snapshotHooks.load ? game.snapshot('before restart') : null;
      await game.restart();
      if (snap) game.restore(snap);
    },

    describe() {
      return {
        kit: KIT_VERSION, version, frame: loop.frame, paused: loop.paused, playing, seed, step,
        tunables: collectTunables(ctx.config),
        mechanics: ctx.mechanics.list(),
        supports: { snapshot: !!(snapshotHooks.save && snapshotHooks.load), record: true, replayHash: !!snapshotHooks.save },
        actions: input.allBindings(),
      };
    },
    get mechanics() { return ctx.mechanics; },
    on: lifecycle.on,
  };
  ctx.game = game;
  return game;
}
