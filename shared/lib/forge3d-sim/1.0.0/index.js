// Forge 3D simulation runtime 1.0.0 (spec 354 phase 3). Read CONTRACT.md: it is the whole API.
// The page imports "forge3d-sim"; the model imports only "forge3d-sim/model" (no DOM, no three.js).
export { createSimulation, RUNTIME_VERSION } from './host.js';
export { trails, vectors, heatmap, labels } from './overlays.js';
export { defineModel, createRng, ruleConfig, ruleEnabled, MODEL_RUNTIME } from './model.js';
