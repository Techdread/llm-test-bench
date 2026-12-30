// Batch build — run one AI executor over many library games in a row. Mirrors
// prompt-gallery's batchRunner / tool-calling-lab's benchmarkRunner shape.
// Each game is a fresh, append-only run (createRun → runBuild → writeMeta).
//
// The loop works through a persisted batch record (services/batchPlan.js):
// every transition is saved, so the batch survives a reload, can be reviewed
// while it runs, resumed after a pause and its failed games retried later.
//
// It stops at a game boundary, never mid-file, when:
//   - the user asks to pause after this game, or stops now (abort);
//   - the executor reports a usage / credit / rate limit (shared limit
//     detection — agent output or the provider's HTTP error);
//   - several games in a row fail without writing a file (the "breaker": an
//     exhausted account or logged-out CLI whose wording no signature knows);
//   - the serve.py agent bridge stops answering.

import {
  createRun, writeMeta, patchMeta, writeTrace, readTrace, createTraceAppender,
  writeValidation, writeRunArtifact, listRuns, getRunHandles,
} from './runStore.js';
import { promptGameSlug } from './library.js';
import { normalizeBudgets } from './budgets.js';
import { runCoversOptions } from './buildOptions.js';
import { questCheckMode } from './questCheck.js';
import {
  provisionProjectLibraries, withProjectLibraryBudget,
} from './projectLibraries.js';
import { readProjectTree } from './previewer.js';
import { attachAgentRun, listAgentRuns, runAgent } from './agentBackend.js';
import {
  assertBatchExecutor, batchExecutionIdentity, matchesBatchExecution,
  runCliBatchGeneration,
} from '../../shared/forge/services/batchAgent.js';
import { providerLimitFromError } from '../../shared/services/limitDetection.js';
import { createForgeKernel } from './forgeKernel.js';
import { getDomainAdapter } from '../adapters/registry.js';
import {
  beginAttempt, breakerStreak, completeBatch, createBatchRecord, finishAttempt,
  itemStatusFor, lastAttempt, markSkipped, nextItemIndex, noteBridgeRun,
  pauseBatch, reopenAttempt, startBatch, summarizeBatch,
} from './batchPlan.js';

const DEFAULT_KERNEL = createForgeKernel(getDomainAdapter('game'));

const isBridgeDown = (stopReason, error) => stopReason === 'bridge_error'
  && /bridge unreachable|failed to fetch|networkerror|agent bridge error \(5\d\d\)/i.test(error || '');

/**
 * Build ONE game as one run. Returns the outcome the batch record stores.
 *
 * `reuse` picks up an interrupted CLI run instead of starting one: the bridge
 * still has its process (or its finished stream), so the events are replayed
 * and the same run folder is completed — no second spend on the same game.
 */
