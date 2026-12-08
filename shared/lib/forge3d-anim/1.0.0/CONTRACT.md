# Forge 3D animation runtime 1.0.0 — contract

The runtime that **studio** projects in Animation Forge 3D build on (spec 353). It is
provisioned at `lib/forge3d-anim/` and is **read-only**: never edit, copy, inline or
minify it. It keeps the time contract for you: `window.forgeAnimation`, the player,
transitions between shots, and the tuning bridge. You write the timeline, the shots
and the look.

```html
<script type="importmap">{"imports":{
  "three": "./lib/three/build/three.module.js",
  "three/addons/": "./lib/three/examples/jsm/",
  "forge3d-anim": "./lib/forge3d-anim/index.js",
  "forge3d-anim/": "./lib/forge3d-anim/"
}}</script>
<script type="module" src="./src/main.js"></script>
```

This document is the whole contract. Each studio run records its SHA-256. A new
runtime version is a new folder; this one never changes.

## 1. The project

```
index.html            the import map above and <script type="module" src="./src/main.js">; nothing else
src/main.js           one createAnimation({ … }) call
src/timeline.json     the shots in order, each with its length
src/shots/<id>.js     one module per shot, named after its id
src/shots/<id>/…      optional helpers used only by that shot
src/rig/…             what several shots share: characters, sets, materials, the score
config/look.json      the look values a director would tune
README.md, forge-project.json
```

**Shots are the unit of change.** Forge changes one shot at a time ("make the crane
shot slower") and lets the change touch only that shot's module, its folder, its
timeline entry and its section of the look. So keep each shot's code in its own
module, and share through `src/rig/` and `ctx.shared`, never by one shot reaching
into another.

## 2. One call makes the animation

```js
import { createAnimation } from 'forge3d-anim';
import timeline from './timeline.json' with { type: 'json' };
import look from '../config/look.json' with { type: 'json' };
import dawn from './shots/dawn.js';
import ignite from './shots/ignite.js';
import crane from './shots/crane.js';
import { buildDesert } from './rig/desert.js';
import { renderScore } from './rig/score.js';

await createAnimation({
  id: 'beacon-dawn',        // lower-case, digits, dashes
  title: 'Beacon at Dawn',
  timeline,                 // section 3
  shots: [dawn, ignite, crane],
  look,                     // section 5; read it in renderAt, never copy values out of it
  fps: 30,                  // preferred playback rate
  aspect: '16:9',           // the picture is letterboxed to this
  seed: 7,                  // ctx.rng() seed
  setup: async ctx => { ctx.shared.desert = buildDesert(ctx); },   // optional: before any shot
  audio: (sampleRate, ctx, layout) => renderScore(sampleRate, ctx, layout),  // optional, section 6
  render: null,             // optional, section 7
  markers: [],              // optional extra { t, label }; every shot start is a marker already
  loop: false,              // true: an endless loop of the timeline's length (the last frame meets the first)
});
```

`createAnimation` sets up every shot, sets `window.forgeAnimation`, draws frame 0 and
starts the player (play/pause on Space, scrub bar, time, sound toggle, a button per
marker, letterboxed to `aspect`). Do not write a player, a resize handler or a
render loop: the runtime has them.

## 3. The timeline — `src/timeline.json`

```json
{ "shots": [
  { "id": "dawn",   "length": 10 },
  { "id": "ignite", "length": 8,  "transition": { "type": "crossfade", "duration": 1 } },
  { "id": "crane",  "length": 12, "transition": { "type": "dip", "duration": 1.5 } }
] }
```

- Shots play in this order. **Lengths only:** each shot starts where the previous one
  ends, so a longer shot moves every later shot along and nothing else changes. The
  animation's duration is the sum of the lengths.
- `transition` leads INTO the shot: `cut` (default), `crossfade`, `wipe` (left to
  right) or `dip` (through black), with a `duration` in seconds. It is centred on the
  cut: a 1 s crossfade into a shot starting at 10 s runs 9.5–10.5 s.
- During a transition both shots draw: the outgoing one up to half the transition
  past its length, the incoming one from half the transition before 0. A shot must
  draw sensibly for local times a little outside `[0, length]` (clamp or extrapolate).
- Ids: lower-case letters, digits and dashes; the module is `src/shots/<id>.js`.

## 4. A shot — `src/shots/<id>.js`

```js
export default {
  id: 'ignite',
  title: 'The fire catches',
  // Once, before anything is drawn. Build this shot's world; return its stage.
  setup(ctx, shot) {
    const scene = new ctx.THREE.Scene();
    const camera = new ctx.THREE.PerspectiveCamera(35, ctx.aspect, 0.1, 500);
    scene.add(ctx.shared.desert.clone());           // shared things from setup / src/rig
    const flame = makeFlame(ctx);
    scene.add(flame.group);
    return { scene, camera, flame };                // scene and camera are required; add anything else
  },
  // Pose everything for local time t (seconds since this shot started).
  renderAt(ctx, t, stage, shot) {
    const k = Math.min(1, Math.max(0, t / shot.length));
    stage.camera.position.set(4 - k, 1.6, 6);
    stage.camera.lookAt(0, 1.2, 0);
    stage.flame.setIntensity(ctx.look.fire.intensity * ease(k));
  },
  teardown(ctx, stage) { /* optional: dispose what setup made */ },
  resize(ctx, stage) { /* optional: the canvas is now ctx.width × ctx.height */ },
};
```

- `renderAt` only POSES the stage; the runtime renders it (section 7). It must depend
  only on `t`, `ctx.look` and seeded randomness: never `Date.now`, `performance.now`,
  `Math.random`, a clock's delta or how many frames came before. Seeking backwards,
  out of order, must draw the same picture.
- Every shot has its own `scene` and `camera`. Each shot's camera gets the
  animation's aspect automatically.
- `ctx` holds: `THREE`, `renderer`, `look` (live), `shared`, `fps`, `aspect`,
  `width`, `height`, `rng(seed?)`, `hash(...ints)` and `createStepper(...)`.

## 5. The look — `config/look.json`

Every value a director would tweak: colours, light strengths, bloom, fog, camera
lens, speeds, timing offsets within a shot. Group values by shot where they belong
to one shot, and give ranges in a `$meta` block beside each section:

```json
{
  "global": { "exposure": 1.1, "fog": "#1a2340", "$meta": { "exposure": { "min": 0.3, "max": 2.5, "step": 0.05 } } },
  "shots": {
    "ignite": { "flareAt": 2.5, "fireColour": "#ff8a3d", "$meta": { "flareAt": { "min": 0, "max": 6, "step": 0.1, "units": "s" } } }
  }
}
```

Forge's tuning panel changes these live: the runtime updates `ctx.look` and redraws the
current frame at once, so read `ctx.look…` inside `renderAt` every time. A value that
needs the world rebuilt (geometry detail, particle counts) is marked `"cold": true`;
the runtime then runs every shot's teardown and setup again. Numbers, booleans,
`#rrggbb` colours and values with `options` are tunable.

## 6. Sound

`audio(sampleRate, ctx, layout)` returns the WHOLE soundtrack as an `AudioBuffer` of
exactly the animation's duration, rendered offline (an `OfflineAudioContext`, or
`Tone.Offline` when Tone.js is provisioned). `layout.shots` gives each shot's
`start` and `end`, so cues can follow the cuts. Pictures that react to the music
read an envelope precomputed from that buffer, never a live analyser. The player
plays it and keeps the picture in sync.

