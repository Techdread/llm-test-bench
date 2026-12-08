# Forge 3D simulation runtime 1.0.0 — contract

The runtime that **studio** projects in Simulation Forge 3D build on (spec 354). It is
provisioned at `lib/forge3d-sim/` and is **read-only**: never edit, copy, inline or
minify it. It keeps the page side of the model/view contract for you: the fixed-step
loop, `window.forgeSim`, rewind with checkpoints, cameras, picking and inspecting,
overlays, a panel with the time bar, live metric plots, parameters and rules, and the
tuning bridge. You write the **model** (a world and its rules) and the **view**.

```html
<script type="importmap">{"imports":{
  "three": "./lib/three/build/three.module.js",
  "three/addons/": "./lib/three/examples/jsm/",
  "forge3d-sim": "./lib/forge3d-sim/index.js",
  "forge3d-sim/model": "./lib/forge3d-sim/model.js"
}}</script>
<script type="module" src="./src/main.js"></script>
```

This document is the whole contract. A new runtime version is a new folder; this one
never changes.

## 1. The project

```
index.html                 the import map above and <script type="module" src="./src/main.js">; nothing else
src/main.js                one createSimulation({ … }) call
src/model/model.js         one defineModel({ … }) call, exported as the model contract (section 2)
src/model/world.js         optional: shared helpers for the world (geometry, lookups)
src/model/rules/<id>.js    one module per rule, named after its id (section 3)
src/model/rules/<id>/…     optional helpers used only by that rule
src/view/scene.js          the view (section 5)
config/default.json        dt, seed, world values, rules.<id> sections, view values (section 4)
experiments/suite.json     the experiments (as in the standalone contract)
tests/invariants.js        export const tests = [...]: it imports every tests/rules/<id>.js
tests/rules/<id>.js        export default [{ name, run(model) }]: the tests of one rule
README.md, forge-project.json
```

