// GET  /api/admin/presentation — the current revision and the revision list.
// POST /api/admin/presentation — { presentation, baseRev, note } saves a new
//      revision; { restore: <rev> } saves an earlier one again. Nothing is overwritten.
import { latestPresentation, listPresentationRevisions, savePresentation, restorePresentation } from '../../../lib/presentation-store.js';
import { adminRoute, readJson } from '../../../lib/admin-http.js';
import { json } from '../../../lib/http.js';

export const onRequestGet = adminRoute(async ({ env }) => json({
  current: await latestPresentation(env.DB),
  revisions: await listPresentationRevisions(env.DB),
}));

export const onRequestPost = adminRoute(async ({ env, request, actor, now }) => {
  const body = await readJson(request);
  const saved = body?.restore !== undefined
    ? await restorePresentation(env.DB, body.restore, { actor, now })
    : await savePresentation(env.DB, body?.presentation, { actor, now, note: body?.note, baseRev: body?.baseRev });
  return json(saved);
});