## 7. Rendering

By default the runtime calls `renderer.render(stage.scene, stage.camera)` to the
canvas. For post-processing:
- `render(ctx, stage)` on ONE shot renders that shot yourself (for example through a
  composer you built in its setup);
- `render(ctx, scene, camera, stage)` on `createAnimation` does it for every shot.

Either way, render **to the canvas** (the screen), never only into a render target:
transitions copy the finished picture of each shot and blend them. The renderer is
created with `preserveDrawingBuffer: true`.

## 8. Things you can simulate

Closed-form motion (sin, easing, keyframes, anime.js timelines created paused and
`seek`ed to `t * 1000`) needs nothing more. Anything stepped (particles, flocks,
springs, cloth, physics) uses a stepper, so it can be asked for any time:

```js
const sim = ctx.createStepper({
  init: () => ({ p: new Float32Array(600) }),      // the state at t = 0 (seeded, never Math.random)
  step: (s, dt, t) => { /* advance s in place by dt */ },
  dt: 1 / 60, checkpointEvery: 1,                  // a cached checkpoint each second
});
const state = sim.at(t);                            // any t, any order
```

`ctx.rng(seed)` makes a seeded generator (`rng()`, `rng.range(a, b)`, `rng.int(a, b)`,
`rng.pick(list)`); `ctx.hash(i, j)` gives a fixed number in [0, 1) per index, for
per-particle "randomness" with no state.

## 9. What Forge does with it

- **Shot list:** each shot's time range and thumbnail, and a switch to watch the film
  without it (`forgeAnimation.shots`, `forgeAnimation.setShotEnabled(id, on)`).
- **Tuning:** the look values over the `forge-tune/1` bridge (`hello` lists them with
  their `$meta`; `set { path, value }` changes one; `shot.toggle { shot, enabled }`).
- **Change this moment:** pick a time range; Forge works out which shots it covers and
  asks for a change limited to them, with the frames attached as pictures.
- **Checks:** the time contract (seeking, motion, length, audio, player) plus the
  structure above: the timeline parses, every shot has its module, each module
  exports `id`, `setup` and `renderAt`.
