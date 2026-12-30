// LLM Mesh Studio adapter for Model Insights.
// Lazy scan: reads projects/<id>/project.json and catalogue-runs/<brief>/<runId>/run.json
// without reading exchanges.json or asset.json up front.

import { mapPool } from '../../../shared/services/async-pool.js';
import { effectiveChecks, scoreChecks } from '../../../shared/services/catalogue-runs.js';
import { normalizeArtefact } from '../normalize.js';

const APP_ID = 'llm-mesh-studio';

async function readJsonSafe(dir, name) {
  try {
    const fh = await dir.getFileHandle(name);
    return JSON.parse(await (await fh.getFile()).text());
  } catch {
    return null;
  }
}

function latestMeshStats(project) {
  const latest = Array.isArray(project?.versions) ? project.versions.at(-1) : null;
  const stats = latest?.stats || latest?.meshStats || null;
  const masterTris = Array.isArray(stats)
    ? (stats[0]?.triangles ?? null)
    : (stats?.triangles ?? stats?.masterTriangles ?? latest?.triangles ?? null);
  const lodCount = Array.isArray(stats)
    ? stats.length
    : Array.isArray(latest?.lods)
      ? latest.lods.length
      : (stats?.levels ? Object.keys(stats.levels).length : null);
  const codeBytes = typeof latest?.code === 'string' && latest.code.length > 0 ? latest.code.length : null;
  return { latest, masterTris, lodCount, codeBytes };
}

export async function scanLlmMeshStudio(rootHandle, context = {}) {
  let appDir;
  try { appDir = await rootHandle.getDirectoryHandle(APP_ID); } catch { return []; }

  const out = [];

  // 1. Saved projects: llm-mesh-studio/projects/<id>/project.json
  try {
    const projDir = await appDir.getDirectoryHandle('projects');
    const entries = [];
    for await (const [id, handle] of projDir) {
      if (handle.kind === 'directory') entries.push([id, handle]);
    }
    const found = await mapPool(entries, async ([id, dir]) => {
      const project = await readJsonSafe(dir, 'project.json');
      if (!project) return null;
      let hasExchanges = false;
      try { await dir.getFileHandle('exchanges.json'); hasExchanges = true; } catch { /* none */ }

      const { latest, masterTris, lodCount, codeBytes } = latestMeshStats(project);
      const model = latest?.model || project.metadata?.model || 'unknown';
      const providerId = latest?.providerId || project.metadata?.providerId || '';
      const approved = latest?.review?.approved;

      return normalizeArtefact({
        appId: APP_ID,
        artefactId: `project/${id}`,
        subjectSlug: String(project.name || id).toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        title: project.name || 'Untitled mesh',
        prompt: project.brief || '',
        promptSet: project.kind || 'object',
        createdAt: project.updated || project.created || '',
        openInAppHref: `../llm-mesh-studio/`,
        model,
        modelId: latest?.modelId || model,
        providerId,
        hardware: latest?.hardware || project.hardware || null,
        stats: (!Array.isArray(latest?.stats) ? latest?.stats?.usage : null) || latest?.genStats || null,
        turns: project.versions?.length || 0,
        outputBytes: codeBytes,
        fileCount: project.versions?.length || 1,
        complexity: { meshTriangles: masterTris, meshLodCount: lodCount },
        rating: project.rating || 0,
        ratingScale: 10,
        validationOk: approved !== undefined ? !!approved : (project.versions?.length > 0 ? true : null),
        hasPreview: Boolean(latest?.code || latest?.source || latest?.asset || latest?.parts),
        hasThinking: hasExchanges,
        notes: project.notes || '',
        _ref: { source: 'project', id },
      }, context);
    });
    out.push(...found.filter(Boolean));
  } catch { /* no projects folder */ }

  // 2. Catalogue runs: llm-mesh-studio/catalogue-runs/<briefFolder>/<runId>/run.json
  try {
    const runsRoot = await appDir.getDirectoryHandle('catalogue-runs');
    const folders = [];
    for await (const [briefFolder, bHandle] of runsRoot) {
      if (bHandle.kind === 'directory') folders.push([briefFolder, bHandle]);
    }
    const found = await mapPool(folders, async ([briefFolder, bDir]) => {
      const list = [];
      for await (const [runId, rDir] of bDir) {
        if (rDir.kind !== 'directory') continue;
        const run = await readJsonSafe(rDir, 'run.json');
        if (!run) continue;
        const reviews = [];
        let hasAsset = false;
        let hasExchanges = false;
        for await (const [fName, fHandle] of rDir) {
          if (fHandle.kind !== 'file') continue;
          if (fName === 'asset.json') hasAsset = true;
          else if (fName === 'exchanges.json') hasExchanges = true;
          else if (fName.startsWith('review-') && fName.endsWith('.json')) {
            const rev = await readJsonSafe(rDir, fName);
            if (rev) reviews.push(rev);
          }
        }
        const checks = effectiveChecks(run, reviews);
        const scored = scoreChecks(checks);
        const lastRating = [...reviews].reverse().find(r => r.rating != null)?.rating || 0;
        const durationMs = run.startedAt && run.finishedAt
          ? Math.max(0, Date.parse(run.finishedAt) - Date.parse(run.startedAt) - (run.pausedMs || 0))
          : null;

        list.push(normalizeArtefact({
          appId: APP_ID,
          artefactId: `catalogue/${briefFolder}/${runId}`,
          subjectSlug: run.brief?.id || briefFolder,
          title: run.brief?.title || briefFolder,
          prompt: run.brief?.title || '',
          promptSet: run.brief?.tier || 'catalogue',
          createdAt: run.finishedAt || run.startedAt || '',
          batchId: run.batchId || '',
          status: run.status || 'complete',
          openInAppHref: `../llm-mesh-studio/`,
          model: run.model?.reportedModel || run.model?.modelId || 'unknown',
          modelId: run.model?.modelId || 'unknown',
          providerId: run.model?.providerId || '',
          providerType: run.model?.providerType || '',
          providerName: run.model?.providerName || '',
          agentId: run.model?.agent?.id || null,
          effort: run.model?.agent?.effort || null,
          hardware: run.hardware || null,
          stats: {
            promptTokens: run.usage?.inputTokens ?? null,
            completionTokens: run.usage?.outputTokens ?? null,
            reasoningTokens: run.usage?.reasoningTokens ?? null,
            durationMs,
            cost: run.usage?.costUsd ?? null,
            finishReason: run.status === 'complete' ? 'stop' : (run.stopReason?.kind || run.status),
          },
          turns: run.usage?.turns ?? null,
          complexity: {
            meshTriangles: run.result?.levels?.master ?? null,
            meshLodCount: run.result?.levels ? Object.keys(run.result.levels).length : null,
          },
          rating: lastRating,
          ratingScale: 10,
          validationOk: run.status === 'complete' && !run.result?.buildError,
          consoleErrors: run.checks?.consoleErrors?.count ?? null,
          constraintsMet: scored.total > 0 ? scored.met : null,
          constraintsTotal: scored.total > 0 ? scored.total : null,
          hasPreview: hasAsset,
          hasThinking: hasExchanges,
          notes: run.notes || '',
          _ref: { source: 'catalogue', briefFolder, runId },
        }, context));
      }
      return list;
    });
    for (const list of found) out.push(...list);
  } catch { /* no catalogue-runs folder */ }

  return out;
}

