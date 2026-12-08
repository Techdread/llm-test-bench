// HoloDeck presentation storage (spec 356). Pure over a D1-shaped `db`, like
// admin-store.js, so node:test runs it against real SQLite.
//
// Preservation rules, enforced here:
//   - append-only: a save is a new row in presentation_revisions, never an UPDATE;
//   - restore saves an earlier body again as a new revision;
//   - a save based on an older revision than the newest is refused (409), so two
//     open consoles cannot silently undo each other;
//   - every save appends an audit row.

import { checkPresentation, presentationSummary, referencedIds, LIMITS } from './presentation-model.js';
import { AdminError } from './admin-store.js';

const fail = (status, message) => { throw new AdminError(status, message); };

function parseRow(row) {
  if (!row) return null;
  let presentation = null;
  try { presentation = JSON.parse(row.body); } catch { /* reported as null */ }
  return { rev: row.rev, at: row.at, actor: row.actor, note: row.note || '', restoredFrom: row.restored_from ?? null, presentation };
}

export async function latestPresentation(db) {
  return parseRow(await db.prepare('SELECT * FROM presentation_revisions ORDER BY rev DESC LIMIT 1').first());
}

export async function getPresentationRevision(db, rev) {
  const n = Number(rev);
  if (!Number.isInteger(n) || n < 1) return null;
  return parseRow(await db.prepare('SELECT * FROM presentation_revisions WHERE rev = ?').bind(n).first());
}

/** Newest first, without bodies: rev, when, who, note and counts. */
export async function listPresentationRevisions(db, { limit = 100 } = {}) {
  const size = Math.max(1, Math.min(500, Number(limit) || 100));
  const { results } = await db.prepare('SELECT * FROM presentation_revisions ORDER BY rev DESC LIMIT ?').bind(size).all();
  return (results || []).map((row) => {
    const parsed = parseRow(row);
    return { rev: parsed.rev, at: parsed.at, actor: parsed.actor, note: parsed.note, restoredFrom: parsed.restoredFrom,
      ...presentationSummary(parsed.presentation) };
  });
}

async function knownIds(db) {
  const { results } = await db.prepare('SELECT id, status FROM items').all();
  return results || [];
}

/**
 * Save a new revision. Refuses an invalid body (422, every problem listed) and a
 * stale base (409). An unchanged body returns the newest revision without a new row.
 * Items that exist but are hidden are allowed and reported in `warnings`: the
 * public page leaves their faces dark until they are published again.
 */
export async function savePresentation(db, body, { actor, now, note = '', baseRev = undefined, restoredFrom = null }) {
  const items = await knownIds(db);
  const { presentation, problems } = checkPresentation(body, { knownIds: items.map(r => r.id) });
  if (problems.length) fail(422, `The presentation was not saved: ${problems.slice(0, 8).join('; ')}${problems.length > 8 ? ` (and ${problems.length - 8} more)` : ''}`);
  const cleanNote = String(note || '').trim().slice(0, LIMITS.note);

  const latest = await latestPresentation(db);
  if (baseRev !== undefined && baseRev !== null && (latest?.rev ?? 0) !== Number(baseRev)) {
    fail(409, `Revision ${latest?.rev} was saved after the one you are editing (${baseRev}). Reload to see it; your edits are still on screen.`);
  }
  const text = JSON.stringify(presentation);
  const hidden = new Set(items.filter(r => r.status !== 'published').map(r => r.id));
  const warnings = [...new Set(referencedIds(presentation))].filter(id => hidden.has(id))
    .map(id => `${id} is hidden, so it stays off the public page until it is published again`);
  if (latest && JSON.stringify(latest.presentation) === text && restoredFrom === null) {
    return { ...latest, unchanged: true, warnings };
  }

  await db.prepare('INSERT INTO presentation_revisions (body, note, restored_from, at, actor) VALUES (?, ?, ?, ?, ?)')
    .bind(text, cleanNote, restoredFrom, now, actor).run();
  const saved = await latestPresentation(db);
  await db.prepare('INSERT INTO audit (at, actor, action, item_id, before, after) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(now, actor, restoredFrom ? 'presentation-restore' : 'presentation', null,
      latest ? JSON.stringify({ rev: latest.rev }) : null,
      JSON.stringify({ rev: saved.rev, ...presentationSummary(presentation), ...(cleanNote ? { note: cleanNote } : {}) }))
    .run();
  return { ...saved, warnings };
}

/** Save an earlier revision's body again, as the newest revision. */
export async function restorePresentation(db, rev, { actor, now }) {
  const old = await getPresentationRevision(db, rev);
  if (!old) fail(404, `no presentation revision ${rev}`);
  return savePresentation(db, old.presentation, { actor, now, note: `Restored revision ${old.rev}`, restoredFrom: old.rev });
}
