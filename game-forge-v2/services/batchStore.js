// Batch records on disk: <data-root>/game-forge-v2/batches/<batchId>/batch.json.
//
// One file per batch, rewritten on each transition (it is the batch's own
// ledger; the games it built are separate append-only run folders). Writes to
// the same batch are serialised so two quick transitions never interleave.
// A file that cannot be read is skipped by the listing and NEVER rewritten.

import { getAppRoot } from './runStore.js';

const DIR = 'batches';
const FILE = 'batch.json';
const queues = new Map();

async function batchesDir(create = true) {
  const root = await getAppRoot();
  return root.getDirectoryHandle(DIR, { create });
}

export function saveBatch(record) {
  const id = record?.batchId;
  if (!id) return Promise.reject(new Error('saveBatch needs a batchId'));
  // Snapshot now: the runner keeps mutating the live record while a write waits.
  const text = JSON.stringify(record, null, 2);
  const previous = queues.get(id) || Promise.resolve();
  const next = previous.catch(() => {}).then(async () => {
    const dir = await (await batchesDir()).getDirectoryHandle(id, { create: true });
    const handle = await dir.getFileHandle(FILE, { create: true });
    const writer = await handle.createWritable();
    await writer.write(text);
    await writer.close();
  });
  queues.set(id, next);
  next.finally(() => { if (queues.get(id) === next) queues.delete(id); }).catch(() => {});
  return next;
}

export async function readBatch(batchId) {
  try {
    const dir = await (await batchesDir(false)).getDirectoryHandle(batchId);
    const file = await (await dir.getFileHandle(FILE)).getFile();
    return JSON.parse(await file.text());
  } catch {
    return null;
  }
}

/** Every readable batch, newest first. */
export async function listBatches() {
  let dir;
  try { dir = await batchesDir(false); } catch { return []; }
  const out = [];
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind !== 'directory') continue;
    try {
      const file = await (await handle.getFileHandle(FILE)).getFile();
      const record = JSON.parse(await file.text());
      if (record?.batchId && Array.isArray(record.items)) out.push(record);
    } catch (error) {
      console.warn(`[game-forge-v2] batch ${name} is unreadable — left untouched`, error);
    }
  }
  out.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return out;
}