**Rules are the unit of change.** Forge changes one rule at a time ("pedestrians slow
down in dense crowds") and lets the change touch only that rule's module, its folder,
its tests file and its `rules.<id>` config section (a new rule may also add itself to
`model.js`'s rule list and `tests/invariants.js`). So keep each rule's code, numbers and
invariants with the rule, and share through `src/model/world.js`, never by one rule
reaching into another's module.

## 2. The model — `src/model/model.js`

```js
import { defineModel } from 'forge3d-sim/model';
import movement from './rules/movement.js';
import exits from './rules/exits.js';

const model = defineModel({
  create(config, rng, seed) { return { people: [...] }; },     // the world at step 0; rng is seeded
  rules: [movement, exits],                                    // run in this order every step
  metrics: state => ({ evacuated: …, evacuationTime: … }),     // every metric the suite names
  invariants: [{ id: 'inside-hall', check: (state, config) => true || 'what is wrong' }],
  snapshot: state => ({ people: state.people.map(p => [p.x, p.z, p.vx, p.vz]) }),
  inspect: (state, id) => ({ … }),                             // optional: one entity, JSON-safe
  done: state => state.people.every(p => p.out),               // optional: experiments stop early
  checkpoint: state => ({ … }), restore: (config, data, rng) => state,   // optional, both or neither
});
export const { createModel, step, metrics, invariants, snapshot, inspect, done, apply, rules, rulesOf, stochastic } = model;
export const checkpoint = model.checkpoint;
export const restore = model.restore;
```

- `src/model/` imports only `forge3d-sim/model`, its own files and the model libraries
  (Rapier, Jolt, cannon-es, Bounce, recast-navigation, Yuka, bitECS, simplex-noise,
  simple-statistics, d3-force-3d). Never three.js or the DOM: Forge runs the model in a
  Web Worker.
- `create` gets the config, a seeded `rng` and the seed. `rng.next()` is in [0, 1);
  also `rng.range(a, b)`, `rng.int(a, b)`, `rng.pick(list)`, `rng.chance(p)`,
  `rng.normal(mean, sd)`. Its state is kept and snapshotted for you. Never use
  `Math.random()`, `Date.now()` or `performance.now()`.
- `snapshot(state)` must be JSON-safe and complete: everything that evolves. Give one
  whenever the state holds engine objects (a Rapier world); without one the state is
  copied as JSON.
- `checkpoint`/`restore` (both or neither) make rewinding fast: the runtime keeps a
  checkpoint every model second and restores the nearest one. `restore(config, data,
  rng)` must rebuild a state that continues **exactly** as the original would (Forge
  checks this: `rewind-exact`). Without them, rewinding replays from the start.
- The runtime keeps the step count and time (`state.$` is the runtime's; leave it).

## 3. Rules — `src/model/rules/<id>.js`

```js
export default {
  id: 'movement',                       // the file's name
  title: 'Walk toward the exit',
  setup(state, ctx) {},                 // optional: once, after create
  step(state, dt, ctx) {                // every fixed step, in the order of model.js's list
    const { speed, personalSpace } = ctx.cfg;        // config.rules.movement
    …ctx.rng.next()…
  },
  invariants: [{ id: 'speed-limit', check: (state, cfg) => state.people.every(p => Math.hypot(p.vx, p.vz) <= cfg.maxSpeed + 1e-9) || 'someone is faster than maxSpeed' }],
};
```

`ctx` = `{ cfg (this rule's config section), config (all of it), rng, t, steps, rule }`.
A rule whose section has `"enabled": false` is skipped (the panel's rule buttons and
Forge switch rules this way). A rule changes only the state; it never draws.

## 4. Config — `config/default.json`

```json
{
  "dt": 0.05, "seed": 1,
  "hall": { "width": 30, "depth": 20, "$meta": { "width": { "min": 10, "max": 60, "step": 1, "units": "m" } } },
  "rules": {
    "movement": { "enabled": true, "speed": 1.3, "$meta": { "speed": { "min": 0.5, "max": 2.5, "step": 0.05, "units": "m/s" } } },
    "exits": { "enabled": true, "width": 2, "$meta": { "width": { "min": 0.5, "max": 6, "step": 0.25, "units": "m" } } }
  },
  "view": { "showFloorGrid": true, "personColor": "#5eead4" }
}
```

Every number a rule uses lives in its `rules.<id>` section with a `$meta` range and
units. World values have their own sections. Values under `view` only change the
picture: the panel and Forge apply them at once. Changing anything else rebuilds the
model from the same seed and replays it to the same step.

## 5. The view — `src/view/scene.js`

```js
import * as THREE from 'three';
export default {
  setup(ctx) {                          // build the scene once (and again after a model-config change)
    ctx.scene.add(new THREE.HemisphereLight(0xffffff, 0x223344, 1.5));
    const people = new THREE.InstancedMesh(geometry, material, count);
    people.userData.entityIds = i => ctx.state.people[i].id;   // picking: entity ids per instance
    ctx.scene.add(people);
    ctx.shared.people = people;
  },
  capture(ctx, state) {},               // optional: before each step (keep previous positions to interpolate)
  update(ctx, state, alpha) {},         // every frame: move meshes; alpha in [0, 1] between the last two steps
  positionOf(ctx, state, id) {},        // optional: [x, y, z] of an entity, for the follow camera
};
```

`ctx` = `{ THREE, scene, camera, renderer, controls (OrbitControls), config, view (config.view),
state, steps, t, dt, shared }`. The view **reads** the state and never changes it. Mark
pickable meshes with `userData.entityId`, or an InstancedMesh with
`userData.entityIds` (an array, or a function of the instance index). Clicking shows
`inspect(state, id)`.

## 6. The page — `src/main.js`

```js
import { createSimulation, trails, vectors, heatmap, labels } from 'forge3d-sim';
import * as model from './model/model.js';
import view from './view/scene.js';
import config from '../config/default.json' with { type: 'json' };

await createSimulation({
  id: 'hall-exit', title: 'Hall exit', model, view, config,
  views: [{ id: 'overview', label: 'Overview' }, { id: 'exit', label: 'Exit', kind: 'fixed', position: [0, 6, -14], target: [0, 0, -10] }],
  overlays: [
    trails({ of: s => s.people.map(p => [p.id, p.x, 0.1, p.z]) }),
    vectors({ id: 'velocity', of: s => s.people.map(p => [p.x, 0.9, p.z, p.vx, 0, p.vz]) }),
    heatmap({ id: 'heatmap', size: [30, 20], grid: s => s.density }),   // { nx, nz, values }
    labels({ of: s => s.people.slice(0, 20).map(p => [p.id, p.x, 2, p.z]) }),
  ],
  plot: ['evacuated', 'meanSpeed'],     // metrics drawn as live plots (default: the first three)
});
```

Camera kinds: `orbit` (default), `top-down`, `fixed`, `follow-entity`, and `free`
(always added). Without a position, a view frames the whole scene.

The runtime provides `window.forgeSim` (version 1: dt, steps, seed, config, playing,
speed, snapshot, metrics, play, pause, stepOnce, setSpeed, reset, seekStep, views,
setView, follow, overlays, setOverlay, pick, inspect, rules, setRuleEnabled, setValue)
and the forge-tune/1 bridge (rules appear as switchable "mechanics"). Do not write
either.

## 7. What Forge checks

Everything in the standalone contract (`model-dom-free`, `deterministic`,
`rate-independent`, `view-reads-only`, `invariants-hold`, `experiment-runs` …), plus
`rules-modular` (each rule in its own module, listed in `model.js`, with its own
`rules.<id>` config section) and, when the model has checkpoints, `rewind-exact`.
