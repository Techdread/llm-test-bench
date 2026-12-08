// Forge 3D kit — mechanics as modules (spec 352).
//
// A mechanic is { id, title, config, setup(ctx, cfg), update(ctx, dt, cfg), teardown(ctx, cfg) }.
// Its defaults live in config.mechanics[id] (the game's config wins), so the
// tuning panel tunes it like anything else. Mechanics run in the order added,
// can be switched off and on while playing, and talk only through ctx.events.

import { mergeConfig } from './tune.js';

export function createMechanics(ctx) {
  const list = [];
  const byId = new Map();
  let started = false;

  const sectionFor = def => {
    ctx.config.mechanics ??= {};
    ctx.config.mechanics[def.id] = mergeConfig(def.config || {}, ctx.config.mechanics[def.id] || {});
    return ctx.config.mechanics[def.id];
  };
  const call = (entry, method, ...args) => {
    try { entry.def[method]?.(ctx, ...args, ctx.config.mechanics?.[entry.def.id] || {}); } catch (error) {
      console.error(`[forge3d] mechanic "${entry.def.id}" ${method} failed:`, error);
      entry.error = String(error?.message || error);
    }
  };

  return {
    add(def) {
      if (!def?.id) throw new Error('A mechanic needs an id.');
      if (byId.has(def.id)) throw new Error(`Mechanic "${def.id}" is already added.`);
      const entry = { def, enabled: def.enabled !== false, error: null };
      list.push(entry);
      byId.set(def.id, entry);
      sectionFor(def);
      if (started && entry.enabled) call(entry, 'setup');
      return def;
    },
    has: id => byId.has(id),
    /** Switch a mechanic off (teardown) or on (setup). Returns false for an unknown id. */
    enable(id, on = true) {
      const entry = byId.get(id);
      if (!entry) return false;
      if (entry.enabled === on) return true;
      entry.enabled = on;
      if (started) call(entry, on ? 'setup' : 'teardown');
      ctx.events?.emit('mechanic.toggle', { id, enabled: on });
      return true;
    },
    list: () => list.map(({ def, enabled, error }) => ({ id: def.id, title: def.title || def.id, enabled, ...(error ? { error } : {}) })),
    setup() { started = true; for (const entry of list) if (entry.enabled) call(entry, 'setup'); },
    update(dt) { for (const entry of list) if (entry.enabled) call(entry, 'update', dt); },
    teardown() { for (const entry of [...list].reverse()) if (entry.enabled) call(entry, 'teardown'); started = false; },
  };
}
