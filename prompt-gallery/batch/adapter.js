// Prompt Gallery's Batch API adapter (spec 355): lists the library the Batch Run
// dialog offers and runs the same batch runner with the same dependencies, one
// model, no live view.

import * as library from '../services/library.js';
import * as meta from '../services/metadata.js';
import { runBatch } from '../services/batchRunner.js';
import { createBatchDeps } from '../services/batchDeps.js';
import { outputEvent, runnerControl } from '../../batch-api/adapterKit.js';

const VERDICTS = new Set(['verified', 'warned', 'no_progress']);

export async function listPrompts({ root }) {
  const prompts = await library.getLibrary(root);
  return prompts.map(p => ({
    id: p.id, title: p.title, set: library.promptSetOf(p), category: p.category, tags: p.tags,
    prompt: p.prompt, source: p.source,
  }));
}

// The runner's item events, as Batch API reports. Verified mode passes through
// verified / warned / no_progress twice: once as a state (no savedIds), then as
// the item's end (with them).
function reporter(items, report) {
  return (event) => {
    const item = typeof event?.index === 'number' ? items[event.index] : null;
    if (event?.type === 'log') { report.log(event.message, item?.key); return; }
    if (event && outputEvent(event, item, report)) return;
    if (event?.type !== 'item' || !item) return;
    const { status } = event;
    if (VERDICTS.has(status) && Array.isArray(event.savedIds)) {
      report.item(item.key, event.savedIds.length
        ? { status: 'saved', result: { savedIds: event.savedIds, verdict: status, repairRounds: event.repairRounds || 0, stats: event.stats || null } }
        : { status: 'error', error: event.message || `verification ended ${status} with nothing saved` });
    } else if (status === 'saved') {
      report.item(item.key, { status: 'saved', result: {
        savedIds: event.savedIds || [], healed: !!event.healed, healAttempts: event.healAttempts || 0,
        stats: event.stats || null,
        runStatus: event.runStatus ? {
          errors: (event.runStatus.errors || []).slice(0, 10), warnings: (event.runStatus.warnings || []).length,
          timedOut: !!event.runStatus.timedOut,
        } : null,
      } });
    } else if (status === 'error') {
      report.item(item.key, { status: 'error', error: String(event.message || 'failed') });
    } else if (status === 'skipped' || status === 'stopped') {
      report.item(item.key, { status });
    } else {
      report.item(item.key, { status: 'running', phase: status === 'start' ? 'starting' : status });
    }
  };
}

export async function run({ root, job, items, model, options, report, control }) {
  const [prompts, generations] = await Promise.all([
    library.getLibrary(root),
    meta.listGenerations ? meta.listGenerations(root).catch(() => []) : [],
  ]);
  const byId = new Map(prompts.map(p => [p.id, p]));
  const runItems = [];
  const list = [];
  for (const item of items) {
    const p = byId.get(item.promptId);
    if (!p) { report.item(item.key, { status: 'error', error: `prompt '${item.promptId}' no longer exists` }); continue; }
    runItems.push(item);
    list.push(p);
  }
  const batchId = `batch-api-${job.id}`;
  const abortRef = { current: new AbortController() };
  const deps = createBatchDeps({
    rootHandle: root, generations, abortRef, batchId: () => batchId,
    targetOf: (mdl) => ({
      providerId: mdl.providerId, modelId: mdl.modelId,
      params: model.effort ? { reasoning_effort: model.effort } : undefined,
    }),
    launch: { launchedBy: 'api', apiJobId: job.id, requestedBy: job.requestedBy || null },
  });
  deps.beginRun();
  return runBatch({
    prompts: list,
    model: { providerId: model.providerId, modelId: model.modelId, label: model.label },
    options: {
      mode: options.mode,
      heal: options.mode === 'runtime-heal',
      healAttempts: options.healAttempts,
      maxRepairRounds: options.maxRepairRounds,
      saveBothOnHeal: true,
      skipExisting: options.skipExisting,
      delayMs: options.delayMs,
      apiRetries: options.apiRetries,
      runId: batchId,
    },
    deps,
    onEvent: reporter(runItems, report),
    ...runnerControl(control),
  });
}
