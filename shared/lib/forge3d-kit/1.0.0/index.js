// Forge 3D kit 1.0.0 — the runtime Game Forge 3D, Animation Forge 3D and
// Simulation Forge 3D "studio" projects build on (spec 351). Read CONTRACT.md.
//
// Browser:  import { createGame } from 'forge3d';
// Headless: import { createGameCore } from 'forge3d/core.js';   (no DOM, no three.js)

export { createGame } from './game.js';
export { createGameCore, KIT_VERSION } from './core.js';
export { createRng } from './rng.js';
export { createEvents } from './events.js';
export { createLoop } from './loop.js';
export { createInput, codeLabel, DEFAULT_BINDINGS } from './input.js';
export { createSettings, normalizeSettings, QUALITY_PRESETS, DEFAULT_SETTINGS } from './settings.js';
export { createSaves, SAVE_FORMAT } from './save.js';
export { hashState, stableStringify, SNAPSHOT_FORMAT } from './snapshot.js';
export { createRecorder, recordingFrames, compareCheckpoints, RECORDING_FORMAT } from './record.js';
export { collectTunables, setTunable, getPath, mergeConfig, configDiff, TUNE_PROTOCOL } from './tune.js';
export { createMechanics } from './mechanics.js';
export { memoryStorage, safeStorage } from './storage.js';
