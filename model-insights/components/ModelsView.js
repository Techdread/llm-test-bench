import { html } from 'htm/preact';
import { useMemo, useState } from 'preact/hooks';
import { formatBytes } from '../../shared/services/artefact-telemetry.js';
import { appMeta } from '../services/apps.js';
import { modelLeaderboard } from '../services/analytics.js';

export function ModelsView({ records, onSelectModel, minSample = 1, machineLabel = 'Machine / Host', rowHint = 'Click to filter Play & Inspect to this model' }) {
  const [mergeMachines, setMergeMachines] = useState(false);
  const [sortCol, setSortCol] = useState('count');
  const [sortDir, setSortDir] = useState('desc');

  const rows = useMemo(() => {
    const base = modelLeaderboard(records, { mergeMachines, minSample });
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...base].sort((a, b) => {
      if (sortCol === 'model' || sortCol === 'machine') {
        return String(a[sortCol] || '').localeCompare(String(b[sortCol] || '')) * dir;
      }
      const va = a[sortCol] ?? -Infinity;
      const vb = b[sortCol] ?? -Infinity;
      return (va - vb) * dir;
    });
  }, [records, mergeMachines, minSample, sortCol, sortDir]);

  const toggleSort = (col) => {
    if (sortCol === col) setSortDir(d => (d === 'desc' ? 'asc' : 'desc'));
    else { setSortCol(col); setSortDir(col === 'model' || col === 'machine' ? 'asc' : 'desc'); }
  };

  const th = (col, label) => html`
    <th onClick=${() => toggleSort(col)} class="sortable-th">
      ${label} ${sortCol === col ? (sortDir === 'desc' ? '▾' : '▴') : ''}
    </th>
  `;

  return html`
    <div class="models-view">
      <div class="models-toolbar">
        <span><strong>${rows.length}</strong> model${mergeMachines ? '' : ` / ${machineLabel.split(' / ')[0].toLowerCase()}`} row${rows.length === 1 ? '' : 's'} across ${records.length.toLocaleString()} artefacts</span>
        <label class="filter-toggle">
          <input type="checkbox" checked=${mergeMachines} onChange=${e => setMergeMachines(e.target.checked)} />
          <span>Merge across ${machineLabel === 'Run with' ? 'tools' : 'machines'}</span>
        </label>
      </div>

      <div class="models-table-wrap">
        <table class="models-table">
          <thead>
            <tr>
              ${th('model', 'Model')}
              ${th('machine', machineLabel)}
              <th>Apps</th>
              ${th('count', 'Runs')}
              ${th('medianTps', 'Med tok/s')}
              ${th('medianTtftMs', 'Med TTFT')}
              ${th('medianThinkingTokens', 'Med Think tok')}
              ${th('medianSizeBytes', 'Med Size')}
              ${th('cleanRate', 'Clean %')}
              ${th('avgRating', 'Avg ★')}
              ${th('avgQuality', 'Quality')}
            </tr>
          </thead>
          <tbody>
            ${rows.map(r => html`
              <tr key=${r.key} class="models-row" onClick=${() => onSelectModel(r.model, mergeMachines ? 'all' : r.machine)} title=${rowHint}>
                <td class="col-model">
                  <strong>${r.model}</strong>
                  ${r.quantization && html`<span class="quant-tag">${r.quantization}</span>`}
                </td>
                <td>
                  ${r.machine}
                  ${r.gpu && html`<div class="sub-cell">${r.gpu}</div>`}
                </td>
                <td class="col-apps">
                  ${r.apps.map(id => {
                    const a = appMeta(id);
                    return html`<span key=${id} class="mini-app-dot" title=${a.label} style=${{ color: a.color }}><i class=${`fa-solid ${a.icon}`}></i></span>`;
                  })}
                </td>
                <td>${r.count}${r.stoppedCount > 0 && html`<div class="sub-cell">${r.stoppedCount} stopped early</div>`}</td>
                <td>${r.medianTps != null ? r.medianTps.toFixed(1) : '—'}</td>
                <td>${r.medianTtftMs != null ? `${(r.medianTtftMs / 1000).toFixed(1)}s` : '—'}</td>
                <td>${r.medianThinkingTokens != null ? Math.round(r.medianThinkingTokens).toLocaleString() : '—'}</td>
                <td>${formatBytes(r.medianSizeBytes)}</td>
                <td>${r.cleanRate != null ? `${Math.round(r.cleanRate * 100)}%` : '—'}</td>
                <td>${r.avgRating != null ? `★ ${r.avgRating.toFixed(1)} (${r.ratedCount})` : (minSample > 1 && r.ratedCount ? `(${r.ratedCount})` : '—')}</td>
                <td>${r.avgQuality != null ? `${Math.round(r.avgQuality)}/100` : '—'}</td>
              </tr>
            `)}
          </tbody>
        </table>
      </div>
    </div>
  `;
}
