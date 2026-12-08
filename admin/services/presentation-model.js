// The HoloDeck presentation (spec 356): Act I slides + Act II Platonic vault.
//
// One implementation of the format, used three ways:
//   - the admin Functions validate every save with it (functions/lib/presentation-store.js);
//   - tools/build-public-mvp.mjs copies it to holodeck/ and admin/services/, so the
//     public page and the admin console resolve and check exactly what the server stores.
// Pure: no DOM, no fetch, no globals.
//
// A facet never carries its own code, URL or prompt. It names a showcase item by
// id; title, model, poster, prompt and code all come from the published item, and
// it plays through that bench's own sandboxed #/showcase/<id> player.

export const PRESENTATION_SCHEMA = 1;

export const LAYOUTS = ['hero-title', 'feature-spotlight', 'code-to-sim', 'code-morph', 'app-grid'];
export const ANIMATIONS = ['ai-core', 'neural-lattice', 'agent-swarm', 'morph-helix', 'mesh-forge', 'constellation'];
export const THEME_IDS = ['neuroviz', 'purple', 'gold', 'cyber', 'pink', 'claude'];

/** Face count per solid; the geometry fixes it. */
export const SHAPES = { tetrahedron: 4, cube: 6, octahedron: 8, dodecahedron: 12, icosahedron: 20 };

/** Benches whose items have a #/showcase/<id> player. */
export const BENCHES = ['prompt-gallery', 'p5-sketch-gallery', 'svg-benchmark', 'game-forge-v2', 'vr-forge'];

export const LIMITS = {
  slides: 40,
  bullets: 6,
  eyebrow: 120,
  title: 140,
  body: 600,
  bullet: 200,
  linkLabel: 60,
  linkUrl: 300,
  codeTitle: 80,
  code: 6000,
  solidName: 40,
  subtitle: 60,
  category: 60,
  description: 400,
  faceLabel: 28,
  note: 200,
};

const ITEM_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const COLOR = /^#[0-9a-f]{6}$/i;

export const isItemId = (id) => typeof id === 'string' && ITEM_ID.test(id);

/**
 * A link a slide may carry: https:// anywhere, or a path inside this site
 * ("notebook-lab/", "showcase.html#id"). No other scheme, no "//host", no "..".
 */
