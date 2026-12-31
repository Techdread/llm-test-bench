// Automatic showcase updates. tools/site-update.mjs runs once a day on the
// maintainer's computer with nobody at the keyboard, so it cannot sign in
// through Cloudflare Access. It signs each request instead: ECDSA P-256 over
// the method, address, time and a hash of the body. Only the public half of the
// key is here (site-update-key.js); without one the route answers 503.
//
// What a signed request can do is kept small on purpose:
//   - add a piece, after the same checks as the admin console (publishItem);
//   - put it in the place of an older piece, which is hidden, never deleted;
//   - UPDATE_LIMITS.perDay pieces in any 24 hours, and never a file that is or
//     was on the site: what the maintainer hid stays hidden.
// Every change is in History under UPDATE_ACTOR and can be undone in the console.

import { AccessError } from './access.js';
import { AdminError, publishItem, updateItem } from './admin-store.js';
import { SITE_UPDATE_KEY } from './site-update-key.js';

export const UPDATE_ACTOR = 'automatic update';
export const UPDATE_LIMITS = {
  perDay: 25,
  clockSkewMs: 5 * 60_000,
  bodyBytes: 5_000_000,       // larger builds go up by hand, in the console
};

const ALGORITHM = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGNATURE = { name: 'ECDSA', hash: 'SHA-256' };

export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function toBase64Url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  const binary = atob(String(text).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

/** The text both sides sign: this request, to this address, at this time, with this body. */
function signedText({ method, url, time, bodyHash }) {
  const { host, pathname, search } = new URL(url);
  return new TextEncoder().encode(['showcase-update-v1', method, `${host}${pathname}${search}`, time, bodyHash].join('\n'));
}

/** Headers for a signed request (the tool's side; the private key never comes here). */
export async function signUpdate(privateKey, { method, url, body = new Uint8Array(), time = Date.now() }) {
  const bodyHash = await sha256Hex(body);
  const signature = await crypto.subtle.sign(SIGNATURE, privateKey, signedText({ method, url, time, bodyHash }));
  return { 'X-Update-Time': String(time), 'X-Update-Body': bodyHash, 'X-Update-Signature': toBase64Url(signature) };
}

/**
 * Check one request and return its body. The signature covers the headers, so a
 * stranger is turned away before any of the body is read.
 */
export async function authorizeUpdate(request, env = {}, { now = Date.now() } = {}) {
  const key = env.SITE_UPDATE_KEY || SITE_UPDATE_KEY;
  if (!key) throw new AccessError(503, 'automatic updates are off');

  const time = Number(request.headers.get('X-Update-Time'));
  const bodyHash = request.headers.get('X-Update-Body') || '';
  const signature = request.headers.get('X-Update-Signature') || '';
  if (!Number.isSafeInteger(time) || time <= 0 || !/^[0-9a-f]{64}$/.test(bodyHash) || !signature) {
    throw new AccessError(401, 'this address only takes signed updates');
  }
  if (Math.abs(now - time) > UPDATE_LIMITS.clockSkewMs) throw new AccessError(401, 'the request is too old (or the sender\'s clock is wrong)');
  let valid = false;
  try {
    const publicKey = await crypto.subtle.importKey('raw', fromBase64Url(key), ALGORITHM, false, ['verify']);
    valid = await crypto.subtle.verify(SIGNATURE, publicKey, fromBase64Url(signature),
      signedText({ method: request.method, url: request.url, time, bodyHash }));
  } catch { /* a malformed key or signature is not a valid one */ }
  if (!valid) throw new AccessError(401, 'the signature does not match');

  if (Number(request.headers.get('Content-Length')) > UPDATE_LIMITS.bodyBytes) throw new AdminError(413, 'the update is too large');
  const body = new Uint8Array(await request.arrayBuffer());
  if (body.length > UPDATE_LIMITS.bodyBytes) throw new AdminError(413, 'the update is too large');
  if (await sha256Hex(body) !== bodyHash) throw new AccessError(401, 'the body is not the one that was signed');
  return body;
}

/** Every piece the site has or had, hidden ones included, so the tool never offers one twice. */
export async function listForUpdate(db) {
  const { results } = await db.prepare(`SELECT id, bench, title, status, code_key, prompt_key, source_meta, created_at
                                        FROM items ORDER BY position, id`).all();
  const hashOf = (key) => String(key || '').match(/[0-9a-f]{64}/)?.[0] || '';
  return (results || []).map(row => ({
    id: row.id, bench: row.bench, title: row.title, status: row.status, added: row.created_at,
    code: hashOf(row.code_key), prompt: hashOf(row.prompt_key), source: sourceMeta(row).source || '',
  }));
}

function sourceMeta(row) {
  try { return JSON.parse(row.source_meta || '{}') || {}; } catch { return {}; }
}

/** How many more pieces fit in the last 24 hours. */
export async function updatesLeft(db, now) {
  const since = new Date(Date.parse(now) - 86_400_000).toISOString();
  const { n } = await db.prepare(`SELECT COUNT(*) AS n FROM audit WHERE actor = ? AND action = 'publish' AND at > ?`)
    .bind(UPDATE_ACTOR, since).first();
  return Math.max(0, UPDATE_LIMITS.perDay - n);
}

/**
 * Publish one piece at the front of the showcase, or in the place of the piece
 * named by `meta.replaces` (its position and its spot on the home page), which
 * is then hidden. The new piece remembers what it replaced: the HoloDeck tour
 * follows that to the picture that took over.
 */
export async function publishUpdate(db, bucket, meta, files, { now }) {
  if (!(await updatesLeft(db, now))) throw new AdminError(429, `${UPDATE_LIMITS.perDay} pieces went up in the last 24 hours, the most this route allows`);
  // By exact names: D1 refuses a LIKE pattern this long.
  const hash = files.code?.length ? await sha256Hex(files.code) : '';
  const twin = hash
    ? await db.prepare('SELECT id, status FROM items WHERE code_key IN (?, ?, ?, ?) LIMIT 1')
      .bind(...['html', 'js', 'svg', 'json'].map(ext => `code/${hash}.${ext}`)).first()
    : null;
  if (twin) throw new AdminError(409, `already on the site as ${twin.id}${twin.status === 'hidden' ? ', hidden' : ''}`);

  let old = null;
  if (meta.replaces) {
    old = await db.prepare(`SELECT * FROM items WHERE id = ? AND status = 'published'`).bind(String(meta.replaces)).first();
    if (!old || old.bench !== meta.bench) throw new AdminError(422, `${meta.replaces} is not a published ${meta.bench} piece`);
  }
  const { first } = await db.prepare('SELECT COALESCE(MIN(position), 1) AS first FROM items').first();
  const kept = { ...(meta.sourceMeta || {}), publishedFrom: UPDATE_ACTOR };
  if (old) kept.replaces = [old.id, ...(sourceMeta(old).replaces || [])];

  const item = await publishItem(db, bucket, { ...meta, sourceMeta: kept }, files, {
    actor: UPDATE_ACTOR, now, position: old ? old.position : first - 1, hero: old ? old.hero : 0,
  });
  if (old) await updateItem(db, old.id, { status: 'hidden' }, { actor: UPDATE_ACTOR, now });
  return item;
}
