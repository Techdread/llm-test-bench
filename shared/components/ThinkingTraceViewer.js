// Shared lazy-loading collapsible viewer for saved model thinking/reasoning traces.
// Reused by Prompt Gallery (BatchReview, MetadataPanel), Model Insights, and future labs.

import { html } from 'htm/preact';
import { useState, useEffect } from 'preact/hooks';
import { reasoningTokenCount } from '../services/artefact-telemetry.js';

let stylesInjected = false;
function ensureStyles() {
  if (stylesInjected || typeof document === 'undefined') return;
  stylesInjected = true;
  const style = document.createElement('style');
  style.dataset.owner = 'shared-thinking-trace-viewer';
  style.textContent = `
.thinking-trace-details {
  border: 1px solid color-mix(in srgb, #a78bfa 35%, var(--border-color, #444));
  border-radius: 7px;
  background: var(--bg-primary, #18181b);
  font-size: 12px;
  overflow: hidden;
}
.thinking-trace-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 10px;
  color: var(--text-secondary, #cbd5e1);
  cursor: pointer;
  list-style: none;
  user-select: none;
}
.thinking-trace-summary::-webkit-details-marker { display: none; }
.thinking-trace-summary > span:first-child { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; }
.thinking-trace-summary > span:first-child i { color: #a78bfa; }
.thinking-trace-meta { font-size: 11px; color: var(--text-muted, #94a3b8); font-variant-numeric: tabular-nums; }
.thinking-trace-body {
  border-top: 1px solid var(--border-color, #444);
  max-height: 220px;
  overflow-y: auto;
  background: var(--bg-secondary, #222);
}
.thinking-trace-body pre {
  margin: 0;
  padding: 8px 10px;
  font-family: var(--font-mono, monospace);
  font-size: 11px;
  line-height: 1.45;
  color: var(--text-secondary, #cbd5e1);
  white-space: pre-wrap;
  word-break: break-word;
}
.thinking-trace-loading {
  padding: 8px 10px;
  font-size: 11px;
  color: var(--text-muted, #94a3b8);
  display: flex;
  align-items: center;
  gap: 6px;
}
`;
  document.head.appendChild(style);
}

/**
 * Lazy-loading collapsible viewer for a saved thinking trace.
 * Accepts either `loadThinking(id) -> Promise<string>` or preloaded `text`.
 */
export function ThinkingTraceViewer({ id, hasThinking, stats, loadThinking, text: preloadedText = null, title = 'Thinking trace' }) {
  ensureStyles();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState(preloadedText);

  useEffect(() => {
    setOpen(false);
    setLoading(false);
    setText(preloadedText);
  }, [id, preloadedText]);

  if (!hasThinking && !preloadedText) return null;
  if (!preloadedText && (!id || !loadThinking)) return null;

  const reason = reasoningTokenCount(stats, text || '');
  const handleToggle = async (e) => {
    e.preventDefault();
    const next = !open;
    setOpen(next);
    if (next && text === null && !loading && loadThinking) {
      setLoading(true);
      try {
        setText(String(await loadThinking(id) || ''));
      } catch {
        setText('');
      } finally {
        setLoading(false);
      }
    }
  };

  return html`
    <details class="thinking-trace-details" open=${open}>
      <summary class="thinking-trace-summary" onClick=${handleToggle}>
        <span><i class="fa-solid fa-brain"></i> ${title}</span>
        <span class="thinking-trace-meta">
          ${reason ? `${reason.estimated ? '~' : ''}${reason.count.toLocaleString()} tokens` : 'saved'}
          ${text != null && text.length ? ` · ${text.length.toLocaleString()} chars` : ''}
        </span>
      </summary>
      <div class="thinking-trace-body">
        ${loading
          ? html`<div class="thinking-trace-loading"><i class="fa-solid fa-spinner fa-spin"></i> Loading thinking trace…</div>`
          : text
            ? html`<pre>${text}</pre>`
            : html`<div class="thinking-trace-loading">Thinking trace is empty.</div>`}
      </div>
    </details>
  `;
}