export function isSafeLink(url) {
  const s = String(url || '');
  if (!s) return true;
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return true;
  return /^[a-z0-9][a-z0-9._~\-/#?=&%]*$/i.test(s) && !s.includes('..') && !s.startsWith('//');
}

/** Where a showcase item plays: its bench's own sandboxed player, never raw code. */
export function liveUrl(item, { framed = false } = {}) {
  if (!item || !BENCHES.includes(item.bench) || !isItemId(item.id)) return '';
  // framed: the bench player shows only the piece (shared/services/showcase.js
  // showcaseFramed), for a 3D face; the plain URL is the full page.
  return `${item.bench}/${framed ? '?frame=holodeck' : ''}#/showcase/${encodeURIComponent(item.id)}`;
}

function text(value, max, field, problems) {
  const s = String(value ?? '').trim();
  if (s.length > max) problems.push(`${field} is longer than ${max} characters`);
  return s.slice(0, max);
}

function color(value, field, problems) {
  const s = String(value ?? '').trim();
  if (s && !COLOR.test(s)) problems.push(`${field} must be a colour like #70a7ff`);
  return COLOR.test(s) ? s.toLowerCase() : '';
}

function itemRef(value, field, problems) {
  const s = String(value ?? '').trim();
  if (s && !isItemId(s)) problems.push(`${field} is not a showcase id`);
  return isItemId(s) ? s : '';
}

function checkSlide(raw, i, problems) {
  const at = `slide ${i + 1}`;
  const s = raw && typeof raw === 'object' ? raw : {};
  const layout = LAYOUTS.includes(s.layout) ? s.layout : (problems.push(`${at}: unknown layout ${s.layout}`), 'feature-spotlight');
  const animation = ANIMATIONS.includes(s.animation) ? s.animation : (problems.push(`${at}: unknown animation ${s.animation}`), 'ai-core');
  const theme = THEME_IDS.includes(s.theme) ? s.theme : (problems.push(`${at}: unknown theme ${s.theme}`), 'neuroviz');
  const duration = Math.round(Number(s.duration));
  if (!(duration >= 4 && duration <= 90)) problems.push(`${at}: duration must be 4–90 seconds`);
  const bullets = (Array.isArray(s.bullets) ? s.bullets : []).filter(b => String(b ?? '').trim());
  if (bullets.length > LIMITS.bullets) problems.push(`${at}: at most ${LIMITS.bullets} bullets`);
  const linkUrl = text(s.linkUrl, LIMITS.linkUrl, `${at} link`, problems);
  if (!isSafeLink(linkUrl)) problems.push(`${at}: link must be https:// or a path on this site`);
  const slide = {
    layout, animation, theme,
    duration: Math.min(90, Math.max(4, duration || 12)),
    eyebrow: text(s.eyebrow, LIMITS.eyebrow, `${at} eyebrow`, problems),
    title: text(s.title, LIMITS.title, `${at} title`, problems),
    body: text(s.body, LIMITS.body, `${at} body`, problems),
    bullets: bullets.slice(0, LIMITS.bullets).map((b, j) => text(b, LIMITS.bullet, `${at} bullet ${j + 1}`, problems)).filter(Boolean),
    linkLabel: text(s.linkLabel, LIMITS.linkLabel, `${at} link label`, problems),
    linkUrl: isSafeLink(linkUrl) ? linkUrl : '',
    codeTitle: text(s.codeTitle, LIMITS.codeTitle, `${at} code title`, problems),
    code: String(s.code ?? '').slice(0, LIMITS.code),
    itemId: itemRef(s.itemId, `${at} item`, problems),
  };
  if (String(s.code ?? '').length > LIMITS.code) problems.push(`${at}: code is longer than ${LIMITS.code} characters`);
  if (!slide.title) problems.push(`${at}: a title is required`);
  if (layout === 'code-to-sim' && !slide.itemId) problems.push(`${at}: a "Code → live" slide needs a showcase item`);
  return slide;
}

function checkSolid(raw, i, problems) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const shape = s.shape in SHAPES ? s.shape : '';
  const at = `solid ${i + 1}${shape ? ` (${shape})` : ''}`;
  if (!shape) problems.push(`${at}: shape must be one of ${Object.keys(SHAPES).join(', ')}`);
  const faceCount = SHAPES[shape] || 0;
  const rawFaces = Array.isArray(s.faces) ? s.faces : [];
  if (rawFaces.length > faceCount) problems.push(`${at}: a ${shape || 'solid'} has ${faceCount} faces, not ${rawFaces.length}`);
  const seen = new Set();
  const faces = Array.from({ length: faceCount }, (_, f) => {
    const face = rawFaces[f];
    if (!face || typeof face !== 'object' || !face.itemId) return null;
    const where = `${at} face ${f + 1}`;
    const itemId = itemRef(face.itemId, where, problems);
    if (!itemId) return null;
    if (seen.has(itemId)) problems.push(`${where}: ${itemId} is already on this solid`);
    seen.add(itemId);
    const out = { itemId };
    const label = text(face.label, LIMITS.faceLabel, `${where} label`, problems);
    if (label) out.label = label;
    const accent = color(face.accent, `${where} accent`, problems);
    if (accent) out.accent = accent;
    const compareWith = itemRef(face.compareWith, `${where} compare`, problems);
    if (compareWith && compareWith !== itemId) out.compareWith = compareWith;
    return out;
  });
  const theme = THEME_IDS.includes(s.theme) ? s.theme : 'neuroviz';
  return {
    shape,
    name: text(s.name, LIMITS.solidName, `${at} name`, problems) || (shape ? shape[0].toUpperCase() + shape.slice(1) : 'Solid'),
    subtitle: text(s.subtitle, LIMITS.subtitle, `${at} subtitle`, problems),
    category: text(s.category, LIMITS.category, `${at} category`, problems),
    description: text(s.description, LIMITS.description, `${at} description`, problems),
    theme,
    accent: color(s.accent, `${at} accent`, problems) || '#70a7ff',
    secondary: color(s.secondary, `${at} secondary`, problems) || '#a886ff',
    faces,
  };
}

/**
 * Validate and normalise a presentation. Never throws.
 * @param {unknown} body
 * @param {{ knownIds?: Iterable<string> }} [opts]  every showcase id that exists (any status)
 * @returns {{ presentation: object, problems: string[] }}
 */
export function checkPresentation(body, { knownIds } = {}) {
  const problems = [];
  const b = body && typeof body === 'object' ? body : {};
  if (b.schema !== PRESENTATION_SCHEMA) problems.push(`schema must be ${PRESENTATION_SCHEMA}`);
  const rawSlides = Array.isArray(b.slides) ? b.slides : [];
  if (!rawSlides.length) problems.push('add at least one slide');
  if (rawSlides.length > LIMITS.slides) problems.push(`at most ${LIMITS.slides} slides`);
  const slides = rawSlides.slice(0, LIMITS.slides).map((s, i) => checkSlide(s, i, problems));
  const rawSolids = Array.isArray(b.solids) ? b.solids : [];
  if (rawSolids.length > 5) problems.push('at most five solids');
  const solids = rawSolids.slice(0, 5).map((s, i) => checkSolid(s, i, problems));
  const shapes = solids.map(s => s.shape).filter(Boolean);
  if (new Set(shapes).size !== shapes.length) problems.push('each shape can appear only once');

  if (knownIds) {
    const known = new Set(knownIds);
    const missing = new Set(referencedIds({ slides, solids }).filter(id => !known.has(id)));
    for (const id of missing) problems.push(`${id} is not a showcase item`);
  }
  return { presentation: { schema: PRESENTATION_SCHEMA, slides, solids }, problems };
}

