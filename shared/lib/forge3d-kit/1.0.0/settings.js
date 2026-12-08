// Forge 3D kit — player settings, kept per game id.
//
// The PC baseline (spec 352): graphics quality, resolution scale, field of view,
// mouse sensitivity, invert Y, volume per bus and key bindings, all surviving a
// reload. Values are clamped on the way in, so a hand-edited or old settings
// record can never break the game.

import { readJson } from './storage.js';

export const QUALITY_PRESETS = Object.freeze({
  low: Object.freeze({ pixelRatio: 0.75, antialias: false, shadows: false, shadowMapSize: 512, effects: 'off', drawDistance: 0.6 }),
  medium: Object.freeze({ pixelRatio: 1, antialias: false, shadows: true, shadowMapSize: 1024, effects: 'low', drawDistance: 0.8 }),
  high: Object.freeze({ pixelRatio: 1.25, antialias: true, shadows: true, shadowMapSize: 2048, effects: 'high', drawDistance: 1 }),
  ultra: Object.freeze({ pixelRatio: 2, antialias: true, shadows: true, shadowMapSize: 4096, effects: 'high', drawDistance: 1.25 }),
});

export const DEFAULT_SETTINGS = Object.freeze({
  quality: 'high',
  resolutionScale: 1,
  fov: 75,
  sensitivity: 1,
  invertY: false,
  showFps: false,
  volume: Object.freeze({ master: 0.8, music: 0.6, sfx: 0.9, voice: 1 }),
  bindings: Object.freeze({}),
});

const clamp = (value, min, max, fallback) => (Number.isFinite(+value) ? Math.min(max, Math.max(min, +value)) : fallback);

/** A complete, valid settings object from anything (missing fields take the defaults). */
export function normalizeSettings(value = {}, defaults = DEFAULT_SETTINGS) {
  const v = value && typeof value === 'object' ? value : {};
  const volume = {};
  for (const bus of Object.keys(defaults.volume)) volume[bus] = clamp(v.volume?.[bus], 0, 1, defaults.volume[bus]);
  const bindings = {};
  for (const [name, codes] of Object.entries(v.bindings || {})) {
    if (Array.isArray(codes)) bindings[name] = codes.filter(code => typeof code === 'string').slice(0, 4);
  }
  return {
    quality: QUALITY_PRESETS[v.quality] ? v.quality : defaults.quality,
    resolutionScale: clamp(v.resolutionScale, 0.5, 2, defaults.resolutionScale),
    fov: clamp(v.fov, 50, 110, defaults.fov),
    sensitivity: clamp(v.sensitivity, 0.1, 5, defaults.sensitivity),
    invertY: typeof v.invertY === 'boolean' ? v.invertY : defaults.invertY,
    showFps: typeof v.showFps === 'boolean' ? v.showFps : defaults.showFps,
    volume,
    bindings,
  };
}

export function createSettings({ id, storage, defaults = {} }) {
  const base = normalizeSettings({ ...DEFAULT_SETTINGS, ...defaults, volume: { ...DEFAULT_SETTINGS.volume, ...(defaults.volume || {}) } });
  const key = `forge3d:${id}:settings`;
  const stored = readJson(storage, key);
  let current = normalizeSettings({ ...base, ...(stored || {}), volume: { ...base.volume, ...(stored?.volume || {}) } }, base);
  const listeners = new Set();
  const persist = () => storage.setItem(key, JSON.stringify(current));

  return {
    get: () => current,
    quality: () => QUALITY_PRESETS[current.quality],
    /** Shallow-merge a patch (volume and bindings merge one level deeper), clamp, save, notify. */
    set(patch = {}) {
      const before = current;
      current = normalizeSettings({
        ...current, ...patch,
        volume: { ...current.volume, ...(patch.volume || {}) },
        bindings: patch.bindings ? { ...current.bindings, ...patch.bindings } : current.bindings,
      }, base);
      persist();
      for (const fn of [...listeners]) fn(current, before);
      return current;
    },
    reset() {
      const before = current;
      current = base;
      storage.removeItem(key);
      for (const fn of [...listeners]) fn(current, before);
      return current;
    },
    /** Back to the game's default key bindings. */
    resetBindings() {
      const before = current;
      current = { ...current, bindings: {} };
      persist();
      for (const fn of [...listeners]) fn(current, before);
      return current;
    },
    defaults: () => base,
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
