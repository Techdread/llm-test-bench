// Export current Model Insights filtered slice to Notebook Lab (append-only).

import { formatBytes } from '../../shared/services/artefact-telemetry.js';
import { modelLeaderboard, summaryKpis } from './analytics.js';

export function buildNotebookCells({ records, filters }) {
  const kpis = summaryKpis(records);
  const board = modelLeaderboard(records, { mergeMachines: false });

  const table = [
    '| Model | Machine | Runs | Med tok/s | Med Think tok | Med Size | Clean % | Avg ★ | Quality |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|',
    ...board.map(r => `| ${r.model} | ${r.machine} | ${r.count} | ${r.medianTps != null ? r.medianTps.toFixed(1) : '—'} | ${r.medianThinkingTokens != null ? Math.round(r.medianThinkingTokens) : '—'} | ${formatBytes(r.medianSizeBytes)} | ${r.cleanRate != null ? `${Math.round(r.cleanRate * 100)}%` : '—'} | ${r.avgRating != null ? r.avgRating.toFixed(1) : '—'} | ${r.avgQuality != null ? Math.round(r.avgQuality) : '—'} |`),
  ].join('\n');

  const scatterRows = board
    .filter(r => r.medianTps != null && (r.avgQuality != null || r.avgRating != null))
    .map(r => ({
      model: r.model,
      machine: r.machine,
      tps: Number(r.medianTps.toFixed(1)),
      quality: r.avgQuality != null ? Math.round(r.avgQuality) : Math.round(r.avgRating * 10),
      sizeKb: r.medianSizeBytes != null ? Number((r.medianSizeBytes / 1024).toFixed(1)) : 10,
    }));

  return [
    {
      kind: 'md',
      source: `## Model Insights Snapshot\n\n${kpis.total} artefacts across ${kpis.modelCount} models and ${kpis.machineCount} machines.\n\nFilters: \`${JSON.stringify(filters)}\`\n\n${table}`,
    },
    ...(scatterRows.length ? [{
      kind: 'chart',
      source: JSON.stringify({
        $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
        title: 'Speed (tok/s) vs Quality by Machine',
        data: { values: scatterRows },
        mark: { type: 'circle', opacity: 0.85 },
        encoding: {
          x: { field: 'tps', type: 'quantitative', title: 'Median tokens/s' },
          y: { field: 'quality', type: 'quantitative', title: 'Quality (0–100)' },
          size: { field: 'sizeKb', type: 'quantitative', title: 'Median KB' },
          color: { field: 'machine', type: 'nominal', title: 'Machine' },
          tooltip: [{ field: 'model' }, { field: 'machine' }, { field: 'tps' }, { field: 'quality' }, { field: 'sizeKb' }],
        },
      }, null, 2),
    }] : []),
    {
      kind: 'js',
      source: `// Raw per-model rows from Model Insights\nconst rows = ${JSON.stringify(board, null, 2)};\nconsole.table(rows.map(r => ({ model: r.model, machine: r.machine, count: r.count, tps: r.medianTps, think: r.medianThinkingTokens, quality: r.avgQuality })));`,
    },
  ];
}
