// GET /api/admin/presentation/<rev> — one earlier revision, for preview or restore.
import { getPresentationRevision } from '../../../lib/presentation-store.js';
import { adminRoute } from '../../../lib/admin-http.js';
import { json, notFound } from '../../../lib/http.js';

export const onRequestGet = adminRoute(async ({ env, params }) => {
  const found = await getPresentationRevision(env.DB, params.rev);
  return found ? json(found) : notFound();
});
