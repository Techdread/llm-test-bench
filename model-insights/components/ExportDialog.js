// Unified Export-to-Disk dialog for any generation in Model Insights:
// - Package ZIP (.zip) or unpacked folder directly on disk (every app)
// - Standalone single file (.html for Forge/Prompt Gallery, .svg for SVG, .json for Mesh)
// - Native Windows (.zip with .exe) / Linux (.tar.gz) desktop build for C-stack Forge games

import { html } from 'htm/preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  assembleArtefactPackage,
  buildCGameDesktopPackage,
  buildForgeStandaloneHtml,
  canPickDirectory,
  canPickFolder,
  formatSize,
  isThreeForgeApp,
  normalizeExtension,
  normalizeHtmlName,
  primarySingleFile,
  readCGameExportInfo,
  readForgeProjectEntries,
  saveBlobToDisk,
  saveUnpackedPackageToDisk,
  suggestPackageStem,
  zipPackageEntries,
} from '../services/exportPackage.js';

const PICKER_IDS = {
  zip: 'model-insights-package-zip',
  folder: 'model-insights-package-dir',
  single: 'model-insights-single-file',
  desktop: 'model-insights-desktop-pkg',
};

const DESKTOP_ICONS = {
  'windows-x86_64': 'fa-brands fa-windows',
  'linux-x86_64': 'fa-brands fa-linux',
};

