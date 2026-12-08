// Prompt catalogue — the shared format for the hub's LLM-progress briefs
// (docs/agents/llm-progress-tracking.md). DOM-free so it runs in the browser,
// in node tests and next to any batch runner.
//
// A catalogue lives in git at <app>/catalogue/catalogue.json. Each entry is
// one brief VERSION (id + version). Once an entry has `frozenAt` its
// FROZEN_FIELDS never change again; the only way to ask for more is a new
// version or a new id. Nothing is ever removed: entries are archived.
// serve.py (/__catalogue/save) enforces the same rules server-side — keep
// FROZEN_FIELDS and checkCatalogueUpdate() in step with
// _CATALOGUE_FROZEN_FIELDS / _catalogue_check_update() there.

export const CATALOGUE_FORMAT = 'hub-prompt-catalogue/1';
export const TIERS = ['base', 'advanced', 'flagship'];
export const TARGETS = ['standalone', 'studio'];
export const CHECKS = ['probe', 'judge', 'user'];
// `inputs` (optional, app-defined) is whatever a brief sends besides its text —
// e.g. Understory's reference pictures and subject/refinement settings. It is
// part of what the model is given, so it freezes with the brief.
export const FROZEN_FIELDS = ['brief', 'constraints', 'target', 'tier', 'inputs'];

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (v == null ? '' : String(v));

export function slugId(s) {
  return str(s).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
}

export function briefKey(entry) {
  return `${entry.id}@v${entry.version}`;
}

export function parseBriefKey(key) {
  const m = /^(.+)@v(\d+)$/.exec(str(key));
  return m ? { id: m[1], version: Number(m[2]) } : null;
}

export function isFrozen(entry) {
  return !!(entry && entry.frozenAt);
}

export function emptyCatalogue(app) {
  return { format: CATALOGUE_FORMAT, app: str(app), context: [], briefs: [] };
}

function normalizeConstraint(raw, i) {
  const c = isObj(raw) ? raw : { text: str(raw) };
  const out = {
    id: slugId(c.id) || `c${i + 1}`,
    text: str(c.text || c.requirement || c.description).trim(),
    check: CHECKS.includes(c.check) ? c.check : (CHECKS.includes(c.how) ? c.how : 'judge'),
  };
  if (out.check === 'probe' && c.probe) out.probe = str(c.probe).trim();
  return out;
}

/** Normalise one brief entry (from a file, a form or a model reply). */
export function normalizeBrief(raw, { keepMeta = true } = {}) {
  const b = isObj(raw) ? raw : {};
  const warnings = [];
  const id = slugId(b.id || b.title);
  if (!id) warnings.push('missing id');
  const version = Math.max(1, Math.round(Number(b.version) || 1));
  let tier = str(b.tier).toLowerCase();
  if (!TIERS.includes(tier)) { if (tier) warnings.push(`unknown tier "${tier}" → advanced`); tier = 'advanced'; }
  let target = str(b.target).toLowerCase();
  if (!TARGETS.includes(target)) { if (target) warnings.push(`unknown target "${target}" → standalone`); target = 'standalone'; }
  const constraints = (Array.isArray(b.constraints) ? b.constraints : []).map(normalizeConstraint).filter((c) => c.text);
  // keep constraint ids unique
  const seen = new Set();
  constraints.forEach((c, i) => { if (seen.has(c.id)) c.id = `c${i + 1}`; seen.add(c.id); });
  const out = {
    id,
    version,
    title: str(b.title).trim() || id,
    tier,
    target,
    tags: (Array.isArray(b.tags) ? b.tags : str(b.tags).split(',')).map((t) => str(t).trim()).filter(Boolean),
    brief: str(b.brief || b.prompt).replace(/\r\n/g, '\n').trim(),
    constraints,
  };
  if (isObj(b.inputs)) out.inputs = JSON.parse(JSON.stringify(b.inputs));
  if (keepMeta) {
    for (const k of ['frozenAt', 'archivedAt', 'createdAt', 'updatedAt', 'notes']) if (b[k]) out[k] = str(b[k]);
    if (b.archived) out.archived = true;
    if (isObj(b.derivedFrom)) out.derivedFrom = { ...b.derivedFrom };
    if (isObj(b.author)) out.author = { ...b.author };
  }
  return { brief: out, warnings };
}

