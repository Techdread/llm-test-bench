// Generated images saved by the hub's image apps, read from the data root.
//
// WAN2GP's job history only reaches back a couple of hundred jobs per GPU, so
// pictures made weeks ago fall off it. Each image app also saves what it makes
// into its own namespace; this module finds those saves so any app (Understory
// Studio's reference picker, Voxel Builder, …) can offer them.
//
// Strictly read-only: folders are opened with getDirectoryHandle(name) and no
// `create`, and the data-root registry is never touched, so browsing another
// app's folder cannot create or re-register anything.
//
// Adding an app: add an entry to HUB_IMAGE_SOURCES. `dirs` is the folder path
// under <root>/<appId>/ ('*' matches any one folder). `layout` says how the
// pictures sit in the last folder:
//   sidecar  every <name>.png|jpg|webp, metadata in <name>.json beside it
//   folder   one picture per folder (`image` regex), metadata in `meta`
//   tiles    tile-<n>.<ext> pictures, metadata in `meta`.tiles[n]

const IMAGE_EXTENSION = /\.(?:png|jpe?g|webp|gif|avif)$/i;

export const HUB_IMAGE_SOURCES = [
  { appId: 'cute-animals-studio', label: 'Cute Animals Studio', dirs: ['exports'], layout: 'sidecar' },
  { appId: 'game-art-studio', label: 'Game Art Studio', dirs: ['exports'], layout: 'sidecar' },
  { appId: 'amphibian-and-reptile-explorer', label: 'Amphibian & Reptile Explorer', dirs: ['exports'], layout: 'sidecar' },
  { appId: 'character-mesh-foundry', label: 'Character Mesh Foundry', dirs: ['projects', '*', 'images'], layout: 'sidecar' },
  { appId: 'game-skin-studio', label: 'Game Skin Studio', dirs: ['runs', '*', '*'], layout: 'sidecar' },
  { appId: 'identity-studio', label: 'Identity Studio', dirs: ['projects', '*', 'gens', '*'], layout: 'folder', image: /^output\./i, meta: 'metadata.json' },
  { appId: 'inpaint-outpaint-canvas', label: 'Inpaint / Outpaint Canvas', dirs: ['projects', '*', 'versions', '*'], layout: 'folder', image: /^result\./i, meta: 'metadata.json' },
  { appId: 'style-atlas-lab', label: 'Style Atlas Lab', dirs: ['runs', '*'], layout: 'tiles', meta: 'run.json' },
];