export function ExportDialog({
  record,
  initialPayload = null,
  rootHandle = null,
  loadPayload,
  loadThinking,
  onNotify,
  onClose,
}) {
  const [name, setName] = useState(() => suggestPackageStem(record));
  const [includeMetadata, setIncludeMetadata] = useState(true);
  const [includeThinking, setIncludeThinking] = useState(Boolean(record?.hasThinking));
  const [includeLargeMedia, setIncludeLargeMedia] = useState(false);

  const [payload, setPayload] = useState(initialPayload);
  const [projectEntries, setProjectEntries] = useState(null);
  const [thinking, setThinking] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Standalone HTML build for Forge projects
  const [forgeHtml, setForgeHtml] = useState(null); // null | { busy } | buildStandaloneHtml result | { error }

  // C-game native desktop export state
  const [cInfo, setCInfo] = useState(null);         // null | { isC, files, manifest }
  const [desktopTools, setDesktopTools] = useState(null);
  const [desktopTargets, setDesktopTargets] = useState([]);
  const [desktopLibsLabel, setDesktopLibsLabel] = useState('');
  const [desktopResults, setDesktopResults] = useState({}); // targetId -> { busy } | result

  const [busyAction, setBusyAction] = useState('');
  const [status, setStatus] = useState(null); // { ok, text }
  const inputRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, []);

  // Load payload, project entries (for Forge), thinking trace, and C desktop eligibility.
  useEffect(() => {
    let live = true;
    setLoading(true);
    setLoadError('');
    setProjectEntries(null);
    setCInfo(null);
    setForgeHtml(null);

    (async () => {
      try {
        const loadedPayload = initialPayload || (loadPayload ? await loadPayload(record) : null);
        if (!live) return;
        setPayload(loadedPayload);

        const tasks = [];
        if (loadedPayload?.kind === 'forge' && loadedPayload.projectHandle) {
          tasks.push(
            readForgeProjectEntries(loadedPayload.projectHandle).then(entries => {
              if (live) setProjectEntries(entries);
            }),
          );
          tasks.push(
            readCGameExportInfo(loadedPayload.projectHandle)
              .then(async info => {
                if (!live) return;
                setCInfo(info);
                if (info.isC) {
                  const mod = await import('../../shared/forge/services/cgame/desktopExport.js');
                  if (!live) return;
                  setDesktopTargets(mod.DESKTOP_TARGETS || []);
                  const spec = mod.desktopBuildSpec(info.manifest, { title: record?.title });
                  setDesktopLibsLabel(mod.desktopLibrariesLabel(spec));
                  const tools = await mod.desktopToolchains();
                  if (live) setDesktopTools(tools);
                }
              })
              .catch(() => { if (live) setCInfo({ isC: false }); }),
          );
        }
        if (record?.hasThinking && loadThinking) {
          tasks.push(
            loadThinking(record)
              .then(text => { if (live) setThinking(text || ''); })
              .catch(() => {}),
          );
        }
        await Promise.all(tasks);
      } catch (err) {
        if (live) setLoadError(err?.message || 'Could not read generation files.');
      } finally {
        if (live) setLoading(false);
      }
    })();

    return () => { live = false; };
  }, [record?.uid]);

  // Build standalone HTML preview metadata for Forge web/3D runs (skip C games which need native/wasm).
  useEffect(() => {
    if (payload?.kind !== 'forge' || !payload.projectHandle) return undefined;
    if (cInfo?.isC) { setForgeHtml(null); return undefined; }
    let live = true;
    setForgeHtml({ busy: true });
    buildForgeStandaloneHtml(payload.projectHandle, {
      appId: record?.appId,
      includeLargeMedia,
    })
      .then(res => { if (live) setForgeHtml(res); })
      .catch(err => { if (live) setForgeHtml({ ok: false, error: err?.message || 'HTML build failed' }); });
    return () => { live = false; };
  }, [payload, cInfo?.isC, record?.appId, includeLargeMedia]);

  const assembled = useMemo(() => {
    if (!payload) return null;
    if (payload.kind === 'forge' && !projectEntries) return null;
    return assembleArtefactPackage({
      record,
      payload,
      projectEntries,
      thinking,
      includeMetadata,
      includeThinking,
    });
  }, [record, payload, projectEntries, thinking, includeMetadata, includeThinking]);

  const singleFile = useMemo(() => {
    if (!payload || payload.kind === 'forge') return null;
    return primarySingleFile(record, payload);
  }, [record, payload]);

  const cleanStem = useMemo(() => (
    String(name || '').trim().replace(/\.(zip|html?|svg|json|tar\.gz)$/i, '') || suggestPackageStem(record)
  ), [name, record]);

  const zipFilename = normalizeExtension(cleanStem, '.zip');
  const htmlFilename = normalizeHtmlName(cleanStem);

  const report = (ok, text) => {
    setStatus({ ok, text });
    onNotify?.(text, ok ? 'success' : 'error');
  };

  const handleSaveZip = async (toFolder) => {
    if (!assembled || busyAction) return;
    setBusyAction(toFolder ? 'zip-folder' : 'zip-download');
    setStatus(null);
    try {
      const bytes = zipPackageEntries(assembled.entries);
      const blob = new Blob([bytes], { type: 'application/zip' });
      const saved = await saveBlobToDisk(blob, {
        filename: zipFilename,
        kind: 'zip',
        pickerId: PICKER_IDS.zip,
        toFolder,
      });
      if (!saved) return;
      report(true, `Exported ${saved.filename} (${formatSize(saved.bytes)}, ${assembled.fileCount} files).`);
    } catch (err) {
      report(false, `ZIP export failed: ${err?.message || err}`);
    } finally {
      setBusyAction('');
    }
  };

  const handleSaveFolder = async () => {
    if (!assembled || busyAction) return;
    setBusyAction('folder');
    setStatus(null);
    try {
      const saved = await saveUnpackedPackageToDisk(assembled.entries, {
        folderName: cleanStem,
        pickerId: PICKER_IDS.folder,
      });
      if (!saved) return;
      report(true, `Saved ${saved.files} files (${formatSize(saved.bytes)}) into ${saved.parentName}/${saved.folderName}/.`);
    } catch (err) {
      report(false, `Folder export failed: ${err?.message || err}`);
    } finally {
      setBusyAction('');
    }
  };

  const handleSaveStandaloneHtml = async (toFolder) => {
    if (!forgeHtml?.ok || busyAction) return;
    setBusyAction(toFolder ? 'html-folder' : 'html-download');
    setStatus(null);
    try {
      const blob = new Blob([forgeHtml.html], { type: 'text/html;charset=utf-8' });
      const saved = await saveBlobToDisk(blob, {
        filename: htmlFilename,
        kind: 'html',
        pickerId: PICKER_IDS.single,
        toFolder,
      });
      if (!saved) return;
      report(true, `Saved ${saved.filename} (${formatSize(saved.bytes)}).`);
    } catch (err) {
      report(false, `HTML export failed: ${err?.message || err}`);
    } finally {
      setBusyAction('');
    }
  };

  const handleSaveSingleFile = async (toFolder) => {
    if (!singleFile || busyAction) return;
    setBusyAction(toFolder ? 'single-folder' : 'single-download');
    setStatus(null);
    try {
      const filename = normalizeExtension(cleanStem, singleFile.ext);
      const blob = singleFile.blob();
      const saved = await saveBlobToDisk(blob, {
        filename,
        kind: singleFile.kind,
        pickerId: PICKER_IDS.single,
        toFolder,
      });
      if (!saved) return;
      report(true, `Saved ${saved.filename} (${formatSize(saved.bytes)}).`);
    } catch (err) {
      report(false, `Export failed: ${err?.message || err}`);
    } finally {
      setBusyAction('');
    }
  };

  const handleBuildDesktop = async (target) => {
    if (!cInfo?.isC) return;
    setDesktopResults(prev => ({ ...prev, [target.id]: { busy: true } }));
    setStatus(null);
    try {
      const res = await buildCGameDesktopPackage({
        record,
        files: cInfo.files,
        manifest: cInfo.manifest,
        target: target.id,
        rootHandle,
      });
      setDesktopResults(prev => ({ ...prev, [target.id]: res }));
      if (res.ok) {
        report(true, `Built ${res.fileName} (${formatSize(res.packageBytes.length)}). Click Save or Download to copy to disk.`);
      } else {
        report(false, `Desktop build failed for ${target.label}.`);
      }
    } catch (err) {
      setDesktopResults(prev => ({ ...prev, [target.id]: { ok: false, log: err?.message || String(err) } }));
      report(false, `Desktop build failed: ${err?.message || err}`);
    }
  };

  const handleSaveDesktopPackage = async (res, toFolder) => {
    if (!res?.ok || !res.packageBytes) return;
    const isZip = res.fileName.endsWith('.zip');
    const blob = new Blob([res.packageBytes], { type: isZip ? 'application/zip' : 'application/gzip' });
    try {
      const saved = await saveBlobToDisk(blob, {
        filename: res.fileName,
        kind: isZip ? 'zip' : 'gz',
        pickerId: PICKER_IDS.desktop,
        toFolder,
      });
      if (saved) report(true, `Saved ${saved.filename} (${formatSize(saved.bytes)}).`);
    } catch (err) {
      report(false, `Save failed: ${err?.message || err}`);
    }
  };

  const previewPaths = useMemo(() => (
    assembled ? Object.keys(assembled.entries).sort() : []
  ), [assembled]);

  const pickerAvailable = canPickFolder();
  const folderAvailable = canPickDirectory();
  const desktopBusy = Object.values(desktopResults).some(r => r?.busy);

  return html`
    <div class="modal-overlay" onClick=${onClose}>
      <div class="modal export-modal" onClick=${e => e.stopPropagation()} role="dialog" aria-label="Export generation to disk">
        <div class="modal-header">
          <div>
            <h2><i class="fa-solid fa-box-archive" style=${{ marginRight: '8px', color: 'var(--accent)' }}></i>Export to Hard Disk</h2>
            <div class="export-subtitle">
              <span class="app-badge" style=${{ borderColor: record.appColor, color: record.appColor }}>
                <i class=${`fa-solid ${record.appIcon}`}></i> ${record.appShort}
              </span>
              <strong>${record.title}</strong>
              <span class="export-muted">· ${record.model}</span>
            </div>
          </div>
          <button type="button" class="btn-icon" onClick=${onClose} title="Close">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div class="modal-body export-modal-body">
          ${loading && html`
            <div class="export-loading">
              <i class="fa-solid fa-spinner fa-spin"></i> Reading artefact files…
            </div>
          `}
          ${loadError && html`<div class="export-alert is-error">${loadError}</div>`}

          ${!loading && !loadError && html`
            <div class="form-group">
              <label for="export-base-name">Package / file name</label>
              <input
                id="export-base-name"
                ref=${inputRef}
                type="text"
                class="form-input"
                value=${name}
                onInput=${e => setName(e.target.value)}
                placeholder=${suggestPackageStem(record)}
              />
            </div>

            <section class="export-section">
              <div class="export-section-head">
                <div>
                  <strong><i class="fa-solid fa-file-zipper"></i> Complete Package (.zip or Folder)</strong>
                  <div class="export-muted">
                    ${assembled
                      ? `${assembled.fileCount} file${assembled.fileCount === 1 ? '' : 's'} · ${formatSize(assembled.totalBytes)} uncompressed · ${zipFilename}`
                      : 'Preparing files…'}
                  </div>
                </div>
              </div>

              <div class="export-options-row">
                <label class="export-check">
                  <input type="checkbox" checked=${includeMetadata} onChange=${e => setIncludeMetadata(e.target.checked)} />
                  Include <code>README.txt</code> & <code>export-manifest.json</code>
                </label>
                ${record?.hasThinking && html`
                  <label class="export-check">
                    <input type="checkbox" checked=${includeThinking} onChange=${e => setIncludeThinking(e.target.checked)} />
                    Include <code>thinking.txt</code>
                  </label>
                `}
              </div>

              ${previewPaths.length > 0 && html`
                <details class="export-filelist">
                  <summary>Preview ${previewPaths.length} packaged file${previewPaths.length === 1 ? '' : 's'}</summary>
                  <ul>
                    ${previewPaths.slice(0, 60).map(path => html`<li key=${path}><code>${path}</code></li>`)}
                    ${previewPaths.length > 60 && html`<li class="export-muted">…and ${previewPaths.length - 60} more</li>`}
                  </ul>
                </details>
              `}

              <div class="export-btn-row">
                ${pickerAvailable && html`
                  <button type="button" class="btn btn-primary" disabled=${!assembled || Boolean(busyAction)}
                    onClick=${() => handleSaveZip(true)}
                    title="Choose where to save the .zip on disk (Chrome remembers the folder)">
                    <i class=${`fa-solid ${busyAction === 'zip-folder' ? 'fa-spinner fa-spin' : 'fa-folder-open'}`}></i>
                    Save .zip to folder…
                  </button>
                `}
                <button type="button" class=${`btn ${pickerAvailable ? '' : 'btn-primary'}`}
                  disabled=${!assembled || Boolean(busyAction)}
                  onClick=${() => handleSaveZip(false)}>
                  <i class=${`fa-solid ${busyAction === 'zip-download' ? 'fa-spinner fa-spin' : 'fa-download'}`}></i>
                  Download .zip
                </button>
                ${folderAvailable && html`
                  <button type="button" class="btn" disabled=${!assembled || Boolean(busyAction)}
                    onClick=${handleSaveFolder}
                    title="Write all files unpacked into a new subfolder on disk">
                    <i class=${`fa-solid ${busyAction === 'folder' ? 'fa-spinner fa-spin' : 'fa-folder-plus'}`}></i>
                    Export unpacked folder…
                  </button>
                `}
              </div>
            </section>

            ${payload?.kind === 'forge' && !cInfo?.isC && html`
              <section class="export-section">
                <div class="export-section-head">
                  <div>
                    <strong><i class="fa-solid fa-file-code"></i> Standalone Single-File HTML</strong>
                    <div class="export-muted">
                      ${forgeHtml?.busy
                        ? 'Bundling scripts, styles and assets into one HTML page…'
                        : forgeHtml?.ok
                          ? `${htmlFilename} · ${formatSize(new Blob([forgeHtml.html]).size)} (double-click to run offline)`
                          : (forgeHtml?.error || forgeHtml?.reason || 'Not available as a single HTML file (use the Package ZIP above)')}
                    </div>
                  </div>
                </div>

                ${isThreeForgeApp(record?.appId) && html`
                  <label class="export-check">
                    <input type="checkbox" checked=${includeLargeMedia} onChange=${e => setIncludeLargeMedia(e.target.checked)} />
                    Inline media files larger than 2 MB
                  </label>
                `}

                ${forgeHtml?.missing?.length > 0 && html`
                  <div class="export-alert is-warn">
                    Some files are loaded dynamically and could not be inlined (${forgeHtml.missing.slice(0, 4).join(', ')}${forgeHtml.missing.length > 4 ? '…' : ''}). Use <strong>Complete Package (.zip or Folder)</strong> above if the page needs them.
                  </div>
                `}

                <div class="export-btn-row">
                  ${pickerAvailable && html`
                    <button type="button" class="btn" disabled=${!forgeHtml?.ok || Boolean(busyAction)}
                      onClick=${() => handleSaveStandaloneHtml(true)}>
                      <i class=${`fa-solid ${busyAction === 'html-folder' ? 'fa-spinner fa-spin' : 'fa-folder-open'}`}></i>
                      Save .html to folder…
                    </button>
                  `}
                  <button type="button" class="btn" disabled=${!forgeHtml?.ok || Boolean(busyAction)}
                    onClick=${() => handleSaveStandaloneHtml(false)}>
                    <i class=${`fa-solid ${busyAction === 'html-download' ? 'fa-spinner fa-spin' : 'fa-download'}`}></i>
                    Download .html
                  </button>
                </div>
              </section>
            `}

            ${singleFile && html`
              <section class="export-section">
                <div class="export-section-head">
                  <div>
                    <strong><i class="fa-solid fa-file-export"></i> ${singleFile.label}</strong>
                    <div class="export-muted">
                      ${normalizeExtension(cleanStem, singleFile.ext)} · ${formatSize(singleFile.bytes)}
                    </div>
                  </div>
                </div>
                <div class="export-btn-row">
                  ${pickerAvailable && html`
                    <button type="button" class="btn" disabled=${Boolean(busyAction)}
                      onClick=${() => handleSaveSingleFile(true)}>
                      <i class=${`fa-solid ${busyAction === 'single-folder' ? 'fa-spinner fa-spin' : 'fa-folder-open'}`}></i>
                      Save ${singleFile.ext} to folder…
                    </button>
                  `}
                  <button type="button" class="btn" disabled=${Boolean(busyAction)}
                    onClick=${() => handleSaveSingleFile(false)}>
                    <i class=${`fa-solid ${busyAction === 'single-download' ? 'fa-spinner fa-spin' : 'fa-download'}`}></i>
                    Download ${singleFile.ext}
                  </button>
                </div>
              </section>
            `}

            ${cInfo?.isC && html`
              <section class="export-section">
                <div class="export-section-head">
                  <div>
                    <strong><i class="fa-solid fa-desktop"></i> Native Desktop Package (Windows / Linux)</strong>
                    <div class="export-muted">
                      Builds this C game natively (${desktopLibsLabel || 'desktop libs'}) with source, CMakeLists.txt & licences via serve.py.
                    </div>
                  </div>
                </div>
                <div class="export-desktop-list">
                  ${desktopTargets.map(target => {
                    const tool = desktopTools?.[target.lane];
                    const available = tool?.available;
                    const res = desktopResults[target.id];
                    return html`
                      <div class="export-desktop-row" key=${target.id}>
                        <div class="export-desktop-row-top">
                          <i class=${DESKTOP_ICONS[target.id] || 'fa-solid fa-desktop'}></i>
                          <strong>${target.label}</strong>
                          <span class="export-muted">${target.package === 'zip' ? '.zip with .exe' : '.tar.gz executable'}</span>
                          <span style=${{ marginLeft: 'auto' }}></span>
                          <button type="button" class="btn btn-xs" disabled=${desktopBusy || !available}
                            title=${available ? `Build with ${tool.cc || 'host compiler'}` : (tool?.reason || 'Checking build service…')}
                            onClick=${() => handleBuildDesktop(target)}>
                            <i class=${`fa-solid ${res?.busy ? 'fa-spinner fa-spin' : 'fa-hammer'}`}></i>
                            ${res && !res.busy ? 'Rebuild' : 'Build'}
                          </button>
                        </div>
                        ${tool && !available && html`<div class="export-alert is-warn">${tool.reason}</div>`}
                        ${res?.busy && html`<div class="export-muted">Compiling and packaging…</div>`}
                        ${res && !res.busy && res.ok && html`
                          <div class="export-desktop-ready">
                            <span><code>${res.fileName}</code> (${formatSize(res.packageBytes.length)})</span>
                            <div class="export-btn-row">
                              ${pickerAvailable && html`
                                <button type="button" class="btn btn-xs btn-primary" onClick=${() => handleSaveDesktopPackage(res, true)}>
                                  <i class="fa-solid fa-folder-open"></i> Save…
                                </button>
                              `}
                              <button type="button" class="btn btn-xs" onClick=${() => handleSaveDesktopPackage(res, false)}>
                                <i class="fa-solid fa-download"></i> Download
                              </button>
                            </div>
                          </div>
                        `}
                        ${res && !res.busy && !res.ok && html`
                          <div class="export-alert is-error">${res.log || 'Build failed.'}</div>
                        `}
                      </div>
                    `;
                  })}
                </div>
              </section>
            `}

            ${status && html`
              <div class=${`export-alert ${status.ok ? 'is-ok' : 'is-error'}`} role="status">
                ${status.text}
              </div>
            `}
          `}
        </div>

        <div class="modal-footer">
          <button type="button" class="btn" onClick=${onClose}>Close</button>
        </div>
      </div>
    </div>
  `;
}
