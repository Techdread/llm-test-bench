import { html } from 'htm/preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import {
  listWan2gpImages,
  loadWan2gpImageBlob,
} from '../services/wan2gp-image-library.js';
import {
  listHubImages,
  loadHubImageBlob,
  mergeImageLibraries,
} from '../services/hub-image-library.js';

const ROWS_PER_PAGE = 6;
const COLUMN_CHOICES = [4, 6, 8];
const LIMIT_CHOICES = [48, 96, 200];
const COLUMN_KEY = 'devtools-hub-wan2gp-image-library-columns';

function initialColumns() {
  try {
    const value = Number(localStorage.getItem(COLUMN_KEY));
    return COLUMN_CHOICES.includes(value) ? value : 8;
  } catch {
    return 8;
  }
}

function formatDate(timestamp) {
  if (!timestamp) return '';
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

// Lists generated images from two places: what the hub's image apps saved to
// the data folder (Cute Animals, Game Art Studio, …; see hub-image-library.js)
// and every WAN2GP GPU's recent job history. `includeSaved={false}` limits it
// to the GPUs; `excludeApps` hides the calling app's own saves.
export function Wan2gpImageLibraryDialog({
  appId,
  nodeId,
  title = 'Generated image library',
  includeSaved = true,
  excludeApps,
  onSelect,
  onClose,
}) {
  const [columns, setColumns] = useState(initialColumns);
  const [limit, setLimit] = useState(96);
  const [reloadKey, setReloadKey] = useState(0);
  const [images, setImages] = useState([]);
  const [sources, setSources] = useState([]);
  const [sourceFilter, setSourceFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [previews, setPreviews] = useState({});
  const [selectedId, setSelectedId] = useState('');
  const [selecting, setSelecting] = useState(false);
  const previewUrlsRef = useRef(new Set());

  useEffect(() => {
    try { localStorage.setItem(COLUMN_KEY, String(columns)); } catch { /* private mode */ }
    setPage(0);
  }, [columns]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const skip = [appId, ...(excludeApps || [])].filter(Boolean);
    Promise.allSettled([
      listWan2gpImages({ limit, nodeId, appId, signal: controller.signal }),
      includeSaved ? listHubImages({ signal: controller.signal, exclude: skip }) : Promise.resolve(null),
    ])
      .then(([wan, hub]) => {
        if (controller.signal.aborted) return;
        const wanImages = wan.status === 'fulfilled' ? wan.value.images : [];
        const hubImages = hub.status === 'fulfilled' && hub.value ? hub.value.images : [];
        const merged = mergeImageLibraries(wanImages, hubImages);
        const counts = merged.reduce((acc, image) => acc.set(image.sourceId, (acc.get(image.sourceId) || 0) + 1), new Map());
        const next = [];
        if (hub.status === 'fulfilled' && hub.value) {
          for (const entry of hub.value.sources) next.push({ ...entry, count: counts.get(entry.id) || 0 });
          if (!hub.value.rootReady) next.push({ id: 'saved', name: 'Saved app images', count: 0, error: 'no data folder connected' });
        } else if (hub.status === 'rejected') {
          next.push({ id: 'saved', name: 'Saved app images', count: 0, error: hub.reason?.message || String(hub.reason) });
        }
        if (wan.status === 'fulfilled') {
          for (const entry of wan.value.nodes || []) {
            if (entry.sameAs) continue;
            next.push({ id: `node:${entry.id}`, name: entry.name, count: counts.get(`node:${entry.id}`) || 0, error: entry.error || '' });
          }
        } else {
          next.push({ id: 'wan2gp', name: 'WAN2GP', count: 0, error: wan.reason?.message || String(wan.reason) });
        }
        setImages(merged);
        setSources(next);
        setPage(0);
        setSelectedId('');
        if (!merged.length && next.every(entry => entry.error)) {
          setError(next.map(entry => `${entry.name}: ${entry.error}`).join('; '));
        }
      })
      .catch(reason => {
        if (!controller.signal.aborted) setError(reason?.message || String(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [appId, nodeId, limit, reloadKey, includeSaved, (excludeApps || []).join(',')]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const fromSource = sourceFilter ? images.filter(image => image.sourceId === sourceFilter) : images;
    if (!needle) return fromSource;
    return fromSource.filter(image => [image.name, image.prompt, image.modelType, image.jobId, image.sourceName]
      .some(value => String(value || '').toLowerCase().includes(needle)));
  }, [images, query, sourceFilter]);

  const listedSources = sources.filter(entry => !entry.error && entry.count > 0);
  const missingSources = sources.filter(entry => entry.error);

  const pageSize = columns * ROWS_PER_PAGE;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const pageImages = useMemo(
    () => filtered.slice(safePage * pageSize, safePage * pageSize + pageSize),
    [filtered, safePage, pageSize],
  );

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  useEffect(() => {
    setPage(0);
    setSelectedId('');
  }, [query, sourceFilter]);

  // WAN2GP has no thumbnail endpoint, so download only the current page and
  // cap concurrency to avoid making a 48-tile view saturate the node/network.
  // Saved app images are read from the data folder instead.
  useEffect(() => {
    const controller = new AbortController();
    const urls = new Set();
    previewUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    previewUrlsRef.current = urls;
    setPreviews({});
    let cursor = 0;

    const worker = async () => {
      while (!controller.signal.aborted) {
        const image = pageImages[cursor++];
        if (!image) return;
        try {
          const blob = image.origin === 'hub'
            ? await loadHubImageBlob(image)
            : await loadWan2gpImageBlob(image, { nodeId, appId, signal: controller.signal });
          if (controller.signal.aborted) return;
          const url = URL.createObjectURL(blob);
          urls.add(url);
          setPreviews(current => ({ ...current, [image.id]: { url, blob } }));
        } catch (reason) {
          if (!controller.signal.aborted) {
            setPreviews(current => ({
              ...current,
              [image.id]: { error: reason?.message || String(reason) },
            }));
          }
        }
      }
    };

    Promise.all(Array.from({ length: Math.min(4, pageImages.length) }, worker));
    return () => {
      controller.abort();
      urls.forEach(url => URL.revokeObjectURL(url));
      if (previewUrlsRef.current === urls) previewUrlsRef.current = new Set();
    };
  }, [pageImages, nodeId, appId]);

  useEffect(() => {
    const onKey = event => {
      if (event.key === 'Escape') onClose?.();
      if (event.key === 'ArrowLeft' && safePage > 0 && !['INPUT', 'TEXTAREA'].includes(event.target.tagName)) {
        setPage(value => Math.max(0, value - 1));
      }
      if (event.key === 'ArrowRight' && safePage < pageCount - 1 && !['INPUT', 'TEXTAREA'].includes(event.target.tagName)) {
        setPage(value => Math.min(pageCount - 1, value + 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, safePage, pageCount]);

  const selectedImage = images.find(image => image.id === selectedId) || null;
  const selectedPreview = selectedImage ? previews[selectedImage.id] : null;

  const chooseImage = async image => {
    const preview = previews[image?.id];
    if (!image || !preview?.blob || selecting) return;
    setSelecting(true);
    setError('');
    try {
      await onSelect?.({ image, blob: preview.blob });
      onClose?.();
    } catch (reason) {
      setError(reason?.message || String(reason));
      setSelecting(false);
    }
  };

  const firstShown = filtered.length ? safePage * pageSize + 1 : 0;
  const lastShown = Math.min(filtered.length, (safePage + 1) * pageSize);

  return html`
    <div class="modal-overlay wan-image-library-overlay">
      <div class="modal wan-image-library-dialog" role="dialog" aria-modal="true" aria-label=${title}>
        <header class="modal-header">
          <div class="wan-image-library-heading">
            <h2><i class="fa-solid fa-images"></i> ${title}</h2>
            <span>${listedSources.length
              ? `${listedSources.length} sources · ${images.length} images · saved by hub apps + WAN2GP GPU history`
              : 'Saved hub app images + WAN2GP GPU history'}</span>
          </div>
          <button class="btn-icon" onClick=${onClose} title="Close" aria-label="Close image library">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </header>

        <div class="wan-image-library-controls">
          <label class="wan-image-library-search">
            <i class="fa-solid fa-magnifying-glass"></i>
            <input
              type="search"
              value=${query}
              onInput=${event => setQuery(event.target.value)}
              placeholder="Search filename, prompt, model, or job…"
              aria-label="Search generated images"
            />
          </label>
          ${listedSources.length > 1 && html`
            <label>Source
              <select value=${sourceFilter} onChange=${event => setSourceFilter(event.target.value)}>
                <option value="">All sources (${images.length})</option>
                ${listedSources.map(entry => html`<option value=${entry.id}>${entry.id.startsWith('node:') ? 'GPU: ' : ''}${entry.name} (${entry.count})</option>`)}
              </select>
            </label>`}
          <label>History
            <select value=${limit} onChange=${event => setLimit(Number(event.target.value))}>
              ${LIMIT_CHOICES.map(value => html`<option value=${value}>${value} jobs per GPU</option>`)}
            </select>
          </label>
          <label>Columns
            <select value=${columns} onChange=${event => setColumns(Number(event.target.value))}>
              ${COLUMN_CHOICES.map(value => html`<option value=${value}>${value}</option>`)}
            </select>
          </label>
          <button class="btn" onClick=${() => setReloadKey(value => value + 1)} disabled=${loading}>
            <i class=${`fa-solid fa-rotate ${loading ? 'fa-spin' : ''}`}></i> Refresh
          </button>
        </div>

        ${error && html`<div class="wan-image-library-error"><i class="fa-solid fa-triangle-exclamation"></i> ${error}</div>`}
        ${!error && !loading && missingSources.length > 0 && html`
          <div class="wan-image-library-warning">
            <i class="fa-solid fa-plug-circle-xmark"></i>
            Not listed: ${missingSources.map(entry => `${entry.name} (${entry.error})`).join('; ')}
          </div>`}

        <div class="modal-body wan-image-library-body">
          ${loading ? html`
            <div class="wan-image-library-empty">
              <i class="fa-solid fa-spinner fa-spin"></i>
              <strong>Loading saved images and WAN2GP history…</strong>
            </div>
          ` : pageImages.length ? html`
            <div class="wan-image-library-grid" style=${`--wan-image-columns:${columns}`}>
              ${pageImages.map(image => {
                const preview = previews[image.id];
                return html`
                  <button
                    class=${`wan-image-library-tile ${selectedId === image.id ? 'selected' : ''}`}
                    onClick=${() => setSelectedId(image.id)}
                    onDblClick=${() => chooseImage(image)}
                    title=${[image.sourceName, image.prompt || image.name].filter(Boolean).join(' · ')}
                    aria-pressed=${selectedId === image.id}
                  >
                    <span class="wan-image-library-thumb">
                      ${preview?.url
                        ? html`<img src=${preview.url} alt=${image.name} />`
                        : preview?.error
                          ? html`<i class="fa-solid fa-image-slash" title=${preview.error}></i>`
                          : html`<i class="fa-solid fa-spinner fa-spin"></i>`}
                    </span>
                    <span class="wan-image-library-name">${image.name}</span>
                    <span class="wan-image-library-meta">${[listedSources.length > 1 ? image.sourceName : '', formatDate(image.createdAt) || image.resolution || image.modelType].filter(Boolean).join(' · ')}</span>
                  </button>
                `;
              })}
            </div>
          ` : html`
            <div class="wan-image-library-empty">
              <i class="fa-regular fa-images"></i>
              <strong>${query ? 'No images match this search' : 'No generated images found'}</strong>
              <span>Generate an image in one of the hub's image apps or on a WAN2GP GPU, then refresh.</span>
            </div>
          `}
        </div>

        <footer class="modal-footer wan-image-library-footer">
          <div class="wan-image-library-count">
            ${filtered.length ? `${firstShown}–${lastShown} of ${filtered.length}` : '0 images'}
            ${selectedImage && html`<strong title=${selectedImage.prompt}> · ${selectedImage.name}</strong>`}
          </div>
          <div class="wan-image-library-pages">
            <button class="btn-icon" disabled=${safePage <= 0} onClick=${() => setPage(value => value - 1)} title="Previous page">
              <i class="fa-solid fa-chevron-left"></i>
            </button>
            <span>Page ${safePage + 1} / ${pageCount}</span>
            <button class="btn-icon" disabled=${safePage >= pageCount - 1} onClick=${() => setPage(value => value + 1)} title="Next page">
              <i class="fa-solid fa-chevron-right"></i>
            </button>
          </div>
          <button class="btn" onClick=${onClose}>Cancel</button>
          <button
            class="btn btn-primary"
            disabled=${!selectedPreview?.blob || selecting}
            onClick=${() => chooseImage(selectedImage)}
          >
            ${selecting
              ? html`<i class="fa-solid fa-spinner fa-spin"></i> Importing…`
              : html`<i class="fa-solid fa-file-import"></i> Use image`}
          </button>
        </footer>
      </div>
    </div>
  `;
}