export function normalizeCatalogue(raw, app = '') {
  const c = isObj(raw) ? raw : {};
  const briefs = (Array.isArray(c.briefs) ? c.briefs : []).map((b) => normalizeBrief(b).brief);
  return {
    format: CATALOGUE_FORMAT,
    app: str(c.app || app),
    context: (Array.isArray(c.context) ? c.context : []).map(str).filter(Boolean),
    briefs,
  };
}

/** Problems that stop a brief from being saved (empty = fine). */
export function validateBrief(entry) {
  const errors = [];
  if (!entry.id) errors.push('Id is required (lowercase letters, digits and dashes).');
  else if (entry.id !== slugId(entry.id)) errors.push('Id may only use lowercase letters, digits and dashes.');
  if (!Number.isInteger(entry.version) || entry.version < 1) errors.push('Version must be a whole number from 1.');
  if (!str(entry.title).trim()) errors.push('Title is required.');
  if (!TIERS.includes(entry.tier)) errors.push(`Tier must be one of ${TIERS.join(', ')}.`);
  if (!TARGETS.includes(entry.target)) errors.push(`Target must be one of ${TARGETS.join(', ')}.`);
  if (!str(entry.brief).trim()) errors.push('The brief text is empty.');
  if (!Array.isArray(entry.constraints) || entry.constraints.length === 0) errors.push('Add at least one constraint.');
  else entry.constraints.forEach((c, i) => {
    if (!str(c.text).trim()) errors.push(`Constraint ${i + 1} has no text.`);
    if (!CHECKS.includes(c.check)) errors.push(`Constraint ${i + 1}: check must be probe, judge or user.`);
  });
  return errors;
}

export function validateCatalogue(cat) {
  const errors = [];
  const keys = new Set();
  for (const b of cat.briefs || []) {
    const k = briefKey(b);
    if (keys.has(k)) errors.push(`Duplicate brief ${k}.`);
    keys.add(k);
    for (const e of validateBrief(b)) errors.push(`${k}: ${e}`);
  }
  return errors;
}

