import { html } from 'htm/preact';
import { useEffect, useRef, useState, useCallback } from 'preact/hooks';
import {
  MAX_BUILD_REFERENCES,
  RECOMMENDED_MAX_REFERENCES,
  REFERENCE_ROLES,
  addGameReference,
  listGameReferences,
  referenceSlugForGame,
  removeGameReference,
  roleLabel,
  updateGameReference,
} from '../services/referenceCatalogue.js';

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function extractImageFiles(fileListOrItems) {
  const files = [];
  for (const entry of [...(fileListOrItems || [])]) {
    const file = typeof entry?.getAsFile === 'function' ? entry.getAsFile() : entry;
    if (file && /^image\/(png|jpe?g|webp|gif)$/i.test(file.type || '')) {
      files.push(file);
    } else if (file && /\.(png|jpe?g|webp|gif)$/i.test(file.name || '')) {
      files.push(file);
    }
  }
  return files;
}

/**
 * Lightbox preview overlay for inspecting a reference screenshot at full size.
 */
function Lightbox({ item, onClose }) {
  if (!item) return null;
  return html`
    <div class="gf-ref-lightbox" onClick=${onClose} role="dialog" aria-modal="true" aria-label=${item.label || item.originalName}>
      <div class="gf-ref-lightbox-inner" onClick=${e => e.stopPropagation()}>
        <img src=${item.previewUrl} alt=${item.label || item.originalName} />
        <div class="gf-ref-lightbox-bar">
          <span>
            <b>${roleLabel(item.role)}</b>
            ${item.label ? ` · ${item.label}` : ` · ${item.originalName}`}
            ${item.width && item.height ? ` (${item.width}×${item.height})` : ''}
          </span>
          <button type="button" class="gf-btn" onClick=${onClose}>Close</button>
        </div>
      </div>
    </div>`;
}

/**
 * Full per-game Visual Reference Catalogue modal (opened from Library cards or
 * BuildView's Manage button). Supports multi-file upload, drag & drop, Ctrl+V
 * clipboard paste, inline role/caption editing, lightbox zoom, and deletion.
 */