export async function buildBatchGame({
  game, executor, budgets, maxTurns, abortSignal, forge = DEFAULT_KERNEL,
  onRunCreated, onBridgeRun, onStep, reuse = null,
  runAgentFn = runAgent, listAgentRunsFn = listAgentRuns, attachAgentRunFn = attachAgentRun,
  now = () => Date.now(),
}) {
  const { backend, providerId, modelId, modelName, agentId, agentModel } = executor;
  const runBudgets = withProjectLibraryBudget(budgets, game.libraries);
  const gameSlug = promptGameSlug(game);
  const identity = batchExecutionIdentity({ backend, providerId, modelId, agentId, agentModel });

  let run;
  let persistedEvents = 0;
  if (reuse) {
    run = { runId: reuse.runId, runDir: reuse.runDir, projectHandle: reuse.projectHandle };
    persistedEvents = (await readTrace(run.runDir).catch(() => [])).length;
  } else {
    run = await createRun(gameSlug, { backend, modelId, agentId, agentModel });
  }
  await onRunCreated?.(run.runId);

  const projectDir = `game-forge-v2/projects/${gameSlug}/${run.runId}/project`;
  const traceAppender = createTraceAppender(run.runDir);
  if (!reuse) {
    await writeMeta(run.runDir, {
      ...forge.baseRunMetadata({
        task: game, runId: run.runId, artifactSlug: gameSlug, backend,
        budgets: runBudgets, createdAt: new Date().toISOString(),
      }),
      ...identity,
      modelName: backend === 'model' ? modelName : null,
      capabilityPolicy: backend === 'agent'
        ? { allowed: ['external-agent.project-shell'], enforcedBy: 'serve.py bridge' }
        : {
          allowed: forge.capabilities(game, { imageAssets: false }),
          policies: forge.adapter.capabilityPolicies || {},
        },
      batch: true,
      batchId: executor.batchId || null,
    });
    try {
      const provisioned = await provisionProjectLibraries(
        run.projectHandle,
        game.libraries,
        { targetStack: game.targetStack || 'web' },
      );
      if (provisioned.length) {
        await patchMeta(run.runDir, { provisionedLibraries: provisioned });
        await traceAppender.append({
          type: 'provision', libraries: provisioned, timestamp: new Date().toISOString(),
        });
      }
    } catch (provisionError) {
      const records = provisionError.records || [{
        id: 'unknown', label: 'Project library', version: null,
        files: [], bytes: 0, status: 'failed', error: provisionError.message,
      }];
      await patchMeta(run.runDir, {
        status: 'failed', stopReason: 'library_provision_error',
        error: provisionError.message, provisionedLibraries: records,
        generationStoppedAt: new Date().toISOString(),
      });
      await traceAppender.append({
        type: 'provision', libraries: records, error: provisionError.message,
        timestamp: new Date().toISOString(),
      });
      await traceAppender.flush();
      return {
        status: 'failed', runId: run.runId, stopReason: 'library_provision_error',
        error: provisionError.message,
      };
    }
    await patchMeta(run.runDir, { status: 'generating', generationStartedAt: new Date().toISOString() });
  } else {
    await patchMeta(run.runDir, { recoveredAt: new Date().toISOString() }).catch(() => {});
  }

  let stopReason = 'done', error = null, result = null, limit = null;
  const traceSteps = [];
  if (backend === 'agent') {
    const startAgent = reuse
      ? opts => { opts.onStart?.(reuse.bridgeRunId); return attachAgentRunFn({ runId: reuse.bridgeRunId, onEvent: opts.onEvent, signal: opts.signal }); }
      : runAgentFn;
    const agentResult = await runCliBatchGeneration({
      agentId, agentModel,
      ...(executor.agentEffort ? { agentEffort: executor.agentEffort } : {}),
      prompt: forge.externalAgentTask(game),
      projectDir, projectHandle: run.projectHandle,
      budgets: runBudgets, abortSignal,
      runAgent: startAgent, listAgentRuns: listAgentRunsFn, readProjectTree,
      now,
      onStart: id => {
        patchMeta(run.runDir, { bridgeRunId: id }).catch(() => {});
        onBridgeRun?.(id);
      },
      onEvent: (event, eventIndex, bridgeRunId) => {
        // A recovered run replays from the start; only the unseen tail is new.
        if (eventIndex >= persistedEvents) {
          traceAppender.append({ backend: 'agent', bridgeRunId, index: eventIndex, event, timestamp: new Date().toISOString() });
        }
        onStep?.({ backend: 'agent', event });
      },
    });
    stopReason = agentResult.stopReason;
    error = agentResult.error;
    limit = agentResult.limit || null;
    result = agentResult;
    await writeTrace(run.runDir, agentResult.events);
    await writeRunArtifact(run.runDir, 'capability-audit.json', JSON.stringify({
      schemaVersion: 1, backend: 'agent',
      agent: agentId, agentModel: agentModel || null,
      bridgeRunId: agentResult.bridgeRunId,
      allowedCapabilities: ['external-agent.project-shell'],
      enforcedBy: 'serve.py bridge', traceArtifact: 'trace.jsonl',
    }, null, 2));
  } else {
    try {
      result = await forge.runModelBuild({
        task: game, providerId, modelId,
        directoryHandle: run.projectHandle, maxTurns,
        imageAssets: false, budgets: runBudgets, abortSignal,
        onStep: (step) => {
          const at = traceSteps.findIndex(item => item.turn === step.turn);
          if (at >= 0) traceSteps[at] = step; else traceSteps.push(step);
          traceAppender.append({ backend: 'model', event: 'step', step, timestamp: new Date().toISOString() });
          onStep?.({ backend: 'model', step });
        },
      });
      stopReason = result.stopReason;
    } catch (modelError) {
      if (abortSignal?.aborted || modelError.message === 'Run cancelled') stopReason = 'cancelled';
      else {
        limit = providerLimitFromError(modelError, { providerId, modelId, now: now() });
        if (limit) stopReason = 'limited';
        else if (modelError.name === 'TimeoutError' || /timed out|no model output/i.test(modelError.message)) stopReason = 'idle_timeout';
        else stopReason = 'model_error';
      }
      error = modelError.message;
    }
    await writeTrace(run.runDir, result?.steps || traceSteps);
    await writeRunArtifact(run.runDir, 'capability-audit.json', JSON.stringify({
      schemaVersion: 1,
      backend: 'model',
      adapterId: forge.adapter.id,
      allowedCapabilities: result?.capabilities || forge.capabilities(game, { imageAssets: false }),
      policies: result?.capabilityPolicies || {},
      records: result?.capabilityAudit || [],
    }, null, 2));
  }

  await traceAppender.flush();
  const capabilityPolicy = backend === 'agent'
    ? { allowed: ['external-agent.project-shell'], enforcedBy: 'serve.py bridge', auditedBy: 'trace.jsonl' }
    : {
      allowed: result?.capabilities || forge.capabilities(game, { imageAssets: false }),
      policies: result?.capabilityPolicies || {},
      auditCount: result?.capabilityAudit?.length || 0,
      auditArtifact: 'capability-audit.json',
    };
  await patchMeta(run.runDir, {
    status: 'stopped', stopReason, error,
    limit: limit || null,
    telemetry: result?.telemetry || null,
    doneSummary: result?.doneSummary || null,
    budget: result?.budget || null,
    bridgeRunId: backend === 'agent' ? result?.bridgeRunId || null : null,
    capabilityPolicy,
    generationStoppedAt: new Date().toISOString(),
  });
  await patchMeta(run.runDir, { status: 'validating', validationStartedAt: new Date().toISOString() });
  let report;
  try {
    report = await forge.validate({
      projectHandle: run.projectHandle, projectDir,
      stack: game.targetStack || 'web', budgets: runBudgets,
      libraries: game.libraries, stopReason, questMode: questCheckMode(game),
    });
  } catch (validationError) {
    report = {
      schemaVersion: 1, kind: 'validator', checkedAt: new Date().toISOString(),
      status: 'failed', issues: [{ severity: 'error', code: 'validator_crash', message: validationError.message }],
      screenshot: null,
    };
  }
  await writeValidation(run.runDir, report);
  if (report.screenshot) await writeRunArtifact(run.runDir, 'preview.png', report.screenshot);
  const validation = {
    status: report.status, checkedAt: report.checkedAt, issueCount: report.issues.length,
    errorCount: report.issues.filter(issue => issue.severity === 'error').length,
    warningCount: report.issues.filter(issue => issue.severity === 'warning').length,
    screenshot: !!report.screenshot,
  };
  await patchMeta(run.runDir, {
    status: report.status, validation, validationFinishedAt: new Date().toISOString(),
  });

  const bridgeDown = isBridgeDown(stopReason, error);
  return {
    status: itemStatusFor({ validationStatus: report.status, stopReason, limit, bridgeDown }),
    runId: run.runId,
    stopReason, error, limit, bridgeDown,
    telemetry: result?.telemetry || null,
    validation,
  };
}

