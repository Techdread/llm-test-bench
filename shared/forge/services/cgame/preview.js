// preview — the `c-wasm` preview adapter: compile a C project in the browser
// and hand back a page that plays it.
//
// The page is a blob URL like every other Forge preview, so it drops into the
// same sandboxed iframe and "Open in new tab" works. It loads the player module
// from the Hub (this is a live preview, not an export) and the compiled game
// and data files from blob URLs that `revoke()` releases.

import { compileCGame, readCGameProject } from './client.js';
import { dataFilePaths } from './compile.js';

const PLAYER_URL = new URL('./player.js', import.meta.url).href;
const MAX_DATA_BYTES = 32 * 1024 * 1024;

const escapeHtml = (text) => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function playerPageHtml({ title, config }) {
  // `</` inside a JSON script would end the element early.
  const json = JSON.stringify(config).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title></head>
<body>
<script type="application/json" id="gf-config">${json}</script>
<script type="module">
import { bootCGamePlayer } from ${JSON.stringify(PLAYER_URL)};
bootCGamePlayer(JSON.parse(document.getElementById('gf-config').textContent));
</script>
</body></html>`;
}

/**
 * @returns {Promise<object>} the preview contract: `{ ok: true, url, revoke, entry, fileList, compile }`,
 *   or `{ ok: false, reason: 'compile-error', compile, fileList }`.
 */
export async function buildCGamePreview(projectHandle, options = {}) {
  const project = await readCGameProject(projectHandle, { files: options.files || null });
  const build = project.manifest?.build && typeof project.manifest.build === 'object' ? project.manifest.build : null;
  const entry = typeof project.manifest?.entry === 'string' ? project.manifest.entry : (project.paths.find(p => /(?:^|\/)main\.c$/.test(p)) || null);
  const compile = await compileCGame(project.files, { build });
  const summary = {
    ok: compile.ok,
    command: compile.command,
    sources: compile.sources,
    log: compile.log,
    diagnostics: compile.diagnostics,
    compileMs: compile.compileMs,
    compiler: compile.compiler,
  };
  if (!compile.ok) {
    return { ok: false, reason: 'compile-error', compile: summary, entry, fileList: project.paths };
  }

  const urls = [];
  const blobUrl = (data, type) => {
    const url = URL.createObjectURL(new Blob([data], { type }));
    urls.push(url);
    return url;
  };
  let total = 0;
  const files = [];
  for (const path of dataFilePaths(project.paths)) {
    const bytes = project.files.get(path);
    total += bytes.length;
    if (total > MAX_DATA_BYTES) break;
    files.push({ path, url: blobUrl(bytes, 'application/octet-stream') });
  }
  const title = project.manifest?.title || options.title || 'C game';
  const html = playerPageHtml({
    title,
    config: {
      title,
      wasmUrl: blobUrl(compile.wasm, 'application/wasm'),
      files,
      compile: {
        command: compile.command,
        warnings: (compile.diagnostics || []).filter(d => d.severity === 'warning').slice(0, 20)
          .map(d => `${d.path}:${d.line}: ${d.message}`),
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
