// Project-library pins for the Three.js Forge family (spec 351): Game Forge 3D,
// Animation Forge 3D and Simulation Forge 3D.
//
// Plain data, no imports, so tools/three-forge-pins.mjs can read it to generate
// the hash table (pinnedFiles.js) and projectLibraries.js can turn it into
// ordinary PROJECT_LIBRARIES entries. Every library here is vendored under
// shared/lib and exercised by tools/three-forge-libs-verify.mjs.
//
// A pin:
//   entry     { type: 'module', path, importExample } | { type: 'classic', path, globalName }
//             | { type: 'files', path, usage } (assets used by path, e.g. fonts)
//   files     [sharedLibPath, projectPath]  — a file, or a folder copied whole
//   addons    three.js add-ons (examples/jsm paths) the pin needs; the generator
//             adds each one's import closure to the files
//   importMap specifier → project path; merged into the page's one import map
//   requires  ids that must also be selected; an inner array means "any one of"

export const THREE3D_DOMAINS = Object.freeze(['game3d', 'animation3d', 'simulation3d']);
export const THREE3D_VERSION = '0.187.0';
const T = `three/${THREE3D_VERSION}`;

const THREE_MAP = {
  three: './lib/three/build/three.module.js',
  'three/addons/': './lib/three/examples/jsm/',
  'three/examples/jsm/': './lib/three/examples/jsm/',
};

