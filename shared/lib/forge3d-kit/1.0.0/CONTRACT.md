# Forge 3D kit 1.0.0 — contract

The runtime that **studio** projects in Game Forge 3D, Animation Forge 3D and
Simulation Forge 3D build on (spec 351). It is provisioned into the project at
`lib/forge3d/` and is **read-only**: never edit, copy, inline or minify it. Import it
through the import map:

```html
<script type="importmap">{"imports":{
  "three": "./lib/three/build/three.module.js",
  "three/addons/": "./lib/three/examples/jsm/",
  "forge3d": "./lib/forge3d/index.js",
  "forge3d/": "./lib/forge3d/"
}}</script>
```

This document is the whole contract. Each studio run records its SHA-256. A new kit
version is a new folder; this one never changes.

## 1. One call makes the game

```js
import * as THREE from 'three';
import { createGame } from 'forge3d';
import config from './config/game.json' with { type: 'json' };
import { mechanics } from './src/mechanics/index.js';

const game = await createGame({
  id: 'tidewall',              // lower-case, digits, dashes; names saves and settings
  title: 'Tidewall',           // title screen
  subtitle: 'Climb before the tide turns',
  version: 1,                  // bump when the snapshot/save format changes
  seed: 1,                     // ctx.rng seed (same seed, same game)
  config,                      // tunable values (section 4)
  actions: { … },              // optional: action → binding codes (section 3)
  actionLabels: { jump: 'Jump' },
  pointerLock: true,           // first/third-person mouse look
  mechanics,                   // optional: mechanic modules (section 6)
  setup(ctx) {},               // build the scene and the initial state (may be async)
  update(ctx, dt) {},          // ONE fixed step of game logic (dt = 1/60 s)
  render(ctx, alpha) {},       // optional: draw; default renders ctx.scene with ctx.camera
  teardown(ctx) {},            // optional: undo setup before a restart
  snapshot: {                  // strongly recommended: snapshots, saves, replays
    save: ctx => ctx.state,
    load: (ctx, data) => Object.assign(ctx.state, data),
  },
  onConfig(ctx, path, value, hot) {},   // optional: a tuned value changed
  onSettings(ctx, next, before) {},     // optional: graphics quality etc. changed
});
```

`createGame` creates the canvas, `ctx.renderer` (WebGLRenderer), `ctx.scene` and a
`ctx.camera` (PerspectiveCamera, FOV from settings). Pass `renderer`, `scene` or
`camera` to use your own; a WebGPU project passes its own renderer. The kit shows
the title screen, and the game runs when the player presses Start.

The kit provides the PC baseline: title / pause / settings screens; pause on
Escape, on lost focus and on lost pointer lock; graphics quality, resolution scale,
field of view, mouse sensitivity, invert Y, per-bus volume and key rebinding, all
saved per game; gamepad support; fullscreen; save and continue; the F3 debug
overlay; and the tuning bridge.

## 2. The rules that make snapshots and replays work

1. **All game logic runs in `update(ctx, dt)`**, which runs at a fixed 60 steps per
   second. `render` only draws and must not change `ctx.state`.
2. **Randomness comes from `ctx.rng`** (`next()`, `float(min, max)`, `int(min, max)`,
   `chance(p)`, `pick(list)`, `fork(label)`). Never use `Math.random()`.
3. **Time comes from `ctx.time`** (`frame`, `t` in seconds, `step`). Never use
   `Date.now()` or `performance.now()` for game logic.
4. **Player input comes from `ctx.input`** inside `update`. Never read DOM events for
   gameplay.
5. **Everything the game needs to continue lives in `ctx.state`**, and the
   `snapshot.save` / `snapshot.load` pair captures it completely: positions,
   velocities, health, timers, enemy states, level. Keep three.js objects out of
   it: store numbers, and in `load` move the meshes to match.
6. **Tunable numbers live in config** (section 4), read from `ctx.config` each step,
   never copied into constants.

Physics engines follow the same rules. Rapier steps inside `update` with
`world.timestep = ctx.time.step`; its state goes in the snapshot through `world.takeSnapshot()`
(a Uint8Array; store it as a plain array) and comes back through `RAPIER.World.restoreSnapshot(...)`.

## 3. Input

`ctx.input` inside `update`:

| Call | Meaning |
|---|---|
| `down(action)` | held this step |
| `pressed(action)` / `released(action)` | went down / up this step |
| `value(action)` | 0..1 (analog sticks and triggers; 1 for keys) |
| `axis(negative, positive)` | -1..1, e.g. `axis('moveLeft', 'moveRight')` |
| `look()` | `[dx, dy]` mouse / right-stick look this step, after sensitivity and invert-Y |
| `wheelDelta()` | mouse-wheel steps this step |

Default actions: `moveForward moveBack moveLeft moveRight jump sprint crouch interact
fire aim reload`. Pass `actions` to replace them: `{ dash: ['KeyQ', 'Pad5'] }`.
Codes are `KeyboardEvent.code` (`KeyW`, `Space`, `ShiftLeft`), `Mouse0`–`Mouse2`,
`Pad0`–`Pad16` (standard gamepad buttons; Pad0 is A/Cross) and `PadAxis0+` / `PadAxis1-`
(stick directions). The player can rebind them in Settings.

## 4. Config and tuning

Config is JSON. An optional `$meta` object beside the values describes them:

