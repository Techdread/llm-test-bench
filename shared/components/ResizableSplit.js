// Shared drag-resizable horizontal split pane with keyboard support and
// width presets. Ideal for sizeable playable previews next to lists/inspectors.

import { html } from 'htm/preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';

let stylesInjected = false;
function ensureStyles() {
  if (stylesInjected || typeof document === 'undefined') return;
  stylesInjected = true;
  const style = document.createElement('style');
  style.dataset.owner = 'shared-resizable-split';
  style.textContent = `
.rsplit {
  display: flex;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
  width: 100%;
  overflow: hidden;
}
.rsplit-pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.rsplit-left { flex: 0 0 auto; }
.rsplit-right { flex: 1 1 0; }
.rsplit-handle {
  flex: 0 0 8px;
  cursor: col-resize;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  user-select: none;
  touch-action: none;
}
.rsplit-handle::after {
  content: '';
  width: 2px;
  height: 36px;
  border-radius: 2px;
  background: var(--border-color, #475569);
  transition: background 0.15s ease, height 0.15s ease;
}
.rsplit-handle:hover::after,
.rsplit-handle:focus-visible::after,
.rsplit.is-dragging .rsplit-handle::after {
  background: var(--accent, #3b82f6);
  height: 56px;
}
.rsplit.is-dragging iframe { pointer-events: none; }
@media (max-width: 820px) {
  .rsplit { flex-direction: column; overflow-y: auto; }
  .rsplit-left { width: 100% !important; max-height: 36vh; }
  .rsplit-handle { display: none; }
}
`;
  document.head.appendChild(style);
}

export function ResizableSplit({
  left,
  right,
  ratio = 34,
  minRatio = 18,
  maxRatio = 75,
  collapsed = false,
  onRatioChange = null,
  className = '',
}) {
  ensureStyles();
  const containerRef = useRef(null);
  const [internalRatio, setInternalRatio] = useState(ratio);
  const [dragging, setDragging] = useState(false);

  const currentRatio = onRatioChange ? ratio : internalRatio;
  const setRatio = useCallback((next) => {
    const clamped = Math.max(minRatio, Math.min(maxRatio, Math.round(next)));
    if (onRatioChange) onRatioChange(clamped);
    else setInternalRatio(clamped);
  }, [minRatio, maxRatio, onRatioChange]);

  useEffect(() => {
    if (!dragging) return undefined;
    const onMove = (e) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setRatio(pct);
    };
    const onUp = () => setDragging(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging, setRatio]);

  return html`
    <div ref=${containerRef} class=${`rsplit ${dragging ? 'is-dragging' : ''} ${className}`}>
      ${!collapsed && html`
        <div class="rsplit-pane rsplit-left" style=${{ width: `${currentRatio}%` }}>${left}</div>
        <div
          class="rsplit-handle"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize list and playable stage"
          aria-valuenow=${currentRatio}
          aria-valuemin=${minRatio}
          aria-valuemax=${maxRatio}
          tabIndex="0"
          title="Drag to resize (or use ← / → keys)"
          onPointerDown=${(e) => { e.preventDefault(); setDragging(true); }}
          onKeyDown=${(e) => {
            if (e.key === 'ArrowLeft') { e.preventDefault(); setRatio(currentRatio - 4); }
            else if (e.key === 'ArrowRight') { e.preventDefault(); setRatio(currentRatio + 4); }
          }}
        ></div>
      `}
      <div class="rsplit-pane rsplit-right">${right}</div>
    </div>
  `;
}