/** Every showcase id a presentation points at. */
export function referencedIds(p) {
  const ids = [];
  for (const s of p?.slides || []) if (s?.itemId) ids.push(s.itemId);
  for (const solid of p?.solids || []) {
    for (const f of solid?.faces || []) {
      if (f?.itemId) ids.push(f.itemId);
      if (f?.compareWith) ids.push(f.compareWith);
    }
  }
  return ids;
}

/** Counts for a revision list: how many slides and filled faces. */
export function presentationSummary(p) {
  const faces = (p?.solids || []).reduce((n, s) => n + (s.faces || []).filter(Boolean).length, 0);
  const slots = (p?.solids || []).reduce((n, s) => n + (SHAPES[s.shape] || 0), 0);
  return { slides: (p?.slides || []).length, solids: (p?.solids || []).length, faces, slots };
}

/**
 * Join a solid's faces to the published showcase list. A face whose item is
 * missing or hidden comes back null, so the page shows a dark, unclickable plate.
 * @param {object} solid  a checked solid
 * @param {Map<string, object>} itemsById  published tiles (id, bench, title, note, rating, posterUrl, artUrl)
 */
export function resolveSolid(solid, itemsById) {
  const faces = (solid.faces || []).map((face) => {
    const item = face && itemsById.get(face.itemId);
    if (!item) return null;
    const url = liveUrl(item);
    if (!url) return null;
    const compare = face.compareWith && itemsById.get(face.compareWith) ? face.compareWith : '';
    return {
      id: item.id,
      bench: item.bench,
      kind: item.kind || '',
      title: item.title,
      shortTitle: face.label || shortTitle(item.title),
      model: item.note || '',
      rating: item.rating || '',
      source: BENCH_LABEL[item.bench] || item.bench,
      accent: face.accent || solid.accent,
      posterUrl: item.posterUrl || item.artUrl || '',
      url,
      frameUrl: liveUrl(item, { framed: true }),
      compareWith: compare,
      compareLabel: compare ? `⇄ Compare ${shortTitle(itemsById.get(compare).note || itemsById.get(compare).title, 22)}` : '',
    };
  });
  return { ...solid, id: solid.shape, faceCount: SHAPES[solid.shape] || faces.length, items: faces };
}

export const BENCH_LABEL = {
  'prompt-gallery': 'Prompt Gallery', 'p5-sketch-gallery': 'p5 Sketch', 'svg-benchmark': 'SVG Bench',
  'game-forge-v2': 'Game Forge', 'vr-forge': 'VR Forge',
};

export function shortTitle(title, max = 20) {
  const s = String(title || '').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[\s:·,-]+$/, '')}…`;
}

/**
 * A readable excerpt of a showcase payload's real code, for the holo code
 * screen: the generation's own script (not its <head> boilerplate), or the
 * largest JavaScript file of a forge project bundle.
 * @param {{ kind: string, code: string }} payload
 */
export function codeExcerpt(payload, { maxLines = 26, maxWidth = 110 } = {}) {
  if (!payload || typeof payload.code !== 'string') return { title: '', text: '' };
  let title = `${payload.id || 'generation'}.${payload.kind === 'project' ? 'js' : payload.kind || 'txt'}`;
  let source = payload.code;
  if (payload.kind === 'project') {
    let bundle = null;
    try { bundle = JSON.parse(payload.code); } catch { /* not a bundle */ }
    const files = Array.isArray(bundle?.files) ? bundle.files.filter(f => typeof f?.text === 'string') : [];
    const scripts = files.filter(f => /\.(m?js|ts)$/i.test(f.path));
    const pick = (scripts.length ? scripts : files).sort((a, b) => b.text.length - a.text.length)[0];
    if (!pick) return { title: '', text: '' };
    title = pick.path;
    source = pick.text;
  } else if (payload.kind === 'html') {
    const at = source.search(/<script(?![^>]*\bsrc=)[^>]*>/i);
    if (at > 0) {
      source = source.slice(source.indexOf('>', at) + 1);
      const end = source.search(/<\/script>/i);
      if (end >= 0) source = source.slice(0, end);
    }
  }
  const lines = source.replace(/\r\n?/g, '\n').replace(/\t/g, '  ').split('\n');
  let start = 0;
  while (start < lines.length && !lines[start].trim()) start++;
  const kept = lines.slice(start, start + maxLines).map(l => (l.length > maxWidth ? `${l.slice(0, maxWidth - 1)}…` : l));
  // Strip the common indent so the excerpt sits flush left on the screen.
  const indent = Math.min(...kept.filter(l => l.trim()).map(l => l.match(/^ */)[0].length), 99);
  const text = kept.map(l => l.slice(Math.min(indent, l.match(/^ */)[0].length))).join('\n').trimEnd();
  const more = lines.length - start - maxLines;
  return { title, text: more > 0 ? `${text}\n// … ${more} more lines` : text };
}
