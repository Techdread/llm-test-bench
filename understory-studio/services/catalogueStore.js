// Catalogue run folders on disk (shared byte for byte by v1 and v2):
//   <root>/<appId>/catalogue-runs/<id>@v<n>/<runId>/
//     started.json  prompt.json  run.json  review-<time>.json …
// Files are only ever added; writing a name that exists is refused. The
// catalogue itself lives in git (<app>/catalogue/catalogue.json) and the
// reference pictures it names are fetched from the hub, repo-relative.

import { ensureAppNamespace } from '../../shared/services/data-root-manager.js';
import { normalizeCatalogue, promptSha256 } from '../../shared/services/prompt-catalogue.js';
import { RUNS_DIR } from './catalogueRuns.js';

export async function loadCatalogue(appId, fetchImpl = globalThis.fetch) {
  const response = await fetchImpl(new URL('../catalogue/catalogue.json', import.meta.url), { cache: 'no-store' });
  if (!response.ok) throw new Error(`No catalogue (${response.status})`);
  return normalizeCatalogue(await response.json(), appId);
}

/** A repo-relative path from the catalogue, as a URL on this hub. */
export function referenceUrl(path) {
  return new URL(`../../${path}`, import.meta.url);
}

/** Fetch a brief's reference pictures as Files, plus a sha256 of each. */
export async function fetchReferences(paths, fetchImpl = globalThis.fetch) {
  const files = [], hashes = [];
  for (const path of paths) {
    const response = await fetchImpl(referenceUrl(path));
    if (!response.ok) throw new Error(`Reference picture missing: ${path} (${response.status})`);
    const blob = await response.blob();
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    hashes.push([...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join(''));
    files.push(new File([blob], path.split('/').pop(), { type: blob.type || 'image/jpeg' }));
  }
  return { files, hashes };
}

export { promptSha256 };

async function runDir(ns, folder, runId, { create = false } = {}) {
  const root = await ns.getDirectoryHandle(RUNS_DIR, { create });
  const brief = await root.getDirectoryHandle(folder, { create });
  return brief.getDirectoryHandle(runId, { create });
}

/** Write one new file into a run folder (creating the folder on first use). */
export async function addRunFile(appId, folder, runId, name, content) {
  const ns = await ensureAppNamespace(appId);
  const dir = await runDir(ns, folder, runId, { create: true });
  let exists = false;
  try { await dir.getFileHandle(name); exists = true; } catch { /* new file */ }
  if (exists) throw new Error(`${name} already exists in this run; run files are never rewritten`);
  const handle = await dir.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  await writable.write(typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  await writable.close();
  return `${appId}/${RUNS_DIR}/${folder}/${runId}/${name}`;
}

/**
 * Every run folder: run.json (null while running or when the page never
 * finished), started.json and reviews. Unreadable files are skipped, never removed.
 */
export async function listCatalogueRuns(appId) {
  const out = [];
  let root;
  try { root = await (await ensureAppNamespace(appId)).getDirectoryHandle(RUNS_DIR); } catch { return out; }
  for await (const [folder, briefDir] of root.entries()) {
    if (briefDir.kind !== 'directory') continue;
    for await (const [runId, dir] of briefDir.entries()) {
      if (dir.kind !== 'directory') continue;
      const entry = { folder, runId, run: null, started: null, reviews: [] };
      for await (const [name, handle] of dir.entries()) {
        if (handle.kind !== 'file' || !name.endsWith('.json')) continue;
        try {
          const json = JSON.parse(await (await handle.getFile()).text());
          if (name === 'run.json') entry.run = json;
          else if (name === 'started.json') entry.started = json;
          else if (name.startsWith('review-')) entry.reviews.push(json);
        } catch { /* unreadable: leave it */ }
      }
      out.push(entry);
    }
  }
  return out.sort((a, b) => String(a.runId).localeCompare(String(b.runId)));
}