```json
{
  "player": {
    "runSpeed": 7, "jumpHeight": 2.2, "trailColor": "#66ccff",
    "$meta": {
      "runSpeed":   { "min": 2, "max": 15, "step": 0.1, "units": "m/s" },
      "jumpHeight": { "min": 0.5, "max": 6, "step": 0.05, "units": "m" },
      "trailColor": { "label": "Trail colour" }
    }
  },
  "world": { "gravity": 24, "difficulty": "normal",
    "$meta": { "gravity": { "min": 5, "max": 60, "cold": true }, "difficulty": { "options": ["easy", "normal", "hard"] } } }
}
```

- Numbers, booleans, `#rrggbb` colours and values with `options` are tunable.
- Values are **hot** by default: Forge changes them while the game runs, so read
  them from `ctx.config` every step. Mark a value `"cold": true` when changing it
  needs the world rebuilt (level size, entity counts). Forge then restarts the game
  and restores a snapshot.
- Use `onConfig(ctx, path, value, hot)` to apply a hot change that is not read every
  step (for example, a material colour).

## 5. Saves, settings, audio, assets

- **Saves:** `ctx.game.saveGame(slot = 'auto', label)` and `ctx.game.loadGame(slot)`;
  a save is a snapshot. The pause menu's "Save and quit to title" saves to `auto`, and
  the title screen offers Continue.
- **Settings:** `ctx.settings.get()` gives `{ quality, resolutionScale, fov,
  sensitivity, invertY, showFps, volume: { master, music, sfx, voice }, bindings }`.
  `ctx.settings.quality()` gives the preset `{ pixelRatio, antialias, shadows,
  shadowMapSize, effects: 'off' | 'low' | 'high', drawDistance }`. Scale shadows,
  post-processing and view distance with it, in `setup` and in `onSettings`.
- **Audio:** `ctx.audio.bus('music' | 'sfx' | 'voice')` is a GainNode on the kit's
  AudioContext (`ctx.audio.context`). Volumes follow the settings. With Tone.js:
  `ctx.audio.useTone(Tone)`, then connect to `ctx.audio.toneBus('music')`. With ZzFX:
  `ctx.audio.useZzfx(ZZFX)`. With Howler: `ctx.audio.useHowler(Howler)` and
  `volume: ctx.audio.level('sfx')` per sound. Audio starts on the player's first
  Start click.
- **Assets:** `ctx.assets.json(path)`, `text`, `arrayBuffer`, `texture(path)`,
  `gltf(GLTFLoader, path)` and `audioBuffer(path, context)`, with project-relative
  paths. These work in the project and in its one-page export.

## 6. Mechanics (Game Forge 3D)

```
src/mechanics/index.js   export const mechanics = [dash, grapple];   (update order)
src/mechanics/dash.js    export default { id, title, config, setup, update, teardown }
```

```js
export default {
  id: 'dash', title: 'Dash',
  config: { distance: 4, cooldown: 1.2, $meta: { distance: { min: 1, max: 10, units: 'm' } } },
  setup(ctx, cfg) { ctx.state.dash = { ready: 0 }; },
  update(ctx, dt, cfg) {
    const s = ctx.state.dash;
    s.ready = Math.max(0, s.ready - dt);
    if (ctx.input.pressed('sprint') && s.ready === 0) { …; s.ready = cfg.cooldown; ctx.events.emit('dash.start'); }
  },
  teardown(ctx) { delete ctx.state.dash; },
};
```

- A mechanic's `config` holds its defaults. The game's `config.mechanics.<id>` overrides
  them, and the tuning panel tunes them.
- Mechanics run in list order, before the game's `update` (pass
  `mechanicsOrder: 'after'` to change that).
- They talk through `ctx.events` (`on`, `once`, `emit`) and never import each other.
  Listeners added in `setup` are removed on restart, because `setup` runs again.
  `ctx.game.events` carries the game's lifecycle (`pause`, `resume`, `restart`,
  `restore`, `config`, `replay`) and keeps its listeners.
- Forge can switch a mechanic off and on while the game runs: `teardown` must undo
  `setup` completely.

## 7. The forge-tune/1 bridge (for Forge; games do not call it)

When the game runs inside Forge's preview frame, the kit answers `postMessage`
requests from the parent window only. Every message has `protocol: 'forge-tune/1'`,
a `type` and an optional `id`, which the reply echoes.

| Request | Reply |
|---|---|
| `hello` (also sent unasked at start) | `hello` `{ kit, version, frame, paused, tunables[], mechanics[], supports, actions }` |
| `config.get` | `config` `{ config, changed }` |
| `set { path, value }` | `ack { path, value, hot }` or `error { reason }` |
| `pause`, `resume`, `step { steps }` | `ack` |
| `snapshot.save { label }` | `snapshot { snapshot }` |
| `snapshot.load { snapshot }` | `ack` or `error { reason: 'version' … }` |
| `record.start { label }`, `record.stop` | `ack`, `recording { recording }` |
| `replay { recording }` | `replay.result { ok, steps, checkpoints[], firstDivergence }` |
| `mechanic.toggle { mechanic, enabled }` | `ack { mechanics }` |
| (F8 in game) | `note { frame, snapshot }` |

A **standalone** project may answer the same messages itself, but it never has to:
without the bridge, Forge edits the config file and reloads.

## 8. Headless

`import { createGameCore } from 'forge3d/core.js'` gives the same game object with
no DOM and no three.js: `boot()`, `start()`, `advance(n)`, `snapshot()`, `restore()`,
`startRecording()`, `stopRecording()`, `replay()`, `setConfig()`. Forge uses it for
fast replays and experiments. Keep `setup` and `update` free of DOM access where you
can: put scene building behind `if (ctx.scene)`.
