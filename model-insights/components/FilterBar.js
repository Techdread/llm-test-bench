import { html } from 'htm/preact';
import { INSIGHTS_APPS } from '../services/apps.js';

export function FilterBar({ filters, facets, totalCount, filteredCount, onChange, onReset, stoppedCount = 0, apps = INSIGHTS_APPS, machinesLabel = 'All machines' }) {
  const patch = (next) => onChange({ ...filters, ...next });
  const hasActive = filters.appId !== 'all'
    || filters.model !== 'all'
    || filters.providerType !== 'all'
    || filters.machine !== 'all'
    || filters.days !== 0
    || filters.promptSet !== 'all'
    || filters.ratedOnly
    || filters.thoughtOnly
    || filters.issuesOnly
    || filters.showStopped
    || !!filters.search;

  return html`
    <section class="filter-bar" aria-label="Filters">
      <div class="filter-apps" role="group" aria-label="Filter by app">
        <button
          type="button"
          class=${`app-pill ${filters.appId === 'all' ? 'active' : ''}`}
          onClick=${() => patch({ appId: 'all' })}
        >
          All <span class="pill-count">${totalCount}</span>
        </button>
        ${apps.map(app => {
          const count = facets.byApp[app.id] || 0;
          return html`
            <button
              key=${app.id}
              type="button"
              class=${`app-pill ${filters.appId === app.id ? 'active' : ''} ${count === 0 ? 'is-empty' : ''}`}
              onClick=${() => patch({ appId: filters.appId === app.id ? 'all' : app.id })}
              title=${`${app.label} (${count})`}
            >
              <span class="pill-dot" style=${{ background: app.color }}></span>
              <i class=${`fa-solid ${app.icon}`}></i>
              <span>${app.short}</span>
              <span class="pill-count">${count}</span>
            </button>
          `;
        })}
      </div>

      <div class="filter-controls">
        <select class="form-input filter-select" aria-label="Model" value=${filters.model}
          onChange=${e => patch({ model: e.target.value })}>
          <option value="all">All models (${facets.models.length})</option>
          ${facets.models.map(m => html`<option key=${m} value=${m}>${m}</option>`)}
        </select>

        <select class="form-input filter-select" aria-label="Machine" value=${filters.machine}
          onChange=${e => patch({ machine: e.target.value })}>
          <option value="all">${machinesLabel} (${facets.machines.length})</option>
          ${facets.machines.map(m => html`<option key=${m} value=${m}>${m}</option>`)}
        </select>

        <select class="form-input filter-select filter-select-sm" aria-label="Provider type" value=${filters.providerType}
          onChange=${e => patch({ providerType: e.target.value })}>
          <option value="all">All sources</option>
          <option value="local">Local</option>
          <option value="cli-agent">CLI Agents</option>
          <option value="api">Cloud API</option>
          <option value="browser-local">In-Tab</option>
        </select>

        <select class="form-input filter-select filter-select-sm" aria-label="Time range" value=${String(filters.days)}
          onChange=${e => patch({ days: Number(e.target.value) || 0 })}>
          <option value="0">All time</option>
          <option value="7">Last 7d</option>
          <option value="30">Last 30d</option>
          <option value="90">Last 90d</option>
        </select>

        ${facets.promptSets.length > 1 && html`
          <select class="form-input filter-select filter-select-sm" aria-label="Prompt set" value=${filters.promptSet}
            onChange=${e => patch({ promptSet: e.target.value })}>
            <option value="all">All sets</option>
            ${facets.promptSets.map(s => html`<option key=${s} value=${s}>${s}</option>`)}
          </select>
        `}

        <label class="filter-toggle">
          <input type="checkbox" checked=${filters.ratedOnly} onChange=${e => patch({ ratedOnly: e.target.checked })} />
          <span>Rated</span>
        </label>
        <label class="filter-toggle">
          <input type="checkbox" checked=${filters.thoughtOnly} onChange=${e => patch({ thoughtOnly: e.target.checked })} />
          <span>Thought</span>
        </label>
        <label class="filter-toggle">
          <input type="checkbox" checked=${filters.issuesOnly} onChange=${e => patch({ issuesOnly: e.target.checked })} />
          <span>Issues</span>
        </label>
        ${(stoppedCount > 0 || filters.showStopped) && html`
          <label class="filter-toggle" title="Runs cut short by a usage limit, a service error or a cancel. They are kept but hidden. Showing them adds them to the run counts, never to averages or pass rates.">
            <input type="checkbox" checked=${filters.showStopped} onChange=${e => patch({ showStopped: e.target.checked })} />
            <span>Show stopped early (${stoppedCount.toLocaleString()})</span>
          </label>
        `}

        <input
          class="form-input filter-search"
          type="search"
          placeholder="Search prompts, models, machines…"
          value=${filters.search}
          onInput=${e => patch({ search: e.target.value })}
        />

        ${hasActive && html`
          <button type="button" class="btn btn-xs" onClick=${onReset} title="Clear all filters">
            <i class="fa-solid fa-xmark"></i> Reset (${filteredCount}/${totalCount})
          </button>
        `}
      </div>
    </section>
  `;
}
