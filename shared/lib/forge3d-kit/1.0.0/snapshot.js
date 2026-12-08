// Forge 3D kit — snapshots: the whole game state as JSON, and a stable hash of it.
//
// The game supplies snapshot.save(ctx) → plain data and snapshot.load(ctx, data).
// The kit adds the frame, the RNG state and the format version around it. A
// snapshot from another game version is refused with a reason ('version'):
// the preview then starts fresh instead of guessing.

export const SNAPSHOT_FORMAT = 'forge3d-snapshot/1';

/** JSON with sorted keys and fixed number formatting: equal states give equal text. */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(Object.is(value, -0) ? 0 : value) : 'null';
    return JSON.stringify(value) ?? 'null';
  }
  if (ArrayBuffer.isView(value)) return stableStringify([...value]);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).filter(key => value[key] !== undefined && typeof value[key] !== 'function').sort();
  return `{${keys.map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

/** FNV-1a 32-bit over the stable text, as 8 hex digits. */
export function hashState(value) {
  const text = stableStringify(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function makeSnapshot({ game, version, frame, rng, state, label = '' }) {
  return { format: SNAPSHOT_FORMAT, game, version, frame, rng, label, state: state ?? null };
}

/** { ok: true } or { ok: false, reason } — checked before anything is changed. */
export function checkSnapshot(snapshot, { game, version }) {
  if (!snapshot || snapshot.format !== SNAPSHOT_FORMAT) return { ok: false, reason: 'not-a-snapshot' };
  if (snapshot.game !== game) return { ok: false, reason: 'other-game' };
  if (snapshot.version !== version) return { ok: false, reason: 'version', snapshotVersion: snapshot.version, gameVersion: version };
  if (!Array.isArray(snapshot.rng) || snapshot.rng.length !== 4) return { ok: false, reason: 'no-rng-state' };
  return { ok: true };
}
