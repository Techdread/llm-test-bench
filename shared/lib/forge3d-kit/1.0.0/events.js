// Forge 3D kit — a small event bus. Mechanics talk through it
// (ctx.events.emit('dash.start')), never by importing each other.

export function createEvents() {
  const handlers = new Map();
  const events = {
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name).add(fn);
      return () => events.off(name, fn);
    },
    once(name, fn) {
      const off = events.on(name, (...args) => { off(); fn(...args); });
      return off;
    },
    off(name, fn) { handlers.get(name)?.delete(fn); },
    emit(name, ...args) {
      for (const fn of [...(handlers.get(name) || [])]) {
        try { fn(...args); } catch (error) { console.error(`[forge3d] "${name}" handler failed:`, error); }
      }
    },
    clear() { handlers.clear(); },
  };
  return events;
}
