// SVG Benchmark's Batch API adapter (spec 355): lists the prompts the Batch Run
// dialog offers and runs the same batch runner with the same dependencies.

import * as benchmarks from '../services/benchmarks.js';
import { loadSeedPrompts } from '../services/promptLibrary.js';
import { runBatch } from '../services/batchRunner.js';
import { createBatchDeps, mergeBatchPrompts } from '../services/batchDeps.js';
import { indexReporter, runnerControl } from '../../batch-api/adapterKit.js';

async function promptList(root) {
  const [seeds, benchmarkList] = await Promise.all([
    loadSeedPrompts(),
    benchmarks.listBenchmarks(root).catch(() => []),
  ]);
  return { prompts: mergeBatchPrompts(seeds, benchmarkList), benchmarkList };
}

export async function listPrompts({ root }) {
  const { prompts } = await promptList(root);
  return prompts.map(p => ({
    id: p.slug, title: p.title, set: p.set, category: p.category, difficulty: p.difficulty,
    tags: p.tags, prompt: p.prompt, hasReference: p.hasReference,
  }));
}

export async function run({ root, job, items, model, options, report, control }) {
  const { prompts, benchmarkList } = await promptList(root);
  const bySlug = new Map(prompts.map(p => [p.slug, p]));
  const runItems = [];
  const list = [];
  for (const item of items) {
    const p = bySlug.get(item.promptId);
    if (!p) { report.item(item.key, { status: 'error', error: `prompt '${item.promptId}' no longer exists` }); continue; }
    runItems.push(item);
    list.push({ ...p, params: {}, jobKey: item.key });
  }
  const batchId = `batch-api-${job.id}`;
  const deps = createBatchDeps({
    rootHandle: root, model, benchmarkList, batchId: () => batchId,
    launch: { launchedBy: 'api', apiJobId: job.id, requestedBy: job.requestedBy || null },
  });
  return runBatch({
    prompts: list,
    model,
    options,
    deps,
    onEvent: indexReporter(runItems, report, (ev) => ({
      submissionIds: ev.savedIds || [], valid: ev.valid !== false, healed: !!ev.healed,
      autoScore: ev.autoScore ?? null, animation: ev.animation || null, stats: ev.stats || null,
    })),
    ...runnerControl(control),
  });
}