export const THREE3D_PIN_SPECS = Object.freeze([
  // ── Engine (one) ──
  {
    id: 'three-187', label: 'Three.js r187', version: THREE3D_VERSION, group: 'engine',
    description: 'Modern ES-module three.js with WebGL. Add-ons from examples/jsm are provisioned on request.',
    entry: { type: 'module', path: 'lib/three/build/three.module.js', importExample: 'import * as THREE from "three";\nimport { OrbitControls } from "three/addons/controls/OrbitControls.js";' },
    files: [[`${T}/build/three.module.js`, 'lib/three/build/three.module.js'], [`${T}/build/three.core.js`, 'lib/three/build/three.core.js']],
    importMap: THREE_MAP,
    briefing: [
      'Import three.js and its add-ons only through the bare specifiers "three" and "three/addons/…"; never by a relative path into lib/.',
      'Add-ons (controls, loaders, post-processing passes, CCDIKSolver, GPUComputationRenderer, Sky, Water…) are provisioned on request with the add_addon tool before you import them. Physics helpers (RapierPhysics.js, JoltPhysics.js, AmmoPhysics.js) are refused: use a physics library pin directly.',
      'Drive the loop with renderer.setAnimationLoop; size the renderer to its canvas and handle resize; dispose geometries, materials and textures you replace.',
    ],
  },
  {
    id: 'three-187-webgpu', label: 'Three.js r187 + WebGPU/TSL', version: THREE3D_VERSION, group: 'engine',
    description: 'Three.js r187 with WebGPURenderer and the TSL node-material language as well as WebGL.',
    entry: { type: 'module', path: 'lib/three/build/three.webgpu.js', importExample: 'import * as THREE from "three/webgpu";\nimport { uniform, vec3 } from "three/tsl";' },
    files: [
      [`${T}/build/three.module.js`, 'lib/three/build/three.module.js'], [`${T}/build/three.core.js`, 'lib/three/build/three.core.js'],
      [`${T}/build/three.webgpu.js`, 'lib/three/build/three.webgpu.js'], [`${T}/build/three.tsl.js`, 'lib/three/build/three.tsl.js'],
    ],
    importMap: { ...THREE_MAP, 'three/webgpu': './lib/three/build/three.webgpu.js', 'three/tsl': './lib/three/build/three.tsl.js' },
    briefing: [
      'Use WebGPURenderer from "three/webgpu" and await renderer.init() before the first frame; materials with TSL nodes come from "three/webgpu" and node functions from "three/tsl".',
      'WebGPURenderer falls back to WebGL 2 by itself when WebGPU is missing; do not write a second renderer path.',
      'Add-ons are provisioned on request with add_addon, as for the WebGL pin.',
    ],
  },

  // ── Physics (one) ──
  {
    id: 'rapier-021', label: 'Rapier 0.21.0', version: '0.21.0', group: 'physics',
    description: 'Default 3D physics: rigid bodies, colliders, joints, character controller, ray casts. Deterministic on one machine.',
    entry: { type: 'module', path: 'lib/rapier/rapier.mjs', importExample: 'import RAPIER from "rapier";\nawait RAPIER.init();' },
    files: [['@dimforge/rapier3d-compat/0.21.0/rapier.mjs', 'lib/rapier/rapier.mjs'], ['@dimforge/rapier3d-compat/0.21.0/LICENSE', 'lib/licenses/rapier-0.21.0.txt']],
    importMap: { rapier: './lib/rapier/rapier.mjs' },
    briefing: [
      'Call await RAPIER.init() once before creating a world. The WASM is inside the module: nothing is fetched.',
      'Step with a fixed timestep (world.timestep = 1/60; world.step()) from an accumulator, then copy body.translation()/rotation() into meshes.',
      'Use RAPIER.KinematicCharacterController (world.createCharacterController(offset)) for player movement on slopes and stairs.',
      'Free what you remove (world.removeRigidBody) and call world.free() when rebuilding the world.',
    ],
  },
  {
    id: 'rapier-021-simd', label: 'Rapier 0.21.0 (SIMD)', version: '0.21.0', group: 'physics',
    description: 'The same Rapier API, faster on large scenes; needs WASM SIMD (every current desktop browser).',
    entry: { type: 'module', path: 'lib/rapier/rapier.mjs', importExample: 'import RAPIER from "rapier";\nawait RAPIER.init();' },
    files: [['@dimforge/rapier3d-simd-compat/0.21.0/rapier.mjs', 'lib/rapier/rapier.mjs'], ['@dimforge/rapier3d-simd-compat/0.21.0/LICENSE', 'lib/licenses/rapier-0.21.0.txt']],
    importMap: { rapier: './lib/rapier/rapier.mjs' },
    briefing: [
      'Exactly the Rapier API: await RAPIER.init(), fixed timestep, copy transforms to meshes.',
      'Use it for scenes with hundreds of bodies; for small scenes the plain rapier-021 build is the same API and smaller.',
    ],
  },
  {
    id: 'jolt', label: 'Jolt Physics 1.1.2', version: '1.1.2', group: 'physics',
    description: 'Vehicles, characters, soft bodies and very large body counts.',
    entry: { type: 'module', path: 'lib/jolt/jolt-physics.wasm-compat.js', importExample: 'import initJolt from "jolt-physics";\nconst Jolt = await initJolt();' },
    files: [['jolt-physics/1.1.2/jolt-physics.wasm-compat.js', 'lib/jolt/jolt-physics.wasm-compat.js'], ['jolt-physics/1.1.2/LICENSE', 'lib/licenses/jolt-physics-1.1.2.txt']],
    importMap: { 'jolt-physics': './lib/jolt/jolt-physics.wasm-compat.js' },
    briefing: [
      'const Jolt = await initJolt(); then set up JoltSettings, object and broad-phase layers and a JoltInterface as in the JoltPhysics.js examples.',
      'Jolt objects created with new must be released with Jolt.destroy(obj); leaking Vec3/RVec3 in a frame loop exhausts memory.',
    ],
  },
  {
    id: 'cannon-es', label: 'cannon-es 0.20.0', version: '0.20.0', group: 'physics',
    description: 'Small pure-JavaScript rigid-body physics (340 KB): small scenes and small one-page exports.',
    entry: { type: 'module', path: 'lib/cannon-es/cannon-es.js', importExample: 'import * as CANNON from "cannon-es";' },
    files: [['cannon-es/0.20.0/cannon-es.js', 'lib/cannon-es/cannon-es.js'], ['cannon-es/0.20.0/LICENSE', 'lib/licenses/cannon-es-0.20.0.txt']],
    importMap: { 'cannon-es': './lib/cannon-es/cannon-es.js' },
    briefing: [
      'Use world.fixedStep() (or world.step(1/60, dt, 3)) and copy body.position/quaternion into meshes each frame.',
      'For player movement use a sphere or capsule body with fixedRotation = true and linearDamping, not a box.',
    ],
  },
  {
    id: 'bounce', label: 'Bounce 1.10.0 (pure-JS, deterministic)', version: '1.10.0', group: 'physics',
    description: 'Deterministic 3D physics with no WASM; repeatable within one browser engine.',
    entry: { type: 'module', path: 'lib/bounce/index.mjs', importExample: 'import * as BOUNCE from "bounce";' },
    files: [
      ['@perplexdotgg/bounce/1.10.0/index.mjs', 'lib/bounce/index.mjs'], ['@perplexdotgg/bounce/1.10.0/bounce.bundle.mjs', 'lib/bounce/bounce.bundle.mjs'],
      ['@perplexdotgg/bounce/1.10.0/LICENSE', 'lib/licenses/bounce-1.10.0.txt'],
    ],
    importMap: { bounce: './lib/bounce/index.mjs' },
    domains: ['simulation3d'],
    briefing: [
      'A young library: only choose it when the brief needs physics with no WASM, and only use API you are sure of. Rapier is the default.',
      'Results can differ between browser engines (its integrator uses Math.sin/Math.cos).',
    ],
  },

  // ── Audio (one primary) ──
  {
    id: 'tone-15', label: 'Tone.js 15.1.22', version: '15.1.22', group: 'audio',
    description: 'Synths, sequencing, effects and offline rendering of a whole score.',
    entry: { type: 'classic', path: 'lib/Tone.js', globalName: 'Tone' },
    files: [['tone/15.1.22/Tone.js', 'lib/Tone.js'], ['tone/15.1.22/LICENSE.md', 'lib/licenses/tone-15.1.22.txt']],
    briefing: [
      'Use the global Tone. Call await Tone.start() from the first click or key press before any sound.',
      'Route instruments through a Tone.Volume per bus (music, sfx) so the settings menu can set levels.',
      'For a soundtrack that must match picture exactly, render it with await Tone.Offline(({ transport }) => { … }, seconds).',
      'Dispose synths and parts when restarting; never create synths per frame.',
    ],
  },

  // ── The Forge 3D kit (studio target) ──
  {
    id: 'forge3d-kit', label: 'Forge 3D kit 1.0.0', version: '1.0.0', group: 'toolkit', requires: [['three-187', 'three-187-webgpu']],
    description: 'The hub runtime studio projects build on: fixed-step loop, input and rebinding, settings, menus, saves, audio buses, snapshots, record/replay, mechanics and the tuning bridge.',
    entry: { type: 'module', path: 'lib/forge3d/index.js', importExample: 'import { createGame } from "forge3d";' },
    files: [['forge3d-kit/1.0.0', 'lib/forge3d']],
    importMap: { forge3d: './lib/forge3d/index.js', 'forge3d/': './lib/forge3d/' },
    briefing: [
      'Read lib/forge3d/CONTRACT.md before writing code: it is the whole API, and the project is judged against it.',
      'One createGame({ id, title, version, config, setup, update, render, snapshot }) call makes the game; the kit supplies title/pause/settings screens, saves, input, audio buses and the tuning bridge — do not rebuild them.',
      'Game logic only in update(ctx, dt) (fixed 60 Hz); randomness only from ctx.rng; everything needed to continue in ctx.state, captured by snapshot.save/load; tunable numbers in config with $meta ranges.',
    ],
  },

  {
    id: 'forge3d-anim', label: 'Forge 3D animation runtime 1.0.0', version: '1.0.0', group: 'toolkit', requires: [['three-187', 'three-187-webgpu']],
    domains: ['animation3d'],
    description: 'The hub runtime Animation Forge 3D studio projects build on: a timeline of shot modules with transitions, the time contract and player, seekable simulations, and look tuning over the bridge.',
    entry: { type: 'module', path: 'lib/forge3d-anim/index.js', importExample: 'import { createAnimation } from "forge3d-anim";' },
    files: [['forge3d-anim/1.0.0', 'lib/forge3d-anim']],
    importMap: { 'forge3d-anim': './lib/forge3d-anim/index.js', 'forge3d-anim/': './lib/forge3d-anim/' },
    briefing: [
      'Read lib/forge3d-anim/CONTRACT.md before writing code: it is the whole API, and the project is checked against it.',
      'One createAnimation({ id, title, timeline, shots, look, fps, aspect, seed, audio }) call makes the page: window.forgeAnimation, the player and transitions are the runtime\'s — do not write them.',
      'src/timeline.json lists shots in order with lengths (no start times); each shot is src/shots/<id>.js exporting { id, setup(ctx, shot) → { scene, camera }, renderAt(ctx, t, stage, shot) }; look values in config/look.json with $meta ranges, read from ctx.look in renderAt.',
    ],
  },

  {
    id: 'forge3d-sim', label: 'Forge 3D simulation runtime 1.0.0', version: '1.0.0', group: 'toolkit', requires: [['three-187', 'three-187-webgpu']],
    domains: ['simulation3d'],
    description: 'The hub runtime Simulation Forge 3D studio projects build on: a model of rule modules (DOM-free, runs in a worker), the fixed-step host with checkpoints, window.forgeSim, cameras, picking, overlays, live plots, parameters and the tuning bridge.',
    entry: { type: 'module', path: 'lib/forge3d-sim/index.js', importExample: 'import { createSimulation } from "forge3d-sim";\nimport { defineModel } from "forge3d-sim/model";' },
    files: [['forge3d-sim/1.0.0', 'lib/forge3d-sim']],
    importMap: { 'forge3d-sim': './lib/forge3d-sim/index.js', 'forge3d-sim/model': './lib/forge3d-sim/model.js' },
    briefing: [
      'Read lib/forge3d-sim/CONTRACT.md before writing code: it is the whole API, and the project is checked against it.',
      'src/model/model.js is one defineModel({ create, rules, metrics, invariants, snapshot }) call (import from "forge3d-sim/model" only; no DOM, no three.js); each rule is src/model/rules/<id>.js with its numbers in config rules.<id>.',
      'src/main.js is one createSimulation({ model, view, config, views, overlays }) call: the loop, window.forgeSim, cameras, picking, overlays and the panel are the runtime\'s — do not write them.',
    ],
  },

  // ── Toolkit (any number) ──
  {
    id: 'zzfx', label: 'ZzFX 1.4.0 (sound effects)', version: '1.4.0', group: 'toolkit',
    description: 'Tiny parametric sound effects: jumps, shots, pickups, explosions.',
    entry: { type: 'module', path: 'lib/zzfx/ZzFX.js', importExample: 'import { zzfx, ZZFX } from "zzfx";' },
    files: [['zzfx/1.4.0/ZzFX.js', 'lib/zzfx/ZzFX.js'], ['zzfx/1.4.0/LICENSE', 'lib/licenses/zzfx-1.4.0.txt']],
    importMap: { zzfx: './lib/zzfx/ZzFX.js' },
    briefing: [
      'zzfx(...params) plays a sound from a ZzFX parameter list (volume, randomness, frequency, attack, sustain, release, shape, …). Keep each effect\'s parameter list in config so it can be tuned.',
      'ZZFX.volume sets the master level; ZZFX.buildSamples(...params) returns samples for caching or offline use.',
    ],
  },
  {
    id: 'tonal', label: 'tonal 6.19.1 (music theory)', version: '6.19.1', group: 'toolkit',
    description: 'Scales, chords, keys and progressions for generated music.',
    entry: { type: 'module', path: 'lib/tonal/index.mjs', importExample: 'import { Scale, Chord, Key, Progression, Note } from "tonal";' },
    files: [['tonal/6.19.1/index.mjs', 'lib/tonal/index.mjs'], ['tonal/6.19.1/tonal.bundle.mjs', 'lib/tonal/tonal.bundle.mjs'], ['tonal/6.19.1/LICENSE', 'lib/licenses/tonal-6.19.1.txt']],
    importMap: { tonal: './lib/tonal/index.mjs' },
    briefing: [
      'Scale.get("D dorian").notes, Chord.get("Am7").notes, Key.minorKey("A").natural.chords, Progression.fromRomanNumerals("C", ["I", "vi", "IV", "V"]).',
      'Generate a score as data (notes, durations) first, then play it with Tone.js or ZzFX; keep the key and tempo in config.',
    ],
  },
  {
    id: 'tonejs-midi', label: '@tonejs/midi 2.0.28', version: '2.0.28', group: 'toolkit',
    description: 'Read and write MIDI files.',
    entry: { type: 'module', path: 'lib/tonejs-midi/index.mjs', importExample: 'import { Midi } from "@tonejs/midi";' },
    files: [['@tonejs/midi/2.0.28/index.mjs', 'lib/tonejs-midi/index.mjs'], ['@tonejs/midi/2.0.28/midi.bundle.mjs', 'lib/tonejs-midi/midi.bundle.mjs'], ['@tonejs/midi/2.0.28/LICENSE.md', 'lib/licenses/tonejs-midi-2.0.28.txt']],
    importMap: { '@tonejs/midi': './lib/tonejs-midi/index.mjs' },
    briefing: [
      'const midi = new Midi(); midi.addTrack().addNote({ midi: 60, time: 0, duration: 0.5 }); midi.toArray() gives the file bytes.',
      'Offer the score as a .mid download where the brief asks for it; read a project MIDI file with new Midi(arrayBuffer).',
    ],
  },
  {
    id: 'postprocessing', label: 'postprocessing 6.39.6', version: '6.39.6', group: 'toolkit',
    description: 'Merged effect passes: bloom, depth of field, tone mapping, LUT, vignette, chromatic aberration.',
    entry: { type: 'module', path: 'lib/postprocessing/postprocessing.js', importExample: 'import { EffectComposer, RenderPass, EffectPass, BloomEffect } from "postprocessing";' },
    files: [['postprocessing/6.39.6/postprocessing.js', 'lib/postprocessing/postprocessing.js'], ['postprocessing/6.39.6/LICENSE.md', 'lib/licenses/postprocessing-6.39.6.txt']],
    importMap: { postprocessing: './lib/postprocessing/postprocessing.js' },
    briefing: [
      'Create the renderer with { powerPreference: "high-performance", antialias: false, stencil: false, depth: false } and render with composer.render(delta) instead of renderer.render.',
      'Put several effects in ONE EffectPass (new EffectPass(camera, bloom, vignette)); call composer.setSize on resize.',
      'Tie heavy effects to the graphics-quality setting so they can be turned down.',
    ],
  },
  {
    id: 'n8ao', label: 'N8AO 2.1.0 (ambient occlusion)', version: '2.1.0', group: 'toolkit', requires: ['postprocessing'],
    description: 'Fast, good-looking screen-space ambient occlusion.',
    entry: { type: 'module', path: 'lib/n8ao/N8AO.js', importExample: 'import { N8AOPostPass } from "n8ao";' },
    files: [['n8ao/2.1.0/N8AO.js', 'lib/n8ao/N8AO.js'], ['n8ao/2.1.0/LICENSE', 'lib/licenses/n8ao-2.1.0.txt']],
    addons: ['postprocessing/Pass.js'],
    importMap: { n8ao: './lib/n8ao/N8AO.js' },
    briefing: [
      'composer.addPass(new N8AOPostPass(scene, camera, width, height)) directly after the RenderPass; set .configuration.aoRadius and .intensity from config.',
      'Turn it off at the lowest graphics-quality setting; set .configuration.halfRes = true at medium.',
    ],
  },
  {
    id: 'godrays', label: 'three-good-godrays 0.12.2', version: '0.12.2', group: 'toolkit', requires: ['postprocessing'],
    description: 'Screen-space god rays from a shadow-casting light.',
    entry: { type: 'module', path: 'lib/godrays/three-good-godrays.esm.js', importExample: 'import { GodraysPass } from "three-good-godrays";' },
    files: [['three-good-godrays/0.12.2/three-good-godrays.esm.js', 'lib/godrays/three-good-godrays.esm.js'], ['three-good-godrays/0.12.2/LICENSE', 'lib/licenses/three-good-godrays-0.12.2.txt']],
    importMap: { 'three-good-godrays': './lib/godrays/three-good-godrays.esm.js' },
    briefing: [
      'Needs renderer.shadowMap.enabled and a PointLight or DirectionalLight with castShadow; objects that block light must castShadow and receiveShadow.',
      'Add the pass after the RenderPass; keep density and maxDensity in config so the look can be tuned.',
    ],
  },
  {
    id: 'pathtracer', label: 'three-gpu-pathtracer 0.0.28', version: '0.0.28', group: 'toolkit', requires: ['mesh-bvh', 'three-187-webgpu'],
    description: 'Path-traced frames for final-quality offline renders.',
    entry: { type: 'module', path: 'lib/pathtracer/three-gpu-pathtracer.module.js', importExample: 'import { WebGLPathTracer } from "three-gpu-pathtracer";' },
    files: [['three-gpu-pathtracer/0.0.28/three-gpu-pathtracer.module.js', 'lib/pathtracer/three-gpu-pathtracer.module.js'], ['three-gpu-pathtracer/0.0.28/LICENSE', 'lib/licenses/three-gpu-pathtracer-0.0.28.txt']],
    addons: ['postprocessing/Pass.js'],
    importMap: { 'three-gpu-pathtracer': './lib/pathtracer/three-gpu-pathtracer.module.js' },
    domains: ['animation3d'],
    briefing: [
      'const tracer = new WebGLPathTracer(renderer); tracer.setScene(scene, camera); call tracer.renderSample() repeatedly; tracer.samples counts accumulated samples. Call tracer.updateCamera() after moving the camera.',
      'Use it only for offline renders (Animation Forge 3D render dialog); interactive playback stays on the normal renderer.',
    ],
  },
  {
    id: 'quarks', label: 'three.quarks 0.18.0 (particles)', version: '0.18.0', group: 'toolkit',
    description: 'Particle VFX: fire, smoke, sparks, magic, trails, batched into few draw calls.',
    entry: { type: 'module', path: 'lib/quarks/index.mjs', importExample: 'import { BatchedRenderer, ParticleSystem, ConstantValue, IntervalValue, PointEmitter, ConeEmitter, RenderMode } from "three.quarks";' },
    files: [['three.quarks/0.18.0/index.mjs', 'lib/quarks/index.mjs'], ['three.quarks/0.18.0/three.quarks.bundle.mjs', 'lib/quarks/three.quarks.bundle.mjs'], ['three.quarks/0.18.0/LICENSE', 'lib/licenses/three.quarks-0.18.0.txt']],
    importMap: { 'three.quarks': './lib/quarks/index.mjs' },
    briefing: [
      'One BatchedRenderer per scene: scene.add(batch); for each system batch.addSystem(system) and scene.add(system.emitter) (move the emitter to place the effect).',
      'Call batch.update(delta) every frame. Values are ConstantValue / IntervalValue / curves, not plain numbers.',
    ],
  },
  {
    id: 'troika', label: 'troika-three-text 0.54.0', version: '0.54.0', group: 'toolkit', requires: [['fonts-ui', 'fonts-display']],
    description: 'Sharp SDF text in the 3D scene: titles, labels, HUDs, captions.',
    entry: { type: 'module', path: 'lib/troika/index.mjs', importExample: 'import { Text } from "troika-three-text";' },
    files: [
      ['troika-three-text/0.54.0/index.mjs', 'lib/troika/index.mjs'],
      ['troika-three-text/0.54.0/troika-three-text.esm.js', 'lib/troika/troika-three-text.esm.js'],
      ['troika-three-text/0.54.0/troika-three-utils.esm.js', 'lib/troika/troika-three-utils.esm.js'],
      ['troika-three-text/0.54.0/troika-worker-utils.esm.js', 'lib/troika/troika-worker-utils.esm.js'],
      ['troika-three-text/0.54.0/webgl-sdf-generator.mjs', 'lib/troika/webgl-sdf-generator.mjs'],
      ['troika-three-text/0.54.0/bidi.mjs', 'lib/troika/bidi.mjs'],
      ['troika-three-text/0.54.0/LICENSE', 'lib/licenses/troika-three-text-0.54.0.txt'],
    ],
    importMap: { 'troika-three-text': './lib/troika/index.mjs' },
    briefing: [
      'ALWAYS set text.font to a provisioned .woff file (not .woff2), e.g. "./lib/fonts/inter/inter-latin-400-normal.woff". Without it nothing renders: fallback fonts would need the network.',
      'Set text, fontSize, color, anchorX/anchorY, then call text.sync(); call text.dispose() when removing it.',
    ],
  },
  {
    id: 'spritetext', label: 'three-spritetext 1.10.0', version: '1.10.0', group: 'toolkit',
    description: 'Quick billboard labels (canvas text on a sprite).',
    entry: { type: 'module', path: 'lib/spritetext/three-spritetext.mjs', importExample: 'import SpriteText from "three-spritetext";' },
    files: [['three-spritetext/1.10.0/three-spritetext.mjs', 'lib/spritetext/three-spritetext.mjs'], ['three-spritetext/1.10.0/LICENSE', 'lib/licenses/three-spritetext-1.10.0.txt']],
    importMap: { 'three-spritetext': './lib/spritetext/three-spritetext.mjs' },
    briefing: [
      'new SpriteText("label", height, "white"); set .text, .color, .backgroundColor, .padding.',
      'Prefer troika-three-text for anything large or long-lived; SpriteText is for small labels that face the camera.',
    ],
  },
  {
    id: 'camera-controls', label: 'camera-controls 3.1.2', version: '3.1.2', group: 'toolkit',
    description: 'Smooth orbit, dolly and fly cameras with animated transitions.',
    entry: { type: 'module', path: 'lib/camera-controls/camera-controls.module.js', importExample: 'import * as THREE from "three";\nimport CameraControls from "camera-controls";\nCameraControls.install({ THREE });' },
    files: [['camera-controls/3.1.2/camera-controls.module.js', 'lib/camera-controls/camera-controls.module.js'], ['camera-controls/3.1.2/LICENSE', 'lib/licenses/camera-controls-3.1.2.txt']],
    importMap: { 'camera-controls': './lib/camera-controls/camera-controls.module.js' },
    briefing: [
      'CameraControls.install({ THREE }) once, then new CameraControls(camera, renderer.domElement); call controls.update(delta) every frame. setLookAt/rotateTo/dollyTo take an "enableTransition" flag for smooth moves.',
      'For cutscenes drive it from the timeline (setLookAt with enableTransition false at each sampled time) so playback is deterministic.',
    ],
  },
  {
    id: 'recast', label: 'recast-navigation 0.44.0', version: '0.44.0', group: 'toolkit',
    description: 'Navmeshes, pathfinding and crowd simulation (WASM embedded).',
    entry: { type: 'module', path: 'lib/recast-navigation/index.mjs', importExample: 'import { init, NavMeshQuery, Crowd } from "recast-navigation";\nimport { threeToSoloNavMesh, NavMeshHelper } from "recast-navigation/three";\nawait init();' },
    files: [
      ['recast-navigation/0.44.0/index.mjs', 'lib/recast-navigation/index.mjs'], ['recast-navigation/0.44.0/core.mjs', 'lib/recast-navigation/core.mjs'],
      ['recast-navigation/0.44.0/generators.mjs', 'lib/recast-navigation/generators.mjs'], ['recast-navigation/0.44.0/three.mjs', 'lib/recast-navigation/three.mjs'],
      ['recast-navigation/0.44.0/wasm-compat.js', 'lib/recast-navigation/wasm-compat.js'], ['recast-navigation/0.44.0/LICENSE', 'lib/licenses/recast-navigation-0.44.0.txt'],
    ],
    addons: ['lines/LineMaterial.js', 'lines/LineSegments2.js', 'lines/LineSegmentsGeometry.js'],
    importMap: { 'recast-navigation': './lib/recast-navigation/index.mjs', 'recast-navigation/three': './lib/recast-navigation/three.mjs' },
    briefing: [
      'await init() once. Build the navmesh once at load (threeToSoloNavMesh(meshes, { cs: 0.2, ch: 0.2 }) or generateSoloNavMesh(positions, indices)); never per frame.',
      'Crowds: const crowd = new Crowd(navMesh, { maxAgents, maxAgentRadius }); crowd.addAgent(pos, { radius, maxSpeed, maxAcceleration }); agent.requestMoveTarget(target); crowd.update(dt) at a fixed step.',
      '"recast-navigation" does not use three.js, so a simulation model may import it in a worker; "recast-navigation/three" (NavMeshHelper, CrowdHelper) belongs in the view.',
    ],
  },
  {
    id: 'yuka', label: 'Yuka 0.7.8 (game AI)', version: '0.7.8', group: 'toolkit',
    description: 'Steering behaviours, state machines, goals, perception and fuzzy logic.',
    entry: { type: 'module', path: 'lib/yuka/yuka.module.js', importExample: 'import * as YUKA from "yuka";' },
    files: [['yuka/0.7.8/yuka.module.js', 'lib/yuka/yuka.module.js'], ['yuka/0.7.8/LICENSE', 'lib/licenses/yuka-0.7.8.txt']],
    importMap: { yuka: './lib/yuka/yuka.module.js' },
    briefing: [
      'const manager = new YUKA.EntityManager(); vehicle.steering.add(new YUKA.SeekBehavior(target)); manager.update(delta) each step; copy vehicle.position/rotation to the mesh (or vehicle.setRenderComponent(mesh, sync)).',
      'Keep Yuka entities in the game state and the meshes in the view; for paths on a navmesh, combine with recast-navigation.',
    ],
  },
  {
    id: 'mesh-bvh', label: 'three-mesh-bvh 0.10.0', version: '0.10.0', group: 'toolkit',
    description: 'Fast raycasts and collision queries against level meshes, without a physics engine.',
    entry: { type: 'module', path: 'lib/three-mesh-bvh/three-mesh-bvh.module.js', importExample: 'import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast, MeshBVH } from "three-mesh-bvh";' },
    files: [['three-mesh-bvh/0.10.0/three-mesh-bvh.module.js', 'lib/three-mesh-bvh/three-mesh-bvh.module.js'], ['three-mesh-bvh/0.10.0/LICENSE', 'lib/licenses/three-mesh-bvh-0.10.0.txt']],
    importMap: { 'three-mesh-bvh': './lib/three-mesh-bvh/three-mesh-bvh.module.js' },
    briefing: [
      'Patch once: THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree; …disposeBoundsTree; THREE.Mesh.prototype.raycast = acceleratedRaycast; then geometry.computeBoundsTree() for level meshes.',
      'For a capsule character controller use geometry.boundsTree.shapecast against the level.',
    ],
  },
  {
    id: 'bvh-csg', label: 'three-bvh-csg 0.0.19', version: '0.0.19', group: 'toolkit', requires: ['mesh-bvh'],
    description: 'Boolean modelling: subtract, add and intersect meshes.',
    entry: { type: 'module', path: 'lib/three-bvh-csg/three-bvh-csg.module.js', importExample: 'import { Brush, Evaluator, SUBTRACTION, ADDITION, INTERSECTION } from "three-bvh-csg";' },
    files: [['three-bvh-csg/0.0.19/three-bvh-csg.module.js', 'lib/three-bvh-csg/three-bvh-csg.module.js'], ['three-bvh-csg/0.0.19/LICENSE', 'lib/licenses/three-bvh-csg-0.0.19.txt']],
    importMap: { 'three-bvh-csg': './lib/three-bvh-csg/three-bvh-csg.module.js' },
    briefing: [
      'Call brush.updateMatrixWorld() on both brushes, then new Evaluator().evaluate(a, b, SUBTRACTION). Do it at load time and keep the result; it is far too slow per frame.',
      'Call computeBoundsTree on the result if it will be raycast against (it needs the mesh-bvh library).',
    ],
  },
  {
    id: 'meshopt', label: 'meshoptimizer 1.3.0', version: '1.3.0', group: 'toolkit',
    description: 'Read meshopt-compressed GLB offline; simplify meshes for LODs.',
    entry: { type: 'module', path: 'lib/meshoptimizer/meshopt_decoder.mjs', importExample: 'import { MeshoptDecoder } from "meshoptimizer/decoder";' },
    files: [
      ['meshoptimizer/1.3.0/meshopt_decoder.mjs', 'lib/meshoptimizer/meshopt_decoder.mjs'], ['meshoptimizer/1.3.0/meshopt_simplifier.js', 'lib/meshoptimizer/meshopt_simplifier.js'],
      ['meshoptimizer/1.3.0/LICENSE.md', 'lib/licenses/meshoptimizer-1.3.0.txt'],
    ],
    importMap: { 'meshoptimizer/decoder': './lib/meshoptimizer/meshopt_decoder.mjs', 'meshoptimizer/simplifier': './lib/meshoptimizer/meshopt_simplifier.js' },
    briefing: [
      'gltfLoader.setMeshoptDecoder(MeshoptDecoder) before loading; for LODs: await MeshoptSimplifier.ready, then MeshoptSimplifier.simplify(indices, positions, 3, targetIndexCount, error).',
      'Imported models are compressed when copied into assets/; never fetch a model from outside the project.',
    ],
  },
  {
    id: 'simplex-noise', label: 'simplex-noise 4.0.3', version: '4.0.3', group: 'toolkit',
    description: 'Seedable 2D/3D/4D noise for terrain, clouds and motion.',
    entry: { type: 'module', path: 'lib/simplex-noise/simplex-noise.js', importExample: 'import { createNoise2D, createNoise3D } from "simplex-noise";' },
    files: [['simplex-noise/4.0.3/simplex-noise.js', 'lib/simplex-noise/simplex-noise.js'], ['simplex-noise/4.0.3/LICENSE', 'lib/licenses/simplex-noise-4.0.3.txt']],
    importMap: { 'simplex-noise': './lib/simplex-noise/simplex-noise.js' },
    briefing: [
      'Pass your seeded random function: createNoise2D(rng). Never Math.random, or replays and seeds stop matching.',
      'Sample noise once into geometry or textures at load time where possible; per-frame noise on large meshes is slow.',
    ],
  },
  {
    id: 'animejs', label: 'anime.js 5.0.0', version: '5.0.0', group: 'toolkit',
    description: 'Timelines that seek to any time, with a three.js adapter.',
    entry: { type: 'module', path: 'lib/animejs/modules/index.js', importExample: 'import { animate, createTimeline, utils } from "animejs";\nimport "animejs/adapters/three";' },
    files: [['animejs/5.0.0/modules', 'lib/animejs/modules'], ['animejs/5.0.0/LICENSE.md', 'lib/licenses/animejs-5.0.0.txt']],
    importMap: { animejs: './lib/animejs/modules/index.js', 'animejs/adapters/three': './lib/animejs/modules/adapters/three/index.js' },
    briefing: [
      'For a seekable animation create timelines with { autoplay: false } and drive them with timeline.seek(ms) from renderAt(t).',
      'Animating three.js values is safest on the value objects themselves: animate(mesh.position, { x: 5, duration: 1000 }), animate(mesh.rotation, { y: Math.PI }). Importing "animejs/adapters/three" also lets you pass meshes, materials and lights directly.',
    ],
  },
  {
    id: 'tween', label: 'tween.js 25.0.0', version: '25.0.0', group: 'toolkit',
    description: 'A tiny tween library with explicit time.',
    entry: { type: 'module', path: 'lib/tween/tween.esm.js', importExample: 'import { Tween, Group, Easing } from "@tweenjs/tween.js";' },
    files: [['@tweenjs/tween.js/25.0.0/tween.esm.js', 'lib/tween/tween.esm.js'], ['@tweenjs/tween.js/25.0.0/LICENSE', 'lib/licenses/tween.js-25.0.0.txt']],
    importMap: { '@tweenjs/tween.js': './lib/tween/tween.esm.js' },
    briefing: [
      'Use a Group and call group.update(timeMs) with your own clock (not performance.now) so time can be paused and seeked.',
      'Remove finished tweens from the group (they remove themselves by default) and never create tweens per frame.',
    ],
  },
  {
    id: 'three-vrm', label: 'three-vrm 3.6.1', version: '3.6.1', group: 'toolkit',
    description: 'VRM humanoid avatars with expressions, look-at and spring bones.',
    entry: { type: 'module', path: 'lib/three-vrm/three-vrm.module.min.js', importExample: 'import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";\nimport { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";' },
    files: [['@pixiv/three-vrm/3.6.1/three-vrm.module.min.js', 'lib/three-vrm/three-vrm.module.min.js'], ['@pixiv/three-vrm/3.6.1/LICENSE', 'lib/licenses/three-vrm-3.6.1.txt']],
    addons: ['loaders/GLTFLoader.js'],
    importMap: { '@pixiv/three-vrm': './lib/three-vrm/three-vrm.module.min.js' },
    briefing: [
      'loader.register(parser => new VRMLoaderPlugin(parser)); gltf.userData.vrm is the avatar; call vrm.update(delta) every frame (spring bones, look-at, expressions).',
      'VRM files go in assets/models/; load them with GLTFLoader (provisioned with this library) and VRMUtils.removeUnnecessaryVertices(gltf.scene).',
    ],
  },
  {
    id: 'lil-gui', label: 'lil-gui 0.21.0', version: '0.21.0', group: 'toolkit',
    description: 'A small tuning panel inside the project.',
    entry: { type: 'module', path: 'lib/lil-gui/lil-gui.esm.js', importExample: 'import { GUI } from "lil-gui";' },
    files: [['lil-gui/0.21.0/lil-gui.esm.js', 'lib/lil-gui/lil-gui.esm.js'], ['lil-gui/0.21.0/LICENSE.md', 'lib/licenses/lil-gui-0.21.0.txt']],
    importMap: { 'lil-gui': './lib/lil-gui/lil-gui.esm.js' },
    briefing: [
      'Hide it by default and show it in debug mode (F3); bind it to the config object, never to scattered constants.',
      'gui.add(config, "speed", 0, 10).onChange(applyConfig); gui.addColor(config, "fogColor").',
    ],
  },
  {
    id: 'tweakpane', label: 'Tweakpane 4.0.5', version: '4.0.5', group: 'toolkit',
    description: 'A richer tuning panel: folders, graphs, colour pickers.',
    entry: { type: 'module', path: 'lib/tweakpane/tweakpane.js', importExample: 'import { Pane } from "tweakpane";' },
    files: [['tweakpane/4.0.5/tweakpane.js', 'lib/tweakpane/tweakpane.js']],
    importMap: { tweakpane: './lib/tweakpane/tweakpane.js' },
    briefing: [
      'const pane = new Pane(); pane.addBinding(config, "gravity", { min: 0, max: 30 }); hidden by default, shown in debug mode.',
      'pane.addFolder({ title: "Physics" }) groups values; pane.addBinding(stats, "fps", { readonly: true, view: "graph" }) shows a live graph.',
    ],
  },
  {
    id: 'stats-gl', label: 'stats-gl 4.2.3', version: '4.2.3', group: 'toolkit',
    description: 'Frame-time and GPU-time overlay for debug mode.',
    entry: { type: 'module', path: 'lib/stats-gl/main.js', importExample: 'import Stats from "stats-gl";' },
    files: [['stats-gl/4.2.3', 'lib/stats-gl']],
    importMap: { 'stats-gl': './lib/stats-gl/main.js' },
    briefing: [
      'const stats = new Stats(); document.body.appendChild(stats.dom); stats.init(renderer); call stats.update() each frame. Debug mode only; frame rate is never a score.',
      'Call stats.begin() / stats.end() around the render when you need per-frame GPU timing.',
    ],
  },
  {
    id: 'uplot', label: 'uPlot 1.6.32', version: '1.6.32', group: 'toolkit',
    description: 'Very fast time-series charts for live metrics.',
    entry: { type: 'module', path: 'lib/uplot/uPlot.esm.js', importExample: 'import uPlot from "uplot";' },
    files: [['uplot/1.6.32/uPlot.esm.js', 'lib/uplot/uPlot.esm.js'], ['uplot/1.6.32/uPlot.min.css', 'lib/uplot/uPlot.min.css'], ['uplot/1.6.32/LICENSE', 'lib/licenses/uplot-1.6.32.txt']],
    importMap: { uplot: './lib/uplot/uPlot.esm.js' },
    briefing: [
      'Add <link rel="stylesheet" href="lib/uplot/uPlot.min.css">. new uPlot({ width, height, series: [{}, { label, stroke }] }, [xs, ys], element); update with plot.setData(data) a few times a second, not every frame.',
      'Keep a rolling window of samples (e.g. the last 600) so charts stay fast in long simulations.',
    ],
  },
  {
    id: 'chartjs-46', label: 'Chart.js 4.6.2', version: '4.6.2', group: 'toolkit',
    description: 'General charts: bar, scatter, radar, pie.',
    entry: { type: 'classic', path: 'lib/chartjs/chart.umd.min.js', globalName: 'Chart' },
    files: [['chart.js/4.6.2/chart.umd.min.js', 'lib/chartjs/chart.umd.min.js'], ['chart.js/4.6.2/LICENSE.md', 'lib/licenses/chart.js-4.6.2.txt']],
    briefing: [
      'Keep one Chart instance and call chart.update("none") when data changes.',
      'Use it for bar, scatter, radar and pie charts; for long live time series prefer uPlot.',
    ],
  },
  {
    id: 'simple-statistics', label: 'simple-statistics 8.0.0', version: '8.0.0', group: 'toolkit',
    description: 'Means, quantiles, regression and tests for experiment results.',
    entry: { type: 'module', path: 'lib/simple-statistics/simple-statistics.mjs', importExample: 'import * as ss from "simple-statistics";' },
    files: [['simple-statistics/8.0.0/simple-statistics.mjs', 'lib/simple-statistics/simple-statistics.mjs'], ['simple-statistics/8.0.0/LICENSE', 'lib/licenses/simple-statistics-8.0.0.txt']],
    importMap: { 'simple-statistics': './lib/simple-statistics/simple-statistics.mjs' },
    briefing: [
      'ss.mean, ss.median, ss.quantile(values, 0.9), ss.standardDeviation, ss.linearRegression(pairs).',
      'Report spread, not just means: quantile 0.1/0.5/0.9 across seeds.',
    ],
  },
  {
    id: 'bitecs', label: 'bitECS 0.4.0', version: '0.4.0', group: 'toolkit',
    description: 'Entity-component-system storage for many thousands of entities.',
    entry: { type: 'module', path: 'lib/bitecs/bitecs.mjs', importExample: 'import { createWorld, addEntity, addComponent, removeEntity, query } from "bitecs";' },
    files: [['bitecs/0.4.0/bitecs.mjs', 'lib/bitecs/bitecs.mjs'], ['bitecs/0.4.0/serialization.mjs', 'lib/bitecs/serialization.mjs'], ['bitecs/0.4.0/LICENSE', 'lib/licenses/bitecs-0.4.0.txt']],
    importMap: { bitecs: './lib/bitecs/bitecs.mjs', 'bitecs/serialization': './lib/bitecs/serialization.mjs' },
    briefing: [
      'bitECS 0.4 API: components are plain objects of arrays (const Position = { x: [], y: [] }); addComponent(world, eid, Position); for (const eid of query(world, [Position, Velocity])) { … }. Do not use the 0.3 defineComponent/defineQuery API.',
      'Serialise with createSnapshotSerializer from "bitecs/serialization" for snapshots and save games.',
    ],
  },
  {
    id: 'd3-force-3d', label: 'd3-force-3d 3.0.8', version: '3.0.8', group: 'toolkit',
    description: 'Force-directed layouts and network simulations in 3D.',
    entry: { type: 'module', path: 'lib/d3-force-3d/index.mjs', importExample: 'import { forceSimulation, forceManyBody, forceLink, forceCenter } from "d3-force-3d";' },
    files: [['d3-force-3d/3.0.8/index.mjs', 'lib/d3-force-3d/index.mjs'], ['d3-force-3d/3.0.8/d3-force-3d.bundle.mjs', 'lib/d3-force-3d/d3-force-3d.bundle.mjs'], ['d3-force-3d/3.0.8/LICENSE', 'lib/licenses/d3-force-3d-3.0.8.txt']],
    importMap: { 'd3-force-3d': './lib/d3-force-3d/index.mjs' },
    briefing: [
      'forceSimulation(nodes, 3).force(…).stop(); call simulation.tick() from your own fixed step so runs are repeatable.',
      'Nodes get x, y, z, vx, vy, vz; copy x/y/z into instanced mesh matrices after each tick.',
    ],
  },
  {
    id: 'fonts-ui', label: 'Fonts: Inter, Noto Sans, Atkinson Hyperlegible, JetBrains Mono', version: '5.3.0', group: 'toolkit',
    description: 'Interface, caption and code fonts (SIL OFL), regular and bold; .woff for in-scene text, .woff2 for page text.',
    entry: { type: 'files', path: 'lib/fonts/inter/inter-latin-400-normal.woff', usage: 'text.font = "./lib/fonts/inter/inter-latin-400-normal.woff" (troika); @font-face src url("lib/fonts/inter/inter-latin-400-normal.woff2") (page text).' },
    files: [
      ['@fontsource/inter/5.3.0/files', 'lib/fonts/inter'], ['@fontsource/inter/5.3.0/LICENSE', 'lib/licenses/font-inter.txt'],
      ['@fontsource/noto-sans/5.3.0/files', 'lib/fonts/noto-sans'], ['@fontsource/noto-sans/5.3.0/LICENSE', 'lib/licenses/font-noto-sans.txt'],
      ['@fontsource/atkinson-hyperlegible/5.3.0/files', 'lib/fonts/atkinson-hyperlegible'], ['@fontsource/atkinson-hyperlegible/5.3.0/LICENSE', 'lib/licenses/font-atkinson-hyperlegible.txt'],
      ['@fontsource/jetbrains-mono/5.3.0/files', 'lib/fonts/jetbrains-mono'], ['@fontsource/jetbrains-mono/5.3.0/LICENSE', 'lib/licenses/font-jetbrains-mono.txt'],
    ],
    briefing: [
      'Files are lib/fonts/<family>/<family>-<subset>-<400|700>-normal.<woff|woff2>; subsets latin and latin-ext (Noto Sans also greek and cyrillic).',
      'In-scene text (troika) needs .woff. Page text: @font-face { font-family: "Inter"; src: url("lib/fonts/inter/inter-latin-400-normal.woff2") format("woff2"); }.',
    ],
  },
  {
    id: 'fonts-display', label: 'Fonts: Bebas Neue, Cinzel, Orbitron, Press Start 2P, Source Serif 4', version: '5.3.0', group: 'toolkit',
    description: 'Title and display fonts (SIL OFL) for game titles, film titles and themed HUDs.',
    entry: { type: 'files', path: 'lib/fonts/cinzel/cinzel-latin-700-normal.woff', usage: 'text.font = "./lib/fonts/cinzel/cinzel-latin-700-normal.woff" (troika); @font-face src url("lib/fonts/cinzel/cinzel-latin-700-normal.woff2") (page text).' },
    files: [
      ['@fontsource/bebas-neue/5.3.0/files', 'lib/fonts/bebas-neue'], ['@fontsource/bebas-neue/5.3.0/LICENSE', 'lib/licenses/font-bebas-neue.txt'],
      ['@fontsource/cinzel/5.3.0/files', 'lib/fonts/cinzel'], ['@fontsource/cinzel/5.3.0/LICENSE', 'lib/licenses/font-cinzel.txt'],
      ['@fontsource/orbitron/5.3.0/files', 'lib/fonts/orbitron'], ['@fontsource/orbitron/5.3.0/LICENSE', 'lib/licenses/font-orbitron.txt'],
      ['@fontsource/press-start-2p/5.3.0/files', 'lib/fonts/press-start-2p'], ['@fontsource/press-start-2p/5.3.0/LICENSE', 'lib/licenses/font-press-start-2p.txt'],
      ['@fontsource/source-serif-4/5.3.1/files', 'lib/fonts/source-serif-4'], ['@fontsource/source-serif-4/5.3.1/LICENSE', 'lib/licenses/font-source-serif-4.txt'],
    ],
    briefing: [
      'Same file naming as fonts-ui. Bebas Neue and Press Start 2P have weight 400 only; the others 400 and 700.',
      'Pair a display font for titles with fonts-ui (Inter or Atkinson Hyperlegible) for anything people must read at length.',
    ],
  },
]);

// Libraries that existed before this family and are also offered to it.
export const THREE3D_SHARED_PIN_IDS = Object.freeze(['howler']);
