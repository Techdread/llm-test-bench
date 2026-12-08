// Catalogue runs for Understory Studio (v1 and v2 share this file byte for
// byte; tests/catalogue.test.mjs in v2 fails if the copies drift).
//
// The guide is docs/agents/llm-progress-tracking.md. What is Understory-
// specific: a brief is a reference picture plus fixed settings (`inputs`),
// the "artefact" is a project the app's own generate → review loop builds,
// and the harness is the app's design contract — v1 (contract 1) and v2
// (2.x) run the SAME briefs, so the run record says which contract built it.
//
// DOM-free: nothing here touches the browser, so node:test can check it.

export const RUN_FORMAT = 'hub-catalogue-run/1';
export const REVIEW_FORMAT = 'hub-catalogue-review/1';
export const RUNS_DIR = 'catalogue-runs';

const SUBJECTS = ['object', 'character', 'scene'];
const RIGGING = ['none', 'mixamo', 'animated'];

/** `<id>@v<n>`, the folder a brief's runs live in. */
export const briefFolder = brief => `${brief.id}@v${brief.version}`;

/** A run id that sorts by time and does not collide. */
export function newRunId(now = new Date(), rand = Math.random()) {
  return `${now.toISOString().replace(/[:.]/g, '-')}-${Math.floor(rand * 36 ** 4).toString(36).padStart(4, '0')}`;
}

/**
 * What a brief asks the app to do, checked: 1–3 repo-relative reference paths
 * and the subject / rigging / refinement settings. Throws a readable message.
 */
export function briefSettings(brief) {
  const inputs = brief?.inputs || {};
  const references = Array.isArray(inputs.references) ? inputs.references : [];
  if (!references.length || references.length > 3) throw new Error(`${briefFolder(brief)} needs 1–3 reference pictures.`);
  for (const ref of references) {
    if (typeof ref !== 'string' || !/^[a-z0-9][\w./-]*\.(?:png|jpe?g|webp)$/i.test(ref) || ref.includes('..')) {
      throw new Error(`${briefFolder(brief)} has an invalid reference path: ${ref}`);
    }
  }
  const subject = SUBJECTS.includes(inputs.subject) ? inputs.subject : 'object';
  const rigging = subject === 'character' && RIGGING.includes(inputs.rigging) ? inputs.rigging : 'none';
  const rounds = Number.isInteger(inputs.rounds) && inputs.rounds >= 0 && inputs.rounds <= 3 ? inputs.rounds : 1;
  return { references, subject, rigging, rounds, brief: String(brief.brief || '') };
}

/** Briefs that can be run: not archived, newest version of each id first in catalogue order. */
export function runnableBriefs(catalogue) {
  return (catalogue?.briefs || []).filter(brief => !brief.archived);
}

/** The exact thing a brief sends, for promptSha256: text, settings, picture paths and bytes' hashes. */
export function briefFingerprint(brief, referenceHashes = []) {
  const settings = briefSettings(brief);
  return JSON.stringify({ id: brief.id, version: brief.version, target: brief.target, ...settings, referenceHashes });
}

/** The fixed wrapper every model gets: the app's design guide and review wording. */
export function harnessId(contract) {
  return `understory-contract/${contract}`;
}

/** How a run ended. */
export function classifyEnd({ error = null, aborted = false, versions = 0 } = {}) {
  if (aborted) return { status: 'stopped', stopReason: { kind: 'user', message: 'Stopped by the user' } };
  if (error) return { status: 'failed', stopReason: { kind: 'error', message: String(error.message || error) } };
  if (!versions) return { status: 'failed', stopReason: { kind: 'no-version', message: 'The run saved no version' } };
  return { status: 'complete', stopReason: null };
}

/**
 * Automatic checks from what the run produced. `evidence` is
 * { versions, approved, levels: { master: tris, … } | null, buildError }.
 * User checks stay null until a review marks them.
 */
export function evaluateChecks(constraints = [], evidence = {}) {
  return constraints.map(constraint => {
    if (constraint.check === 'probe' && constraint.probe === 'builds-all-levels') {
      const levels = evidence.levels ? Object.keys(evidence.levels).length : 0;
      const met = evidence.versions > 0 && levels === 5 && !evidence.buildError;
      return { id: constraint.id, met, how: 'probe', detail: met ? `all five levels built (${evidence.levels.master} triangles at master)` : (evidence.buildError || `${levels} of 5 levels built`) };
    }
    if (constraint.check === 'probe' && constraint.probe === 'final-review-approved') {
      if (!evidence.versions) return { id: constraint.id, met: false, how: 'probe', detail: 'no reviewed version' };
      return { id: constraint.id, met: !!evidence.approved, how: 'probe', detail: evidence.approved ? 'approved by the building model\'s own review (not blind)' : 'the final review asked for more changes' };
    }
    return { id: constraint.id, met: null, how: constraint.check, detail: 'not checked yet' };
  });
}

