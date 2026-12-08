// One run as one HTML file you can name, keep, and collect in a folder — and
// many runs as a ZIP of those files.
//
// Shared by Game Forge V2 (runs and batches) and Prompt Gallery (generations
// and batch runs). Pure functions over a project's files as
// `{ path: Uint8Array }` (the shape projectZipEntries() returns), so the node
// tests drive them directly. Nothing here touches the DOM; saving lives in
// shared/services/save-file.js.
//
// A single-file game is its index.html, as is. A multi-file game is made
// standalone by putting its local scripts and stylesheets inside the page, and
// small media files (images, sounds, fonts) referenced from HTML or CSS in as
// data URIs. ES modules are packed too: every module the page reaches through
// static or literal dynamic imports goes into one import map as a data: URL,
// under a key like "@pack/js/engine.js", and each relative import is rewritten
// to that key. One data URL per file means one module instance per file, the
// way the browser loaded them before, and import cycles still work.
// Whatever the page still loads from another file — a fetch()ed level, a
// model, a worker — is reported in `missing`, never hidden: that page won't
// work on its own, and the ZIP keeps such runs as folders.

const decoder = new TextDecoder();
const encoder = new TextEncoder();

// Not part of the game: build tooling, the forge's own records, test scaffolds.
const TOOLING_DIRS = new Set(['tools', 'tests', 'test', 'node_modules', '.git']);
const TOOLING_FILES = new Set(['forge-project.json', 'forge.json']);

const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  svg: 'image/svg+xml', ico: 'image/x-icon', bmp: 'image/bmp',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
};
// Larger media stay out: a 20 MB data URI makes a page nobody wants to open.
export const MAX_INLINE_MEDIA_BYTES = 2 * 1024 * 1024;

const ext = path => (String(path).split('.').pop() || '').toLowerCase();
const text = bytes => (typeof bytes === 'string' ? bytes : decoder.decode(bytes));

// Hidden paths too: agents leave browser profiles (.browser-profile/…) behind.
function isTooling(path) {
  const parts = String(path).split('/');
  return TOOLING_FILES.has(path)
    || (parts.length > 1 && TOOLING_DIRS.has(parts[0]))
    || parts.some(part => part.startsWith('.'));
}

/** The game's own files: the project minus forge records and tooling. */
export function gameFiles(entries = {}) {
  return Object.keys(entries).filter(path => !isTooling(path)).sort();
}

function dirOf(path) {
  const i = String(path).lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i);
}

/**
 * A reference inside the project, as a project path — or null for anything
 * that is not a local file (http:, //cdn, data:, #anchor, javascript:).
 */
export function resolveRef(fromDir, ref) {
  let value = String(ref || '').trim();
  if (!value || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value)) return null;
  value = value.split('#')[0].split('?')[0];
  if (!value) return null;
  try { value = decodeURI(value); } catch { /* keep as written */ }
  const parts = value.startsWith('/') ? [] : (fromDir ? fromDir.split('/') : []);
  for (const part of value.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') { if (!parts.length) return null; parts.pop(); } else parts.push(part);
  }
  return parts.join('/') || null;
}

/** The page a run opens: forge-project.json's entrypoint, index.html, or the shallowest .html. */
export function entryOf(entries = {}) {
  try {
    const declared = JSON.parse(text(entries['forge-project.json'] || '{}')).entrypoint;
    if (declared && entries[declared]) return declared;
  } catch { /* no usable manifest */ }
  if (entries['index.html']) return 'index.html';
  return gameFiles(entries)
    .filter(path => /\.html?$/i.test(path))
    .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))[0] || null;
}

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