/** A running batch's in-flight model run that the page lost: mark its forge.json so it does not sit at "generating". */
async function closeAbandonedRun(item, attempt) {
  if (!attempt?.runId) return;
  try {
    const { runDir } = await getRunHandles(item.gameSlug, attempt.runId);
    await patchMeta(runDir, {
      status: 'failed', stopReason: 'interrupted',
      error: 'The page closed while this batch run was in progress.',
      generationStoppedAt: new Date().toISOString(),
    });
  } catch { /* run folder never got written */ }
}

/**
 * Work through the record's pending games until none remain or something
 * pauses it. The record is mutated in place and handed to `persist` after
 * every transition.
 *
 * @param {object}   p
 * @param {object}   p.record          a batch record (batchPlan.createBatchRecord)
 * @param {AbortSignal} [p.signal]      "Stop now" — cancels the game in flight
 * @param {Function} [p.shouldPause]    () => boolean — "Pause after this game"
 * @param {Function} [p.persist]        (record) => Promise
 * @param {Function} [p.onStep]         ({ key, backend, event?, step? })
 * @param {Function} [p.onUpdate]       (record) — UI refresh after each transition
 */
/** The banner's first line for a limit pause. */
export function limitMessage(who, limit) {
  if (limit?.kind === 'credit') return `${who} is out of credit.`;
  if (limit?.kind === 'auth') return `${who} is signed out, or its key was refused.`;
  return `${who} hit a ${String(limit?.kind || 'usage').replace('-', ' ')} limit.`;
}

