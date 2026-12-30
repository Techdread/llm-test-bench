// Shared Forge-family adapter for Model Insights:
// covers game-forge-v2, animation-forge-3d, and simulation-forge-3d (and any
// future Forge built on shared/forge/services/runStore.js).
// Lazy scan: reads forge.json + validation.json only (never project/** or trace.json).

import { mapPool } from '../../../shared/services/async-pool.js';
import { normalizeArtefact } from '../normalize.js';
import { stoppedEarlyReason } from '../stoppedEarly.js';

function humanizeSlug(slug) {
  return String(slug || '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase())
    .trim() || 'Untitled';
}

async function readJsonSafe(dir, name) {
  try {
    const fh = await dir.getFileHandle(name);
    return JSON.parse(await (await fh.getFile()).text());
  } catch {
    return null;
  }
}

function positiveOrNull(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function extractForgeStats(meta, validation) {
  const tel = meta.telemetry || null;
  const usage = meta.usage || tel?.usage || meta.stats || null;
  const durationMs = positiveOrNull(tel?.elapsedMs)
    ?? positiveOrNull(tel?.wallMs)
    ?? positiveOrNull(meta.durationMs)
    ?? (meta.generationStartedAt && meta.generationStoppedAt
      ? positiveOrNull(Date.parse(meta.generationStoppedAt) - Date.parse(meta.generationStartedAt))
      : null)
    ?? (meta.startedAt && meta.finishedAt
      ? positiveOrNull(Date.parse(meta.finishedAt) - Date.parse(meta.startedAt))
      : null);

  const rawPrompt = tel?.promptTokens ?? usage?.promptTokens ?? usage?.inputTokens ?? null;
  const rawCompletion = tel?.completionTokens ?? usage?.completionTokens ?? usage?.outputTokens ?? usage?.responseTokens ?? null;
  const promptTokens = positiveOrNull(rawPrompt);
  const completionTokens = positiveOrNull(rawCompletion);
  const reasoningTokens = positiveOrNull(tel?.reasoningTokens ?? usage?.reasoningTokens ?? meta.reasoningTokens);

  const reportedTps = positiveOrNull(meta.tokensPerSecond ?? tel?.tokensPerSecond ?? usage?.tokensPerSecond);
  const tps = reportedTps
    ?? (completionTokens && durationMs && durationMs > 500
      ? Number((completionTokens / (durationMs / 1000)).toFixed(1))
      : null);

  const valStatus = validation?.status
    || meta.validation?.status
    || (['passed', 'warned', 'failed'].includes(meta.status) ? meta.status : null);

  const errorCount = validation?.runtime?.errors?.length
    ?? validation?.errors?.length
    ?? validation?.consoleErrors?.length
    ?? meta.validation?.errorCount
    ?? (Array.isArray(validation?.issues)
      ? validation.issues.filter(i => i?.severity === 'error').length
      : null);

  let validOk = validation?.ok ?? validation?.passed ?? meta.validation?.ok ?? null;
  if (validOk == null && valStatus) {
    if (valStatus === 'passed' || valStatus === 'warned') validOk = true;
    else if (valStatus === 'failed') validOk = false;
  }

  const verifiedStatus = ['passed', 'warned', 'failed'].includes(valStatus) ? valStatus : null;
  const finishReason = meta.finishReason
    || (meta.stopReason === 'max_turns' ? 'length'
      : meta.status === 'failed' ? 'error'
      : meta.status === 'stopped' || meta.stopReason === 'cancelled' ? 'cancelled'
      : 'stop');
  const cost = tel?.costUsd ?? meta.costUsd ?? meta.budget?.usage?.costUsd ?? usage?.cost ?? null;

  return {
    stats: (completionTokens != null || promptTokens != null || tps != null || durationMs != null || reasoningTokens != null || cost != null) ? {
      promptTokens,
      completionTokens,
      reasoningTokens,
      tokensPerSecond: tps,
      ttftMs: positiveOrNull(meta.ttftMs ?? tel?.ttftMs ?? usage?.ttftMs),
      durationMs,
      thought: Boolean(meta.thought || (reasoningTokens ?? 0) > 0),
      finishReason,
      cost,
    } : null,
    errorCount,
    validOk,
    verifiedStatus,
  };
}

function resolveForgeModel(meta) {
  const exec = meta.executor || {};
  const tel = meta.telemetry || {};
  const agentId = meta.agent || exec.agentId || meta.agentId || tel.agent || null;
  const agentModel = meta.agentModel || (meta.backend === 'agent' ? tel.model : null) || null;
  const isAgent = meta.backend === 'agent' || Boolean(agentId);

  let modelLabel;
  if (isAgent) {
    modelLabel = meta.modelName || meta.modelLabel || meta.model
      || (agentId && agentModel ? `${agentId} / ${agentModel}` : (agentModel || agentId || 'unknown'));
  } else {
    modelLabel = meta.modelName || meta.modelLabel || meta.model
      || exec.label || meta.modelId || exec.modelId || tel.model || 'unknown';
  }
  const modelId = meta.modelId || agentModel || exec.modelId || modelLabel;
  const providerId = meta.providerId || exec.providerId || (agentId ? `cli-agent:${agentId}` : '');
  const effort = tel.effort || exec.effort || meta.effort || meta.params?.reasoning_effort || null;

  return { modelLabel, modelId, providerId, agentId, effort };
}

export async function scanForgeApp(rootHandle, appId, context = {}) {
  let projectsDir;
  try {
    const appDir = await rootHandle.getDirectoryHandle(appId);
    projectsDir = await appDir.getDirectoryHandle('projects');
  } catch {
    return [];
  }

  const slugs = [];
  for await (const [slug, handle] of projectsDir) {
    if (handle.kind === 'directory') slugs.push([slug, handle]);
  }

  const out = [];
  const batches = await mapPool(slugs, async ([slug, gameDir]) => {
    const found = [];
    for await (const [runId, runDir] of gameDir) {
      if (runDir.kind !== 'directory') continue;
      const meta = await readJsonSafe(runDir, 'forge.json');
      if (!meta) continue;
      const validation = await readJsonSafe(runDir, 'validation.json');

      let hasProject = false;
      let hasTrace = false;
      let contactSheetFile = null;
      for await (const [entryName, entryHandle] of runDir) {
        if (entryName === 'project' && entryHandle.kind === 'directory') hasProject = true;
        else if ((entryName === 'trace.json' || entryName === 'trace.jsonl') && entryHandle.kind === 'file') hasTrace = true;
        else if (/^(contact[-_]?sheet|preview)\.(png|jpe?g|webp)$/i.test(entryName) && entryHandle.kind === 'file') {
          if (!contactSheetFile || entryName.startsWith('contact')) contactSheetFile = entryName;
        }
      }

      const { stats, errorCount, validOk, verifiedStatus } = extractForgeStats(meta, validation);
      const { modelLabel, modelId, providerId, agentId, effort } = resolveForgeModel(meta);

      const rating = meta.rating || 0;
      const ratingScale = meta.ratingScale === 10 ? 10 : (rating > 5 ? 10 : 5);
      const fileCount = positiveOrNull(meta.telemetry?.filesWritten)
        ?? positiveOrNull(meta.telemetry?.files)
        ?? positiveOrNull(meta.budget?.usage?.files)
        ?? positiveOrNull(validation?.structure?.fileCount)
        ?? (Array.isArray(meta.files) ? meta.files.length : positiveOrNull(meta.fileCount));
      const outputBytes = positiveOrNull(meta.telemetry?.bytesWritten)
        ?? positiveOrNull(meta.budget?.usage?.totalBytes)
        ?? positiveOrNull(validation?.structure?.totalBytes)
        ?? positiveOrNull(meta.totalBytes)
        ?? positiveOrNull(meta.outputBytes);

      const turns = positiveOrNull(meta.telemetry?.turns)
        ?? positiveOrNull(meta.budget?.usage?.turns)
        ?? positiveOrNull(meta.turns)
        ?? positiveOrNull(meta.stepCount);

      found.push(normalizeArtefact({
        appId,
        artefactId: `${slug}/${runId}`,
        subjectSlug: slug,
        title: meta.taskTitle || meta.gameTitle || meta.title || meta.name || meta.taskSnapshot?.title || humanizeSlug(slug),
        prompt: meta.prompt || meta.brief || meta.taskSnapshot?.prompt || meta.promptSnapshot?.prompt || '',
        promptSet: meta.targetStack || meta.taskSnapshot?.targetStack || meta.batch?.promptSet || meta.tier || 'web',
        createdAt: meta.createdAt || meta.startedAt || meta.generationStartedAt || meta.updatedAt || '',
        batchId: meta.batchId || meta.batch?.id || '',
        status: meta.status || 'complete',
        openInAppHref: `../${appId}/`,
        model: modelLabel,
        modelId,
        providerId,
        agentId,
        effort,
        hardware: meta.hardware || null,
        paramsLabel: meta.paramsLabel || null,
        stats,
        turns,
        outputBytes,
        fileCount,
        rating,
        ratingScale,
        verifiedStatus,
        validationOk: validOk,
        consoleErrors: errorCount,
        stoppedEarly: stoppedEarlyReason(meta, validation),
        healed: Boolean(meta.healed || meta.healAttempts > 0),
        repairRounds: meta.healAttempts ?? meta.repairRounds ?? 0,
        motionMoves: validation?.motion?.moves ?? validation?.moves ?? null,
        hasPreview: hasProject,
        hasThumbnail: !!contactSheetFile,
        hasThinking: hasTrace,
        notes: meta.notes || meta.doneSummary || '',
        _ref: { appId, slug, runId, contactSheetFile, stack: meta.targetStack || meta.taskSnapshot?.targetStack || 'web' },
      }, context));
    }
    return found;
  });

  for (const list of batches) out.push(...list);
  return out;
}

async function measureTree(dirHandle) {
  let bytes = 0;
  let files = 0;
  async function walk(dir) {
    for await (const [, handle] of dir) {
      if (handle.kind === 'directory') await walk(handle);
      else {
        files++;
        try { bytes += (await handle.getFile()).size || 0; } catch { /* ignore */ }
      }
    }
  }
  await walk(dirHandle);
  return { bytes, files };
}

export async function loadForgePayload(rootHandle, record) {
  const { appId, slug, runId, contactSheetFile, stack = 'web' } = record._ref || {};
  const appDir = await rootHandle.getDirectoryHandle(appId);
  const runDir = await (await (await appDir.getDirectoryHandle('projects')).getDirectoryHandle(slug)).getDirectoryHandle(runId);
  const projectHandle = await runDir.getDirectoryHandle('project');
  const { bytes, files } = await measureTree(projectHandle);
  let contactSheetUrl = null;
  if (contactSheetFile) {
    try {
      const f = await (await runDir.getFileHandle(contactSheetFile)).getFile();
      contactSheetUrl = URL.createObjectURL(f);
    } catch { /* optional */ }
  }
  const validation = await readJsonSafe(runDir, 'validation.json');
  return { kind: 'forge', projectHandle, runDir, stack, validation, contactSheetUrl, bytes, files };
}

export async function loadForgeThinking(rootHandle, record) {
  const { appId, slug, runId } = record._ref || {};
  try {
    const appDir = await rootHandle.getDirectoryHandle(appId);
    const runDir = await (await (await appDir.getDirectoryHandle('projects')).getDirectoryHandle(slug)).getDirectoryHandle(runId);
    let steps = [];
    const jsonTrace = await readJsonSafe(runDir, 'trace.json');
    if (Array.isArray(jsonTrace)) steps = jsonTrace;
    else {
      const fh = await runDir.getFileHandle('trace.jsonl');
      const text = await (await fh.getFile()).text();
      steps = text.split(/\r?\n/).filter(Boolean).flatMap(line => {
        try { return [JSON.parse(line)]; } catch { return []; }
      });
    }
    const thoughts = [];
    for (const step of steps) {
      const text = step?.reasoning || step?.thinking || (step?.type === 'reasoning' ? step?.text : '') || step?.thought || '';
      if (typeof text === 'string' && text.trim()) thoughts.push(text.trim());
    }
    return thoughts.join('\n\n---\n\n');
  } catch {
    return '';
  }
}

export async function saveForgeRating(rootHandle, record, rating) {
  const { appId, slug, runId } = record._ref || {};
  if (!appId || !slug || !runId) return;
  const appDir = await rootHandle.getDirectoryHandle(appId);
  const runDir = await (await (await appDir.getDirectoryHandle('projects')).getDirectoryHandle(slug)).getDirectoryHandle(runId);
  const fh = await runDir.getFileHandle('forge.json');
  const current = JSON.parse(await (await fh.getFile()).text());
  const next = { ...current, rating: Math.max(0, Math.min(10, Math.round(rating))), ratingScale: 10, updatedAt: new Date().toISOString() };
  const w = await fh.createWritable();
  await w.write(JSON.stringify(next, null, 2));
  await w.close();
}
