// report — turn host-lane and browser-lane run results into things people read:
// a summary table, a run-info line, histogram charts (Vega-Lite) and plain text
// for models. DOM-free; used by Notebook Lab cells and (phase 3) Forge panes.

const round = (value) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return value;
  if (Math.abs(value) >= 100) return Math.round(value * 10) / 10;
  return Math.round(value * 1000) / 1000;
};

/** Summary rows: [metric, median, min, max, spread %, unit, runs]. */
export function summaryTable(summary = []) {
  const rows = summary.map(m => [m.metric, round(m.median), round(m.min), round(m.max), m.spreadPercent, m.unit || '', m.n]);
  return { type: 'table', role: 'metrics', columns: ['metric', 'median', 'min', 'max', 'spread %', 'unit', 'runs'], rows, total: rows.length };
}

/** A Vega-Lite step chart of one histogram ({histogram, unit, count, buckets: [[floor, count]]}). */
export function histogramSpec(histogram, { title } = {}) {
  const values = (histogram.buckets || []).map(([floor, count]) => ({ value: Math.max(floor, 1), count }));
  const unit = histogram.unit || '';
  return {
    $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
    title: title || `${histogram.histogram}: ${histogram.count} samples`,
    width: 'container',
    height: 160,
    data: { values },
    mark: { type: 'bar', tooltip: true, width: 3 },
    encoding: {
      x: { field: 'value', type: 'quantitative', scale: { type: 'log' }, title: unit ? `latency (${unit}, log scale)` : 'value (log scale)' },
      // symlog: a tail of single slow events (what matters in trading) stays visible next to millions of fast ones.
      y: { field: 'count', type: 'quantitative', scale: { type: 'symlog' }, title: 'samples (symlog)' },
    },
  };
}

/** One line saying where and how a host run happened. */
export function runInfoText(result, build = null) {
  if (!result) return '';
  const m = result.machine || {};
  const parts = [];
  parts.push(result.lane === 'jvm-host' ? 'JVM on this machine' : 'native on this machine');
  if (build?.lane === 'native-host' && build.flags) parts.push(`${build.flags.opt} ${build.flags.march} ${build.flags.cxxStd}`);
  if (result.lane === 'jvm-host' && result.jvmFlags?.length) parts.push(result.jvmFlags.join(' '));
  if (m.pool?.length) parts.push(`pinned to CPUs ${m.pool.join(',')}`);
  parts.push(`1 cold + ${result.repeatsDone ?? 0} timed run${result.repeatsDone === 1 ? '' : 's'}`);
  if (result.deterministic === false) parts.push(`output DIFFERED between runs (first at run ${result.firstDifferentRepeat})`);
  if (m.cpuModel) parts.push(m.cpuModel);
  const lines = [parts.join(' · ')];
  for (const warning of result.warnings || []) lines.push(`note: ${warning}`);
  if (result.lane === 'jvm-host') lines.push('note: each run is a fresh JVM, so the cold run includes JIT warm-up; warm up inside the program before timing (Lab.warmup).');
  return lines.join('\n');
}

/** Plain-text report for a model's run_project. */
export function describeHostRun(result, build = null) {
  if (!result) return 'no run';
  if (result.error) return `RUN FAILED: ${result.error}`;
  const lines = [runInfoText(result, build)];
  const last = result.runs?.length ? result.runs[result.runs.length - 1] : result.cold;
  if (last?.stdout) lines.push('stdout (last run):', last.stdout.trimEnd().split('\n').slice(0, 40).map(l => `  ${l}`).join('\n'));
  if (last?.stderr) lines.push('stderr (last run):', last.stderr.trimEnd().split('\n').slice(-20).map(l => `  ${l}`).join('\n'));
  if (result.summary?.length) {
    lines.push('metrics (median across timed runs, spread = (max−min)/median):');
    for (const m of result.summary) lines.push(`  ${m.metric} = ${round(m.median)}${m.unit ? ` ${m.unit}` : ''} (min ${round(m.min)}, max ${round(m.max)}, spread ${m.spreadPercent}%)`);
  }
  if (result.coldMetrics?.length) lines.push(`cold run: ${result.coldMetrics.map(m => `${m.metric}=${round(m.value)}`).join(', ')}`);
  return lines.join('\n');
}