function toTime(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const asNumber = Number(value);
  if (Number.isFinite(asNumber) && asNumber > 1e11) return asNumber;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function firstText(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

/**
 * Build one library entry. Pure: `meta` is the parsed metadata (or null) for
 * this picture; `tile` the run.json tile for tiles layouts. `fallbackTime` is
 * the file's lastModified, used when the metadata carries no date.
 */
export function hubImageEntry(source, { segments = [], fileName, meta = null, tile = null, fallbackTime = 0 }) {
  const m = meta && typeof meta === 'object' ? meta : {};
  const t = tile && typeof tile === 'object' ? tile : {};
  const request = m.request && typeof m.request === 'object' ? m.request : {};
  const payload = m.payload && typeof m.payload === 'object' ? m.payload : {};
  const relPath = [...segments, fileName].join('/');
  const prompt = firstText(t.promptFinal, t.prompt, m.prompt, m.promptFinal, m.finalPrompt, request.prompt, payload.prompt, m.subject);
  const createdAt = toTime(m.generatedAt) || toTime(m.ts) || toTime(m.createdAt) || toTime(m.savedAt) || toTime(fallbackTime);
  const name = layoutName(source, segments, fileName);
  return {
    id: `hub:${source.appId}:${relPath}`,
    origin: 'hub',
    appId: source.appId,
    sourceId: `app:${source.appId}`,
    sourceName: source.label,
    segments: [...segments],
    fileName,
    path: relPath,
    name,
    createdAt,
    prompt,
    negativePrompt: firstText(t.negativeFinal, m.negativePrompt, request.negative_prompt),
    modelType: firstText(t.modelId, m.modelType, m.modelId, request.model_type, payload.model_type),
    jobId: firstText(t.jobId, m.jobId),
    nodeId: firstText(t.nodeId, m.nodeId),
    resolution: firstText(m.resolution, m.size, request.resolution, payload.resolution),
    seed: Number.isFinite(Number(m.seed)) && m.seed !== null && m.seed !== '' ? Number(m.seed) : null,
  };
}

// Folder layouts save every picture as output.png / result.png, so name them
// after the folders that hold them instead.
function layoutName(source, segments, fileName) {
  if (source.layout === 'sidecar') return fileName;
  const ext = (fileName.match(/\.[^.]+$/) || [''])[0];
  if (source.layout === 'tiles') return `${segments[segments.length - 1] || 'run'}-${fileName}`;
  return `${segments.slice(1).filter(s => !['gens', 'versions'].includes(s)).join('-') || 'image'}${ext}`;
}

/** Newest first. */
export function sortHubImages(images) {
  return [...images].sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * One list from saved app images and WAN2GP job history, newest first. A GPU
 * job an app already saved (same job id) is listed once, as the saved copy:
 * that file lasts, and it says which app made it.
 */
export function mergeImageLibraries(wanImages = [], hubImages = []) {
  const savedJobs = new Set(hubImages.map(image => image.jobId).filter(Boolean));
  const wan = wanImages
    .filter(image => !(image.jobId && savedJobs.has(image.jobId)))
    .map(image => ({
      ...image,
      origin: 'wan2gp',
      sourceId: image.sourceId || `node:${image.nodeId || 'wan2gp'}`,
      sourceName: image.sourceName || image.nodeName || 'WAN2GP',
    }));
  return sortHubImages([...hubImages, ...wan]);
}

// ── Disk walking (browser only) ──────────────────────────────────────────

async function child(dir, name) {
  try { return await dir.getDirectoryHandle(name); } catch { return null; }
}

async function entries(dir) {
  const files = [];
  const folders = [];
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind === 'file') files.push([name, handle]);
    else folders.push([name, handle]);
  }
  files.sort((a, b) => a[0].localeCompare(b[0]));
  folders.sort((a, b) => a[0].localeCompare(b[0]));
  return { files, folders };
}

/** Expand a dirs pattern into [{ segments, handle }] under the app folder. */
async function expandDirs(appDir, pattern) {
  let level = [{ segments: [], handle: appDir }];
  for (const part of pattern) {
    const next = [];
    for (const { segments, handle } of level) {
      if (part === '*') {
        const { folders } = await entries(handle);
        for (const [name, sub] of folders) next.push({ segments: [...segments, name], handle: sub });
      } else {
        const sub = await child(handle, part);
        if (sub) next.push({ segments: [...segments, part], handle: sub });
      }
    }
    level = next;
    if (!level.length) break;
  }
  return level;
}

async function readJsonFile(handle) {
  try {
    return JSON.parse(await (await handle.getFile()).text());
  } catch {
    return null;
  }
}

async function fileTime(handle) {
  try { return (await handle.getFile()).lastModified || 0; } catch { return 0; }
}

async function listSource(root, source, signal) {
  const appDir = await child(root, source.appId);
  if (!appDir) return [];
  const images = [];
  for (const { segments, handle } of await expandDirs(appDir, source.dirs)) {
    if (signal?.aborted) return images;
    const { files } = await entries(handle);
    const byName = new Map(files);
    if (source.layout === 'sidecar') {
      await Promise.all(files.filter(([name]) => IMAGE_EXTENSION.test(name)).map(async ([name, fh]) => {
        const sidecar = byName.get(name.replace(IMAGE_EXTENSION, '.json'));
        const meta = sidecar ? await readJsonFile(sidecar) : null;
        const fallbackTime = meta ? 0 : await fileTime(fh);
        images.push(hubImageEntry(source, { segments, fileName: name, meta, fallbackTime }));
      }));
    } else if (source.layout === 'folder') {
      const picture = files.find(([name]) => source.image.test(name) && IMAGE_EXTENSION.test(name));
      if (!picture) continue;
      const meta = byName.has(source.meta) ? await readJsonFile(byName.get(source.meta)) : null;
      const fallbackTime = meta ? 0 : await fileTime(picture[1]);
      images.push(hubImageEntry(source, { segments, fileName: picture[0], meta, fallbackTime }));
    } else if (source.layout === 'tiles') {
      const meta = byName.has(source.meta) ? await readJsonFile(byName.get(source.meta)) : null;
      const tiles = Array.isArray(meta?.tiles) ? meta.tiles : [];
      for (const [name, fh] of files) {
        const match = name.match(/^tile-(\d+)\./);
        if (!match || !IMAGE_EXTENSION.test(name)) continue;
        const fallbackTime = meta ? 0 : await fileTime(fh);
        images.push(hubImageEntry(source, { segments, fileName: name, meta, tile: tiles[Number(match[1])], fallbackTime }));
      }
    }
  }
  return images;
}

async function dataRoot() {
  const { getRoot } = await import('./data-root-manager.js');
  return getRoot();
}

/**
 * List every saved generated image across HUB_IMAGE_SOURCES, newest first.
 * `exclude` skips app ids (e.g. the calling app's own outputs).
 * Returns { images, sources: [{ id, name, count, error }], rootReady }.
 */
export async function listHubImages({ signal, exclude = [], sources = HUB_IMAGE_SOURCES } = {}) {
  const root = await dataRoot();
  if (!root) return { images: [], sources: [], rootReady: false };
  const skip = new Set(exclude);
  const wanted = sources.filter(source => !skip.has(source.appId));
  const results = await Promise.all(wanted.map(async source => {
    try {
      return { source, images: await listSource(root, source, signal) };
    } catch (error) {
      return { source, images: [], error: error?.message || String(error) };
    }
  }));
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  return {
    images: sortHubImages(results.flatMap(result => result.images)),
    sources: results
      .filter(result => result.images.length || result.error)
      .map(result => ({ id: `app:${result.source.appId}`, name: result.source.label, count: result.images.length, error: result.error || '' })),
    rootReady: true,
  };
}

/** Read one listed image back as a Blob. */
export async function loadHubImageBlob(image) {
  if (!image?.appId || !image.fileName) throw new Error('Saved image is missing its location');
  const root = await dataRoot();
  if (!root) throw new Error('No data folder is connected');
  let dir = await root.getDirectoryHandle(image.appId);
  for (const segment of image.segments || []) dir = await dir.getDirectoryHandle(segment);
  const file = await (await dir.getFileHandle(image.fileName)).getFile();
  return file;
}