export async function runBatchRecord({
  record, signal, shouldPause, persist = async () => {}, onStep, onUpdate,
  forge = DEFAULT_KERNEL,
  runAgentFn = runAgent, listAgentRunsFn = listAgentRuns, attachAgentRunFn = attachAgentRun,
  listRunsFn = listRuns, getRunHandlesFn = getRunHandles,
  buildGame = buildBatchGame,
  now = () => Date.now(),
  sleep = (ms, abort) => new Promise(resolve => {
    const timer = setTimeout(resolve, ms);
    abort?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
  }),
}) {
  const executor = { ...record.executor, batchId: record.batchId };
  assertBatchExecutor({ backend: executor.backend, modelId: executor.modelId, agentId: executor.agentId });
  const options = record.options || {};
  const budgets = normalizeBudgets({ ...record.budgets, maxTurns: options.maxTurns });
  const identity = batchExecutionIdentity(executor);
  const save = async () => {
    try { await persist(record); } catch (error) { console.warn('[batch] save failed', error); }
    onUpdate?.(record);
  };

  if (record.status !== 'running') startBatch(record, now());
  await save();

  while (true) {
    if (signal?.aborted) { pauseBatch(record, { reason: 'stopped' }, now()); await save(); break; }
    if (shouldPause?.()) { pauseBatch(record, { reason: 'user' }, now()); await save(); break; }
    const index = nextItemIndex(record);
    if (index < 0) { completeBatch(record, now()); await save(); break; }
    const item = record.items[index];
    // The batch's add-ons ride with the brief; the saved snapshot stays as it was.
    const game = options.buildOptions ? { ...item.game, buildOptions: options.buildOptions } : item.game;
    const previous = lastAttempt(item);

    // An interrupted CLI run whose process the bridge still knows: re-attach.
    let reuse = null;
    if (previous?.status === 'interrupted' && executor.backend === 'agent' && previous.bridgeRunId && previous.runId) {
      try {
        const listing = await listAgentRunsFn();
        if (listing.runs?.some(run => run.runId === previous.bridgeRunId)) {
          const handles = await getRunHandlesFn(item.gameSlug, previous.runId);
          reuse = { ...handles, runId: previous.runId, bridgeRunId: previous.bridgeRunId };
        }
      } catch { /* start fresh */ }
    }
    if (!reuse && previous?.status === 'interrupted' && executor.backend !== 'agent') {
      await closeAbandonedRun(item, previous);
    }

    if (!reuse && options.skipExisting) {
      try {
        const runs = await listRunsFn(item.gameSlug);
        const done = runs.find(r => matchesBatchExecution(r.meta, identity)
          && runCoversOptions(r.meta, game)
          && ['passed', 'warned'].includes(r.meta?.status));
        if (done) {
          markSkipped(record, index, { runId: done.runId, now: now() });
          await save();
          continue;
        }
      } catch { /* treat as not-existing */ }
    }

    let outcome;
    try {
      if (reuse) reopenAttempt(record, index, now());
      outcome = await buildGame({
        game, executor, budgets, maxTurns: options.maxTurns, abortSignal: signal, forge,
        reuse, runAgentFn, listAgentRunsFn, attachAgentRunFn, now,
        onRunCreated: async runId => {
          if (!reuse) beginAttempt(record, index, { runId, now: now() });
          await save();
        },
        onBridgeRun: id => { noteBridgeRun(record, index, id, now()); save(); },
        onStep: payload => onStep?.({ key: item.key, ...payload }),
      });
    } catch (error) {
      outcome = { status: 'failed', stopReason: 'batch_error', error: error.message };
    }
    finishAttempt(record, index, outcome, now());
    await save();

    if (outcome.limit) {
      const who = executor.backend === 'agent' ? (executor.agentLabel || executor.agentId) : (executor.modelName || executor.modelId);
      pauseBatch(record, {
        reason: 'limit', limit: outcome.limit,
        message: limitMessage(who, outcome.limit),
      }, now());
      await save();
      break;
    }
    if (outcome.status === 'cancelled') { pauseBatch(record, { reason: 'stopped' }, now()); await save(); break; }
    if (outcome.bridgeDown) {
      pauseBatch(record, { reason: 'bridge', message: outcome.error || 'The agent bridge stopped answering.' }, now());
      await save();
      break;
    }
    const streak = breakerStreak(record, options.breakerFailures);
    if (streak) {
      pauseBatch(record, {
        reason: 'breaker', retryKeys: streak,
        message: `${streak.length} games in a row failed without writing a file — the account may be out of credit, logged out or rate limited.`,
      }, now());
      await save();
      break;
    }
    if (options.delayMs && nextItemIndex(record) >= 0) await sleep(options.delayMs, signal);
  }
  return summarizeBatch(record);
}

/**
 * One-shot batch without a saved record (kept for callers and tests that
 * predate batch records). Returns { built, failed, skipped, cancelled }.
 */
export async function runBatch({
  games, providerId, modelId, modelName,
  backend = 'model', agentId = null, agentModel = null,
  maxTurns = 40, skipExisting = false, delayMs = 0,
  budgets = {}, abortSignal, forge = DEFAULT_KERNEL,
  runAgentFn = runAgent, listAgentRunsFn = listAgentRuns,
}) {
  assertBatchExecutor({ backend, modelId, agentId });
  const record = createBatchRecord({
    games,
    executor: { backend, providerId, modelId, modelName, agentId, agentModel },
    options: { skipExisting, delayMs, maxTurns, breakerFailures: 0 },
    budgets,
    slugOf: promptGameSlug,
  });
  if (!record.items.length) return { built: 0, failed: 0, skipped: 0, cancelled: 0 };
  const summary = await runBatchRecord({
    record, signal: abortSignal, forge, runAgentFn, listAgentRunsFn,
  });
  const c = summary.counts;
  return { built: c.built, failed: c.failed + c.limited + c.interrupted, skipped: c.skipped, cancelled: c.cancelled };
}
