// SVG Benchmark adapter for Model Insights.
// Lazy scan: reads prompt.txt + submissions/*.json only (never .svg or reference images).

import { mapPool } from '../../../shared/services/async-pool.js';
import { normalizeArtefact } from '../normalize.js';

const APP_ID = 'svg-benchmark';
const BENCHMARK_PATHS = [
  ['svg-benchmark', 'svg-data', 'benchmarks'],
  ['svg-data', 'benchmarks'],
  ['svg-benchmark', 'benchmarks'],
];
const IGNORED_JSON = new Set(['_index.json', '_submissions.index.json']);

function deriveTitle(prompt, slug) {
  const p = String(prompt || '').trim();
  if (p.includes(':')) {
    const head = p.split(':', 1)[0].trim();
    if (head && head.length <= 40 && !head.includes('.')) return head;
  }
  const t = String(slug || '').replace(/-/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : 'Untitled';
}

async function getDirByPath(rootHandle, segments) {
  let dir = rootHandle;
  for (const seg of segments) dir = await dir.getDirectoryHandle(seg);
  return dir;
}

async function resolveBenchmarksDir(rootHandle) {
  for (const pathSegments of BENCHMARK_PATHS) {
    try {
      const benchDir = await getDirByPath(rootHandle, pathSegments);
      return { pathSegments, benchDir };
    } catch { /* try next */ }
  }
  return null;
}

export async function scanSvgBenchmark(rootHandle, context = {}) {
  const resolved = await resolveBenchmarksDir(rootHandle);
  if (!resolved) return [];
  const { pathSegments, benchDir } = resolved;

  const folders = [];
  for await (const [name, handle] of benchDir) {
    if (handle.kind === 'directory') folders.push([name, handle]);
  }

  const out = [];
  const batches = await mapPool(folders, async ([slug, bDir]) => {
    const found = [];
    let subDir;
    try { subDir = await bDir.getDirectoryHandle('submissions'); } catch { return found; }

    let prompt = '';
    try {
      const pf = await bDir.getFileHandle('prompt.txt');
      prompt = (await (await pf.getFile()).text()).trim();
    } catch { /* optional */ }

    let refFile = null;
    for await (const [fName, fHandle] of bDir) {
      if (fHandle.kind === 'file' && /^reference\.(png|jpe?g|webp|svg)$/i.test(fName)) {
        refFile = fName;
        break;
      }
    }

    const svgFiles = new Set();
    const jsonHandles = [];
    for await (const [sName, sHandle] of subDir) {
      if (sHandle.kind !== 'file') continue;
      if (sName.endsWith('.svg')) svgFiles.add(sName);
      else if (sName.endsWith('.json') && !IGNORED_JSON.has(sName) && !sName.startsWith('_')) {
        jsonHandles.push([sName, sHandle]);
      }
    }

    const title = deriveTitle(prompt, slug);
    for (const [sName, sHandle] of jsonHandles) {
      try {
        const data = JSON.parse(await (await sHandle.getFile()).text());
        const subId = sName.slice(0, -5);
        const rawAuto = data.autoScore != null && Number.isFinite(Number(data.autoScore))
          ? Number(data.autoScore)
          : null;
        const autoScore = rawAuto != null ? (rawAuto > 1 ? rawAuto / 100 : rawAuto) : null;

        found.push(normalizeArtefact({
          appId: APP_ID,
          artefactId: `${slug}/${subId}`,
          subjectSlug: slug,
          title,
          prompt,
          promptSet: data.batch?.promptSet || 'core',
          createdAt: data.submittedAt || '',
          batchId: data.batch?.id || '',
          openInAppHref: `../svg-benchmark/#/benchmark/${encodeURIComponent(slug)}`,
          model: data.model || data.modelId || 'unknown',
          modelId: data.modelId || data.model || 'unknown',
          providerId: data.providerId || '',
          hardware: data.hardware || null,
          paramsLabel: data.paramsLabel && data.paramsLabel !== 'server defaults' ? data.paramsLabel : null,
          stats: data.stats || null,
          outputBytes: data.fileSize ?? null,
          fileCount: 1,
          complexity: { svgElements: data.elementCount ?? null },
          rating: data.manualScore || 0,
          ratingScale: 10,
          autoScore,
          validationOk: data.valid !== false,
          healed: !!data.batch?.healed,
          repairRounds: data.batch?.healAttempts || 0,
          motionMoves: data.animation?.moves ?? null,
          hasPreview: svgFiles.has(`${subId}.svg`),
          hasThumbnail: false,
          hasThinking: false,
          notes: data.notes || '',
          _ref: { pathSegments, slug, subId, refFile },
        }, context));
      } catch { /* skip unreadable */ }
    }
    return found;
  });

  for (const list of batches) out.push(...list);
  return out;
}

export async function loadSvgBenchmarkPayload(rootHandle, record) {
  const { pathSegments = BENCHMARK_PATHS[0], slug, subId, refFile } = record._ref || {};
  if (!slug || !subId) return { kind: 'svg', svg: '', referenceUrl: null };
  const benchDir = await getDirByPath(rootHandle, pathSegments);
  const bDir = await benchDir.getDirectoryHandle(slug);
  const subDir = await bDir.getDirectoryHandle('submissions');
  const file = await (await subDir.getFileHandle(`${subId}.svg`)).getFile();
  const svg = await file.text();
  let referenceUrl = null;
  if (refFile) {
    try {
      const rf = await (await bDir.getFileHandle(refFile)).getFile();
      referenceUrl = URL.createObjectURL(rf);
    } catch { /* optional */ }
  }
  return { kind: 'svg', svg, referenceUrl, bytes: file.size ?? svg.length };
}

export async function saveSvgBenchmarkRating(rootHandle, record, rating) {
  const { pathSegments = BENCHMARK_PATHS[0], slug, subId } = record._ref || {};
  if (!slug || !subId) return;
  const benchDir = await getDirByPath(rootHandle, pathSegments);
  const bDir = await benchDir.getDirectoryHandle(slug);
  const subDir = await bDir.getDirectoryHandle('submissions');
  const fh = await subDir.getFileHandle(`${subId}.json`);
  const current = JSON.parse(await (await fh.getFile()).text());
  const next = { ...current, manualScore: Math.max(0, Math.min(10, Math.round(rating))) };
  const w = await fh.createWritable();
  await w.write(JSON.stringify(next, null, 2));
  await w.close();
}
