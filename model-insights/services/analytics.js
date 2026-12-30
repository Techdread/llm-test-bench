// Pure DOM-free analytics & filtering for Model Insights (Spec 359).
// Every statistic ignores null/missing values (never invents zeros).

export const PALETTE = [
  '#6366f1', '#10b981', '#f59e0b', '#ec4899', '#06b6d4',
  '#a855f7', '#ef4444', '#84cc16', '#f97316', '#14b8a6',
];

export function median(values) {
  const nums = values.filter(v => v != null && Number.isFinite(Number(v))).map(Number).sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

export function mean(values) {
  const nums = values.filter(v => v != null && Number.isFinite(Number(v))).map(Number);
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

export function percentile(values, p) {
  const nums = values.filter(v => v != null && Number.isFinite(Number(v))).map(Number).sort((a, b) => a - b);
  if (!nums.length) return null;
  const idx = Math.min(nums.length - 1, Math.max(0, Math.floor((nums.length - 1) * p)));
  return nums[idx];
}

export const isStopped = (r) => r?.outcome === 'stopped';

/**
 * Runs that count towards averages, medians, rates and trends. A run cut short
 * by a usage limit or service error says nothing about the model, so even when
 * the user chooses to show those runs they only add to run counts.
 */
export const judgedRecords = (records = []) => records.filter(r => !isStopped(r));

export function filterRecords(records = [], filters = {}, now = Date.now()) {
  const {
    appId = 'all',
    model = 'all',
    providerType = 'all',
    machine = 'all',
    days = 0,
    promptSet = 'all',
    ratedOnly = false,
    thoughtOnly = false,
    issuesOnly = false,
    showStopped = false,
    search = '',
  } = filters || {};

  const cutoff = days > 0 ? now - days * 86_400_000 : 0;
  const q = String(search || '').trim().toLowerCase();

  return records.filter((r) => {
    if (!showStopped && isStopped(r)) return false;
    if (appId !== 'all' && r.appId !== appId) return false;
    if (model !== 'all' && r.model !== model && r.modelId !== model) return false;
    if (providerType !== 'all' && r.providerType !== providerType) return false;
    if (machine !== 'all' && r.machine !== machine) return false;
    if (cutoff > 0 && (!r.timestamp || r.timestamp < cutoff)) return false;
    if (promptSet !== 'all' && r.promptSet !== promptSet) return false;
    if (ratedOnly && !(r.rating > 0)) return false;
    if (thoughtOnly && !r.thought) return false;
    if (issuesOnly && r.outcome !== 'error' && r.outcome !== 'truncated') return false;
    if (q) {
      const hay = `${r.title} ${r.subjectSlug} ${r.model} ${r.machine} ${r.prompt}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function sortRecords(records = [], sortBy = 'newest') {
  const list = [...records];
  const numDesc = (fn) => (a, b) => (fn(b) ?? -Infinity) - (fn(a) ?? -Infinity);
  switch (sortBy) {
    case 'rating':   return list.sort(numDesc(r => (r.rating > 0 ? r.rating : null)));
    case 'quality':  return list.sort(numDesc(r => r.qualityScore));
    case 'fastest':  return list.sort(numDesc(r => r.tokensPerSecond));
    case 'thinking': return list.sort(numDesc(r => r.reasoningTokens));
    case 'largest':  return list.sort(numDesc(r => r.outputBytes));
    case 'errors':   return list.sort(numDesc(r => isStopped(r) ? -1 : (r.outcome === 'error' ? 1000 : r.outcome === 'truncated' ? 500 : 0) + (r.consoleErrors || 0)));
    case 'newest':
    default:         return list.sort((a, b) => b.timestamp - a.timestamp);
  }
}

export function facetOptions(records = []) {
  const models = [...new Set(records.map(r => r.model).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const machines = [...new Set(records.map(r => r.machine).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const promptSets = [...new Set(records.map(r => r.promptSet).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const byApp = {};
  for (const r of records) byApp[r.appId] = (byApp[r.appId] || 0) + 1;
  return { models, machines, promptSets, byApp };
}

export function summaryKpis(records = []) {
  const models = new Set(records.map(r => r.model).filter(Boolean));
  const machines = new Set(records.map(r => r.machine).filter(Boolean));
  const judged = judgedRecords(records);
  const rated = judged.filter(r => r.rating > 0);
  const thought = judged.filter(r => r.thought);
  const clean = judged.filter(r => r.outcome === 'clean' || r.outcome === 'healed');

  return {
    total: records.length,
    stoppedCount: records.length - judged.length,
    modelCount: models.size,
    machineCount: machines.size,
    medianTps: median(judged.map(r => r.tokensPerSecond)),
    medianTtftMs: median(judged.map(r => r.ttftMs)),
    medianThinkingTokens: median(thought.map(r => r.reasoningTokens)),
    thoughtRate: judged.length ? thought.length / judged.length : null,
    medianSizeBytes: median(judged.map(r => r.outputBytes)),
    cleanRate: judged.length ? clean.length / judged.length : null,
    avgRating: rated.length ? mean(rated.map(r => r.rating)) : null,
    ratedCount: rated.length,
    avgQuality: mean(judged.map(r => r.qualityScore)),
  };
}

function bucketKey(ts, bucket) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  if (bucket === 'day') return d.toISOString().slice(0, 10);
  if (bucket === 'week') {
    const day = d.getUTCDay() || 7;
    const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 1));
    return monday.toISOString().slice(0, 10);
  }
  return d.toISOString().slice(0, 7); // month
}

function metricValue(r, metric) {
  switch (metric) {
    case 'rating':   return r.rating > 0 ? r.rating : null;
    case 'quality':  return r.qualityScore;
    case 'tps':      return r.tokensPerSecond;
    case 'thinking': return r.reasoningTokens;
    case 'sizeKb':   return r.outputBytes != null ? Number((r.outputBytes / 1024).toFixed(1)) : null;
    case 'passRate': return (r.outcome === 'clean' || r.outcome === 'healed') ? 100 : 0;
    default:         return r.qualityScore;
  }
}

/** Evolution over time: top N models across day/week/month buckets. */
export function evolutionSeries(records = [], { metric = 'quality', bucket = 'month', topN = 6, minSample = 1 } = {}) {
  records = judgedRecords(records);
  const counts = new Map();
  for (const r of records) {
    if (!r.timestamp || metricValue(r, metric) == null) continue;
    counts.set(r.model, (counts.get(r.model) || 0) + 1);
  }
  const topModels = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, topN).map(([m]) => m);
  const topSet = new Set(topModels);

  const buckets = new Set();
  const grid = new Map(); // model -> bucket -> values[]
  for (const r of records) {
    if (!r.timestamp || !topSet.has(r.model)) continue;
    const val = metricValue(r, metric);
    if (val == null) continue;
    const bk = bucketKey(r.timestamp, bucket);
    if (!bk) continue;
    buckets.add(bk);
    if (!grid.has(r.model)) grid.set(r.model, new Map());
    const mMap = grid.get(r.model);
    if (!mMap.has(bk)) mMap.set(bk, []);
    mMap.get(bk).push(val);
  }

  const labels = [...buckets].sort();
  const datasets = topModels.map((model, idx) => {
    const mMap = grid.get(model) || new Map();
    const color = PALETTE[idx % PALETTE.length];
    return {
      label: model,
      borderColor: color,
      backgroundColor: color,
      tension: 0.25,
      spanGaps: true,
      data: labels.map(bk => {
        const vals = mMap.get(bk);
        if (!vals || vals.length < minSample) return null;
        const agg = metric === 'passRate' ? mean(vals) : median(vals);
        return agg != null ? Number(agg.toFixed(1)) : null;
      }),
    };
  });
  return { labels, datasets };
}

/** One point per model: the month it was first run against its average rating, grouped by source type. */
export function firstRunSeries(records = [], { minSample = 1 } = {}) {
  records = judgedRecords(records);
  const NAMES = { local: 'Local models', api: 'Cloud API', 'cli-agent': 'Coding agents' };
  const rows = modelLeaderboard(records, { mergeMachines: true, minSample })
    .filter(r => r.avgRating != null && r.firstAt)
    .map(r => {
      // A model reached several ways counts under the one used most.
      const uses = {};
      for (const rec of records) if (rec.model === r.model) uses[rec.providerType] = (uses[rec.providerType] || 0) + 1;
      const type = Object.entries(uses).sort((a, b) => b[1] - a[1])[0][0];
      return { model: r.model, month: r.firstAt.slice(0, 7), rating: Number(r.avgRating.toFixed(1)), count: r.ratedCount, group: NAMES[type] || 'Other' };
    });
  if (!rows.length) return { labels: [], rows, datasets: [] };
  const labels = [];
  const months = rows.map(r => r.month).sort();
  for (let [y, m] = months[0].split('-').map(Number); ;) {
    const label = `${y}-${String(m).padStart(2, '0')}`;
    labels.push(label);
    if (label >= months.at(-1)) break;
    if (++m > 12) { m = 1; y++; }
  }
  const datasets = [...Object.values(NAMES), 'Other'].map((group, idx) => ({
    label: group,
    backgroundColor: PALETTE[idx] + 'cc',
    borderColor: PALETTE[idx],
    pointRadius: 6,
    pointHoverRadius: 8,
    data: rows.filter(r => r.group === group).map(r => ({ x: r.month, y: r.rating, model: r.model, count: r.count })),
  })).filter(d => d.data.length);
  return { labels, rows, datasets };
}

/** Speed vs Quality scatter (one point per model+machine). */
export function speedVsQualitySeries(records = [], { qualityMetric = 'quality', minSample = 1 } = {}) {
  const board = modelLeaderboard(records, { mergeMachines: false, minSample });
  const byMachine = new Map();
  for (const row of board) {
    const y = qualityMetric === 'rating' ? row.avgRating : row.avgQuality;
    if (row.medianTps == null || y == null) continue;
    if (!byMachine.has(row.machine)) byMachine.set(row.machine, []);
    const kb = row.medianSizeBytes != null ? row.medianSizeBytes / 1024 : 12;
    byMachine.get(row.machine).push({
      x: Number(row.medianTps.toFixed(1)),
      y: Number(y.toFixed(1)),
      r: Math.max(5, Math.min(18, Math.round(4 + Math.sqrt(Math.max(1, kb)) * 1.4))),
      model: row.model,
      machine: row.machine,
      count: row.count,
      sizeKb: row.medianSizeBytes != null ? Number((row.medianSizeBytes / 1024).toFixed(1)) : null,
      thinking: row.medianThinkingTokens,
    });
  }
  const machines = [...byMachine.keys()].sort();
  return {
    datasets: machines.map((machine, idx) => ({
      label: machine,
      backgroundColor: PALETTE[idx % PALETTE.length] + 'aa',
      borderColor: PALETTE[idx % PALETTE.length],
      borderWidth: 1.5,
      data: byMachine.get(machine),
    })),
  };
}

/** Thinking tokens vs quality or output size (individual artefacts, highlighting truncations). */
export function thinkingVsMetricSeries(records = [], { yMetric = 'quality' } = {}) {
  records = judgedRecords(records);
  const normal = [];
  const truncated = [];
  for (const r of records) {
    if (r.reasoningTokens == null || r.reasoningTokens <= 0) continue;
    const y = metricValue(r, yMetric);
    if (y == null) continue;
    const pt = {
      x: r.reasoningTokens,
      y: Number(y.toFixed(1)),
      uid: r.uid,
      title: r.title,
      model: r.model,
      machine: r.machine,
      finishReason: r.finishReason,
    };
    if (r.finishReason === 'length') truncated.push(pt);
    else normal.push(pt);
  }
  const datasets = [];
  if (normal.length) {
    datasets.push({
      label: 'Completed',
      backgroundColor: '#a855f7aa',
      borderColor: '#a855f7',
      pointRadius: 5,
      data: normal,
    });
  }
  if (truncated.length) {
    datasets.push({
      label: 'Hit Max Tokens (length)',
      backgroundColor: '#ef4444cc',
      borderColor: '#ef4444',
      pointRadius: 6,
      pointStyle: 'triangle',
      data: truncated,
    });
  }
  return { datasets };
}

/** Median output size (KB) by top models. */
export function sizeByModelSeries(records = [], { topN = 10 } = {}) {
  records = judgedRecords(records);
  const byModel = new Map();
  for (const r of records) {
    if (r.outputBytes == null) continue;
    if (!byModel.has(r.model)) byModel.set(r.model, []);
    byModel.get(r.model).push(r.outputBytes / 1024);
  }
  const rows = [...byModel.entries()]
    .map(([model, vals]) => ({
      model,
      count: vals.length,
      medianKb: Number(median(vals).toFixed(1)),
      p75Kb: Number(percentile(vals, 0.75).toFixed(1)),
    }))
    .sort((a, b) => b.medianKb - a.medianKb)
    .slice(0, topN);

  return {
    labels: rows.map(r => r.model),
    rows,
    datasets: [
      { label: 'Median KB', backgroundColor: '#06b6d4cc', borderColor: '#06b6d4', borderWidth: 1, data: rows.map(r => r.medianKb) },
      { label: 'p75 KB', backgroundColor: '#6366f188', borderColor: '#6366f1', borderWidth: 1, data: rows.map(r => r.p75Kb) },
    ],
  };
}

/** Compare local machines & remote providers on speed and quality. */
export function machineComparisonSeries(records = []) {
  records = judgedRecords(records);
  const byMachine = new Map();
  for (const r of records) {
    if (!byMachine.has(r.machine)) byMachine.set(r.machine, []);
    byMachine.get(r.machine).push(r);
  }
  const rows = [...byMachine.entries()].map(([machine, list]) => ({
    machine,
    count: list.length,
    medianTps: median(list.map(r => r.tokensPerSecond)),
    medianTtftSec: (() => { const m = median(list.map(r => r.ttftMs)); return m != null ? Number((m / 1000).toFixed(2)) : null; })(),
    avgQuality: mean(list.map(r => r.qualityScore)),
  })).sort((a, b) => (b.medianTps ?? -1) - (a.medianTps ?? -1));

  return {
    labels: rows.map(r => r.machine),
    rows,
    datasets: [
      { label: 'Median tok/s', backgroundColor: '#10b981cc', data: rows.map(r => r.medianTps != null ? Number(r.medianTps.toFixed(1)) : null) },
      { label: 'Avg quality (0–100)', backgroundColor: '#6366f1aa', data: rows.map(r => r.avgQuality != null ? Math.round(r.avgQuality) : null) },
    ],
  };
}

/** Stacked reliability breakdown per model. */
export function reliabilityByModelSeries(records = [], { topN = 10 } = {}) {
  const byModel = new Map();
  for (const r of records) {
    if (!byModel.has(r.model)) byModel.set(r.model, { clean: 0, healed: 0, truncated: 0, error: 0, stopped: 0, total: 0 });
    const entry = byModel.get(r.model);
    entry[r.outcome] = (entry[r.outcome] || 0) + 1;
    entry.total++;
  }
  const rows = [...byModel.entries()]
    .map(([model, c]) => ({ model, ...c }))
    .sort((a, b) => b.total - a.total)
    .slice(0, topN);

  return {
    labels: rows.map(r => r.model),
    rows,
    datasets: [
      { label: 'Clean pass', backgroundColor: '#10b981', data: rows.map(r => r.clean) },
      { label: 'Healed / repaired', backgroundColor: '#3b82f6', data: rows.map(r => r.healed) },
      { label: 'Truncated (length)', backgroundColor: '#f59e0b', data: rows.map(r => r.truncated) },
      { label: 'Error / invalid', backgroundColor: '#ef4444', data: rows.map(r => r.error) },
      ...(rows.some(r => r.stopped) ? [{ label: 'Stopped early (not the model)', backgroundColor: '#94a3b8', data: rows.map(r => r.stopped) }] : []),
    ],
  };
}

/** Models & Machines leaderboard rows. An average of fewer than `minSample` values is left null. */
export function modelLeaderboard(records = [], { mergeMachines = false, minSample = 1 } = {}) {
  const average = values => (values.filter(v => v != null).length >= minSample ? mean(values) : null);
  const groups = new Map();
  for (const r of records) {
    const key = mergeMachines
      ? r.model
      : `${r.model}\u0000${r.machine}\u0000${r.quantization || ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }

  return [...groups.entries()].map(([key, list]) => {
    const first = list[0];
    const apps = [...new Set(list.map(r => r.appId))];
    const machines = [...new Set(list.map(r => r.machine))];
    const judged = judgedRecords(list);
    const rated = judged.filter(r => r.rating > 0);
    const thought = judged.filter(r => r.thought);
    const clean = judged.filter(r => r.outcome === 'clean' || r.outcome === 'healed');
    const truncated = judged.filter(r => r.outcome === 'truncated');
    const sortedTs = list.map(r => r.timestamp).filter(Boolean).sort((a, b) => a - b);

    return {
      key,
      model: first.model,
      modelId: first.modelId,
      machine: mergeMachines ? (machines.length > 1 ? `${machines.length} machines` : machines[0]) : first.machine,
      gpu: first.gpu,
      quantization: mergeMachines ? null : first.quantization,
      providerType: first.providerType,
      apps,
      count: list.length,
      stoppedCount: list.length - judged.length,
      firstAt: sortedTs.length ? new Date(sortedTs[0]).toISOString() : '',
      lastAt: sortedTs.length ? new Date(sortedTs.at(-1)).toISOString() : '',
      medianTps: median(judged.map(r => r.tokensPerSecond)),
      medianTtftMs: median(judged.map(r => r.ttftMs)),
      thoughtRate: judged.length ? thought.length / judged.length : null,
      medianThinkingTokens: median(thought.map(r => r.reasoningTokens)),
      medianSizeBytes: median(judged.map(r => r.outputBytes)),
      cleanRate: judged.length ? clean.length / judged.length : null,
      truncatedRate: judged.length ? truncated.length / judged.length : null,
      avgRating: average(rated.map(r => r.rating)),
      ratedCount: rated.length,
      avgQuality: average(judged.map(r => r.qualityScore)),
    };
  }).sort((a, b) => b.count - a.count);
}

/** Prompts/subjects that have been run at least twice (for side-by-side & chronological evolution). */
export function samePromptGroups(records = []) {
  const byKey = new Map();
  for (const r of records) {
    const key = `${r.appId}::${r.subjectSlug}`;
    if (!byKey.has(key)) {
      byKey.set(key, {
        key,
        appId: r.appId,
        appLabel: r.appLabel,
        appIcon: r.appIcon,
        appColor: r.appColor,
        subjectSlug: r.subjectSlug,
        title: r.title,
        prompt: r.prompt,
        items: [],
      });
    }
    byKey.get(key).items.push(r);
  }
  return [...byKey.values()]
    .filter(g => g.items.length >= 2)
    .map(g => ({
      ...g,
      items: g.items.sort((a, b) => a.timestamp - b.timestamp),
      modelCount: new Set(g.items.map(i => i.model)).size,
    }))
    .sort((a, b) => b.items.length - a.items.length || a.title.localeCompare(b.title));
}
