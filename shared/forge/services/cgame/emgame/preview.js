// preview — the `c-emscripten` preview adapter: send a C game's sources to the
// Hub's build service (serve.py /__native/build, lane wasm-game), and hand back
// a page that plays the result (player.js). Same contract as the xcc adapter
// (../preview.js): { ok, url, revoke, entry, fileList, compile } or
// { ok: false, reason: 'compile-error', compile, fileList }.

import { readCGameProject } from '../client.js';
import { dataFilePaths } from '../compile.js';
import { buildNativeProject, artifactUrl } from '../../nativeLanes/client.js';
import { GAME_LIBS, normalizeBuildOptions } from './options.js';

const PLAYER_URL = new URL('./player.js', import.meta.url).href;
const MAX_DATA_BYTES = 32 * 1024 * 1024;
const SOURCE_RE = /\.(c|h|cc|cpp|cxx|hpp|hh|inl)$/i;

// Inlined rather than blob URLs: a blob URL belongs to the page that made it,
// and the boot check plays the game in an opaque-origin sandbox (its own
// process, so a frozen game cannot freeze the app) that could not fetch one.
function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const escapeHtml = (text) => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** The build a manifest asks for: { graphics, ui } from manifest.build (anything else is the service's to refuse). */
export function emGameBuildSpec(manifest) {
  const build = manifest?.build && typeof manifest.build === 'object' ? manifest.build : {};
  const spec = { graphics: build.graphics || 'gf', ui: build.ui || 'none' };
  if (Array.isArray(build.flags)) spec.flags = build.flags.filter(f => typeof f === 'string');
  return spec;
}

export function librariesLabel(spec) {
  const o = normalizeBuildOptions(spec);
  const names = [...(GAME_LIBS.graphics?.[o.graphics]?.libraries || []), ...(GAME_LIBS.ui?.[o.ui]?.libraries || [])];
  const parts = names.map(name => GAME_LIBS.libraries?.[name]).filter(Boolean)
    .map(lib => (lib.path ? `${lib.label} ${lib.version}` : lib.label));
  return parts.length ? parts.join(' + ') : '<gf.h>';
}

/** Compile through the build service. Resolves to a summary in the shape GamePreview's CompileErrors reads. */
export async function compileEmGame(project, { signal } = {}) {
  const sources = new Map([...project.files].filter(([path]) => SOURCE_RE.test(path)));
  const spec = emGameBuildSpec(project.manifest);
  const started = performance.now();
  const record = await buildNativeProject(sources, { runtime: 'wasm-game', build: spec, signal });
  const command = Array.isArray(record.commands) && record.commands.length ? record.commands[record.commands.length - 1] : null;
  return {
    ok: !!record.ok,
    record,
    spec,
    command,
    sources: record.sources || [],
    log: record.log || record.error || '',
    diagnostics: (record.diagnostics || []).map(d => ({ ...d, path: d.path || null })),
    compileMs: record.compileMs ?? Math.round(performance.now() - started),
    cached: !!record.cached,
    compiler: record.toolchain?.emcc || 'emscripten',
    libraries: record.flags?.libraries || [],
  };
}

export function emPlayerPageHtml({ title, config }) {
  const json = JSON.stringify(config).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title></head>
<body>
<script type="application/json" id="emp-config">${json}</script>
<script type="module">
import { bootEmGamePlayer } from ${JSON.stringify(PLAYER_URL)};
bootEmGamePlayer(JSON.parse(document.getElementById('emp-config').textContent));
</script>
</body></html>`;
}

export async function buildEmGamePreview(projectHandle, options = {}) {
  const project = await readCGameProject(projectHandle, { files: options.files || null });
  const entry = typeof project.manifest?.entry === 'string' ? project.manifest.entry : (project.paths.find(p => /(?:^|\/)main\.c$/.test(p)) || null);
  const compile = await compileEmGame(project, { signal: options.signal });
  const summary = { ...compile, record: undefined };
  if (!compile.ok) return { ok: false, reason: 'compile-error', compile: summary, entry, fileList: project.paths };

  const urls = [];
  const blobUrl = (data, type) => {
    const url = URL.createObjectURL(new Blob([data], { type }));
    urls.push(url);
    return url;
  };
  let total = 0;
  const files = [];
  for (const path of dataFilePaths(project.paths)) {
    if (SOURCE_RE.test(path)) continue;
    const bytes = project.files.get(path);
    total += bytes.length;
    if (total > MAX_DATA_BYTES) break;
    files.push({ path, base64: toBase64(bytes) });
  }
  const title = project.manifest?.title || options.title || 'C game';
  const html = emPlayerPageHtml({
    title,
    config: {
      title,
      moduleUrl: artifactUrl(compile.record, 'program.mjs'),
      files,
      librariesLabel: librariesLabel(compile.spec),
      compile: {
        command: compile.command,
        warnings: compile.diagnostics.filter(d => d.severity === 'warning').slice(0, 20).map(d => `${d.path}:${d.line}: ${d.message}`),
      },
    },
  });
  const url = blobUrl(html, 'text/html');
  return {
    ok: true,
    url,
    entry,
    fileList: project.paths,
    compile: summary,
    revoke: () => { for (const item of urls) URL.revokeObjectURL(item); },
  };
}