const nul = value => (value === undefined || value === '' ? null : value);

export function buildRunRecord({
  runId, app, brief, promptSha256, sentSha256, contract, model, startedAt, finishedAt,
  pausedMs = 0, status, stopReason = null, result = null, checks = [], batchId = null, notes = '',
}) {
  return {
    format: RUN_FORMAT,
    runId,
    app,
    brief: { id: brief.id, version: brief.version, target: brief.target, tier: brief.tier, title: brief.title, frozenAt: brief.frozenAt || null, promptSha256 },
    harness: { id: harnessId(contract), contract, sentSha256 },
    model: {
      providerId: model.providerId,
      providerType: nul(model.providerType),
      providerName: nul(model.providerName),
      modelId: model.modelId,
      agent: model.agent || null,
      eyes: model.eyes || null,
    },
    hardware: model.hardware || null,
    startedAt,
    finishedAt,
    pausedMs: Math.max(0, Math.round(pausedMs || 0)),
    status,
    stopReason,
    // Understory has no token totals of its own; the per-call log is the
    // project's exchanges.json, and Generation Observatory has the telemetry.
    usage: { inputTokens: null, outputTokens: null, costUsd: null, turns: result?.calls ?? null },
    artefacts: result?.projectId ? [`projects/${result.projectId}/project.json`] : [],
    result,
    checks: { consoleErrors: { count: null, first: [] }, constraints: checks },
    batchId,
    notes,
  };
}

/** A later decision about a run: user marks and/or a note. Saved as its own file. */
export function buildReview({ constraints = {}, note = '', rating = null, now = new Date() } = {}) {
  const marks = Object.fromEntries(Object.entries(constraints)
    .filter(([, met]) => met === true || met === false || met === null)
    .map(([id, met]) => [id, met]));
  return { format: REVIEW_FORMAT, at: now.toISOString(), constraints: marks, note: String(note || ''), rating };
}

export const reviewFileName = (now = new Date()) => `review-${now.toISOString().replace(/[:.]/g, '-')}.json`;

/** The run's checks with every later review applied in time order. */
export function effectiveChecks(run, reviews = []) {
  const checks = (run?.checks?.constraints || []).map(check => ({ ...check }));
  for (const review of [...reviews].sort((a, b) => String(a.at).localeCompare(String(b.at)))) {
    for (const [id, met] of Object.entries(review.constraints || {})) {
      const check = checks.find(entry => entry.id === id);
      if (check) Object.assign(check, { met, how: 'user', detail: `marked ${met === null ? 'unchecked' : met ? 'met' : 'not met'} ${review.at.slice(0, 10)}` });
    }
  }
  return checks;
}

/** `{ met, total, unchecked }` over a list of checks. */
export function scoreChecks(checks = []) {
  return {
    met: checks.filter(check => check.met === true).length,
    total: checks.length,
    unchecked: checks.filter(check => check.met === null).length,
  };
}

/** One results-grid cell. A folder with no run.json is a run the page never finished. */
export function summarizeRun(entry) {
  const run = entry.run;
  if (!run) {
    return {
      runId: entry.runId, folder: entry.folder, status: 'interrupted',
      model: entry.started?.model?.modelId || '?', startedAt: entry.started?.startedAt || '', contract: entry.started?.contract ?? null,
      score: null, projectId: entry.started?.projectId || null,
    };
  }
  const checks = effectiveChecks(run, entry.reviews);
  return {
    runId: run.runId,
    folder: entry.folder,
    status: run.status,
    model: run.model?.modelId || '?',
    provider: run.model?.providerId || '',
    startedAt: run.startedAt,
    contract: run.harness?.contract ?? null,
    approved: run.result?.approved ?? null,
    versions: run.result?.versions ?? 0,
    triangles: run.result?.levels?.master ?? null,
    projectId: run.result?.projectId || null,
    checks,
    score: scoreChecks(checks),
  };
}