// Import specifiers in module code: `… from "x"`, bare `import "x"`, and
// `import("x")` with a literal. Only ones that resolve to a project file are
// rewritten, so a stray "from './x'" in a string elsewhere is left alone.
const SPECIFIER_PATTERNS = [
  /(\bfrom\s*)(["'])([^"'\n]+)\2/g,
  /(\bimport\s*)(["'])([^"'\n]+)\2/g,
  /(\bimport\s*\(\s*)(["'])([^"'\n]+)\2(?=\s*[,)])/g,
];
export const MODULE_KEY_PREFIX = '@pack/';
const MODULE_FILE = /\.(?:m?js|json)$/i;

function rewriteSpecifiers(code, fromDir, keyFor) {
  let out = code;
  for (const pattern of SPECIFIER_PATTERNS) {
    out = out.replace(pattern, (whole, lead, quote, spec) => {
      if (!/^\.{0,2}\//.test(spec)) return whole;  // bare and URL specifiers are the import map's business
      const key = keyFor(resolveRef(fromDir, spec));
      return key ? `${lead}${quote}${key}${quote}` : whole;
    });
  }
  return out;
}

function attr(attrs, name) {
  const match = String(attrs).match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i'));
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : null;
}
function hasFlag(attrs, name) {
  return new RegExp(`(?:^|\\s)${name}(?:\\s|=|$)`, 'i').test(String(attrs));
}
function dropAttrs(attrs, names) {
  let out = String(attrs);
  for (const name of names) {
    out = out.replace(new RegExp(`\\s${name}(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'>]+))?`, 'gi'), '');
  }
  return out;
}

/**
 * Make one self-contained HTML document from a project.
 * @param {Record<string, Uint8Array|string>} entries  the project's files
 * @param {object} [options]  all off by default, so existing downloads are unchanged
 * @param {boolean} [options.packAssets]  files the code loads by URL — fetch(),
 *   XMLHttpRequest, `img.src = …`, `new Audio(…)`, three.js loaders, and
 *   `new URL('x', import.meta.url)` in project modules — go into an asset table
 *   inside the page, answered by a small hook script that runs first.
 * @param {boolean} [options.packWorkers]  `new Worker('x.js')` and
 *   `new Worker(new URL('./x.js', import.meta.url))` start from code inside the
 *   page. A worker's relative imports are packed into it; a worker that imports
 *   a bare name (`three`) is reported, because workers do not see import maps.
 * @param {boolean} [options.includeLargeMedia]  lift the per-file
 *   MAX_INLINE_MEDIA_BYTES cap.
 * @param {Record<string, Uint8Array|string>} [options.substitutions]  bytes to
 *   use instead of a file's own (e.g. three.js's .min build for the full one).
 * @returns {{ ok, entry, html, singleFile, inlined: string[], missing: string[], reason?,
 *   assets: string[], workers: string[], largeSkipped: {path, bytes}[], notes: string[] }}
 *   singleFile   — the project already was one page; `html` is it, byte for byte.
 *   inlined      — project files now inside the page.
 *   missing      — game files the page still refers to but could not take in.
 *   assets       — files packed into the asset table (packAssets).
 *   workers      — worker entry files packed (packWorkers).
 *   largeSkipped — files left out only because of the size cap.
 *   notes        — why a worker or asset could not be packed.
 */
export function buildStandaloneHtml(entries = {}, options = {}) {
  const { packAssets = false, packWorkers = false, includeLargeMedia = false, substitutions = null } = options;
  if (substitutions && typeof substitutions === 'object') {
    entries = { ...entries };
    for (const [path, bytes] of Object.entries(substitutions)) {
      if (Object.prototype.hasOwnProperty.call(entries, path)) entries[path] = typeof bytes === 'string' ? encoder.encode(bytes) : bytes;
    }
  }
  const entry = entryOf(entries);
  const empty = { assets: [], workers: [], largeSkipped: [], notes: [] };
  if (!entry) return { ok: false, entry: null, html: '', singleFile: false, inlined: [], missing: [], reason: 'This run has no HTML page.', ...empty };
  const files = gameFiles(entries);
  const page = text(entries[entry]);
  if (files.length === 1) return { ok: true, entry, html: page, singleFile: true, inlined: [], missing: [], ...empty };

  const inlined = new Set();
  const baseDir = dirOf(entry);
  const has = path => path && Object.prototype.hasOwnProperty.call(entries, path);
  const largeSkipped = new Map();
  const notes = [];
  const tooLarge = path => {
    if (includeLargeMedia || entries[path].length <= MAX_INLINE_MEDIA_BYTES) return false;
    largeSkipped.set(path, entries[path].length);
    return true;
  };

  const dataUri = path => {
    const mime = MIME[ext(path)];
    if (!mime || !has(path) || tooLarge(path)) return null;
    inlined.add(path);
    return `data:${mime};base64,${toBase64(entries[path])}`;
  };

  // Workers (packWorkers): entry path → packed code. A worker's own relative
  // imports become data: URLs inside it; it cannot use the page's import map.
  const workerCode = new Map();
  const workerTexts = [];
  const packWorkerModule = (path, chain) => {
    if (chain.includes(path)) { notes.push(`${chain[0]}: import cycle through ${path}; workers are packed without cycles.`); return null; }
    const code = text(entries[path]);
    let failed = false;
    let out = code;
    for (const pattern of SPECIFIER_PATTERNS) {
      out = out.replace(pattern, (whole, lead, quote, spec) => {
        if (!/^\.{0,2}\//.test(spec)) {
          if (!/^[a-z][a-z0-9+.-]*:/i.test(spec)) { failed = true; notes.push(`${chain[0] || path}: a worker cannot import "${spec}" (workers do not see the page's import map).`); }
          return whole;
        }
        const dep = resolveRef(dirOf(path), spec);
        if (!has(dep)) return whole;
        const packed = packWorkerModule(dep, [...chain, path]);
        if (packed == null) { failed = true; return whole; }
        inlined.add(dep);
        return `${lead}${quote}data:text/javascript;base64,${toBase64(encoder.encode(packed))}${quote}`;
      });
    }
    // Classic workers: importScripts('x.js') takes a data: URL too.
    out = out.replace(/\bimportScripts\s*\(\s*(["'])([^"'\n]+)\1/g, (whole, quote, spec) => {
      const dep = resolveRef(dirOf(path), spec);
      if (!has(dep)) return whole;
      inlined.add(dep);
      return `importScripts(${quote}data:text/javascript;base64,${toBase64(entries[dep])}${quote}`;
    });
    workerTexts.push(out);
    return failed ? null : out;
  };
  const rewriteWorkers = (code, moduleDir, documentDir) => {
    if (!packWorkers) return code;
    const swap = (whole, kind, path) => {
      if (!has(path) || !/\.m?js$/i.test(path)) return whole;
      if (!workerCode.has(path)) {
        const packed = packWorkerModule(path, []);
        if (packed == null) return whole;
        workerCode.set(path, packed);
        inlined.add(path);
      }
      return `new ${kind || ''}Worker(globalThis.__forgeWorker(${JSON.stringify(path)})`;
    };
    let out = code;
    if (moduleDir != null) {
      out = out.replace(/new\s+(Shared)?Worker\s*\(\s*new\s+URL\s*\(\s*(["'])([^"'\n]+)\2\s*,\s*import\.meta\.url\s*\)/g,
        (whole, kind, quote, spec) => swap(whole, kind, resolveRef(moduleDir, spec)));
    }
    return out.replace(/new\s+(Shared)?Worker\s*\(\s*(["'])([^"'\n]+)\2/g,
      (whole, kind, quote, spec) => swap(whole, kind, resolveRef(documentDir, spec)));
  };
  // packAssets: `new URL('x', import.meta.url)` inside a data: module cannot
  // resolve (data: URLs have no folders), so project modules get a stand-in
  // base the asset hooks understand. Library files under lib/ are left as they are.
  const rebaseImportMeta = (code, path) => (packAssets && !path.startsWith('lib/')
    ? code.replace(/\bimport\.meta\.url\b/g, JSON.stringify(`forge-pack:/${path}`))
    : code);

  const inlineCssUrls = (css, cssDir) => css.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (whole, quote, ref) => {
    const uri = dataUri(resolveRef(cssDir, ref));
    return uri ? `url("${uri}")` : whole;
  });

  // ES modules: path → key, packed after the page has been walked.
  const modules = new Map();
  const moduleQueue = [];
  const moduleKey = path => {
    if (!has(path) || !MODULE_FILE.test(path)) return null;
    if (!modules.has(path)) { modules.set(path, MODULE_KEY_PREFIX + path); moduleQueue.push(path); }
    return modules.get(path);
  };

  // The page's own import map, if it has one: entries pointing at project
  // files (an exact module, or a folder prefix like "three/addons/") are
  // re-pointed at the packed modules; the rest (CDN URLs) stay as written.
  const pageImports = {};
  const remapped = {};               // specifier → project path
  let pageMapSeen = false;
  let html = page.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (whole, attrs, body) => {
    if ((attr(attrs, 'type') || '').toLowerCase() !== 'importmap' || pageMapSeen) return whole;
    let map;
    try { map = JSON.parse(body); } catch { return whole; }
    pageMapSeen = true;
    for (const [specifier, target] of Object.entries(map.imports || {})) {
      const path = resolveRef(baseDir, target);
      if (specifier.endsWith('/') && path != null) {
        const prefix = `${path}/`;
        const under = files.filter(file => file.startsWith(prefix) && MODULE_FILE.test(file));
        if (under.length) {
          for (const file of under) { remapped[specifier + file.slice(prefix.length)] = file; moduleKey(file); }
          continue;
        }
      }
      if (moduleKey(path)) { remapped[specifier] = path; continue; }
      pageImports[specifier] = target;
    }
    return '<!--gf-importmap-->';
  });

  // Deferred and async scripts ran after parsing; inline ones would run where
  // they stand, before the elements they look for exist. They go to the end of
  // the body, in order, which keeps "after the document is parsed".
  const deferred = [];
  html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (whole, attrs, body) => {
    const isModule = (attr(attrs, 'type') || '').toLowerCase() === 'module';
    const src = attr(attrs, 'src');
    const path = src != null ? resolveRef(baseDir, src) : null;
    if (isModule && src == null) {
      // An inline module: its relative imports are rewritten like any module's.
      const code = rewriteWorkers(rewriteSpecifiers(body, baseDir, moduleKey), baseDir, baseDir);
      return code === body ? whole : `<script${attrs}>${code}</script>`;
    }
    if (src == null && body.trim() && ['', 'text/javascript', 'application/javascript'].includes((attr(attrs, 'type') || '').toLowerCase())) {
      const code = rewriteWorkers(body, null, baseDir);
      return code === body ? whole : `<script${attrs}>${code}</script>`;
    }
    if (!has(path) || body.trim()) return whole;
    if (isModule) {
      const key = moduleKey(path);
      if (!key) return whole;
      return `<script${dropAttrs(attrs, ['src', 'defer', 'async', 'integrity', 'crossorigin'])}>import ${JSON.stringify(key)};</script>`;
    }
    inlined.add(path);
    const code = rewriteWorkers(text(entries[path]), null, baseDir).replace(/<\/script/gi, '<\\/script');
    const late = hasFlag(attrs, 'defer') || hasFlag(attrs, 'async');
    const tag = `<script${dropAttrs(attrs, ['src', 'defer', 'async', 'integrity', 'crossorigin'])}>\n${code}\n</script>`;
    if (late) { deferred.push(tag); return ''; }
    return tag;
  });

  // Pack every module reached, following imports as they are found.
  const moduleUrls = new Map();
  const moduleTexts = [];
  while (moduleQueue.length) {
    const path = moduleQueue.shift();
    inlined.add(path);
    if (/\.json$/i.test(path)) {
      moduleUrls.set(path, `data:application/json;base64,${toBase64(entries[path])}`);
      continue;
    }
    const code = rebaseImportMeta(rewriteWorkers(rewriteSpecifiers(text(entries[path]), dirOf(path), moduleKey), dirOf(path), baseDir), path);
    moduleTexts.push(code);
    moduleUrls.set(path, `data:text/javascript;base64,${toBase64(encoder.encode(code))}`);
  }
  if (modules.size || pageMapSeen) {
    const imports = { ...pageImports };
    for (const [specifier, path] of Object.entries(remapped)) imports[specifier] = moduleUrls.get(path);
    for (const [path, key] of modules) imports[key] = moduleUrls.get(path);
    // An import map must come before the first module script; the page's own
    // place for it is kept, otherwise it opens the <head>.
    const tag = `<script type="importmap">\n${JSON.stringify({ imports }, null, 1)}\n</script>`;
    if (html.includes('<!--gf-importmap-->')) html = html.replace('<!--gf-importmap-->', () => tag);
    else if (/<head\b[^>]*>/i.test(html)) html = html.replace(/<head\b[^>]*>/i, open => `${open}\n${tag}`);
    else if (/<script\b/i.test(html)) html = html.replace(/<script\b/i, open => `${tag}\n${open}`);
    else html = `${tag}\n${html}`;
  }

  html = html.replace(/<link\b([^>]*)>/gi, (whole, attrs) => {
    const rel = (attr(attrs, 'rel') || '').toLowerCase().split(/\s+/);
    const path = resolveRef(baseDir, attr(attrs, 'href'));
    if (!has(path)) return whole;
    if (rel.includes('stylesheet')) {
      inlined.add(path);
      const css = inlineCssUrls(text(entries[path]), dirOf(path)).replace(/<\/style/gi, '<\\/style');
      const media = attr(attrs, 'media');
      return `<style${media ? ` media="${media}"` : ''}>\n${css}\n</style>`;
    }
    if (rel.includes('icon') || rel.includes('apple-touch-icon')) {
      const uri = dataUri(path);
      return uri ? whole.replace(/(\shref\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s"'>]+)/i, (m, lead) => `${lead}"${uri}"`) : whole;
    }
    return whole;
  });

  // <style> blocks already in the page, and inline style="…" url()s.
  html = html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gi, (whole, open, css, close) => open + inlineCssUrls(css, baseDir) + close);
  // Media referenced by src= / poster= on any element (img, audio, source, video, input).
  html = html.replace(/(\s(?:src|poster)\s*=\s*)(["'])([^"']*)\2/gi, (whole, lead, quote, ref) => {
    const uri = dataUri(resolveRef(baseDir, ref));
    return uri ? `${lead}${quote}${uri}${quote}` : whole;
  });

  if (deferred.length) {
    const block = deferred.join('\n');
    html = /<\/body\s*>/i.test(html) ? html.replace(/<\/body\s*>(?![\s\S]*<\/body)/i, m => `${block}\n${m}`) : `${html}\n${block}`;
  }

  // What the page still points at: any other game file whose name appears in
  // the finished document. A plain name match over-reports a little (a file
  // named in a comment) and that is the safe direction for a warning.
  // Module code is base64 inside the page, so it is searched as text too.
  const haystack = [html, ...moduleTexts, ...workerTexts].join('\n');
  // A bare name that matches a file already inside the page (js/audio.js
  // packed, an unused root audio.js left over) only counts when the leftover's
  // own path is written somewhere.
  const stillNeeded = () => {
    const packedNames = new Set([...inlined].map(path => path.split('/').pop()));
    return files.filter(path => {
      if (path === entry || inlined.has(path) || !mentions(haystack, path)) return false;
      if (!packedNames.has(path.split('/').pop())) return true;
      return path.includes('/') && haystack.includes(path);
    });
  };

  // packAssets: whatever is still referenced goes into the asset table.
  const assets = {};
  if (packAssets) {
    for (const path of stillNeeded()) {
      if (tooLarge(path)) continue;
      assets[path] = `data:${MIME[ext(path)] || ASSET_MIME[ext(path)] || 'application/octet-stream'};base64,${toBase64(entries[path])}`;
      inlined.add(path);
    }
  }
  const missing = stillNeeded();

  if (Object.keys(assets).length || workerCode.size) {
    // Classic script, first thing in the page: it must run before any module.
    const hooks = `<script>\n${assetHookScript({ assets, workers: workerCode, entryDir: baseDir })}\n</script>`;
    if (/<head\b[^>]*>/i.test(html)) html = html.replace(/<head\b[^>]*>/i, open => `${open}\n${hooks}`);
    else html = `${hooks}\n${html}`;
  }
  return {
    ok: true, entry, html, singleFile: false, inlined: [...inlined].sort(), missing,
    assets: Object.keys(assets).sort(),
    workers: [...workerCode.keys()].sort(),
    largeSkipped: [...largeSkipped].filter(([path]) => missing.includes(path)).map(([path, bytes]) => ({ path, bytes })),
    notes,
  };
}

// Content types for asset-table files the media table does not cover.
const ASSET_MIME = {
  json: 'application/json', txt: 'text/plain', csv: 'text/csv', xml: 'application/xml', svg: 'image/svg+xml',
  glb: 'model/gltf-binary', gltf: 'model/gltf+json', bin: 'application/octet-stream', wasm: 'application/wasm',
  js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', html: 'text/html', md: 'text/markdown',
  hdr: 'image/vnd.radiance', ktx2: 'image/ktx2', obj: 'text/plain', mtl: 'text/plain', vox: 'application/octet-stream',
  frag: 'text/plain', vert: 'text/plain', glsl: 'text/plain', wgsl: 'text/plain', mid: 'audio/midi', flac: 'audio/flac',
};

/**
 * The script that answers a packed page's own URL loads. Project paths are
 * resolved the way the browser would have: against the page (fetch, XHR,
 * element src, new Audio) or against a module's stand-in base
 * `forge-pack:/<path>` (new URL(x, import.meta.url)). A miss falls through to
 * the real call, so nothing that worked before is changed.
 */
export function assetHookScript({ assets = {}, workers = new Map(), entryDir = '' } = {}) {
  const workerTable = Object.fromEntries([...workers].map(([path, code]) => [path, toBase64(encoder.encode(code))]));
  return `(() => {
  const A = ${JSON.stringify(assets)};
  const W = ${JSON.stringify(workerTable)};
  const DIR = ${JSON.stringify(entryDir ? `${entryDir}/` : '')};
  const own = (t, k) => Object.prototype.hasOwnProperty.call(t, k);
  // A blob: or data: page has no folders, so relative paths are resolved here
  // rather than by new URL(…, document.baseURI), which throws for them.
  const pageDir = (() => { try { return new URL('.', document.baseURI).href; } catch { return null; } })();
  const clean = p => {
    const out = [];
    for (const part of p.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') { if (!out.length) return null; out.pop(); } else out.push(part);
    }
    return out.join('/');
  };
  function pathOf(input) {
    let s = input instanceof URL ? input.href : (input && typeof input === 'object' && 'url' in input ? input.url : String(input));
    if (/^[a-z][a-z0-9+.-]*:/i.test(s)) {
      if (s.startsWith('forge-pack:')) s = s.slice(11).replace(/^\\/+/, '');
      else if (pageDir && s.startsWith(pageDir)) s = DIR + s.slice(pageDir.length);
      else return null;
    } else if (s.startsWith('//')) return null;
    else if (s.startsWith('/')) s = s.slice(1);
    else s = DIR + s;
    s = s.split(/[?#]/)[0];
    try { s = decodeURIComponent(s); } catch {}
    return clean(s);
  }
  const urlFor = input => { const p = pathOf(input); return p != null && own(A, p) ? A[p] : null; };
  globalThis.__forgeAssetURL = urlFor;
  const realFetch = globalThis.fetch && globalThis.fetch.bind(globalThis);
  if (realFetch) globalThis.fetch = (input, init) => { const hit = urlFor(input); return realFetch(hit || input, init); };
  // three.js loaders (FileLoader, so GLTFLoader too) build new Request(url) first,
  // which cannot parse a relative path on a blob: or file-less page.
  const RealRequest = globalThis.Request;
  if (RealRequest) {
    const Request = function Request(input, init) { const hit = typeof input === 'string' || input instanceof URL ? urlFor(input) : null; return new RealRequest(hit || input, init); };
    Request.prototype = RealRequest.prototype;
    globalThis.Request = Request;
  }
  const realOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) { return realOpen.call(this, method, urlFor(url) || url, ...rest); };
  for (const C of [HTMLImageElement, HTMLMediaElement, HTMLSourceElement]) {
    const d = Object.getOwnPropertyDescriptor(C.prototype, 'src');
    if (d && d.set) Object.defineProperty(C.prototype, 'src', { ...d, set(v) { d.set.call(this, urlFor(v) || v); } });
  }
  const realSetAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    if (String(name).toLowerCase() === 'src' && (this instanceof HTMLImageElement || this instanceof HTMLMediaElement || this instanceof HTMLSourceElement)) value = urlFor(value) || value;
    return realSetAttribute.call(this, name, value);
  };
  const RealAudio = globalThis.Audio;
  if (RealAudio) {
    globalThis.Audio = function Audio(src) { return src === undefined ? new RealAudio() : new RealAudio(urlFor(src) || src); };
    globalThis.Audio.prototype = RealAudio.prototype;
  }
  const blobs = {};
  globalThis.__forgeWorker = path => {
    if (!own(W, path)) return path;
    if (!blobs[path]) {
      const bytes = Uint8Array.from(atob(W[path]), c => c.charCodeAt(0));
      blobs[path] = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
    }
    return blobs[path];
  };
})();`;
}

function mentions(haystack, path) {
  const name = path.split('/').pop();
  if (!name) return false;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Za-z0-9_-])${escaped}($|[^A-Za-z0-9_-])`).test(haystack);
}

// ── Names ──

/** A name a person typed, made safe to save: no path parts or reserved characters, ends in .html. */
export function normalizeHtmlName(name, fallback = 'game.html') {
  let value = String(name ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s-]+/, '');
  if (!value) value = fallback;
  if (!/\.html?$/i.test(value)) value = `${value.replace(/\.+$/, '')}.html`;
  if (value.length > 160) value = `${value.slice(0, 155).replace(/[\s.-]+$/, '')}.html`;
  return value;
}

export function slugPart(value, max = 48) {
  return String(value ?? '').toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
}

/** `YYYY-MM-DD` in local time, '' for no date. */
export function localDay(ms) {
  const d = new Date(ms);
  if (!ms || Number.isNaN(d.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * The name offered for a run: game, model, day — `xevious_claude-opus-5-5_2026-11-13.html`.
 * Distinct per model and day, so files collected in one folder sort by game.
 */
export function suggestHtmlName({ title, gameSlug, label, startedAt } = {}) {
  const parts = [slugPart(title) || slugPart(gameSlug) || 'game'];
  const model = slugPart(String(label || '').replace(/\s·\s/g, ' '));
  if (model) parts.push(model);
  const day = localDay(startedAt);
  if (day) parts.push(day);
  return `${parts.join('_')}.html`;
}

/** `name` unless taken; then `name-2.html`, `name-3.html`, … (case-insensitive, like most file systems). */
export function uniqueName(name, used) {
  const stem = name.replace(/\.html?$/i, '');
  const suffix = name.slice(stem.length) || '.html';
  let candidate = name;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${stem}-${n}${suffix}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

// ── ZIP ──

/**
 * The files of a ZIP holding many runs.
 * @param {Array<{ name, entries, gameSlug?, runId?, title?, label?, extra?, exportOptions? }>} runs
 *   `exportOptions` are passed to buildStandaloneHtml for that run (the Three.js
 *   Forges pack assets and workers and swap in minified three.js).
 *   `extra` is copied into that run's manifest row (Prompt Gallery adds the
 *   generation id and prompt).
 *   Each standalone run becomes `<name>.html`. A run whose page still needs
 *   other files becomes a `<name>/` folder of its whole game, so it keeps
 *   working — nothing in the ZIP is a page that silently breaks.
 * @returns {{ files: Record<string, Uint8Array>, report: object[] }}
 */
export function buildHtmlZip(runs = [], { now = new Date().toISOString(), source = null, app = 'game-forge-v2' } = {}) {
  const files = {};
  const used = new Set(['manifest.json']);
  const report = [];
  for (const run of runs) {
    const name = normalizeHtmlName(run.name);
    const result = buildStandaloneHtml(run.entries || {}, run.exportOptions || {});
    const row = Object.fromEntries(Object.entries({
      gameSlug: run.gameSlug, runId: run.runId, title: run.title, model: run.label,
    }).filter(([, value]) => value != null && value !== ''));
    Object.assign(row, run.extra || {});
    if (!result.ok) {
      report.push({ ...row, file: null, kind: 'skipped', reason: result.reason });
      continue;
    }
    if (!result.missing.length) {
      const file = uniqueName(name, used);
      files[file] = encoder.encode(result.html);
      report.push({ ...row, file, kind: result.singleFile ? 'single-file' : 'inlined', inlined: result.inlined });
      continue;
    }
    const folder = uniqueName(name.replace(/\.html?$/i, ''), used);
    for (const path of gameFiles(run.entries)) files[`${folder}/${path}`] = run.entries[path];
    report.push({ ...row, file: `${folder}/${result.entry}`, kind: 'folder', needs: result.missing });
  }
  files['manifest.json'] = encoder.encode(JSON.stringify({
    app, kind: 'html-collection', createdAt: now, source, runs: report,
  }, null, 2));
  return { files, report };
}
