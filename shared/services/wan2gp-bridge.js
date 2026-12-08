// Pure helpers for serve.py's Wan2GP bridge (DOM-free, so node:test can load
// them). serve.py bridges each named LAN node at /__wan2gp/node/<id>/ and
// lists them at /__wan2gp/node/ as { default, nodes: [{ id, url }] }.

const BRIDGE_PREFIX = '/__wan2gp/node';

function clean(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

/** Parse the bridge's node list into Map<normalised url, node id>. */
export function parseBridgeRoutes(payload) {
  const routes = new Map();
  for (const entry of Array.isArray(payload?.nodes) ? payload.nodes : []) {
    const id = String(entry?.id || '');
    const url = clean(entry?.url).toLowerCase();
    if (/^[a-z0-9-]+$/.test(id) && /^https?:\/\//.test(url)) routes.set(url, id);
  }
  return routes;
}

/** The base URL a node's calls actually go to: the bridge if it covers the node. */
export function bridgedBaseUrl(baseUrl, routes) {
  const base = clean(baseUrl);
  if (!/^https?:\/\//i.test(base)) return base;
  const id = routes?.get(base.toLowerCase());
  return id ? `${BRIDGE_PREFIX}/${id}` : base;
}
