// Shared theme-aware Chart.js wrapper card.
// Expects vendored Chart.js (`shared/lib/chart.js/4.6.2/chart.umd.min.js`) on `window.Chart`.
// Syncs axis/grid/legend colours with base.css variables, offers a Table toggle,
// and gracefully falls back to an empty message when no data points exist.

import { html } from 'htm/preact';
import { useEffect, useRef, useState } from 'preact/hooks';

let stylesInjected = false;
function ensureStyles() {
  if (stylesInjected || typeof document === 'undefined') return;
  stylesInjected = true;
  const style = document.createElement('style');
  style.dataset.owner = 'shared-chart-card';
  style.textContent = `
.chart-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border: 1px solid var(--border-color, #334155);
  border-radius: 10px;
  background: var(--bg-secondary, #1e293b);
  min-width: 0;
}
.chart-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}
.chart-card-titles { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.chart-card-title { font-size: 13px; font-weight: 600; color: var(--text-primary, #f8fafc); display: flex; align-items: center; gap: 6px; }
.chart-card-title i { color: var(--accent, #3b82f6); }
.chart-card-sub { font-size: 11px; color: var(--text-muted, #94a3b8); }
.chart-card-actions { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.chart-card-stage { position: relative; width: 100%; height: 240px; min-height: 180px; }
.chart-card-empty {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: var(--text-muted, #94a3b8);
  font-size: 12px;
  text-align: center;
  padding: 12px;
}
.chart-card-table-wrap {
  max-height: 240px;
  overflow: auto;
  border: 1px solid var(--border-color, #334155);
  border-radius: 6px;
}
.chart-card-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.chart-card-table th, .chart-card-table td {
  padding: 5px 8px;
  border-bottom: 1px solid var(--border-color, #334155);
  text-align: left;
  white-space: nowrap;
}
.chart-card-table th {
  position: sticky;
  top: 0;
  background: var(--bg-tertiary, #273449);
  color: var(--text-secondary, #cbd5e1);
  font-weight: 600;
}
`;
  document.head.appendChild(style);
}

function readThemePalette() {
  const styles = typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement) : null;
  const pick = (name, fallback) => styles?.getPropertyValue(name)?.trim() || fallback;
  return {
    text: pick('--text-secondary', '#cbd5e1'),
    muted: pick('--text-muted', '#94a3b8'),
    grid: pick('--border-color', 'rgba(148,163,184,0.18)'),
    bg: pick('--bg-primary', '#0f172a'),
  };
}

export function ChartCard({
  title,
  subtitle = '',
  icon = 'fa-chart-line',
  config = null,
  theme = 'dark',
  height = 240,
  emptyText = 'No data matches the current filters.',
  controls = null,
  tableColumns = null,
  tableRows = null,
  onPointClick = null,
}) {
  ensureStyles();
  const canvasRef = useRef(null);
  const chartRef = useRef(null);
  const [showTable, setShowTable] = useState(false);

  const hasChart = !!(config && config.data && Array.isArray(config.data.datasets)
    && config.data.datasets.some(ds => Array.isArray(ds.data) && ds.data.length > 0));
  const canTable = Array.isArray(tableColumns) && Array.isArray(tableRows) && tableRows.length > 0;

  useEffect(() => {
    if (showTable || !hasChart || !canvasRef.current || !window.Chart) {
      chartRef.current?.destroy?.();
      chartRef.current = null;
      return undefined;
    }
    const pal = readThemePalette();
    const baseOptions = config.options || {};
    const mergedScales = {};
    for (const [axis, axisCfg] of Object.entries(baseOptions.scales || {})) {
      mergedScales[axis] = {
        ...axisCfg,
        ticks: { color: pal.muted, ...(axisCfg.ticks || {}) },
        grid: { color: pal.grid, ...(axisCfg.grid || {}) },
        title: axisCfg.title ? { color: pal.text, ...axisCfg.title } : undefined,
      };
    }

    const mergedConfig = {
      ...config,
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 180 },
        ...baseOptions,
        plugins: {
          legend: { labels: { color: pal.text, boxWidth: 10, font: { size: 11 } }, ...(baseOptions.plugins?.legend || {}) },
          tooltip: {
            backgroundColor: pal.bg,
            titleColor: pal.text,
            bodyColor: pal.text,
            borderColor: pal.grid,
            borderWidth: 1,
            ...(baseOptions.plugins?.tooltip || {}),
          },
          ...(baseOptions.plugins || {}),
        },
        ...(Object.keys(mergedScales).length ? { scales: mergedScales } : {}),
        ...(onPointClick ? {
          onClick: (_event, elements, chart) => {
            if (!elements?.length) return;
            const first = elements[0];
            const ds = chart.data.datasets[first.datasetIndex];
            const raw = ds?.data?.[first.index];
            onPointClick({ datasetIndex: first.datasetIndex, index: first.index, dataset: ds, raw });
          },
        } : {}),
      },
    };

    chartRef.current?.destroy?.();
    chartRef.current = new window.Chart(canvasRef.current.getContext('2d'), mergedConfig);
    return () => {
      chartRef.current?.destroy?.();
      chartRef.current = null;
    };
  }, [config, theme, showTable, hasChart, onPointClick]);

  return html`
    <section class="chart-card">
      <div class="chart-card-head">
        <div class="chart-card-titles">
          <div class="chart-card-title"><i class=${`fa-solid ${icon}`}></i> ${title}</div>
          ${subtitle && html`<div class="chart-card-sub">${subtitle}</div>`}
        </div>
        <div class="chart-card-actions">
          ${controls}
          ${canTable && html`
            <button type="button" class="btn btn-xs" onClick=${() => setShowTable(v => !v)} title=${showTable ? 'Show chart' : 'Show data table'}>
              <i class=${`fa-solid ${showTable ? 'fa-chart-column' : 'fa-table'}`}></i>
              ${showTable ? 'Chart' : 'Table'}
            </button>
          `}
        </div>
      </div>

      ${showTable && canTable
        ? html`
          <div class="chart-card-table-wrap">
            <table class="chart-card-table">
              <thead>
                <tr>${tableColumns.map(col => html`<th key=${col.key}>${col.label}</th>`)}</tr>
              </thead>
              <tbody>
                ${tableRows.map((row, idx) => html`
                  <tr key=${row.key || idx}>
                    ${tableColumns.map(col => html`<td key=${col.key}>${col.render ? col.render(row) : (row[col.key] ?? '—')}</td>`)}
                  </tr>
                `)}
              </tbody>
            </table>
          </div>
        `
        : html`
          <div class="chart-card-stage" style=${{ height: `${height}px` }}>
            ${hasChart
              ? html`<canvas ref=${canvasRef} aria-label=${title}></canvas>`
              : html`<div class="chart-card-empty"><i class="fa-solid fa-chart-simple"></i><span>${emptyText}</span></div>`}
          </div>
        `}
    </section>
  `;
}
