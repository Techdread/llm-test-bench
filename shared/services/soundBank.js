// soundBank — the Hub's shared bank of music and sound effects: anything
// generated anywhere (a Game Forge game's songs and effects, a rendered demo)
// can be pushed here, listened to, downloaded, and used again.
//
// Lives in the data root's "sound-bank" namespace, one folder per entry:
//   sound-bank/entries/<id>/entry.json   what it is, where it came from
//   sound-bank/entries/<id>/sound.wav    the sound itself (any player can play it)
//   sound-bank/entries/<id>/source.txt   its Forge Audio definition, when it has one
//                                        (paste into a game's data/audio/*.txt)
// Append-only: adding never overwrites; hiding writes hidden.json beside the
// entry (the files stay). tools/sound-bank-add.mjs adds from the command line.

import { ensureAppNamespace } from './data-root-manager.js';

export const SOUND_BANK_APP = 'sound-bank';
const ENTRIES = 'entries';

const slug = (text) => String(text || 'sound').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'sound';

/** A new id, e.g. 2026-11-28T09-12-03-512Z-title-theme. */
export function soundBankId(title, now = new Date()) {
  return `${now.toISOString().replace(/[:.]/g, '-')}-${slug(title)}`;
}

async function entriesDir(create = true) {
  const root = await ensureAppNamespace(SOUND_BANK_APP);
  return root.getDirectoryHandle(ENTRIES, { create });
}

async function writeFile(dir, name, data) {
  const handle = await dir.getFileHandle(name, { create: true });
  const writer = await handle.createWritable();
  await writer.write(data);
  await writer.close();
}

async function readText(dir, name) {
  try { return await (await (await dir.getFileHandle(name)).getFile()).text(); } catch { return null; }
}

/**
 * Add one sound. -> the entry record.
 * @param {object} e
 * @param {string} e.title
 * @param {'sfx'|'song'|'instrument'|'audio'} e.kind
 * @param {Uint8Array} [e.wav]        a WAV file
 * @param {string} [e.source]         Forge Audio text that makes it (with what it needs)
 * @param {string} [e.name]           the name inside `source`
 * @param {string[]} [e.tags]
 * @param {string} [e.description]
 * @param {object} [e.origin]         { app, gameSlug, runId, model, agent, note }
 * @param {number} [e.seconds]
 */
export async function addToSoundBank(e) {
  if (!e?.wav && !e?.source) throw new Error('a sound bank entry needs a WAV or a Forge Audio source');
  const dir = await entriesDir(true);
  let id = e.id || soundBankId(e.title);
  // Never reuse an id (two adds in the same millisecond).
  for (let n = 2; ; n++) {
    try { await dir.getDirectoryHandle(id); id = `${e.id || soundBankId(e.title)}-${n}`; } catch { break; }
  }
  const entryDir = await dir.getDirectoryHandle(id, { create: true });
  const record = {
    schemaVersion: 1,
    id,
    title: String(e.title || 'Untitled sound').slice(0, 120),
    kind: e.kind || 'audio',
    name: e.name || null,
    seconds: Number.isFinite(e.seconds) ? Math.round(e.seconds * 100) / 100 : null,
    tags: (e.tags || []).map(String).slice(0, 20),
    description: String(e.description || '').slice(0, 2000),
    origin: e.origin || null,
    files: { wav: e.wav ? 'sound.wav' : null, source: e.source ? 'source.txt' : null },
    addedAt: new Date().toISOString(),
  };
  if (e.wav) await writeFile(entryDir, 'sound.wav', e.wav);
  if (e.source) await writeFile(entryDir, 'source.txt', e.source);
  await writeFile(entryDir, 'entry.json', JSON.stringify(record, null, 2));
  return record;
}

/** Every entry, newest first (hidden ones only when asked). */
export async function listSoundBank({ includeHidden = false } = {}) {
  let dir;
  try { dir = await entriesDir(false); } catch { return []; }
  const out = [];
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind !== 'directory') continue;
    const text = await readText(handle, 'entry.json');
    if (!text) continue;
    let record;
    try { record = JSON.parse(text); } catch { continue; }
    const hidden = await readText(handle, 'hidden.json');
    if (hidden && !includeHidden) continue;
    out.push({ ...record, id: record.id || name, hidden: !!hidden });
  }
  return out.sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt)));
}

async function entryDir(id) {
  return (await entriesDir(false)).getDirectoryHandle(id);
}

/** The WAV as a Blob, or null. */
export async function soundBankWav(id) {
  try { return await (await (await entryDir(id)).getFileHandle('sound.wav')).getFile(); } catch { return null; }
}

/** The Forge Audio source text, or null. */
export async function soundBankSource(id) {
  try { return await readText(await entryDir(id), 'source.txt'); } catch { return null; }
}

/** Hide an entry from the list (its files stay); unhide removes the marker. */
export async function setSoundBankHidden(id, hidden) {
  const dir = await entryDir(id);
  if (hidden) await writeFile(dir, 'hidden.json', JSON.stringify({ hidden: true, at: new Date().toISOString() }));
  else {
    try { await dir.removeEntry('hidden.json'); } catch { /* not hidden */ }
  }
}
