// Desktop exports of a C game run (Windows / Linux programs, built by the Hub:
// shared/forge/services/cgame/desktopExport.js). Each export is kept in the
// data root beside a small record of how it was made, under
// exports/desktop/<game>/<runId>/, and NEVER overwrites an earlier one; the
// run itself is never changed.
import { ensureAppNamespace } from '../../shared/services/data-root-manager.js';
import { readCGameProject } from '../../shared/forge/services/cgame/client.js';
import {
  buildDesktopExport, fetchDesktopPackage, isCGameManifest,
} from '../../shared/forge/services/cgame/desktopExport.js';

const APP_ID = 'game-forge-v2';
const safe = value => String(value || 'x').replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 80) || 'x';

/** Read a run's project for export. -> { files, manifest, isC } */
export async function readRunForExport(projectHandle) {
  const project = await readCGameProject(projectHandle);
  return { files: project.files, manifest: project.manifest, isC: isCGameManifest(project.manifest) };
}

async function exportsDir(gameSlug, runId) {
  const appRoot = await ensureAppNamespace(APP_ID);
  let dir = await appRoot.getDirectoryHandle('exports', { create: true });
  for (const part of ['desktop', safe(gameSlug), safe(runId)]) dir = await dir.getDirectoryHandle(part, { create: true });
  return dir;
}

async function writeNew(dir, name, data) {
  // Append-only: never reuse a name that exists.
  let finalName = name;
  for (let i = 2; ; i++) {
    try { await dir.getFileHandle(finalName); } catch { break; }
    finalName = name.replace(/(\.[^.]+(?:\.gz)?)?$/, m => `-${i}${m}`);
  }
  const handle = await dir.getFileHandle(finalName, { create: true });
  const writer = await handle.createWritable();
  await writer.write(data);
  await writer.close();
  return finalName;
}

/**
 * Build, fetch and keep one export. Resolves to the build result plus
 * { savedAs, savedPath, packageBytes } on success (or the failed build result).
 */
export async function exportRunToDesktop({ gameSlug, runId, files, manifest, title, target, signal }) {
  const result = await buildDesktopExport(files, manifest, { target, title, signal });
  if (!result.ok) return result;
  const packageBytes = await fetchDesktopPackage(result, { signal });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let savedAs = null;
  let savedPath = null;
  let saveError = null;
  try {
    const dir = await exportsDir(gameSlug, runId);
    savedAs = await writeNew(dir, `${stamp}-${result.fileName}`, packageBytes);
    await writeNew(dir, `${savedAs}.json`, JSON.stringify({
      kind: 'desktop-export',
      gameSlug, runId, target: result.target.id, fileName: result.fileName, savedAs,
      title: result.spec.export.title, graphics: result.spec.graphics, ui: result.spec.ui,
      libraries: result.record.flags?.libraries || [], toolchain: result.record.toolchain || null,
      buildKey: result.record.key, bytes: packageBytes.length, adjusted: result.adjusted,
      createdAt: new Date().toISOString(),
    }, null, 2));
    savedPath = `${APP_ID}/exports/desktop/${safe(gameSlug)}/${safe(runId)}/${savedAs}`;
  } catch (error) {
    saveError = error.message;   // no data root: the download still works
  }
  return { ...result, packageBytes, savedAs, savedPath, saveError };
}

/** Offer the package to the browser's downloads (the user's click). */
export function downloadPackage(result) {
  const type = result.fileName.endsWith('.zip') ? 'application/zip' : 'application/gzip';
  const url = URL.createObjectURL(new Blob([result.packageBytes], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = result.fileName;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
