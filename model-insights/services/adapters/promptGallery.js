// Prompt Gallery adapter for Model Insights.
// Lazy scan: reads prompt.md + *.json metadata only (never .html or .thinking.txt).

import { mapPool } from '../../../shared/services/async-pool.js';
import { STANDARD_SUBFOLDERS } from '../../../shared/services/data-root-manager.js';
import { normalizeArtefact } from '../normalize.js';

const RESERVED = new Set(STANDARD_SUBFOLDERS);
const APP_ID = 'prompt-gallery';

function humanizeSlug(slug) {
  return String(slug || '')
    .replace(/^\d+[-_](?=.)/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase())
    .trim() || 'Untitled';
}

export async function scanPromptGallery(rootHandle, context = {}) {
  let appDir;
  try { appDir = await rootHandle.getDirectoryHandle(APP_ID); } catch { return []; }

  const folders = [];
  for await (const [name, handle] of appDir) {
    if (handle.kind === 'directory' && !name.startsWith('_') && !RESERVED.has(name)) {
      folders.push([name, handle]);
    }
  }

  const out = [];
  const batches = await mapPool(folders, async ([folderName, dirHandle]) => {
    const found = [];
    let prompt = '';
    try {
      const pf = await dirHandle.getFileHandle('prompt.md');
      prompt = await (await pf.getFile()).text();
    } catch { /* optional */ }

    const variantJsons = [];
    const htmlFiles = new Set();
    const thumbFiles = new Set();
    const thinkingFiles = new Set();
    let hasLegacyMeta = false;

    for await (const [fileName, fileHandle] of dirHandle) {
      if (fileHandle.kind !== 'file') continue;
      if (fileName === 'metadata.json') hasLegacyMeta = true;
      else if (fileName.endsWith('.json')) variantJsons.push({ key: fileName.slice(0, -5), handle: fileHandle });
      else if (fileName.endsWith('.html')) htmlFiles.add(fileName);
      else if (fileName.endsWith('.thumb.jpg')) thumbFiles.add(fileName);
      else if (fileName.endsWith('.thinking.txt')) thinkingFiles.add(fileName);
    }

    const pushVariant = (variantKey, meta) => {
      const id = variantKey ? `${folderName}/${variantKey}` : folderName;
      const htmlName = variantKey ? `${variantKey}.html` : 'response.html';
      const thumbName = `${variantKey || 'response'}.thumb.jpg`;
      const thinkName = `${variantKey || 'response'}.thinking.txt`;
      const ratingScale = meta.ratingScale === 10 ? 10 : (meta.rating > 5 ? 10 : 5);
      const v = meta.verification || null;
      const checks = Array.isArray(v?.audit?.checks) ? v.audit.checks : null;
      const met = checks ? checks.filter(c => c.status === 'pass').length : null;
      const sandboxErrors = v?.sandbox?.errorCount ?? null;

      found.push(normalizeArtefact({
        appId: APP_ID,
        artefactId: id,
        subjectSlug: folderName,
        title: humanizeSlug(folderName),
        prompt,
        promptSet: meta.batch?.promptSet || 'core',
        createdAt: meta.batch?.generatedAt || meta.createdAt || '',
        batchId: meta.batch?.id || '',
        groupId: meta.batch?.groupId || '',
        openInAppHref: `../prompt-gallery/#/view/${encodeURIComponent(id)}`,
        model: meta.model || meta.modelId || 'unknown',
        modelId: meta.modelId || meta.model || 'unknown',
        providerId: meta.providerId || '',
        hardware: meta.hardware || null,
        paramsLabel: meta.paramsLabel || null,
        stats: meta.genStats || null,
        promptTokens: meta.promptTokens > 0 ? meta.promptTokens : null,
        responseTokens: meta.responseTokens > 0 ? meta.responseTokens : null,
        outputBytes: meta.responseBytes ?? (meta.responseTokens > 0 ? meta.responseTokens * 4 : null),
        fileCount: 1,
        rating: meta.rating || 0,
        ratingScale,
        verifiedStatus: v?.status || null,
        consoleErrors: sandboxErrors,
        healed: meta.batch?.kind === 'healed' || (meta.tags || []).includes('healed'),
        repairRounds: v?.round ?? meta.batch?.healAttempts ?? 0,
        constraintsMet: met,
        constraintsTotal: checks ? checks.length : null,
        hasPreview: htmlFiles.has(htmlName),
        hasThumbnail: thumbFiles.has(thumbName),
        hasThinking: thinkingFiles.has(thinkName),
        thought: thinkingFiles.has(thinkName) || undefined,
        notes: meta.notes || '',
        _ref: { folderName, variantKey, htmlName, thinkName },
      }, context));
    };

    if (variantJsons.length > 0) {
      for (const vj of variantJsons) {
        try {
          const meta = JSON.parse(await (await vj.handle.getFile()).text());
          pushVariant(vj.key, meta);
        } catch { /* skip unreadable */ }
      }
    } else if (hasLegacyMeta) {
      try {
        const mf = await dirHandle.getFileHandle('metadata.json');
        const meta = JSON.parse(await (await mf.getFile()).text());
        pushVariant(null, meta);
      } catch { /* skip unreadable */ }
    }
    return found;
  });

  for (const list of batches) out.push(...list);
  return out;
}

export async function loadPromptGalleryPayload(rootHandle, record) {
  const { folderName, htmlName } = record._ref || {};
  if (!folderName || !htmlName) return { kind: 'html', html: '', bytes: 0 };
  const appDir = await rootHandle.getDirectoryHandle(APP_ID);
  const dir = await appDir.getDirectoryHandle(folderName);
  const file = await (await dir.getFileHandle(htmlName)).getFile();
  const html = await file.text();
  return { kind: 'html', html, bytes: file.size ?? html.length };
}

export async function loadPromptGalleryThinking(rootHandle, record) {
  const { folderName, thinkName } = record._ref || {};
  if (!folderName || !thinkName) return '';
  try {
    const appDir = await rootHandle.getDirectoryHandle(APP_ID);
    const dir = await appDir.getDirectoryHandle(folderName);
    const file = await (await dir.getFileHandle(thinkName)).getFile();
    return await file.text();
  } catch {
    return '';
  }
}

export async function savePromptGalleryRating(rootHandle, record, rating) {
  const { folderName, variantKey } = record._ref || {};
  if (!folderName) return;
  const appDir = await rootHandle.getDirectoryHandle(APP_ID);
  const dir = await appDir.getDirectoryHandle(folderName);
  const metaName = variantKey ? `${variantKey}.json` : 'metadata.json';
  const fh = await dir.getFileHandle(metaName);
  const current = JSON.parse(await (await fh.getFile()).text());
  const next = { ...current, rating: Math.max(0, Math.min(10, Math.round(rating))), ratingScale: 10 };
  const w = await fh.createWritable();
  await w.write(JSON.stringify(next, null, 2));
  await w.close();
}
