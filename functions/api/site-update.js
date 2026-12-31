// Automatic showcase updates (lib/site-update.js), for tools/site-update.mjs.
// GET  /api/site-update — every piece the site has or had, and how many more fit today.
// POST /api/site-update — publish one (the same multipart form as /api/admin/items).
// Outside Cloudflare Access: every request must carry the maintainer's signature.
import { AdminError } from '../lib/admin-store.js';
import { adminError, fileBytes } from '../lib/admin-http.js';
import { json, notConfigured } from '../lib/http.js';
import { authorizeUpdate, listForUpdate, publishUpdate, updatesLeft } from '../lib/site-update.js';

const signedRoute = (handler) => async ({ env, request }) => {
  try {
    const body = await authorizeUpdate(request, env);
    if (!env.DB || !env.MEDIA) return notConfigured();
    return await handler({ env, request, body, now: new Date().toISOString() });
  } catch (error) {
    return adminError(error);
  }
};

export const onRequestGet = signedRoute(async ({ env, now }) =>
  json({ items: await listForUpdate(env.DB), left: await updatesLeft(env.DB, now) }));

export const onRequestPost = signedRoute(async ({ env, request, body, now }) => {
  let form, meta;
  try {
    form = await new Response(body, { headers: { 'Content-Type': request.headers.get('Content-Type') || '' } }).formData();
    meta = JSON.parse(String(form.get('meta') || ''));
  } catch {
    throw new AdminError(400, 'an update is multipart/form-data with a JSON meta part');
  }
  const item = await publishUpdate(env.DB, env.MEDIA, meta, {
    code: await fileBytes(form.get('code')),
    prompt: String(form.get('prompt') || ''),
    poster: await fileBytes(form.get('poster')),
  }, { now });
  return json({ item: { id: item.id, position: item.position } }, { status: 201 });
});
