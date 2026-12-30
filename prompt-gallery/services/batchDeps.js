// Prompt Gallery batch dependencies: what one batch item does (generate, sandbox,
// heal, audit, repair, save). The app's Batch Run dialog and the Batch API's
// headless page (batch/adapter.js, spec 355) both build them here, so a batch
// started either way makes the same generations.

import * as meta from './metadata.js';
import * as library from './library.js';
import * as openrouter from './openrouter.js';
import { runHtmlSandbox } from './sandboxRunner.js';
import { auditHtml, healHtml, repairAgainstAudit } from './refine.js';
import { normalizeParams, paramsSignature } from '../../shared/services/gen-params.js';

export function stripCodeFences(text) {
  let s = text;
  // Remove leading ```html or ``` and trailing ```
  s = s.replace(/^\s*```(?:html)?\s*\n?/, '');
  s = s.replace(/\n?```\s*$/, '');
  return s;
}

function mergeTargetParams(targetParams, jobParams) {
  const merged = normalizeParams({ ...(targetParams || {}), ...(jobParams || {}) });
  return Object.keys(merged).length ? merged : undefined;
}

/**
 * @param {object} cfg
 * @param {FileSystemDirectoryHandle} cfg.rootHandle
 * @param {Array} cfg.generations       listGenerations() rows (for "skip existing")
 * @param {{ current: AbortController }} cfg.abortRef  replaced by beginRun()
 * @param {(model) => { providerId, modelId, params }} cfg.targetOf  how a model is called
 * @param {() => string} cfg.batchId    the dialog's run id (a lane's batchRunId wins)
 * @param {object} [cfg.launch]         extra batch provenance, e.g. { launchedBy: 'api', apiJobId }
 */
export function createBatchDeps({ rootHandle, generations, abortRef, targetOf, batchId, launch = null }) {
  return {
    beginRun: () => { abortRef.current = new AbortController(); },
    abortInFlight: () => abortRef.current.abort(),
    generate: async (promptText, { model: mdl, promptItem, checklist, params, onChunk, onReasoning, onStats, onAgentEvent, onAgentLive } = {}) => {
      const target = targetOf(mdl);
      const mergedParams = mergeTargetParams(target.params, params);
      let finalHtml = '';
      const generationPrompt = checklist ? [
        `ORIGINAL PROMPT:\n${promptText}`,
        promptItem?.notes ? `WATCH FOR:\n${promptItem.notes}` : '',
        `HOST-DERIVED ACCEPTANCE CHECKLIST:\n${JSON.stringify(checklist)}`,
        'Build the requested page and satisfy the checklist. Return only the complete standalone HTML document.',
      ].filter(Boolean).join('\n\n') : promptText;
      await openrouter.generateHtml(generationPrompt, target.providerId, target.modelId, (partial) => {
        finalHtml = stripCodeFences(partial);
        onChunk?.(finalHtml);
      }, onStats, mergedParams, { signal: abortRef.current.signal, onReasoning, onAgentEvent, onAgentLive });
      return finalHtml;
    },
    runSandbox: (h) => runHtmlSandbox(h),
    heal: ({ model: mdl, prompt, html: htmlDoc, errors, params, onChunk, onReasoning, onStats, onAgentEvent, onAgentLive }) => {
      const target = targetOf(mdl);
      const mergedParams = mergeTargetParams(target.params, params);
      return healHtml({
        ...target, params: mergedParams, prompt, html: htmlDoc, errors,
        onChunk, onReasoning, onStats, onAgentEvent, onAgentLive, signal: abortRef.current.signal,
      });
    },
    audit: ({ model: mdl, promptItem, checklist, html: htmlDoc, sandbox, params, onStats }) => {
      const target = targetOf(mdl);
      const mergedParams = mergeTargetParams(target.params, params);
      return auditHtml({
        ...target, params: mergedParams, prompt: promptItem.prompt, notes: promptItem.notes || '', checklist, html: htmlDoc, sandbox, onStats,
        signal: abortRef.current.signal,
      });
    },
    repair: ({ model: mdl, promptItem, html: htmlDoc, sandbox, failedChecks, repairTasks, params, onChunk, onReasoning, onStats, onAgentEvent, onAgentLive }) => {
      const target = targetOf(mdl);
      const mergedParams = mergeTargetParams(target.params, params);
      return repairAgainstAudit({
        ...target, params: mergedParams, prompt: promptItem.prompt, html: htmlDoc, sandbox, failedChecks, repairTasks,
        onChunk, onReasoning, onStats, onAgentEvent, onAgentLive, signal: abortRef.current.signal,
      });
    },
    load: (id) => meta.loadGeneration(rootHandle, id),
    save: async ({ prompt, promptText, response, model: mdl, tags, kind, healAttempts, verification, derivedFrom, params, stats, thinking }) => {
      const target = targetOf(mdl);
      const mergedParams = mergeTargetParams(target?.params, params);
      const derivedTitle = prompt.title
        || (promptText.split('\n').find(l => l.trim()) || 'untitled').trim().slice(0, 60);
      const folder = library.slugify(derivedTitle);
      const note = kind === 'healed'
        ? `Batch self-heal (${healAttempts} attempt${healAttempts === 1 ? '' : 's'})`
        : kind === 'verified-repair'
          ? `Verified generation repair round ${verification?.round || 0}`
          : kind === 'verified-original'
            ? 'Verified generation original'
        : 'Batch generated';
      const promptTokens = stats?.promptTokens != null && Number.isFinite(Number(stats.promptTokens))
        ? Math.round(Number(stats.promptTokens)) : 0;
      const responseTokens = (stats?.completionTokens ?? stats?.responseTokens) != null
        && Number.isFinite(Number(stats.completionTokens ?? stats.responseTokens))
        ? Math.round(Number(stats.completionTokens ?? stats.responseTokens)) : 0;
      const metadata = {
        ...meta.createMetadata(mdl.label || mdl.modelId || 'unknown', launch?.launchedBy === 'api' ? [...(tags || []), 'batch-api'] : tags, note),
        promptTokens,
        responseTokens,
        modelId: mdl.modelId,
        providerId: mdl.providerId,
        aiGenerated: true,
        genParams: mergedParams || null,
        paramsLabel: mergedParams ? paramsSignature(mergedParams) : null,
        genStats: stats || null,
        batch: {
          // A multi-model batch gives each model its own run (lane) id and ties
          // them with groupId; a one-model batch has neither and uses the dialog's id.
          id: mdl.batchRunId || batchId(), kind, healAttempts: healAttempts || 0,
          promptSet: library.promptSetOf(prompt), generatedAt: new Date().toISOString(),
          ...(mdl.batchGroupId ? { groupId: mdl.batchGroupId } : {}),
          ...(launch || {}),
        },
        ...(verification ? {
          schemaVersion: 2,
          source: 'verified-generation',
          derivedFrom: derivedFrom || '',
          verification: { ...verification, runId: verification.runId || mdl.batchRunId || batchId() },
        } : {}),
      };
      return meta.saveGeneration(rootHandle, folder, promptText, response, metadata, { thinking });
    },
    hasExistingForModel: (prompt, mdl) => {
      const slug = library.slugify(prompt.title || '');
      return generations.some(g => {
        const folder = g.folderId || g.id;
        const folderMatch = folder === slug
          || (folder.startsWith(slug + '-') && /^\d+$/.test(folder.slice(slug.length + 1)));
        if (!folderMatch) return false;
        const m = g.metadata || {};
        return m.modelId === mdl.modelId || (mdl.label && m.model === mdl.label);
      });
    },
  };
}