export function ReferenceCatalogueModal({
  game,
  hasRoot,
  selectable = false,
  selectedIds = [],
  onChangeSelectedIds = null,
  refVersion = 0,
  onRefsChanged = null,
  onClose,
}) {
  const slug = referenceSlugForGame(game);
  const title = game?.title || slug || 'Game';
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [lightboxItem, setLightboxItem] = useState(null);
  const [draftLabels, setDraftLabels] = useState({});
  const fileInputRef = useRef(null);
  const revokeRef = useRef(null);

  const reload = useCallback(async () => {
    if (!hasRoot || !slug) {
      revokeRef.current?.();
      revokeRef.current = null;
      setItems([]);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await listGameReferences(slug, { gameTitle: title });
      revokeRef.current?.();
      revokeRef.current = res.revoke;
      setItems(res.items);
      const labels = {};
      for (const it of res.items) labels[it.id] = it.label || '';
      setDraftLabels(labels);
    } catch (err) {
      setError(err.message || 'Could not load visual references.');
    } finally {
      setLoading(false);
    }
  }, [hasRoot, slug, title]);

  useEffect(() => {
    reload();
    return () => { revokeRef.current?.(); revokeRef.current = null; };
  }, [reload, refVersion]);

  const handleImportFiles = useCallback(async (files, source = 'upload') => {
    const valid = extractImageFiles(files);
    if (!valid.length) {
      setError('Please drop or pick PNG, JPEG, WebP, or GIF screenshots.');
      return;
    }
    if (!hasRoot) {
      setError('Connect a data folder first to save reference screenshots.');
      return;
    }
    setBusy(true);
    setError('');
    setStatus('');
    const added = [];
    const problems = [];
    for (const file of valid) {
      try {
        const saved = await addGameReference(slug, {
          file,
          originalName: file.name || `pasted-${Date.now()}.png`,
          role: 'gameplay',
          source,
          gameTitle: title,
        });
        added.push(saved);
      } catch (err) {
        problems.push(`${file.name || 'image'}: ${err.message}`);
      }
    }
    await reload();
    onRefsChanged?.();
    if (selectable && onChangeSelectedIds && added.length) {
      const next = [...selectedIds];
      for (const saved of added) {
        if (next.length >= MAX_BUILD_REFERENCES) break;
        if (!next.includes(saved.id)) next.push(saved.id);
      }
      onChangeSelectedIds(next);
    }
    if (added.length) setStatus(`Added ${added.length} screenshot${added.length === 1 ? '' : 's'} to ${title}.`);
    if (problems.length) setError(problems.join(' · '));
    setBusy(false);
  }, [hasRoot, slug, title, reload, onRefsChanged, selectable, onChangeSelectedIds, selectedIds]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (lightboxItem) setLightboxItem(null);
        else onClose?.();
      }
    };
    const onPaste = (e) => {
      const files = extractImageFiles(e.clipboardData?.items);
      if (files.length) {
        e.preventDefault();
        handleImportFiles(files, 'paste');
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('paste', onPaste);
    };
  }, [lightboxItem, onClose, handleImportFiles]);

  const toggleSelect = (id) => {
    if (!selectable || !onChangeSelectedIds) return;
    if (selectedIds.includes(id)) {
      onChangeSelectedIds(selectedIds.filter(x => x !== id));
    } else if (selectedIds.length < MAX_BUILD_REFERENCES) {
      onChangeSelectedIds([...selectedIds, id]);
    } else {
      setError(`Up to ${MAX_BUILD_REFERENCES} reference screenshots can be attached to one run.`);
    }
  };

  const handleSaveLabel = async (item) => {
    const nextLabel = String(draftLabels[item.id] ?? '').trim();
    if (nextLabel === (item.label || '')) return;
    try {
      await updateGameReference(slug, item.id, { label: nextLabel });
      await reload();
      onRefsChanged?.();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleChangeRole = async (item, nextRole) => {
    try {
      await updateGameReference(slug, item.id, { role: nextRole });
      await reload();
      onRefsChanged?.();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRemove = async (item) => {
    try {
      await removeGameReference(slug, item.id);
      if (selectedIds.includes(item.id)) {
        onChangeSelectedIds?.(selectedIds.filter(x => x !== item.id));
      }
      await reload();
      onRefsChanged?.();
      setStatus(`Removed ${item.label || item.originalName}.`);
    } catch (err) {
      setError(err.message);
    }
  };

  return html`
    <div class="gf-modal-backdrop" onClick=${onClose}>
      <div class="gf-modal gf-ref-modal" role="dialog" aria-modal="true" aria-labelledby="gf-ref-modal-title"
        onClick=${e => e.stopPropagation()}>
        <div class="gf-ref-modal-head">
          <div>
            <h2 id="gf-ref-modal-title"><i class="fas fa-images"></i> Visual References — ${title}</h2>
            <p class="gf-muted">
              Saved under your data folder (<code>references/${slug}/</code>). Used as a <b>visual style & graphics guide only</b> — never copied into generated game files. Select 0–${MAX_BUILD_REFERENCES} when starting a Build or Improve run.
            </p>
          </div>
          <button type="button" class="gf-icon-btn" onClick=${onClose} title="Close"><i class="fas fa-xmark"></i></button>
        </div>

        ${!hasRoot && html`
          <div class="gf-warn"><i class="fas fa-triangle-exclamation"></i> Connect a data folder in the toolbar to store per-game reference screenshots.</div>
        `}

        ${hasRoot && html`
          <div
            class=${`gf-ref-dropzone ${dragging ? 'is-dragging' : ''}`}
            onDragOver=${e => { e.preventDefault(); setDragging(true); }}
            onDragLeave=${() => setDragging(false)}
            onDrop=${e => {
              e.preventDefault();
              setDragging(false);
              handleImportFiles(e.dataTransfer?.files, 'drop');
            }}
          >
            <input ref=${fileInputRef} type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif"
              style=${{ display: 'none' }}
              onChange=${e => {
                const files = e.target.files;
                handleImportFiles(files, 'upload');
                e.target.value = '';
              }} />
            <i class="fas fa-cloud-arrow-up"></i>
            <span>Drop screenshots here, press <kbd>Ctrl+V</kbd> to paste from clipboard, or</span>
            <button type="button" class="gf-btn gf-primary" disabled=${busy} onClick=${() => fileInputRef.current?.click()}>
              <i class=${`fas ${busy ? 'fa-spinner fa-spin' : 'fa-plus'}`}></i> Add screenshots
            </button>
          </div>
        `}

        ${status && html`<div class="gf-ref-status">${status}</div>`}
        ${error && html`<div class="gf-warn" role="alert"><i class="fas fa-triangle-exclamation"></i> ${error}</div>`}

        <div class="gf-ref-modal-body">
          ${loading && html`<div class="gf-muted">Loading visual references…</div>`}
          ${!loading && items.length === 0 && html`
            <div class="gf-ref-empty">
              <i class="fas fa-photo-film"></i>
              <p>No reference screenshots saved for <b>${title}</b> yet.</p>
              <p class="gf-muted">Add title screens, gameplay shots, sprite sheets, or palette references — or send captures directly from Arcade Playtest Lab.</p>
            </div>
          `}
          ${!loading && items.length > 0 && html`
            <div class="gf-ref-grid">
              ${items.map(item => {
                const order = selectedIds.indexOf(item.id);
                const isSelected = order >= 0;
                return html`
                  <div key=${item.id} class=${`gf-ref-card ${isSelected ? 'is-selected' : ''}`}>
                    <div class="gf-ref-thumb-wrap" onClick=${() => setLightboxItem(item)} title="Click to enlarge">
                      ${item.previewUrl
                        ? html`<img src=${item.previewUrl} alt=${item.label || item.originalName} loading="lazy" />`
                        : html`<div class="gf-ref-missing"><i class="fas fa-image-slash"></i> Missing file</div>`}
                      ${selectable && isSelected && html`<span class="gf-ref-order-badge">#${order + 1}</span>`}
                      <span class="gf-ref-zoom-hint"><i class="fas fa-magnifying-glass-plus"></i></span>
                    </div>
                    <div class="gf-ref-card-fields">
                      ${selectable && html`
                        <label class="gf-ref-pick-toggle">
                          <input type="checkbox" checked=${isSelected} onChange=${() => toggleSelect(item.id)} />
                          <span>Use as guide in next run</span>
                        </label>
                      `}
                      <input type="text" class="gf-ref-caption-input"
                        placeholder="Caption (e.g. level 1 palette & HUD)…"
                        value=${draftLabels[item.id] ?? item.label ?? ''}
                        onInput=${e => setDraftLabels(prev => ({ ...prev, [item.id]: e.target.value }))}
                        onBlur=${() => handleSaveLabel(item)}
                        onKeyDown=${e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }} />
                      <div class="gf-ref-card-meta">
                        <select class="gf-ref-role-select" value=${item.role} aria-label="Reference role"
                          onChange=${e => handleChangeRole(item, e.target.value)}>
                          ${REFERENCE_ROLES.map(r => html`<option key=${r.id} value=${r.id}>${r.label}</option>`)}
                        </select>
                        <span class="gf-ref-dims">
                          ${item.width && item.height ? `${item.width}×${item.height} · ` : ''}${formatBytes(item.bytes)}
                        </span>
                        <button type="button" class="gf-icon-btn gf-ref-del-btn" title="Remove from catalogue"
                          onClick=${() => handleRemove(item)}>
                          <i class="fas fa-trash"></i>
                        </button>
                      </div>
                    </div>
                  </div>`;
              })}
            </div>
          `}
        </div>

        <div class="gf-modal-actions">
          ${selectable && items.length > 0 && html`
            <span class="gf-muted" style=${{ marginRight: 'auto' }}>
              ${selectedIds.length} of ${items.length} selected for next run (max ${MAX_BUILD_REFERENCES})
            </span>
          `}
          <button type="button" class="gf-btn gf-primary" onClick=${onClose}>Done</button>
        </div>
      </div>
      <${Lightbox} item=${lightboxItem} onClose=${() => setLightboxItem(null)} />
    </div>
  `;
}

/**
 * Compact selectable Visual Guide strip rendered in BuildView and Improve's
 * IterationDialog. Clicking thumbnails toggles 0..N screenshots for this run.
 */
export function ReferenceGuideStrip({
  game,
  hasRoot,
  disabled = false,
  selectedIds = [],
  onChangeSelectedIds,
  refVersion = 0,
  onRefsChanged = null,
  modelSupportsImage = true,
  compact = false,
}) {
  const slug = referenceSlugForGame(game);
  const title = game?.title || slug || 'Game';
  const [items, setItems] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [lightboxItem, setLightboxItem] = useState(null);
  const fileInputRef = useRef(null);
  const revokeRef = useRef(null);
  const selectedIdsRef = useRef(selectedIds);
  selectedIdsRef.current = selectedIds;

  const reload = useCallback(async () => {
    if (!hasRoot || !slug) {
      revokeRef.current?.();
      revokeRef.current = null;
      setItems([]);
      return;
    }
    try {
      const res = await listGameReferences(slug, { gameTitle: title });
      revokeRef.current?.();
      revokeRef.current = res.revoke;
      setItems(res.items);
      const validIds = new Set(res.items.map(i => i.id));
      const currentSelected = selectedIdsRef.current || [];
      const pruned = currentSelected.filter(id => validIds.has(id));
      if (pruned.length !== currentSelected.length) {
        onChangeSelectedIds?.(pruned);
      }
    } catch (err) {
      setError(err.message || 'Could not load visual references.');
    }
  }, [hasRoot, slug, title, onChangeSelectedIds]);

  useEffect(() => {
    reload();
    return () => { revokeRef.current?.(); revokeRef.current = null; };
  }, [reload, refVersion]);

  const toggleId = (id) => {
    if (disabled) return;
    setError('');
    if (selectedIds.includes(id)) {
      onChangeSelectedIds?.(selectedIds.filter(x => x !== id));
    } else if (selectedIds.length < MAX_BUILD_REFERENCES) {
      onChangeSelectedIds?.([...selectedIds, id]);
    } else {
      setError(`Maximum ${MAX_BUILD_REFERENCES} visual guides per run.`);
    }
  };

  const handleQuickAdd = async (files, source = 'upload') => {
    const valid = extractImageFiles(files);
    if (!valid.length || !hasRoot || !slug || disabled) return;
    setBusy(true);
    setError('');
    const added = [];
    for (const file of valid) {
      try {
        added.push(await addGameReference(slug, {
          file,
          originalName: file.name || `ref-${Date.now()}.png`,
          role: 'gameplay',
          source,
          gameTitle: title,
        }));
      } catch (err) {
        setError(err.message);
      }
    }
    await reload();
    onRefsChanged?.();
    if (added.length) {
      const next = [...selectedIds];
      for (const saved of added) {
        if (next.length >= MAX_BUILD_REFERENCES) break;
        if (!next.includes(saved.id)) next.push(saved.id);
      }
      onChangeSelectedIds?.(next);
    }
    setBusy(false);
  };

  const selectedCount = selectedIds.length;

  return html`
    <div
      class=${`gf-ref-strip ${compact ? 'is-compact' : ''} ${dragging ? 'is-dragging' : ''}`}
      onDragOver=${e => { if (!disabled && hasRoot) { e.preventDefault(); setDragging(true); } }}
      onDragLeave=${() => setDragging(false)}
      onDrop=${e => {
        e.preventDefault();
        setDragging(false);
        handleQuickAdd(e.dataTransfer?.files, 'drop');
      }}
      onPaste=${e => {
        if (disabled || !hasRoot) return;
        const files = extractImageFiles(e.clipboardData?.items);
        if (files.length) {
          e.preventDefault();
          handleQuickAdd(files, 'paste');
        }
      }}
      tabIndex="0"
    >
      <div class="gf-ref-strip-head">
        <div class="gf-ref-strip-title">
          <i class="fas fa-images"></i>
          <strong>Visual guide</strong>
          <span class=${`gf-ref-count-pill ${selectedCount > 0 ? 'active' : ''}`}>
            ${selectedCount > 0
              ? `${selectedCount} selected / ${items.length}`
              : (items.length > 0 ? `0 of ${items.length} selected` : 'none')}
          </span>
          ${selectedCount > 0 && html`<span class="gf-ref-mode-note">guide only · not bundled</span>`}
        </div>
        <div class="gf-ref-strip-actions">
          <input ref=${fileInputRef} type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif"
            style=${{ display: 'none' }}
            onChange=${e => {
              handleQuickAdd(e.target.files, 'upload');
              e.target.value = '';
            }} />
          ${hasRoot && html`
            <button type="button" class="gf-btn gf-btn-xs" disabled=${disabled || busy}
              title="Add reference screenshots to this game's catalogue (or drop/paste them here)"
              onClick=${() => fileInputRef.current?.click()}>
              <i class=${`fas ${busy ? 'fa-spinner fa-spin' : 'fa-plus'}`}></i> Add
            </button>
          `}
          ${items.length > 0 && selectedCount < Math.min(items.length, MAX_BUILD_REFERENCES) && html`
            <button type="button" class="gf-btn gf-btn-xs" disabled=${disabled}
              onClick=${() => onChangeSelectedIds?.(items.slice(0, MAX_BUILD_REFERENCES).map(i => i.id))}>
              Select all
            </button>
          `}
          ${selectedCount > 0 && html`
            <button type="button" class="gf-btn gf-btn-xs" disabled=${disabled}
              onClick=${() => onChangeSelectedIds?.([])}>
              Clear
            </button>
          `}
          ${hasRoot && html`
            <button type="button" class="gf-btn gf-btn-xs" disabled=${disabled}
              title="Open full reference catalogue to edit captions, roles, or remove screenshots"
              onClick=${() => setShowModal(true)}>
              <i class="fas fa-sliders"></i> Manage
            </button>
          `}
        </div>
      </div>

      ${!hasRoot && html`
        <div class="gf-ref-strip-hint">Connect a data folder to build and select a visual reference catalogue for this game.</div>
      `}
      ${hasRoot && items.length === 0 && html`
        <div class="gf-ref-strip-hint">
          Optional: drop, paste, or <b>Add</b> screenshots for <b>${title}</b>, then pick 1–${RECOMMENDED_MAX_REFERENCES} as a graphics & style guide before building.
        </div>
      `}

      ${items.length > 0 && html`
        <div class="gf-ref-strip-list" role="listbox" aria-label="Select visual guide screenshots" aria-multiselectable="true">
          ${items.map(item => {
            const order = selectedIds.indexOf(item.id);
            const selected = order >= 0;
            return html`
              <div
                key=${item.id}
                role="option"
                aria-selected=${selected}
                class=${`gf-ref-tile ${selected ? 'is-selected' : ''} ${disabled ? 'is-disabled' : ''}`}
                onClick=${() => toggleId(item.id)}
                title=${`${roleLabel(item.role)}: ${item.label || item.originalName} (click to ${selected ? 'deselect' : 'select'})`}
              >
                <div class="gf-ref-tile-img">
                  ${item.previewUrl
                    ? html`<img src=${item.previewUrl} alt=${item.label || item.originalName} loading="lazy" />`
                    : html`<div class="gf-ref-missing"><i class="fas fa-image-slash"></i></div>`}
                  ${selected && html`<span class="gf-ref-order-badge">#${order + 1}</span>`}
                  <button type="button" class="gf-ref-tile-zoom" title="Preview full size"
                    onClick=${e => { e.stopPropagation(); setLightboxItem(item); }}>
                    <i class="fas fa-magnifying-glass-plus"></i>
                  </button>
                </div>
                <div class="gf-ref-tile-foot">
                  <span class="gf-ref-role-chip">${roleLabel(item.role)}</span>
                  <span class="gf-ref-tile-label">${item.label || item.originalName}</span>
                </div>
              </div>`;
          })}
        </div>
      `}

      ${selectedCount > 0 && modelSupportsImage === false && html`
        <div class="gf-ref-warn">
          <i class="fas fa-triangle-exclamation"></i> Selected model looks text-only — images will be omitted on the wire and only captions sent (switch to a vision model or CLI agent to view pixels).
        </div>
      `}
      ${selectedCount > RECOMMENDED_MAX_REFERENCES && html`
        <div class="gf-ref-tip">
          <i class="fas fa-circle-info"></i> Tip: 1–${RECOMMENDED_MAX_REFERENCES} focused screenshots usually produce sharper graphics than attaching many at once.
        </div>
      `}
      ${error && html`<div class="gf-ref-warn"><i class="fas fa-triangle-exclamation"></i> ${error}</div>`}

      ${showModal && html`
        <${ReferenceCatalogueModal}
          game=${game}
          hasRoot=${hasRoot}
          selectable=${true}
          selectedIds=${selectedIds}
          onChangeSelectedIds=${onChangeSelectedIds}
          refVersion=${refVersion}
          onRefsChanged=${onRefsChanged}
          onClose=${() => { setShowModal(false); reload(); }}
        />
      `}
      <${Lightbox} item=${lightboxItem} onClose=${() => setLightboxItem(null)} />
    </div>
  `;
}
