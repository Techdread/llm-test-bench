// GET /api/presentation — the newest HoloDeck presentation (spec 356). 404 when
// none has been saved yet; holodeck.html then uses the copy baked into the site.
import { latestPresentation } from '../lib/presentation-store.js';
import { json, notConfigured, notFound, serverError } from '../lib/http.js';

export async function onRequestGet({ env }) {
  if (!env.DB) return notConfigured();
  try {
    const latest = await latestPresentation(env.DB);
    if (!latest) return notFound();
    return json({ rev: latest.rev, presentation: latest.presentation }, { cache: 'public, max-age=60' });
  } catch (error) {
    return serverError(error);
  }
}
