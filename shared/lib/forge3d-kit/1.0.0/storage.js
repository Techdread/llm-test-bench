// Forge 3D kit — storage that never throws.
//
// localStorage is missing in some frames (sandboxed, opaque origin) and full in
// others. Settings and saves must not crash the game in either case: they fall
// back to memory for the session and say so once.

export function memoryStorage() {
  const data = new Map();
  return {
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: key => { data.delete(key); },
    get length() { return data.size; },
    key: i => [...data.keys()][i] ?? null,
  };
}

export function safeStorage(preferred) {
  let backing = preferred;
  if (backing === undefined) {
    try { backing = globalThis.localStorage; backing?.getItem('forge3d:probe'); } catch { backing = null; }
  }
  const fallback = memoryStorage();
  let warned = false;
  const use = (fn, alternative) => {
    try { return backing ? fn(backing) : alternative(); } catch (error) {
      if (!warned) { warned = true; console.warn('[forge3d] storage unavailable; settings and saves last only for this session.', error?.message || error); }
      backing = null;
      return alternative();
    }
  };
  return {
    getItem: key => use(s => s.getItem(key), () => fallback.getItem(key)),
    setItem: (key, value) => use(s => s.setItem(key, value), () => fallback.setItem(key, value)),
    removeItem: key => use(s => s.removeItem(key), () => fallback.removeItem(key)),
    get persistent() { return !!backing; },
  };
}

export function readJson(storage, key) {
  const raw = storage.getItem(key);
  if (raw == null) return null;
  try { return JSON.parse(raw); } catch { return undefined; }   // undefined = present but unreadable
}
