import { html } from 'htm/preact';
import { ExportToNotebookButton } from '../../shared/components/ExportToNotebookButton.js';

const VIEWS = [
  { id: 'overview', label: 'Overview',       icon: 'fa-chart-line' },
  { id: 'play',     label: 'Play & Inspect', icon: 'fa-play' },
  { id: 'compare',  label: 'Compare',        icon: 'fa-table-columns' },
  { id: 'models',   label: 'Models',         icon: 'fa-microchip' },
];

export function Toolbar({
  view,
  onNavigate,
  theme,
  onToggleTheme,
  hasDirectory,
  directoryName,
  onPickDirectory,
  scanning,
  scanProgress,
  totalCount,
  onRefresh,
  composeNotebookCells,
  onNotebookExported,
  onNotebookError,
  coachOpen,
  onToggleCoach,
  onOpenHelp,
  source = null, // 'snapshot' | 'own' on the public site, null in the hub
  onChangeSource,
}) {
  return html`
    <header class="toolbar insights-toolbar">
      <div class="toolbar-left">
        <a class="hub-link" href="../" title="Back to DevTools Hub">
          <i class="fa-solid fa-th"></i>
        </a>
        <div class="app-brand">
          <i class="fa-solid fa-magnifying-glass-chart app-brand-icon"></i>
          <span class="app-title">Model Insights</span>
        </div>
        <nav class="insights-nav" aria-label="Views">
          ${VIEWS.map(v => html`
            <button
              key=${v.id}
              type="button"
              data-view=${v.id}
              class=${`nav-tab ${view === v.id ? 'active' : ''}`}
              aria-current=${view === v.id ? 'page' : undefined}
              onClick=${() => onNavigate(v.id)}
            >
              <i class=${`fa-solid ${v.icon}`}></i>
              <span>${v.label}</span>
            </button>
          `)}
        </nav>
      </div>

      <div class="toolbar-right">
        ${source && html`
          <div class="source-switch" role="group" aria-label="Whose results to show">
            <button type="button" class=${`btn btn-sm ${source === 'snapshot' ? 'btn-primary' : ''}`}
              aria-pressed=${source === 'snapshot'} onClick=${() => onChangeSource('snapshot')}>Peter’s results</button>
            <button type="button" class=${`btn btn-sm ${source === 'own' ? 'btn-primary' : ''}`}
              aria-pressed=${source === 'own'} onClick=${() => onChangeSource('own')}>Your results</button>
          </div>
        `}
        ${source !== 'snapshot' && html`<button
          type="button"
          class="btn btn-sm"
          onClick=${onPickDirectory}
          title=${hasDirectory ? `Connected data root: ${directoryName}` : 'Connect your DevTools Hub data folder'}
        >
          <i class=${`fa-solid ${hasDirectory ? 'fa-folder-open' : 'fa-folder-plus'}`}></i>
          <span class="btn-label">${hasDirectory ? (directoryName || 'Connected') : 'Connect Folder'}</span>
        </button>`}

        ${source !== 'snapshot' && html`<button
          type="button"
          class="btn btn-sm"
          onClick=${onRefresh}
          disabled=${!hasDirectory || scanning}
          title="Rescan all connected apps"
        >
          <i class=${`fa-solid fa-rotate ${scanning ? 'fa-spin' : ''}`}></i>
          <span class="btn-label">${scanning
            ? `${scanProgress?.doneApps || 0}/${scanProgress?.totalApps || 6}`
            : `${totalCount.toLocaleString()}`}</span>
        </button>`}

        <${ExportToNotebookButton}
          sourceLab="model-insights"
          sourceArtefactId=${`insights-${view}`}
          title=${() => `Model Insights — ${view}`}
          composeCells=${composeNotebookCells}
          className="btn btn-sm"
          label="Notebook"
          disabled=${totalCount === 0}
          onExported=${onNotebookExported}
          onError=${onNotebookError}
        />

        <button
          type="button"
          class=${`btn btn-sm ${coachOpen ? 'btn-primary' : ''}`}
          onClick=${onToggleCoach}
          title="Open AI Coach (Ask / Quiz / Explain)"
        >
          <i class="fa-solid fa-comments"></i>
          <span class="btn-label">Coach</span>
        </button>

        <button type="button" class="btn-icon" onClick=${onOpenHelp} title="Help">
          <i class="fa-solid fa-circle-question"></i>
        </button>

        <button type="button" class="btn-icon" onClick=${onToggleTheme} title="Toggle dark / light theme">
          <i class=${`fa-solid ${theme === 'dark' ? 'fa-sun' : 'fa-moon'}`}></i>
        </button>
      </div>
    </header>
  `;
}
