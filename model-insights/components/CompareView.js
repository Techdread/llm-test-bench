import { html } from 'htm/preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { formatBytes } from '../../shared/services/artefact-telemetry.js';
import { samePromptGroups } from '../services/analytics.js';
import { PlayableStage } from './PlayableStage.js';

export function CompareView({ records, initialPromptKey = '', loadPayload, onOpenInPlay, onExport }) {
  const groups = useMemo(() => samePromptGroups(records), [records]);
  const [selectedKey, setSelectedKey] = useState(initialPromptKey || '');
  const [chronological, setChronological] = useState(true);
  const [loadedPayloads, setLoadedPayloads] = useState(() => new Map());
  const [loadingIds, setLoadingIds] = useState(() => new Set());

  useEffect(() => {
    if (initialPromptKey) setSelectedKey(initialPromptKey);
  }, [initialPromptKey]);

  const activeGroup = useMemo(
    () => groups.find(g => g.key === selectedKey) || groups[0] || null,
    [groups, selectedKey],
  );

  const items = useMemo(() => {
    if (!activeGroup) return [];
    const list = [...activeGroup.items];
    return chronological ? list.sort((a, b) => a.timestamp - b.timestamp) : list.sort((a, b) => (b.qualityScore ?? -1) - (a.qualityScore ?? -1));
  }, [activeGroup, chronological]);

  const bootCell = async (rec) => {
    if (loadedPayloads.has(rec.uid) || loadingIds.has(rec.uid) || !loadPayload) return;
    setLoadingIds(prev => new Set([...prev, rec.uid]));
    try {
      const payload = await loadPayload(rec);
      setLoadedPayloads(prev => new Map([...prev, [rec.uid, payload]]));
    } finally {
      setLoadingIds(prev => { const next = new Set(prev); next.delete(rec.uid); return next; });
    }
  };

  if (!groups.length) {
    return html`
      <div class="empty-view">
        <i class="fa-solid fa-table-columns"></i>
        <strong>No multi-run prompts found in the current filter</strong>
        <span>Run the same prompt on two or more models (or across dates) to compare evolution side by side.</span>
      </div>
    `;
  }

  return html`
    <div class="compare-view">
      <aside class="compare-sidebar">
        <div class="compare-sidebar-head">
          <span>Shared prompts (${groups.length})</span>
        </div>
        <div class="compare-prompt-list">
          ${groups.map(g => html`
            <button
              key=${g.key}
              type="button"
              class=${`compare-prompt-btn ${activeGroup?.key === g.key ? 'active' : ''}`}
              onClick=${() => setSelectedKey(g.key)}
            >
              <span class="app-dot" style=${{ background: g.appColor }}></span>
              <span class="compare-prompt-title" title=${g.title}>${g.title}</span>
              <span class="pill-count">${g.items.length}</span>
            </button>
          `)}
        </div>
      </aside>

      <div class="compare-main">
        ${activeGroup && html`
          <div class="compare-main-head">
            <div>
              <strong>${activeGroup.title}</strong>
              <span class="compare-sub">${activeGroup.appLabel} · ${activeGroup.items.length} runs across ${activeGroup.modelCount} model${activeGroup.modelCount === 1 ? '' : 's'}</span>
            </div>
            <div class="compare-head-actions">
              <button type="button" class=${`btn btn-xs ${chronological ? 'btn-primary' : ''}`}
                onClick=${() => setChronological(true)}>Chronological</button>
              <button type="button" class=${`btn btn-xs ${!chronological ? 'btn-primary' : ''}`}
                onClick=${() => setChronological(false)}>By Quality</button>
              <button type="button" class="btn btn-xs" onClick=${() => items.slice(0, 4).forEach(bootCell)}>
                <i class="fa-solid fa-play"></i> Play first 4
              </button>
            </div>
          </div>

          <div class="compare-cards">
            ${items.map(r => {
              const payload = loadedPayloads.get(r.uid) || null;
              const isLoading = loadingIds.has(r.uid);
              return html`
                <div class="compare-card" key=${r.uid}>
                  <div class="compare-card-head">
                    <div class="compare-card-title">
                      <strong title=${r.model}>${r.model}</strong>
                      <span>${r.machine}${r.createdAt ? ` · ${r.createdAt.slice(0, 10)}` : ''}</span>
                    </div>
                    <div class="compare-head-actions">
                      ${onExport && html`<button type="button" class="btn btn-xs" onClick=${() => onExport(r, payload)} title="Export to hard disk">
                        <i class="fa-solid fa-box-archive"></i>
                      </button>`}
                      <button type="button" class="btn btn-xs" onClick=${() => onOpenInPlay(r.uid)} title="Open in sizeable Play stage">
                        <i class="fa-solid fa-expand"></i>
                      </button>
                    </div>
                  </div>

                  <div class="compare-card-stage">
                    ${payload || isLoading
                      ? html`<${PlayableStage} record=${r} payload=${payload} loading=${isLoading} />`
                      : html`
                        <div class="compare-boot-overlay">
                          <button type="button" class="btn btn-sm btn-primary" onClick=${() => bootCell(r)}>
                            <i class="fa-solid fa-play"></i> Load & Play
                          </button>
                        </div>
                      `}
                  </div>

                  <div class="compare-card-metrics">
                    <span>${r.tokensPerSecond != null ? `${r.tokensPerSecond.toFixed(1)} tok/s` : '— tok/s'}</span>
                    <span>${r.reasoningTokens != null ? `🧠 ${r.reasoningTokensEstimated ? '~' : ''}${r.reasoningTokens}` : 'no think'}</span>
                    <span>${formatBytes(r.outputBytes)}</span>
                    ${r.rating > 0 ? html`<span class="play-rating-chip">★${r.rating}</span>` : (r.qualityScore != null ? html`<span>Q ${r.qualityScore}</span>` : null)}
                    <span class=${`outcome-pill outcome-${r.outcome}`} title=${r.stoppedEarly || ''}>${r.stoppedEarly ? 'stopped early' : r.outcome}</span>
                  </div>
                </div>
              `;
            })}
          </div>
        `}
      </div>
    </div>
  `;
}
