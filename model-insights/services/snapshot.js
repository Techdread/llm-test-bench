// The bundled results snapshot the public site opens with (built by
// tools/model-insights-snapshot.mjs). A visitor has no data folder, so without
// it the dashboard would be empty.
//
// The file is columnar: `columns` names the fields, `rows` holds one array per
// result, and text fields listed in `dictionaries` are stored as an index. It
// carries numbers and public names only: no prompts, notes, traces or machine
// names. Results that are also published in the site's showcase have a
// `showcaseId` and can be played through the source app's own player.

import { appMeta } from './apps.js';
import { classifyOutcome, computeQuality } from './normalize.js';

export const SNAPSHOT_FORMAT = 'model-insights-snapshot';
export const SNAPSHOT_URL = new URL('../snapshot/results.json', import.meta.url).href;

/** Fewer results than this behind an average or a trend point, and it is not shown. */
export const SNAPSHOT_MIN_SAMPLE = 5;

const orNull = (v) => (v === undefined || v === '' ? null : v);

export function expandSnapshot(doc) {
  if (doc?.format !== SNAPSHOT_FORMAT || !Array.isArray(doc.rows)) throw new Error('Not a Model Insights snapshot');
  const { columns, dictionaries = {} } = doc;
  return doc.rows.map((row, index) => {
    const raw = {};
    columns.forEach((name, i) => {
      const value = row[i];
      raw[name] = dictionaries[name] && value != null ? dictionaries[name][value] : value;
    });
    const app = appMeta(raw.appId);
    const record = {
      uid: raw.showcaseId ? `showcase::${raw.showcaseId}` : `${raw.appId}::result-${index}`,
      appId: raw.appId,
      appLabel: app.label,
      appShort: app.short,
      appColor: app.color,
      appIcon: app.icon,
      artefactId: raw.showcaseId || `result-${index}`,
      subjectSlug: raw.subject,
      title: raw.title,
      prompt: '',
      promptSet: raw.promptSet || 'core',
      createdAt: raw.day || '',
      timestamp: raw.day ? Date.parse(`${raw.day}T12:00:00Z`) || 0 : 0,
      batchId: '',
      groupId: '',
      openInAppHref: raw.showcaseId ? `../${raw.appId}/#/showcase/${encodeURIComponent(raw.showcaseId)}` : `../${raw.appId}/`,
      status: 'saved',
      model: raw.model,
      modelId: raw.model,
      providerId: '',
      providerType: raw.providerType || 'unknown',
      machine: raw.source || 'Not recorded',
      gpu: null,
      quantization: orNull(raw.quant),
      contextLength: null,
      runtime: null,
      agentId: null,
      effort: orNull(raw.effort),
      paramsLabel: null,
      tokensPerSecond: orNull(raw.tokensPerSecond),
      ttftMs: orNull(raw.ttftMs),
      thinkingMs: null,
      durationMs: orNull(raw.durationMs),
      promptTokens: null,
      completionTokens: orNull(raw.completionTokens),
      reasoningTokens: orNull(raw.reasoningTokens),
      reasoningTokensEstimated: !!raw.reasoningEstimated,
      thought: !!raw.thought,
      finishReason: orNull(raw.finishReason),
      costUsd: null,
      turns: orNull(raw.turns),
      hasThinking: false,
      statsSource: null,
      outputBytes: orNull(raw.outputBytes),
      fileCount: raw.fileCount || 1,
      complexity: { svgElements: orNull(raw.svgElements), meshTriangles: null, meshLodCount: null, linesOfCode: null },
      rating: raw.rating || 0,
      autoScore: orNull(raw.autoScore),
      verifiedStatus: orNull(raw.verifiedStatus),
      validationOk: raw.validationOk == null ? null : !!raw.validationOk,
      consoleErrors: orNull(raw.consoleErrors),
      healed: !!raw.healed,
      repairRounds: raw.repairRounds || 0,
      motionMoves: raw.motionMoves == null ? null : !!raw.motionMoves,
      constraintsMet: orNull(raw.constraintsMet),
      constraintsTotal: orNull(raw.constraintsTotal),
      hasPreview: !!raw.showcaseId,
      hasThumbnail: false,
      notes: '',
      showcaseId: raw.showcaseId || null,
      _ref: null,
    };
    // The composite score counts "it is valid" as 100, so a result nobody has
    // rated would top the chart. In public it needs a rating behind it.
    const q = record.rating > 0 ? computeQuality(record) : { score: null, breakdown: [] };
    record.qualityScore = q.score;
    record.qualityBreakdown = q.breakdown;
    record.outcome = classifyOutcome(record);
    return record;
  });
}

export async function loadSnapshot({ url = SNAPSHOT_URL, fetchImpl = globalThis.fetch } = {}) {
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`Could not load the results snapshot (${res.status})`);
  const doc = await res.json();
  return { records: expandSnapshot(doc), about: doc.about || {}, generatedAt: doc.generatedAt || '' };
}

/** Where a published result plays: its own app, showing only the piece. */
export function showcaseFrameSrc(record) {
  return `../${record.appId}/?frame=holodeck#/showcase/${encodeURIComponent(record.showcaseId)}`;
}