export async function loadLlmMeshPayload(rootHandle, record) {
  const ref = record._ref || {};
  const appDir = await rootHandle.getDirectoryHandle(APP_ID);
  if (ref.source === 'project') {
    const dir = await (await appDir.getDirectoryHandle('projects')).getDirectoryHandle(ref.id);
    const project = await readJsonSafe(dir, 'project.json');
    const latest = project?.versions?.at(-1) || null;
    const meshSource = latest?.code || latest?.source || latest?.asset || (latest?.parts ? latest : null);
    const bytes = typeof meshSource === 'string'
      ? meshSource.length
      : (meshSource ? JSON.stringify(meshSource).length : 0);
    return {
      kind: 'mesh',
      source: meshSource,
      meshKind: project?.kind || 'object',
      rigging: latest?.rigging || project?.rigging || 'none',
      bytes,
    };
  }
  if (ref.source === 'catalogue') {
    const dir = await (await (await appDir.getDirectoryHandle('catalogue-runs'))
      .getDirectoryHandle(ref.briefFolder)).getDirectoryHandle(ref.runId);
    const [asset, promptDoc] = await Promise.all([
      readJsonSafe(dir, 'asset.json'),
      readJsonSafe(dir, 'prompt.json'),
    ]);
    const meshSource = asset?.code || asset?.source || (asset?.parts ? asset : null);
    const bytes = typeof meshSource === 'string'
      ? meshSource.length
      : (meshSource ? JSON.stringify(meshSource).length : 0);
    return {
      kind: 'mesh',
      source: meshSource,
      meshKind: promptDoc?.settings?.subject || (asset?.rig ? 'character' : 'object'),
      rigging: asset?.rigging || promptDoc?.settings?.rigging || 'none',
      bytes,
    };
  }
  return { kind: 'mesh', source: null, meshKind: 'object', rigging: 'none', bytes: 0 };
}

export async function loadLlmMeshThinking(rootHandle, record) {
  const ref = record._ref || {};
  try {
    const appDir = await rootHandle.getDirectoryHandle(APP_ID);
    const dir = ref.source === 'project'
      ? await (await appDir.getDirectoryHandle('projects')).getDirectoryHandle(ref.id)
      : await (await (await appDir.getDirectoryHandle('catalogue-runs'))
          .getDirectoryHandle(ref.briefFolder)).getDirectoryHandle(ref.runId);
    const exchanges = await readJsonSafe(dir, 'exchanges.json');
    if (!Array.isArray(exchanges)) return '';
    return exchanges
      .map((ex, i) => {
        const thought = ex?.reasoning || ex?.thinking || ex?.notes || '';
        return thought ? `Pass ${i + 1}:\n${thought}` : '';
      })
      .filter(Boolean)
      .join('\n\n---\n\n');
  } catch {
    return '';
  }
}

export async function saveLlmMeshRating(rootHandle, record, rating) {
  const ref = record._ref || {};
  const appDir = await rootHandle.getDirectoryHandle(APP_ID);
  const clamped = Math.max(0, Math.min(10, Math.round(rating)));
  if (ref.source === 'project') {
    const dir = await (await appDir.getDirectoryHandle('projects')).getDirectoryHandle(ref.id);
    const fh = await dir.getFileHandle('project.json');
    const current = JSON.parse(await (await fh.getFile()).text());
    const next = { ...current, rating: clamped, updated: new Date().toISOString() };
    const w = await fh.createWritable();
    await w.write(JSON.stringify(next, null, 2));
    await w.close();
  } else if (ref.source === 'catalogue') {
    const dir = await (await (await appDir.getDirectoryHandle('catalogue-runs'))
      .getDirectoryHandle(ref.briefFolder)).getDirectoryHandle(ref.runId);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fh = await dir.getFileHandle(`review-${stamp}.json`, { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify({
      format: 'hub-catalogue-review/1',
      at: new Date().toISOString(),
      constraints: {},
      note: '',
      rating: clamped,
    }, null, 2));
    await w.close();
  }
}
