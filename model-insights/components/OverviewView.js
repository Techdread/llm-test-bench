import { html } from 'htm/preact';
import { useMemo, useState } from 'preact/hooks';
import { ChartCard } from '../../shared/components/ChartCard.js';
import { formatBytes } from '../../shared/services/artefact-telemetry.js';
import {
  evolutionSeries,
  firstRunSeries,
  machineComparisonSeries,
  reliabilityByModelSeries,
  sizeByModelSeries,
  speedVsQualitySeries,
  summaryKpis,
  thinkingVsMetricSeries,
} from '../services/analytics.js';

// `snapshot`: showing the public site's bundled results. Averages then need a
// minimum sample, and `mixedApps` warns that sizes from different apps are mixed.
export function OverviewView({ records, theme, onInspectArtefact, onFilterModel, onFilterMachine, snapshot = false, minSample = 1, mixedApps = false }) {
  const [evoMetric, setEvoMetric] = useState(snapshot ? 'firstRun' : 'quality');
  const [evoBucket, setEvoBucket] = useState('month');
  const [paretoY, setParetoY] = useState(snapshot ? 'rating' : 'quality');
  const [thinkY, setThinkY] = useState('quality');

  const kpis = useMemo(() => summaryKpis(records), [records]);
  const evo = useMemo(() => evolutionSeries(records, { metric: evoMetric, bucket: evoBucket, minSample }), [records, evoMetric, evoBucket, minSample]);
  const byFirstRun = evoMetric === 'firstRun';
  const firstRun = useMemo(() => (byFirstRun ? firstRunSeries(records, { minSample }) : null), [records, byFirstRun, minSample]);
  const pareto = useMemo(() => speedVsQualitySeries(records, { qualityMetric: paretoY, minSample }), [records, paretoY, minSample]);
  const thinking = useMemo(() => thinkingVsMetricSeries(records, { yMetric: thinkY }), [records, thinkY]);
  const sizes = useMemo(() => sizeByModelSeries(records), [records]);
  const machines = useMemo(() => machineComparisonSeries(records), [records]);
  const reliability = useMemo(() => reliabilityByModelSeries(records), [records]);

  const evoConfig = useMemo(() => (firstRun ? {
    type: 'scatter',
    data: { labels: firstRun.labels, datasets: firstRun.datasets },
    options: {
      scales: {
        x: { type: 'category', labels: firstRun.labels, offset: true, title: { display: true, text: 'Month first run' } },
        y: { min: 0, max: 10, title: { display: true, text: 'Average rating (0–10)' } },
      },
      plugins: { tooltip: { callbacks: { label: ({ raw = {} }) => `${raw.model}: ★${raw.y} (${raw.count} rated)` } } },
    },
  } : {
    type: 'line',
    data: { labels: evo.labels, datasets: evo.datasets },
    options: {
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { title: { display: false } },
        y: { beginAtZero: evoMetric !== 'rating', title: { display: true, text: evoMetric } },
      },
    },
  }), [evo, evoMetric, firstRun]);

  const paretoConfig = useMemo(() => ({
    type: 'bubble',
    data: { datasets: pareto.datasets },
    options: {
      scales: {
        x: { title: { display: true, text: 'Median tokens/s' }, beginAtZero: true },
        y: { title: { display: true, text: paretoY === 'rating' ? 'Avg Rating (0–10)' : 'Avg Quality (0–100)' }, beginAtZero: true },
      },
      plugins: {
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const p = ctx.raw || {};
              return `${p.model} (${p.machine}): ${p.x} tok/s, ${paretoY === 'rating' ? `★${p.y}` : `Q=${p.y}`}${p.sizeKb != null ? `, ${p.sizeKb} KB` : ''} (n=${p.count})`;
            },
          },
        },
      },
    },
  }), [pareto, paretoY]);

  const thinkingConfig = useMemo(() => ({
    type: 'scatter',
    data: { datasets: thinking.datasets },
    options: {
      scales: {
        x: { title: { display: true, text: 'Thinking tokens' }, beginAtZero: true },
        y: { title: { display: true, text: thinkY === 'sizeKb' ? 'Output size (KB)' : thinkY === 'rating' ? 'Rating (0–10)' : 'Quality (0–100)' }, beginAtZero: true },
      },
      plugins: {
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const p = ctx.raw || {};
              return `${p.title} · ${p.model}: ${p.x} think tok → ${p.y}${p.finishReason === 'length' ? ' [TRUNCATED]' : ''}`;
            },
          },
        },
      },
    },
  }), [thinking, thinkY]);

  const sizeConfig = useMemo(() => ({
    type: 'bar',
    data: { labels: sizes.labels, datasets: sizes.datasets },
    options: {
      indexAxis: 'y',
      scales: { x: { title: { display: true, text: 'Output size (KB)' }, beginAtZero: true } },
    },
  }), [sizes]);

  const machineConfig = useMemo(() => ({
    type: 'bar',
    data: { labels: machines.labels, datasets: machines.datasets },
    options: {
      scales: { y: { beginAtZero: true } },
    },
  }), [machines]);

  const reliabilityConfig = useMemo(() => ({
    type: 'bar',
    data: { labels: reliability.labels, datasets: reliability.datasets },
    options: {
      indexAxis: 'y',
      scales: { x: { stacked: true, beginAtZero: true }, y: { stacked: true } },
    },
  }), [reliability]);

  return html`
    <div class="overview-view">
      <div class="kpi-strip">
        <div class="kpi-card">
          <span class="kpi-label">Artefacts</span>
          <strong class="kpi-value">${kpis.total.toLocaleString()}</strong>
          <span class="kpi-sub">${kpis.modelCount} models · ${kpis.machineCount} ${snapshot ? 'ways of running them' : 'machines'}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Median Speed</span>
          <strong class="kpi-value">${kpis.medianTps != null ? `${kpis.medianTps.toFixed(1)}` : '—'}</strong>
          <span class="kpi-sub">${kpis.medianTtftMs != null ? `tok/s · ${(kpis.medianTtftMs / 1000).toFixed(1)}s TTFT` : 'tokens/s'}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Thinking</span>
          <strong class="kpi-value">${kpis.medianThinkingTokens != null ? Math.round(kpis.medianThinkingTokens).toLocaleString() : '—'}</strong>
          <span class="kpi-sub">${kpis.thoughtRate != null ? `med tok · ${Math.round(kpis.thoughtRate * 100)}% thought` : 'no thinking data'}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Median Size</span>
          <strong class="kpi-value">${formatBytes(kpis.medianSizeBytes)}</strong>
          <span class="kpi-sub">output artefact size</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Clean Pass Rate</span>
          <strong class="kpi-value">${kpis.cleanRate != null ? `${Math.round(kpis.cleanRate * 100)}%` : '—'}</strong>
          <span class="kpi-sub">${kpis.stoppedCount > 0 ? `${kpis.stoppedCount.toLocaleString()} stopped early, not counted` : 'no runtime / length fail'}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Avg Rating</span>
          <strong class="kpi-value">${kpis.avgRating != null ? `★ ${kpis.avgRating.toFixed(1)}` : (kpis.avgQuality != null ? `${Math.round(kpis.avgQuality)}/100` : '—')}</strong>
          <span class="kpi-sub">${kpis.ratedCount > 0 ? `${kpis.ratedCount} rated (0–10)` : 'composite quality'}</span>
        </div>
      </div>

      <div class="charts-grid">
        <${ChartCard}
          title="Model Evolution Over Time"
          subtitle=${byFirstRun ? `Each model’s average rating, by the month it was first run${minSample > 1 ? ` · ${minSample}+ ratings each` : ''}` : snapshot ? `Six most-used models · a point needs ${minSample}+ results` : 'Track how top models progress across releases and dates'}
          icon="fa-chart-line"
          theme=${theme}
          config=${evoConfig}
          emptyText="Need dated artefacts with this metric to plot a trend."
          tableColumns=${firstRun ? [{ key: 'model', label: 'Model' }, { key: 'month', label: 'First run' }, { key: 'rating', label: 'Avg ★' }, { key: 'count', label: 'Rated' }] : null}
          tableRows=${firstRun ? firstRun.rows : null}
          controls=${html`
            <select class="form-input chart-select" aria-label="Evolution metric" value=${evoMetric} onChange=${e => setEvoMetric(e.target.value)}>
              <option value="quality">Quality (0–100)</option>
              <option value="rating">User rating</option>
              <option value="firstRun">Rating by first run</option>
              <option value="tps">Speed (tok/s)</option>
              <option value="thinking">Thinking tokens</option>
              <option value="sizeKb">Output size (KB)</option>
              <option value="passRate">Pass rate (%)</option>
            </select>
            ${!byFirstRun && html`<select class="form-input chart-select" aria-label="Evolution time step" value=${evoBucket} onChange=${e => setEvoBucket(e.target.value)}>
              <option value="day">Daily</option>
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
            </select>`}
          `}
        />

        <${ChartCard}
          title="Speed vs Quality (Pareto)"
          subtitle=${snapshot ? `Bubble size = median output KB · ${minSample}+ rated results each` : 'Bubble size = median output KB · click a model to inspect'}
          icon="fa-bolt"
          theme=${theme}
          config=${paretoConfig}
          emptyText="Need artefacts with both tok/s and quality/rating signals."
          controls=${html`
            <select class="form-input chart-select" aria-label="Vertical axis for speed chart" value=${paretoY} onChange=${e => setParetoY(e.target.value)}>
              <option value="quality">Quality (0–100)</option>
              <option value="rating">User rating</option>
            </select>
          `}
          onPointClick=${({ raw }) => { if (raw?.model) onFilterModel?.(raw.model); }}
        />

        <${ChartCard}
          title="Thinking Tokens vs Outcome"
          subtitle=${snapshot ? 'One point per result · red triangles hit Max Tokens' : 'Click any point to open & play it · red triangles hit Max Tokens'}
          icon="fa-brain"
          theme=${theme}
          config=${thinkingConfig}
          emptyText="No artefacts with reported or estimated thinking tokens in this slice."
          controls=${html`
            <select class="form-input chart-select" aria-label="Vertical axis for thinking chart" value=${thinkY} onChange=${e => setThinkY(e.target.value)}>
              <option value="quality">Quality (0–100)</option>
              <option value="rating">User rating</option>
              <option value="sizeKb">Output size (KB)</option>
            </select>
          `}
          onPointClick=${({ raw }) => { if (raw?.uid) onInspectArtefact?.(raw.uid); }}
        />

        <${ChartCard}
          title="Output Size by Model"
          subtitle=${mixedApps ? 'Median and p75 KB · mixes apps: pick one above for a fair comparison' : 'Median and p75 artefact size (KB)'}
          icon="fa-file-code"
          theme=${theme}
          config=${sizeConfig}
          emptyText="No artefact sizes recorded yet."
          tableColumns=${[
            { key: 'model', label: 'Model' },
            { key: 'count', label: 'N' },
            { key: 'medianKb', label: 'Median KB' },
            { key: 'p75Kb', label: 'p75 KB' },
          ]}
          tableRows=${sizes.rows}
          onPointClick=${({ index }) => { if (sizes.labels[index]) onFilterModel?.(sizes.labels[index]); }}
        />

        <${ChartCard}
          title=${snapshot ? 'Ways of Running Models' : 'Machines & Providers'}
          subtitle="Compare local GPUs/hosts against CLI agents and cloud APIs"
          icon="fa-server"
          theme=${theme}
          config=${machineConfig}
          emptyText="No machine provenance data yet."
          tableColumns=${[
            { key: 'machine', label: 'Machine / Provider' },
            { key: 'count', label: 'Artefacts' },
            { key: 'medianTps', label: 'Med tok/s', render: r => (r.medianTps != null ? r.medianTps.toFixed(1) : '—') },
            { key: 'medianTtftSec', label: 'Med TTFT (s)', render: r => (r.medianTtftSec != null ? `${r.medianTtftSec}s` : '—') },
            { key: 'avgQuality', label: 'Avg Quality', render: r => (r.avgQuality != null ? Math.round(r.avgQuality) : '—') },
          ]}
          tableRows=${machines.rows}
          onPointClick=${({ index }) => { if (machines.labels[index]) onFilterMachine?.(machines.labels[index]); }}
        />

        <${ChartCard}
          title="Reliability & Outcomes"
          subtitle="Clean pass vs healed/repaired vs truncated vs errors"
          icon="fa-shield-check"
          theme=${theme}
          config=${reliabilityConfig}
          emptyText="No artefacts in this slice."
          tableColumns=${[
            { key: 'model', label: 'Model' },
            { key: 'clean', label: 'Clean' },
            { key: 'healed', label: 'Healed' },
            { key: 'truncated', label: 'Truncated' },
            { key: 'error', label: 'Error' },
          ]}
          tableRows=${reliability.rows}
          onPointClick=${({ index }) => { if (reliability.labels[index]) onFilterModel?.(reliability.labels[index]); }}
        />
      </div>
    </div>
  `;
}
