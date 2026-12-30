import { html } from 'htm/preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ResizableSplit } from '../../shared/components/ResizableSplit.js';
import { ThinkingTraceViewer } from '../../shared/components/ThinkingTraceViewer.js';
import { formatBytes, formatElapsed, formatStatsLine } from '../../shared/services/artefact-telemetry.js';
import { sortRecords } from '../services/analytics.js';
import { PlayableStage } from './PlayableStage.js';

const STARS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const PAGE_SIZES = [100, 250, 500];

function InlineRating({ value = 0, onChange }) {
  return html`
    <div class="inline-rating" role="group" aria-label="Rate 1 to 10">
      ${STARS.map(n => html`
        <button
          key=${n}
          type="button"
          class=${`star-btn ${n <= value ? 'lit' : ''}`}
          title=${`Rate ${n}/10 (click current star to clear)`}
          onClick=${() => onChange(n === value ? 0 : n)}
        ><i class=${`fa-${n <= value ? 'solid' : 'regular'} fa-star`}></i></button>
      `)}
      <span class="rating-num">${value > 0 ? `${value}/10` : 'unrated'}</span>
    </div>
  `;
}

export function PlayView({
  records,
  selectedUid,
  onSelectUid,
  loadPayload,
  loadThinking,
  onRate,
  onComparePrompt,
  onCopyPrompt,
  onExport,
  machineLabel = 'Machine',
}) {
  const [sortBy, setSortBy] = useState('newest');
  const [pageSize, setPageSize] = useState(100);
  const [page, setPage] = useState(1);
  const [splitRatio, setSplitRatio] = useState(34);
  const [listCollapsed, setListCollapsed] = useState(false);
  const [viewport, setViewport] = useState('fit');
  const [fullscreen, setFullscreen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [payloadState, setPayloadState] = useState({ uid: '', loading: false, payload: null, error: '' });
  const listRef = useRef(null);

  const sorted = useMemo(() => sortRecords(records, sortBy), [records, sortBy]);
  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const pageItems = useMemo(
    () => sorted.slice(pageStart, pageStart + pageSize),
    [sorted, pageStart, pageSize],
  );

  const selected = useMemo(
    () => sorted.find(r => r.uid === selectedUid) || pageItems[0] || sorted[0] || null,
    [sorted, selectedUid, pageItems],
  );

  // Clamp page when filters/sort shrink the list.
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  // If selection changes (keyboard nav, jumping from Overview/Compare), switch to its page.
  useEffect(() => {
    if (!selectedUid) return;
    const idx = sorted.findIndex(r => r.uid === selectedUid);
    if (idx < 0) return;
    const targetPage = Math.floor(idx / pageSize) + 1;
    if (targetPage !== safePage) setPage(targetPage);
  }, [selectedUid, sorted, pageSize]);

  const goToPage = (nextPage) => {
    const clamped = Math.min(Math.max(1, nextPage), totalPages);
    setPage(clamped);
    if (listRef.current) listRef.current.scrollTop = 0;
  };

  // Lazy load payload whenever selected artefact changes.
  useEffect(() => {
    if (!selected || !loadPayload) {
      setPayloadState({ uid: '', loading: false, payload: null, error: '' });
      return undefined;
    }
    let live = true;
    const uid = selected.uid;
    setPayloadState({ uid, loading: true, payload: null, error: '' });
    loadPayload(selected)
      .then((payload) => { if (live) setPayloadState({ uid, loading: false, payload, error: '' }); })
      .catch((err) => { if (live) setPayloadState({ uid, loading: false, payload: null, error: err?.message || 'Load failed' }); });
    return () => { live = false; };
  }, [selected?.uid, loadPayload]);

  // Keyboard navigation: Up/Down in list, 1-9/0 rating, Escape exits fullscreen.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && fullscreen) { setFullscreen(false); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target?.closest?.('input, select, textarea, [contenteditable]')) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!sorted.length) return;
        e.preventDefault();
        const curIdx = selected ? sorted.findIndex(r => r.uid === selected.uid) : -1;
        const nextIdx = e.key === 'ArrowDown'
          ? Math.min(sorted.length - 1, curIdx + 1)
          : Math.max(0, curIdx - 1);
        onSelectUid(sorted[nextIdx].uid);
      } else if (selected && onRate && /^[0-9]$/.test(e.key)) {
        e.preventDefault();
        onRate(selected, e.key === '0' ? 10 : Number(e.key));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sorted, selected, fullscreen, onSelectUid, onRate]);

  const effectiveBytes = payloadState.uid === selected?.uid && payloadState.payload?.bytes != null
    ? payloadState.payload.bytes
    : selected?.outputBytes;

  const statsSummary = selected ? formatStatsLine({
    tokensPerSecond: selected.tokensPerSecond,
    ttftMs: selected.ttftMs,
    promptTokens: selected.promptTokens,
    completionTokens: selected.completionTokens,
    reasoningTokens: selected.reasoningTokensEstimated ? null : selected.reasoningTokens,
    estimatedReasoningTokens: selected.reasoningTokensEstimated ? selected.reasoningTokens : null,
    thinkingMs: selected.thinkingMs,
    thought: selected.thought,
    finishReason: selected.finishReason,
  }) : null;

  const leftPane = html`
    <div class="play-list-pane">
      <div class="play-list-head">
        <span class="play-list-count">${sorted.length.toLocaleString()} item${sorted.length === 1 ? '' : 's'}</span>
        <select class="form-input chart-select" aria-label="Sort artefacts" value=${sortBy} onChange=${e => { setSortBy(e.target.value); goToPage(1); }}>
          <option value="newest">Newest</option>
          <option value="rating">Highest Rated</option>
          <option value="quality">Quality Score</option>
          <option value="fastest">Fastest (tok/s)</option>
          <option value="thinking">Most Thinking</option>
          <option value="largest">Largest Output</option>
          <option value="errors">Issues First</option>
        </select>
      </div>
      <div class="play-list" ref=${listRef}>
        ${sorted.length === 0
          ? html`<div class="play-list-empty">No artefacts match the current filters.</div>`
          : pageItems.map(r => {
            const active = selected?.uid === r.uid;
            return html`
              <button
                key=${r.uid}
                type="button"
                class=${`play-item ${active ? 'active' : ''} outcome-${r.outcome}`}
                onClick=${() => onSelectUid(r.uid)}
              >
                <div class="play-item-top">
                  <span class="app-badge" style=${{ borderColor: r.appColor, color: r.appColor }}>
                    <i class=${`fa-solid ${r.appIcon}`}></i> ${r.appShort}
                  </span>
                  <span class="play-item-title" title=${r.title}>${r.title}</span>
                  ${r.rating > 0 && html`<span class="play-rating-chip">★${r.rating}</span>`}
                </div>
                <div class="play-item-meta">
                  <span class="play-item-model" title=${`${r.model} (${r.machine})`}>${r.model} · ${r.machine}</span>
                  <span class="play-item-nums">
                    ${r.tokensPerSecond != null ? `${r.tokensPerSecond.toFixed(1)} tok/s` : ''}
                    ${r.reasoningTokens != null ? `${r.tokensPerSecond != null ? ' · ' : ''}🧠${r.reasoningTokensEstimated ? '~' : ''}${r.reasoningTokens}` : ''}
                    ${r.outputBytes != null ? ` · ${formatBytes(r.outputBytes)}` : ''}
                  </span>
                </div>
              </button>
            `;
          })}
      </div>
      ${sorted.length > PAGE_SIZES[0] && html`
        <div class="play-list-pager" role="navigation" aria-label="Artefact list pages">
          <span class="play-pager-range">
            ${(pageStart + 1).toLocaleString()}–${Math.min(pageStart + pageSize, sorted.length).toLocaleString()} of ${sorted.length.toLocaleString()}
          </span>
          <div class="play-pager-nav">
            <button type="button" class="btn btn-xs" disabled=${safePage <= 1} onClick=${() => goToPage(1)} title="First page">«</button>
            <button type="button" class="btn btn-xs" disabled=${safePage <= 1} onClick=${() => goToPage(safePage - 1)} title="Previous page">‹</button>
            <select
              class="form-input play-pager-select"
              aria-label="Page number"
              value=${String(safePage)}
              onChange=${e => goToPage(Number(e.target.value))}
            >
              ${Array.from({ length: totalPages }, (_, i) => html`
                <option key=${i + 1} value=${String(i + 1)}>p.${i + 1}/${totalPages}</option>
              `)}
            </select>
            <button type="button" class="btn btn-xs" disabled=${safePage >= totalPages} onClick=${() => goToPage(safePage + 1)} title="Next page">›</button>
            <button type="button" class="btn btn-xs" disabled=${safePage >= totalPages} onClick=${() => goToPage(totalPages)} title="Last page">»</button>
            <select
              class="form-input play-pager-select"
              aria-label="Items per page"
              value=${String(pageSize)}
              onChange=${e => { setPageSize(Number(e.target.value)); goToPage(1); }}
              title="Items per page"
            >
              ${PAGE_SIZES.map(sz => html`<option key=${sz} value=${String(sz)}>${sz}/pg</option>`)}
            </select>
          </div>
        </div>
      `}
    </div>
  `;

  const rightPane = html`
    <div class="play-stage-pane">
      <div class="stage-size-bar">
        <div class="stage-size-presets">
          <button type="button" class=${`btn btn-xs ${!listCollapsed && splitRatio >= 30 ? 'btn-primary' : ''}`}
            onClick=${() => { setListCollapsed(false); setSplitRatio(34); }}>Split</button>
          <button type="button" class=${`btn btn-xs ${!listCollapsed && splitRatio < 30 ? 'btn-primary' : ''}`}
            onClick=${() => { setListCollapsed(false); setSplitRatio(22); }}>Wide Stage</button>
          <button type="button" class=${`btn btn-xs ${listCollapsed ? 'btn-primary' : ''}`}
            onClick=${() => setListCollapsed(v => !v)}>
            <i class=${`fa-solid ${listCollapsed ? 'fa-sidebar' : 'fa-maximize'}`}></i>
            ${listCollapsed ? 'Show List' : 'Stage Focus'}
          </button>
        </div>
        <div class="stage-size-actions">
          ${selected && html`
            <button type="button" class="btn btn-xs" onClick=${() => setInspectorOpen(v => !v)}>
              <i class=${`fa-solid ${inspectorOpen ? 'fa-chevron-down' : 'fa-chevron-up'}`}></i>
              ${inspectorOpen ? 'Hide Details' : 'Show Details'}
            </button>
            ${onExport && html`<button type="button" class="btn btn-xs btn-primary"
              onClick=${() => onExport(selected, payloadState.uid === selected.uid ? payloadState.payload : null)}
              title="Export this generation to hard disk (ZIP, unpacked folder, standalone HTML or desktop build)">
              <i class="fa-solid fa-box-archive"></i> Export
            </button>`}
            <button type="button" class="btn btn-xs" onClick=${() => onComparePrompt?.(selected)} title="Compare all runs of this prompt">
              <i class="fa-solid fa-table-columns"></i> Compare
            </button>
            <a class="btn btn-xs" href=${selected.openInAppHref} target="_blank" rel="noopener" title=${`Open in ${selected.appLabel}`}>
              <i class="fa-solid fa-arrow-up-right-from-square"></i> ${selected.appShort}
            </a>
          `}
        </div>
      </div>

      <${PlayableStage}
        record=${selected}
        payload=${payloadState.uid === selected?.uid ? payloadState.payload : null}
        loading=${payloadState.loading}
        error=${payloadState.error}
        viewport=${viewport}
        onViewportChange=${setViewport}
        fullscreen=${false}
        onToggleFullscreen=${() => setFullscreen(true)}
      />

      ${selected && inspectorOpen && html`
        <div class="play-inspector">
          <div class="inspector-row inspector-top">
            ${onRate
              ? html`<${InlineRating} value=${selected.rating} onChange=${v => onRate(selected, v)} />`
              : html`<span class="rating-num">${selected.rating > 0 ? `★ ${selected.rating}/10` : 'unrated'}</span>`}
            ${selected.qualityScore != null && html`
              <span class="quality-pill" title=${selected.qualityBreakdown.map(b => `${b.label} (${b.score})`).join(' · ')}>
                Quality ${selected.qualityScore}/100
              </span>
            `}
            <span class=${`outcome-pill outcome-${selected.outcome}`} title=${selected.stoppedEarly || ''}>${selected.stoppedEarly ? 'stopped early' : selected.outcome}</span>
            ${selected.prompt && html`
              <button type="button" class="btn btn-xs" onClick=${() => onCopyPrompt?.(selected.prompt)}>
                <i class="fa-regular fa-copy"></i> Copy Prompt
              </button>
            `}
          </div>

          <div class="inspector-metrics">
            ${selected.stoppedEarly && html`<span><strong>Stopped early:</strong> ${selected.stoppedEarly}</span>`}
            <span><strong>Model:</strong> ${selected.model}</span>
            <span><strong>${machineLabel}:</strong> ${selected.machine}${selected.gpu ? ` (${selected.gpu})` : ''}${selected.quantization ? ` · ${selected.quantization}` : ''}</span>
            ${selected.paramsLabel && html`<span><strong>Params:</strong> <code>${selected.paramsLabel}</code></span>`}
            ${statsSummary && html`<span><strong>Stats:</strong> ${statsSummary}${selected.statsSource === 'telemetry-join' ? ' (Observatory)' : ''}</span>`}
            ${effectiveBytes != null && html`<span><strong>Size:</strong> ${formatBytes(effectiveBytes)}${selected.fileCount > 1 ? ` · ${selected.fileCount} files` : ''}</span>`}
            ${selected.durationMs != null && html`<span><strong>Duration:</strong> ${formatElapsed(selected.durationMs)}</span>`}
            ${selected.complexity?.svgElements != null && html`<span><strong>SVG Elements:</strong> ${selected.complexity.svgElements}</span>`}
            ${selected.complexity?.meshTriangles != null && html`<span><strong>Mesh:</strong> ${selected.complexity.meshTriangles.toLocaleString()} tris</span>`}
            ${selected.autoScore != null && html`<span><strong>Pixel Diff:</strong> ${Math.round(selected.autoScore * 100)}%</span>`}
            ${selected.constraintsTotal != null && html`<span><strong>Constraints:</strong> ${selected.constraintsMet}/${selected.constraintsTotal}</span>`}
          </div>

          <${ThinkingTraceViewer}
            id=${selected.uid}
            hasThinking=${selected.hasThinking}
            stats=${{
              reasoningTokens: selected.reasoningTokensEstimated ? null : selected.reasoningTokens,
              estimatedReasoningTokens: selected.reasoningTokensEstimated ? selected.reasoningTokens : null,
            }}
            loadThinking=${() => loadThinking(selected)}
          />
        </div>
      `}
    </div>
  `;

  return html`
    <div class="play-view">
      <${ResizableSplit}
        left=${leftPane}
        right=${rightPane}
        ratio=${splitRatio}
        collapsed=${listCollapsed}
        onRatioChange=${setSplitRatio}
      />

      ${fullscreen && selected && html`
        <div class="stage-lightbox-overlay" onClick=${() => setFullscreen(false)}>
          <div class="stage-lightbox" onClick=${e => e.stopPropagation()}>
            <${PlayableStage}
              record=${selected}
              payload=${payloadState.uid === selected?.uid ? payloadState.payload : null}
              loading=${payloadState.loading}
              error=${payloadState.error}
              viewport=${viewport}
              onViewportChange=${setViewport}
              fullscreen=${true}
              onToggleFullscreen=${() => setFullscreen(false)}
            />
          </div>
        </div>
      `}
    </div>
  `;
}
