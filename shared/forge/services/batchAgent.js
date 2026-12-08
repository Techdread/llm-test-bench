import { agentLimitFromOutput } from '../../services/limitDetection.js';
import { decideAgentStop } from '../../services/decisionService.js';
import { getAgentModelEffort } from '../../services/agent-backend.js';

/** The text a CLI agent's usage-limit notice (if any) would be written in. */
export function agentOutputText(events = [], doneEvent = null) {
  const parts = [];
  for (const event of events) {
    if (event?.type === 'message' && event.text) parts.push(event.text);
    else if (event?.type === 'error' && event.message) parts.push(event.message);
    else if (event?.type === 'stderr' && event.text) parts.push(event.text);
  }
  if (doneEvent?.summary) parts.push(doneEvent.summary);
  if (doneEvent?.error) parts.push(String(doneEvent.error));
  return parts.join('\n');
}

export function batchExecutionIdentity({
  backend = 'model', providerId = null, modelId = null,
  agentId = null, agentModel = null,
} = {}) {
  return backend === 'agent'
    ? { backend: 'agent', agent: agentId || null, agentModel: agentModel || null }
    : { backend: 'model', providerId: providerId || null, modelId: modelId || null };
}

export function matchesBatchExecution(meta = {}, identity = {}) {
  if (identity.backend === 'agent') {
    return meta.backend === 'agent'
      && meta.agent === identity.agent
      && (meta.agentModel || null) === (identity.agentModel || null);
  }
  return meta.backend !== 'agent'
    && meta.providerId === identity.providerId
    && meta.modelId === identity.modelId;
}

export function assertBatchExecutor({ backend = 'model', modelId, agentId } = {}) {
  if (backend === 'agent' && !agentId) throw new Error('Pick a CLI agent before starting the batch.');
  if (backend !== 'agent' && !modelId) throw new Error('Pick an in-app model before starting the batch.');
}

export async function runCliBatchGeneration({
  agentId,
  agentModel = null,
  // The reasoning effort. Batches used to send none, so a CLI ran at its own
  // default whatever the agent picker said, and the run record could not say
  // which. Default: the effort saved in the picker for this agent and model.
  agentEffort = undefined,
  prompt,
  projectDir,
  projectHandle,
  budgets,
  abortSignal,
  runAgent,
  listAgentRuns,
  readProjectTree,
  onStart,
  onEvent,
  now = () => Date.now(),
  // Second opinion for a failed run the signatures could not place: the hub's
  // decision service (serve.py /__decide). null turns it off; it resolves to a
  // limit or null and never throws.
  decideStop = decideAgentStop,
}) {
  const startedAt = Date.now();
  const events = [];
  let bridgeRunId = null;
  let doneEvent = null;
  let stopReason = 'done';
  let error = null;

  const effort = agentEffort === undefined ? (getAgentModelEffort(agentId, agentModel) || null) : (agentEffort || null);
  try {
    const agentResult = await runAgent({
      agent: agentId,
      prompt,
      projectDir,
      options: { ...(agentModel ? { model: agentModel } : {}), ...(effort ? { effort } : {}) },
      budgets,
      signal: abortSignal,
      onStart: id => {
        bridgeRunId = id;
        onStart?.(id);
      },
      onEvent: event => {
        events.push(event);
        onEvent?.(event, events.length - 1, bridgeRunId);
        if (event.type === 'error') {
          error = event.message || 'CLI agent reported an error.';
          stopReason = event.budgetCode ? 'budget' : 'agent_error';
        }
      },
    });
    bridgeRunId = agentResult.runId || bridgeRunId;
    doneEvent = agentResult.doneEvent;
    if (abortSignal?.aborted) stopReason = 'cancelled';
    else if (!doneEvent && stopReason === 'done') stopReason = 'bridge_finished_without_done';
    else if ((doneEvent?.exitCode ?? 0) !== 0 && stopReason === 'done') stopReason = 'agent_error';
  } catch (agentError) {
    stopReason = abortSignal?.aborted ? 'cancelled' : 'bridge_error';
    error = agentError.message;
  }

  let files = 0;
  let totalBytes = 0;
  let images = 0;
  let imagePixels = 0;
  try {
    const tree = await readProjectTree(projectHandle);
    files = tree.size;
    for (const file of tree.values()) totalBytes += file.size || 0;
  } catch { /* validation reports inaccessible output */ }
  try {
    const bridge = (await listAgentRuns()).runs?.find(item => item.runId === bridgeRunId);
    const usage = bridge?.projectUsage;
    if (usage) {
      files = usage.files ?? files;
      totalBytes = usage.totalBytes ?? totalBytes;
      images = usage.images || 0;
      imagePixels = usage.imagePixels || 0;
    }
    if (bridge?.budgetStop) {
      stopReason = 'budget';
      error = bridge.budgetStop.reason;
    }
  } catch { /* the event trace remains authoritative */ }

  // A usage / credit limit is a pause with a reason, not a failed game: the
  // caller parks the batch instead of burning through the rest of the list.
  // A budget stop is our own ceiling, never the account's. A clean finish is
  // only read for its closing words — a limit notice is the last thing a CLI
  // prints, while a game's own prose may well talk about "rate limits".
  const failed = stopReason !== 'done' || !doneEvent;
  const closing = failed ? events : [
    ...events.filter(event => event?.type === 'error' || event?.type === 'stderr'),
    ...events.filter(event => event?.type === 'message').slice(-1),
  ];
  const closingText = `${agentOutputText(closing, doneEvent)}\n${error || ''}`;
  let limit = ['cancelled', 'budget'].includes(stopReason) ? null : agentLimitFromOutput({
    agentId, agentModel, text: closingText, failed, now: now(),
  });
  // An unrecognised wording: ask the decision model, but only about a run that
  // failed or wrote nothing — a working game is never second-guessed — and
  // never about our own stops or a bridge that is already down.
  if (!limit && typeof decideStop === 'function' && (failed || files === 0)
    && !['cancelled', 'budget', 'bridge_error'].includes(stopReason) && closingText.trim()) {
    try {
      limit = await decideStop({ agentId, agentModel, text: closingText, now: now(), signal: abortSignal });
    } catch { limit = null; }
  }
  if (limit) {
    stopReason = 'limited';
    error = error || `Usage limit (${limit.detectedFrom})`;
  }

  const telemetry = {
    agent: agentId,
    model: agentModel || null,
    effort,
    files,
    filesWritten: files,
    bytesWritten: totalBytes,
    elapsedMs: Date.now() - startedAt,
    costUsd: doneEvent?.costUsd ?? null,
    turns: doneEvent?.numTurns ?? null,
    promptTokens: doneEvent?.usage?.inputTokens ?? null,
    completionTokens: doneEvent?.usage?.outputTokens ?? null,
  };
  const tokens = (telemetry.promptTokens || 0) + (telemetry.completionTokens || 0);
  const budget = {
    limits: budgets,
    usage: {
      files, totalBytes, images, imagePixels, tokens,
      costUsd: telemetry.costUsd, turns: telemetry.turns,
    },
    decision: stopReason === 'budget'
      ? { allowed: false, code: 'agent_budget', reason: error || 'Agent budget exceeded' }
      : { allowed: true, reason: null },
  };

  return {
    stopReason,
    error,
    limit,
    bridgeRunId,
    events,
    telemetry,
    doneSummary: doneEvent?.summary || null,
    budget,
  };
}
