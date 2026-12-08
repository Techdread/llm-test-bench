// Forge 3D kit — save slots. A save is a snapshot (snapshot.js) plus a label,
// kept under the game's id; an index lists the slots. A save written by another
// game version is reported, never half-loaded.

import { readJson } from './storage.js';

export const SAVE_FORMAT = 'forge3d-save/1';

export function createSaves({ id, version = 1, storage }) {
  const prefix = `forge3d:${id}:save:`;
  const indexKey = `forge3d:${id}:saves`;
  const index = () => {
    const value = readJson(storage, indexKey);
    return Array.isArray(value) ? value : [];
  };
  const writeIndex = slots => storage.setItem(indexKey, JSON.stringify([...new Set(slots)]));

  return {
    /** [{ slot, label, savedAt, version }], newest first. */
    list() {
      return index().map(slot => {
        const record = readJson(storage, prefix + slot);
        return record ? { slot, label: record.label || slot, savedAt: record.savedAt, version: record.version } : null;
      }).filter(Boolean).sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
    },
    has: slot => storage.getItem(prefix + slot) != null,
    save(slot, data, { label = '', now = new Date().toISOString() } = {}) {
      const record = { format: SAVE_FORMAT, game: id, version, slot, label, savedAt: now, data };
      storage.setItem(prefix + slot, JSON.stringify(record));
      writeIndex([...index(), slot]);
      return record;
    },
    /** { ok: true, data, record } or { ok: false, reason: 'missing' | 'corrupt' | 'version' | 'other-game' }. */
    load(slot) {
      const record = readJson(storage, prefix + slot);
      if (record === null) return { ok: false, reason: 'missing' };
      if (!record || record.format !== SAVE_FORMAT) return { ok: false, reason: 'corrupt' };
      if (record.game !== id) return { ok: false, reason: 'other-game' };
      if (record.version !== version) return { ok: false, reason: 'version', savedVersion: record.version };
      return { ok: true, data: record.data, record };
    },
    remove(slot) {
      storage.removeItem(prefix + slot);
      writeIndex(index().filter(s => s !== slot));
    },
  };
}