function sameJson(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

/**
 * Rules for replacing `before` with `after` (both normalised catalogues):
 * nothing removed, frozen entries keep their frozen fields and frozenAt.
 * Returns a list of problems (empty = allowed).
 */
export function checkCatalogueUpdate(before, after) {
  const errors = [];
  const next = new Map((after.briefs || []).map((b) => [briefKey(b), b]));
  for (const old of before.briefs || []) {
    const k = briefKey(old);
    const now = next.get(k);
    if (!now) { errors.push(`${k} was removed — archive it instead.`); continue; }
    if (!isFrozen(old)) continue;
    if (now.frozenAt !== old.frozenAt) errors.push(`${k} is frozen (since ${old.frozenAt}); its freeze date can't change.`);
    for (const f of FROZEN_FIELDS) {
      if (!sameJson(old[f], now[f])) errors.push(`${k} is frozen; its ${f} can't change — make a new version.`);
    }
  }
  return errors;
}

export function nextVersion(cat, id) {
  return Math.max(0, ...(cat.briefs || []).filter((b) => b.id === id).map((b) => b.version)) + 1;
}

export function uniqueId(cat, wanted) {
  const base = slugId(wanted) || 'brief';
  const ids = new Set((cat.briefs || []).map((b) => b.id));
  if (!ids.has(base)) return base;
  for (let n = 2; ; n++) if (!ids.has(`${base}-${n}`)) return `${base}-${n}`;
}

const stamp = (now) => (now || new Date()).toISOString();

/** Add a NEW brief (new id). Returns { cat, key }. */
export function addBrief(cat, raw, { now, derivedFrom, author } = {}) {
  const { brief } = normalizeBrief(raw, { keepMeta: false });
  brief.id = uniqueId(cat, brief.id || brief.title);
  brief.version = 1;
  brief.createdAt = brief.updatedAt = stamp(now);
  if (derivedFrom) brief.derivedFrom = derivedFrom;
  if (author) brief.author = author;
  return { cat: { ...cat, briefs: [...cat.briefs, brief] }, key: briefKey(brief) };
}

/** Add a new VERSION of an existing id (copying `fromKey`, then applying `patch`). */
export function addVersion(cat, fromKey, patch = {}, { now, how = 'new-version', author } = {}) {
  const src = cat.briefs.find((b) => briefKey(b) === fromKey);
  if (!src) throw new Error(`No brief ${fromKey}`);
  const { brief } = normalizeBrief({ ...src, ...patch, id: src.id }, { keepMeta: false });
  brief.version = nextVersion(cat, src.id);
  brief.createdAt = brief.updatedAt = stamp(now);
  brief.derivedFrom = { brief: fromKey, how };
  if (author) brief.author = author;
  return { cat: { ...cat, briefs: [...cat.briefs, brief] }, key: briefKey(brief) };
}

/** Edit a brief in place. Frozen briefs only accept title, tags and notes. */
export function updateBrief(cat, key, patch, { now } = {}) {
  return {
    ...cat,
    briefs: cat.briefs.map((b) => {
      if (briefKey(b) !== key) return b;
      const allowed = isFrozen(b)
        ? Object.fromEntries(Object.entries(patch).filter(([k]) => ['title', 'tags', 'notes'].includes(k)))
        : Object.fromEntries(Object.entries(patch).filter(([k]) => !['id', 'version', 'frozenAt', 'createdAt'].includes(k)));
      return { ...b, ...allowed, updatedAt: stamp(now) };
    }),
  };
}

/** Rename a draft's id (only while it has a single, unfrozen version). */
export function renameDraft(cat, key, newId) {
  const src = cat.briefs.find((b) => briefKey(b) === key);
  if (!src || isFrozen(src)) return { cat, key };
  if (cat.briefs.filter((b) => b.id === src.id).length > 1) return { cat, key };
  const id = slugId(newId);
  if (!id || id === src.id || cat.briefs.some((b) => b.id === id)) return { cat, key };
  const renamed = { ...src, id };
  return { cat: { ...cat, briefs: cat.briefs.map((b) => (b === src ? renamed : b)) }, key: briefKey(renamed) };
}

export function freezeBrief(cat, key, { now } = {}) {
  const day = stamp(now).slice(0, 10);
  return { ...cat, briefs: cat.briefs.map((b) => (briefKey(b) === key && !b.frozenAt ? { ...b, frozenAt: day } : b)) };
}

export function setArchived(cat, key, archived, { now } = {}) {
  return {
    ...cat,
    briefs: cat.briefs.map((b) => {
      if (briefKey(b) !== key) return b;
      const { archived: _a, archivedAt: _t, ...rest } = b;
      return archived ? { ...rest, archived: true, archivedAt: stamp(now) } : rest;
    }),
  };
}

/** Briefs grouped by id (versions ascending), for lists. */
export function groupBriefs(cat, { includeArchived = false } = {}) {
  const groups = new Map();
  for (const b of cat.briefs || []) {
    if (b.archived && !includeArchived) continue;
    if (!groups.has(b.id)) groups.set(b.id, []);
    groups.get(b.id).push(b);
  }
  return [...groups.entries()].map(([id, versions]) => ({ id, versions: versions.sort((a, b) => a.version - b.version) }));
}

export function catalogueStats(cat) {
  const b = cat.briefs || [];
  return {
    briefs: b.length,
    frozen: b.filter(isFrozen).length,
    drafts: b.filter((x) => !isFrozen(x) && !x.archived).length,
    archived: b.filter((x) => x.archived).length,
  };
}

/** sha256 of the exact prompt text (what a run records). */
export async function promptSha256(text) {
  const data = new TextEncoder().encode(str(text));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Pull the first JSON value out of a model reply (think tags, fences, prose). */
export function extractJsonValue(raw) {
  let s = str(raw).replace(/<think\b[^>]*>[\s\S]*?(<\/think>|$)/gi, '');
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  if (fence) s = fence[1];
  const starts = [s.indexOf('['), s.indexOf('{')].filter((i) => i >= 0);
  if (!starts.length) throw new Error('The reply has no JSON in it.');
  const start = Math.min(...starts);
  const open = s[start], close = open === '[' ? ']' : '}';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === open) depth++;
    else if (ch === close && --depth === 0) return JSON.parse(s.slice(start, i + 1));
  }
  throw new Error('The JSON in the reply is incomplete.');
}

/** A model reply → normalised draft briefs (array, {briefs:[…]} or one object). */
export function parseBriefsReply(raw) {
  const v = extractJsonValue(raw);
  const list = Array.isArray(v) ? v : Array.isArray(v?.briefs) ? v.briefs : [v];
  const briefs = [], warnings = [];
  list.forEach((item, i) => {
    const { brief, warnings: w } = normalizeBrief(item, { keepMeta: false });
    if (!brief.brief && !brief.constraints.length) { warnings.push(`item ${i + 1} is not a brief — skipped`); return; }
    briefs.push(brief);
    for (const x of w) warnings.push(`${brief.id || `item ${i + 1}`}: ${x}`);
  });
  if (!briefs.length) throw new Error('No briefs found in the reply.');
  return { briefs, warnings };
}
