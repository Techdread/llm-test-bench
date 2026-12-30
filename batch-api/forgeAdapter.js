// The Batch API adapter for the Forge apps (spec 355): Game Forge and the
// Three.js Forges (Game, Animation and Simulation Forge 3D) share one batch
// design (services/batchPlan.js, batchRunner.js, batchStore.js), so their
// adapters are this one, given the app's own services.
//
// A job is also the app's own batch record (its Batches tab), run by the same
// runBatchRecord the app uses. After a browser restart the same record is
// picked up again, so a CLI agent run still going on the bridge is re-attached
// instead of started twice (the manifest says reattachAgentRuns).

const HEARTBEAT_MS = 30_000;
const STEP_LOG_MS = 20_000;
const CLI_PREFIX = 'cli-agent:';

/** The job's model as the Forge batch executor. */
export function executorOf(model) {
  if (String(model.providerId).startsWith(CLI_PREFIX)) {
    const agentId = model.providerId.slice(CLI_PREFIX.length);
    return {
      backend: 'agent', agentId, agentLabel: agentId,
      agentModel: model.modelId && model.modelId !== '__cli_default__' ? model.modelId : null,
    };
  }
  return { backend: 'model', providerId: model.providerId, modelId: model.modelId, modelName: model.label || model.modelId };
}

/**
 * @param {object} app  the app's services:
 *   getAllPrompts, promptGameSlug (library.js); runBatchRecord (batchRunner.js);
 *   listBatches, saveBatch (batchStore.js); and from batchPlan.js
 *   HEARTBEAT_STALE_MS, createBatchRecord, lastAttempt, restoreBatch, startBatch.
 *   Optional: recordOptions(jobOptions), the app's own extra batch options.
 * @param {(prompt) => object} promptRow  one library prompt as a Batch API prompt row
 */
export function forgeBatchAdapter(app, promptRow) {
  const {
    getAllPrompts, promptGameSlug, runBatchRecord, listBatches, saveBatch,
    HEARTBEAT_STALE_MS, createBatchRecord, lastAttempt, restoreBatch, startBatch,
  } = app;

  function attemptResult(record, item) {
    const attempt = lastAttempt(item) || {};
    return {
      forgeBatchId: record.batchId, runId: attempt.runId || null, gameSlug: item.gameSlug,
      status: item.status, validation: attempt.validation || null, telemetry: attempt.telemetry || null,
    };
  }

  // Forge item status -> Batch API report.
  function reportOf(record, item) {
    const attempt = lastAttempt(item) || {};
    switch (item.status) {
      case 'running': return { status: 'running', phase: 'building', result: { runId: attempt.runId || null } };
      case 'built': return { status: 'saved', result: attemptResult(record, item) };
      case 'skipped': return { status: 'skipped', result: attemptResult(record, item) };
      case 'failed': return { status: 'error', error: attempt.error || attempt.stopReason || 'the build failed', result: attemptResult(record, item) };
      // Not the brief's fault: stopped, so resume builds it again.
      case 'limited': return { status: 'stopped', error: `usage limit: ${attempt.limit?.message || attempt.error || 'the executor hit a limit'}` };
      case 'cancelled': case 'interrupted': return { status: 'stopped', error: item.status };
      default: return null;
    }
  }

  async function recordFor(job, items, prompts) {
    const own = (await listBatches().catch(() => [])).find(r => r.apiJobId === job.id);
    if (own) {
      // This job's record from before a browser restart: whatever was running then is interrupted now.
      restoreBatch(own, Date.now() + HEARTBEAT_STALE_MS + 1);
      if (own.status === 'paused') startBatch(own);
      return own;
    }
    const byId = new Map(prompts.map(p => [p.id, p]));
    const games = items.map(item => byId.get(item.promptId)).filter(Boolean);
    const record = createBatchRecord({
      games, executor: executorOf(job.model), slugOf: promptGameSlug,
      name: job.label || `Batch API ${job.id}`,
      options: {
        maxTurns: job.options.maxTurns, skipExisting: job.options.skipExisting,
        delayMs: job.options.delayMs, breakerFailures: job.options.breakerFailures, autoResume: false,
        ...(app.recordOptions?.(job.options) || {}),
      },
    });
    record.apiJobId = job.id;
    record.launchedBy = 'api';
    record.requestedBy = job.requestedBy || null;
    await saveBatch(record);
    return record;
  }

  async function listPrompts() {
    return (await getAllPrompts()).map(promptRow);
  }

  async function run({ job, items, report, control }) {
    const prompts = await getAllPrompts();
    const known = new Set(prompts.map(p => p.id));
    const keyOf = new Map(items.map(item => [item.promptId, item.key]));
    for (const item of items) {
      // A prompt removed from the library since the job was made.
      if (!known.has(item.promptId)) report.item(item.key, { status: 'error', error: `prompt '${item.promptId}' no longer exists` });
    }
    const record = await recordFor(job, items, prompts);
    const told = new Map();
    const tell = (rec) => {
      for (const item of rec.items) {
        const key = keyOf.get(item.gameId);
        if (!key) continue;
        const patch = reportOf(rec, item);
        const sig = patch && `${patch.status}|${patch.result?.runId || ''}`;
        if (!patch || told.get(key) === sig) continue;
        told.set(key, sig);
        report.item(key, patch);
      }
    };
    const lastLog = new Map();
    // The app's own pages treat a record with a stale heartbeat as abandoned.
    const beat = setInterval(() => {
      record.heartbeatAt = new Date().toISOString();
      saveBatch(record).catch(() => {});
    }, HEARTBEAT_MS);
    const controller = new AbortController();
    try {
      while (true) {
        await runBatchRecord({
          record, signal: controller.signal,
          shouldPause: () => control.shouldPause() || control.shouldStop(),
          persist: saveBatch,
          onUpdate: tell,
          onStep: ({ key, event, step }) => {
            const line = step ? `turn ${step.turn ?? '?'}` : event?.type === 'tool' ? `${event.name || event.tool || 'tool'} ${event.path || ''}`.trim()
              : event?.type === 'file' ? `wrote ${event.path || ''}` : null;
            const apiKey = keyOf.get(key);
            if (apiKey) report.output(apiKey, { event: true });
            if (!line || !apiKey || Date.now() - (lastLog.get(apiKey) || 0) < STEP_LOG_MS) return;
            lastLog.set(apiKey, Date.now());
            report.log(line, apiKey);
          },
        });
        tell(record);
        const reason = record.pause?.reason;
        if (record.status !== 'paused' || reason !== 'user' || control.shouldStop()) break;
        await control.waitIfPaused({ phase: 'between-builds' });
        if (control.shouldStop()) break;
        startBatch(record);
      }
    } finally {
      clearInterval(beat);
    }
    const reason = record.pause?.reason;
    return {
      forgeBatchId: record.batchId,
      status: record.status,
      ...(record.status === 'paused' && !['user', 'stopped'].includes(reason)
        ? { endedEarly: { reason, message: record.pause?.message || reason } } : {}),
    };
  }

  return { listPrompts, run };
}
