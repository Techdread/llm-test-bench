import { html } from 'htm/preact';
import { useState, useEffect } from 'preact/hooks';
import { readVisualEvidenceFile } from '../services/visualEvidence.js';

function formatKb(bytes) {
  if (!Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function EvidenceItem({ item, runDir }) {
  const [url, setUrl] = useState(null);
  const [missing, setMissing] = useState(false);
  const isVideo = item.type === 'video_ref' || String(item.mimeType || '').startsWith('video/');

  useEffect(() => {
    let active = true;
    let objectUrl = null;
    setUrl(null);
    setMissing(false);
    if (!runDir || !item?.path) {
      setMissing(true);
      return;
    }
    readVisualEvidenceFile(runDir, item.path).then(file => {
      if (!active) return;
      if (!file) { setMissing(true); return; }
      objectUrl = URL.createObjectURL(file);
      setUrl(objectUrl);
    }).catch(() => {
      if (active) setMissing(true);
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [runDir, item?.path]);

  const meta = [
    item.width && item.height ? `${item.width}×${item.height}` : '',
    item.durationMs ? `${(item.durationMs / 1000).toFixed(1)}s` : '',
    item.fps ? `@ ${item.fps}fps` : '',
    formatKb(item.bytes),
  ].filter(Boolean).join(' · ');

  return html`
    <figure class="gf-visual-item" style="margin:6px 0;padding:6px;border:1px solid var(--border,#333);border-radius:6px;background:var(--surface-2,rgba(0,0,0,0.18));max-width:380px;">
      ${url && isVideo && html`
        <video src=${url} controls muted loop playsinline
          style="display:block;width:100%;max-height:220px;border-radius:4px;background:#0e1116;"></video>`}
      ${url && !isVideo && html`
        <img src=${url} alt=${item.label || item.path}
          style="display:block;width:100%;max-height:220px;object-fit:contain;border-radius:4px;background:#0e1116;" />`}
      ${!url && !missing && html`<div class="gf-muted" style="font-size:11px;padding:6px;">Loading ${item.path}…</div>`}
      ${missing && html`<div class="gf-muted" style="font-size:11px;padding:6px;">Saved at <code>${item.path}</code></div>`}
      <figcaption style="font-size:11px;margin-top:4px;opacity:0.85;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <span><i class=${`fas ${isVideo ? 'fa-film' : 'fa-eye'}`}></i> <code>${item.path}</code></span>
        <span>${meta}</span>
      </figcaption>
    </figure>`;
}

/**
 * Renders saved visual/video evidence captured during a build step.
 * Reads binary clips/stills lazily from `<runDir>/evidence/` so trace.json
 * stays tiny (metadata refs only).
 */
export function VisualEvidenceStrip({ items, runDir }) {
  if (!Array.isArray(items) || !items.length) return null;
  return html`
    <div class="gf-visual-strip" style="display:flex;flex-wrap:wrap;gap:8px;margin-top:6px;">
      ${items.map((item, i) => html`<${EvidenceItem} key=${`${item.path || i}-${i}`} item=${item} runDir=${runDir} />`)}
    </div>`;
}
