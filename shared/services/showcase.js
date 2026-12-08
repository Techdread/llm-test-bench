// Showcase deep-links — the landing page's curated tiles.
//
// A tile on the public site links to `<app>/#/showcase/<id>`. The app calls
// resolveShowcaseRoute() whenever its route is `showcase`; if the hash names a
// showcase item it fetches the payload, and the app shows the piece running
// full-size (shared/components/ShowcaseLanding.js) with a button that loads the
// prompt and code into its editor. On the public build the showcase backend
// (`api/showcase/<id>`, spec 342) is asked first; `_showcase/<id>.json`, which
// tools/build-public-mvp.mjs bakes into every build, is the fallback.
//
// Deliberately not built on hub-pipes: a tile is a plain <a href>, so the link
// has to survive being shared, bookmarked and reloaded. localStorage handoffs
// do not. The trade-off is that the payload must exist as a static file, which
// is exactly what the builder emits.
//
// No-ops cleanly on the private hub, where `_showcase/` does not exist.

import { isPublicDistribution } from './distribution.js';

const ROUTE = /^#\/showcase\/([A-Za-z0-9._-]+)$/;

/**
 * True when a page embeds this showcase route as a picture-in-a-picture (the
 * public HoloDeck, spec 356, loads `<bench>/?frame=holodeck#/showcase/<id>` on
 * a 3D face). Players then show only the piece: no app toolbar, no title bar,
 * and no links that would navigate inside the frame. The embedding page shows
 * the title, prompt and a full-page link itself.
 */
export function showcaseFramed(search = globalThis.location?.search || '') {
  return new URLSearchParams(search).get('frame') === 'holodeck';
}

/** The showcase id in the current hash, or '' if this is not a showcase route. */
export function showcaseIdFromHash(hash = globalThis.location?.hash || '') {
  const m = ROUTE.exec(hash);
  return m ? m[1] : '';
}

async function fetchPayload(doFetch, url) {
  try {
    const res = await doFetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    return data && typeof data.code === 'string' ? data : null;
  } catch {
    return null;
  }
}

/**
 * Fetch one showcase payload. Returns null when the id is unknown or the
 * build carries no showcase, so callers can fall through to normal startup.
 *
 * @param {string} id
 * @param {{ base?: string, apiBase?: string, useApi?: boolean, fetchImpl?: typeof fetch }} [opts]
 *   `useApi` defaults to true on the public build only: the private hub has no
 *   backend, so asking it would just add a 404 to every showcase link.
 */
export async function loadShowcaseItem(id, opts = {}) {
  if (!id) return null;
  const doFetch = opts.fetchImpl ?? globalThis.fetch;
  if (typeof doFetch !== 'function') return null;
  const name = encodeURIComponent(id);
  const useApi = opts.useApi ?? isPublicDistribution();
  if (useApi) {
    const live = await fetchPayload(doFetch, `${opts.apiBase ?? '../api/showcase'}/${name}`);
    if (live) return live;
  }
  return fetchPayload(doFetch, `${opts.base ?? '../_showcase'}/${name}.json`);
}

/**
 * Resolve the showcase item named by the current hash. The hash is left as it
 * is, so the landing view stays a shareable permalink and survives a reload.
 * A bad id (or a build with no showcase, such as the private hub) moves the app
 * to `#/create`: it should not be stranded on a route no view can render.
 *
 * @returns {Promise<{ id: string, item: object } | null>}
 */
export async function resolveShowcaseRoute(opts = {}) {
  const id = showcaseIdFromHash();
  if (!id) return null;
  const item = await loadShowcaseItem(id, opts);
  if (item) return { id, item };
  if (globalThis.location && showcaseIdFromHash() === id) globalThis.location.hash = '#/create';
  return null;
}

/** Where the landing view's back link goes: the item's tile on the site's showcase page. */
export function showcaseBackHref(id) {
  return `../showcase.html${id ? `#${encodeURIComponent(id)}` : ''}`;
}

async function fetchList(doFetch, url) {
  try {
    const res = await doFetch(url);
    if (!res.ok) return null;
    const list = (await res.json())?.showcase;
    return Array.isArray(list) && list.length ? list : null;
  } catch {
    return null;
  }
}

// The backend answers with site-relative URLs (or absolute media ones); the
// apps live one folder down, so a site-relative path needs `../`.
const fromSite = (url) => (!url || /^(?:[a-z]+:|\/|\.\.\/)/i.test(url) ? url || '' : `../${url}`);

/**
 * The showcase items for one bench (all benches when `bench` is empty), each
 * with `posterUrl` (the picture chosen in the admin console) or `artUrl` (an
 * SVG that is its own picture), resolved for use from inside an app. The live
 * backend is asked first on the public build; the baked index is the fallback.
 *
 * @param {{ bench?: string, base?: string, apiBase?: string, useApi?: boolean, fetchImpl?: typeof fetch }} [opts]
 */
export async function listShowcaseItems(opts = {}) {
  const doFetch = opts.fetchImpl ?? globalThis.fetch;
  if (typeof doFetch !== 'function') return [];
  const base = opts.base ?? '../_showcase';
  let items = null;
  if (opts.useApi ?? isPublicDistribution()) {
    const live = await fetchList(doFetch, opts.apiBase ?? '../api/showcase');
    if (live) items = live.map((it) => ({ ...it, posterUrl: fromSite(it.posterUrl), artUrl: fromSite(it.artUrl) }));
  }
  if (!items) {
    const baked = await fetchList(doFetch, `${base}/index.json`);
    items = (baked || []).map((it) => ({
      ...it,
      posterUrl: it.poster ? `${base}/${it.poster}` : '',
      artUrl: it.poster ? '' : `${base}/${it.id}${it.ext || '.svg'}`,
    }));
  }
  return opts.bench ? items.filter((it) => it.bench === opts.bench) : items;
}
