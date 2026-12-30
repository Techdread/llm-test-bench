// Polymorphic live stage for Model Insights: plays Prompt Gallery HTML,
// Forge multi-file games/3D animations/simulations (via shared previewer.js),
// animated SVGs (with optional reference comparison), and LLM Mesh Studio
// 3D meshes (via llm-mesh-studio's studioViewer.js).

import { html } from 'htm/preact';
import { useEffect, useState } from 'preact/hooks';
import { buildProjectPreview } from '../../shared/forge/services/previewAdapters.js';

const VIEWPORTS = [
  { id: 'fit',    label: 'Fit',      style: null },
  { id: 'hd',     label: '1280×720', style: { width: '1280px', height: '720px' } },
  { id: 'desk',   label: '960×600',  style: { width: '960px', height: '600px' } },
  { id: 'square', label: '640×640',  style: { width: '640px', height: '640px' } },
];

function svgDataUrl(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(String(svg || ''))}`;
}

// LLM Mesh Studio's viewer is loaded only when a mesh is played. The public site
// does not ship it (public-mvp/config.json leaves MeshCanvas.js out).
function LazyMeshCanvas(props) {
  const [state, setState] = useState({ MeshCanvas: null, error: '' });
  useEffect(() => {
    let live = true;
    import('./MeshCanvas.js').then(
      (mod) => { if (live) setState({ MeshCanvas: mod.MeshCanvas, error: '' }); },
      (err) => { if (live) setState({ MeshCanvas: null, error: err?.message || 'Could not load the 3D mesh viewer' }); },
    );
    return () => { live = false; };
  }, []);
  if (state.error) {
    return html`<div class="stage-empty is-err"><i class="fa-solid fa-cubes"></i><strong>3D mesh preview unavailable</strong><span>${state.error}</span></div>`;
  }
  return state.MeshCanvas ? html`<${state.MeshCanvas} ...${props} />` : null;
}

export function PlayableStage({
  record,
  payload,
  loading,
  error,
  viewport = 'fit',
  onViewportChange,
  fullscreen = false,
  onToggleFullscreen,
  onReload,
}) {
  const [forgeUrl, setForgeUrl] = useState('');
  const [forgeError, setForgeError] = useState('');
  const [showContactSheet, setShowContactSheet] = useState(false);
  const [svgBg, setSvgBg] = useState('checker');
  const [showRef, setShowRef] = useState(false);
  const [meshSurface, setMeshSurface] = useState('textured');
  const [meshDetail, setMeshDetail] = useState('master');
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    setShowContactSheet(false);
    setShowRef(false);
    setForgeUrl('');
    setForgeError('');
  }, [record?.uid]);

  useEffect(() => {
    if (payload?.kind !== 'forge' || !payload.projectHandle) {
      setForgeUrl('');
      setForgeError('');
      return undefined;
    }
    let active = true;
    let revoke = null;
    (async () => {
      try {
        const built = await buildProjectPreview(payload.projectHandle, { stack: payload.stack || 'web' });
        if (!active) { built?.revoke?.(); return; }
        if (!built?.ok || !built.url) {
          setForgeError(built?.error || (built?.reason === 'compile-error'
            ? (built.compile?.diagnostics?.[0]?.message || 'C sources did not compile for preview')
            : 'Project could not be bundled for preview (no playable web/Wasm entry)'));
          return;
        }
        revoke = built.revoke;
        setForgeUrl(built.url);
      } catch (err) {
        if (active) setForgeError(err?.message || 'Failed to build Forge preview');
      }
    })();
    return () => {
      active = false;
      try { revoke?.(); } catch { /* ignore */ }
    };
  }, [payload, reloadNonce]);

  const vp = VIEWPORTS.find(v => v.id === viewport) || VIEWPORTS[0];

  const renderSurface = () => {
    if (!record) {
      return html`<div class="stage-empty"><i class="fa-solid fa-play"></i><span>Select an artefact from the list to play and inspect it.</span></div>`;
    }
    if (loading) {
      return html`<div class="stage-empty"><i class="fa-solid fa-spinner fa-spin"></i><span>Loading ${record.title}…</span></div>`;
    }
    if (error || forgeError) {
      return html`<div class="stage-empty is-err"><i class="fa-solid fa-triangle-exclamation"></i><strong>Preview failed</strong><span>${error || forgeError}</span></div>`;
    }
    if (!payload) {
      return html`<div class="stage-empty"><i class="fa-solid fa-ban"></i><span>No playable artefact saved for this run.</span></div>`;
    }

    if (payload.kind === 'html') {
      if (!payload.html?.trim()) return html`<div class="stage-empty"><i class="fa-solid fa-file-code"></i><span>Empty HTML file.</span></div>`;
      return html`
        <iframe
          key=${`${record.uid}:${reloadNonce}`}
          class="stage-iframe"
          sandbox="allow-scripts allow-modals allow-pointer-lock"
          srcdoc=${payload.html}
          title=${record.title}
        ></iframe>
      `;
    }

    if (payload.kind === 'showcase') {
      // The source app's own player, on this site, showing only the piece.
      return html`
        <iframe
          key=${`${record.uid}:${reloadNonce}`}
          class="stage-iframe"
          allow="autoplay; fullscreen"
          src=${payload.src}
          title=${record.title}
        ></iframe>
      `;
    }

    if (payload.kind === 'forge') {
      if (showContactSheet && payload.contactSheetUrl) {
        return html`<div class="stage-image-wrap"><img src=${payload.contactSheetUrl} alt="Contact sheet" /></div>`;
      }
      if (!forgeUrl) {
        return html`<div class="stage-empty"><i class="fa-solid fa-spinner fa-spin"></i><span>Bundling project files…</span></div>`;
      }
      return html`
        <iframe
          key=${`${record.uid}:${reloadNonce}:${forgeUrl}`}
          class="stage-iframe"
          sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-modals"
          allow="autoplay; fullscreen; xr-spatial-tracking"
          src=${forgeUrl}
          title=${record.title}
        ></iframe>
      `;
    }

    if (payload.kind === 'svg') {
      if (!payload.svg?.trim()) return html`<div class="stage-empty"><i class="fa-solid fa-image"></i><span>Empty SVG file.</span></div>`;
      return html`
        <div class=${`stage-svg-wrap bg-${svgBg} ${showRef && payload.referenceUrl ? 'with-ref' : ''}`}>
          <div class="stage-svg-pane">
            <img src=${svgDataUrl(payload.svg)} alt=${record.title} />
          </div>
          ${showRef && payload.referenceUrl && html`
            <div class="stage-svg-pane stage-ref-pane">
              <span class="stage-ref-tag">Reference</span>
              <img src=${payload.referenceUrl} alt="Reference" />
            </div>
          `}
        </div>
      `;
    }

    if (payload.kind === 'mesh') {
      if (!payload.source) return html`<div class="stage-empty"><i class="fa-solid fa-cubes"></i><span>No mesh geometry saved on this version.</span></div>`;
      return html`<${LazyMeshCanvas} source=${payload.source} meshKind=${payload.meshKind} rigging=${payload.rigging} surface=${meshSurface} detail=${meshDetail} />`;
    }

    return html`<div class="stage-empty"><span>Unsupported artefact type.</span></div>`;
  };

  return html`
    <div class=${`playable-stage ${fullscreen ? 'is-fullscreen' : ''}`}>
      <div class="stage-toolbar">
        <div class="stage-title-group">
          ${record && html`<span class="app-dot" style=${{ background: record.appColor }}></span>`}
          <strong class="stage-title" title=${record?.title || ''}>${record?.title || 'Playable Stage'}</strong>
          ${record && html`<span class="stage-model-tag">${record.model} · ${record.machine}</span>`}
        </div>
        <div class="stage-controls">
          ${payload?.kind === 'svg' && html`
            <div class="stage-btn-group">
              ${['checker', 'light', 'dark'].map(bg => html`
                <button key=${bg} type="button" class=${`btn btn-xs ${svgBg === bg ? 'btn-primary' : ''}`}
                  onClick=${() => setSvgBg(bg)}>${bg}</button>
              `)}
              ${payload.referenceUrl && html`
                <button type="button" class=${`btn btn-xs ${showRef ? 'btn-primary' : ''}`}
                  onClick=${() => setShowRef(v => !v)}>Ref</button>
              `}
            </div>
          `}
          ${payload?.kind === 'forge' && payload.contactSheetUrl && html`
            <button type="button" class=${`btn btn-xs ${showContactSheet ? 'btn-primary' : ''}`}
              onClick=${() => setShowContactSheet(v => !v)}>
              <i class="fa-solid fa-table-cells"></i> ${showContactSheet ? 'Live 3D' : 'Contact Sheet'}
            </button>
          `}
          ${payload?.kind === 'mesh' && html`
            <select class="form-input chart-select" value=${meshSurface} onChange=${e => setMeshSurface(e.target.value)}>
              <option value="textured">Textured</option>
              <option value="clay">Clay</option>
              <option value="wireframe">Wireframe</option>
            </select>
            <select class="form-input chart-select" value=${meshDetail} onChange=${e => setMeshDetail(e.target.value)}>
              <option value="master">Master</option>
              <option value="lod0">LOD 0</option>
              <option value="lod1">LOD 1</option>
              <option value="lod2">LOD 2</option>
              <option value="lod3">LOD 3</option>
            </select>
          `}

          ${['html', 'forge', 'showcase'].includes(payload?.kind) && onViewportChange && html`
            <select class="form-input chart-select" aria-label="Stage viewport size" value=${viewport}
              onChange=${e => onViewportChange(e.target.value)}>
              ${VIEWPORTS.map(v => html`<option key=${v.id} value=${v.id}>${v.label}</option>`)}
            </select>
          `}

          ${record && html`
            <button type="button" class="btn btn-xs" title="Reload preview" onClick=${() => { setReloadNonce(n => n + 1); onReload?.(); }}>
              <i class="fa-solid fa-rotate-right"></i>
            </button>
          `}
          ${record && onToggleFullscreen && html`
            <button type="button" class="btn btn-xs" title=${fullscreen ? 'Exit full screen (Esc)' : 'Full screen stage'}
              onClick=${onToggleFullscreen}>
              <i class=${`fa-solid ${fullscreen ? 'fa-compress' : 'fa-expand'}`}></i>
              ${fullscreen ? 'Exit' : 'Full screen'}
            </button>
          `}
        </div>
      </div>

      <div class=${`stage-viewport ${vp.style ? 'is-fixed-size' : ''}`}>
        <div class="stage-frame-box" style=${vp.style || undefined}>
          ${renderSurface()}
        </div>
      </div>
    </div>
  `;
}
