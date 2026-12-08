import { html } from 'htm/preact';
import { useEffect, useState } from 'preact/hooks';
import {
  DESKTOP_TARGETS, desktopBuildSpec, desktopLibrariesLabel, desktopToolchains,
} from '../../shared/forge/services/cgame/desktopExport.js';
import { exportRunToDesktop, downloadPackage, readRunForExport } from '../services/desktopExport.js';

const mb = bytes => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
const ICONS = { 'windows-x86_64': 'fa-brands fa-windows', 'linux-x86_64': 'fa-brands fa-linux' };

// Export a C game run as a Windows or Linux program. The Hub builds it from the
// run's own source (the same libraries, built for the desktop), packages it with
// its data files, source + CMakeLists.txt and licences, keeps a copy in the data
// root and offers it as a download. The run is not changed.
export function DesktopExportDialog({ run, title, onClose }) {
  const [project, setProject] = useState(null);   // { files, manifest, isC } | { error }
  const [tools, setTools] = useState(null);
  const [results, setResults] = useState({});     // target id -> { busy } | result

  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') onClose(); };
    addEventListener('keydown', onKey);
    readRunForExport(run.projectHandle).then(setProject, error => setProject({ error: error.message }));
    desktopToolchains().then(setTools);
    return () => removeEventListener('keydown', onKey);
  }, [run.runId]);

  const spec = project?.manifest ? desktopBuildSpec(project.manifest, { title }) : null;
  const busy = Object.values(results).some(r => r?.busy);

  const build = async target => {
    setResults(prev => ({ ...prev, [target.id]: { busy: true } }));
    try {
      const result = await exportRunToDesktop({
        gameSlug: run.gameSlug, runId: run.runId, files: project.files, manifest: project.manifest, title, target: target.id,
      });
      setResults(prev => ({ ...prev, [target.id]: result }));
    } catch (error) {
      setResults(prev => ({ ...prev, [target.id]: { ok: false, log: error.message, diagnostics: [] } }));
    }
  };
  const buildAll = async () => { for (const target of DESKTOP_TARGETS) await build(target); };

  return html`
    <div class="gf-modal-backdrop">
      <div class="gf-modal gf-desktop-export" onClick=${event => event.stopPropagation()} data-testid="desktop-export">
        <div class="gf-workbench-head">
          <div>
            <h2><i class="fas fa-desktop"></i> Export for Windows / Linux</h2>
            <div class="gf-muted">${title || run.gameSlug} · ${run.runId}</div>
          </div>
          <button class="gf-icon-btn" title="Close" onClick=${onClose}><i class="fas fa-xmark"></i></button>
        </div>
        ${!project && html`<div class="gf-muted"><i class="fas fa-spinner fa-spin"></i> Reading the run's files…</div>`}
        ${project?.error && html`<div class="gf-warn">Could not read this run: ${project.error}</div>`}
        ${project && !project.error && !project.isC && html`
          <div class="gf-warn">Only C games can be exported as desktop programs (this run's forge-project.json has no C runtime).</div>`}
        ${project?.isC && spec && html`
          <p class="gf-muted gf-desktop-about">
            The Hub builds this run's own C source as a desktop program, with
            <strong> ${desktopLibrariesLabel(spec)}</strong> built for the desktop, and packages it with its
            data files, its source (with a CMakeLists.txt to rebuild it) and the libraries' licences. A copy is kept in
            the data root under <code>exports/desktop/</code>; the run is not changed.
          </p>
          <div class="gf-desktop-targets">
            ${DESKTOP_TARGETS.map(target => html`
              <${TargetRow} target=${target} tool=${tools?.[target.lane]} result=${results[target.id]}
                disabled=${busy} onBuild=${() => build(target)} />`)}
          </div>`}
        <div class="gf-modal-actions">
          <button class="gf-btn" onClick=${onClose}>Close</button>
          ${project?.isC && html`
            <button class="gf-btn gf-primary" disabled=${busy || !tools || DESKTOP_TARGETS.some(t => !tools?.[t.lane]?.available)}
              onClick=${buildAll}><i class=${`fas ${busy ? 'fa-spinner fa-spin' : 'fa-hammer'}`}></i> Build both</button>`}
        </div>
      </div>
    </div>`;
}

function TargetRow({ target, tool, result, disabled, onBuild }) {
  const available = tool?.available;
  return html`
    <div class="gf-desktop-target">
      <div class="gf-desktop-target-head">
        <i class=${ICONS[target.id] || 'fas fa-desktop'}></i>
        <strong>${target.label}</strong>
        <span class="gf-muted">${target.package === 'zip' ? '.zip with an .exe' : '.tar.gz with a program'}</span>
        <span class="gf-run-action-spacer"></span>
        <button class="gf-btn" disabled=${disabled || !available} onClick=${onBuild}
          title=${available ? `Build with ${tool.cc || 'the host compiler'}` : tool?.reason || 'Checking the build service…'}>
          <i class=${`fas ${result?.busy ? 'fa-spinner fa-spin' : 'fa-hammer'}`}></i> ${result && !result.busy ? 'Build again' : 'Build'}
        </button>
      </div>
      ${tool && !available && html`<div class="gf-warn">${tool.reason}</div>`}
      ${result?.busy && html`<div class="gf-muted">Compiling and packaging… (a few seconds; LVGL and SDL3 games take longest)</div>`}
      ${result && !result.busy && result.ok && html`
        <div class="gf-desktop-done">
          <div><i class="fas fa-circle-check gf-ok"></i> <code>${result.fileName}</code>, ${mb(result.packageBytes.length)}
            ${result.record.cached ? ' (built before: same source)' : ''}</div>
          ${result.savedPath
            ? html`<div class="gf-muted">Kept in the data root: <code>${result.savedPath}</code></div>`
            : html`<div class="gf-muted">Not kept in the data root (${result.saveError || 'no data root'}): download it now.</div>`}
          ${result.adjusted?.length > 0 && html`<div class="gf-muted">Adjusted for the desktop: ${result.adjusted.join(', ')} now use${result.adjusted.length === 1 ? 's' : ''} SOKOL_GLCORE (desktop OpenGL) instead of SOKOL_GLES3.</div>`}
          ${target.id === 'windows-x86_64'
            ? html`<div class="gf-muted">Unzip and run the .exe. It is not code-signed, so Windows may warn first (More info › Run anyway).</div>`
            : html`<div class="gf-muted">Unpack and run it: needs Linux with glibc 2.39 or newer (Ubuntu 24.04, Fedora 40, …).</div>`}
          <button class="gf-btn gf-primary" onClick=${() => downloadPackage(result)}><i class="fas fa-download"></i> Download</button>
        </div>`}
      ${result && !result.busy && !result.ok && html`
        <div class="gf-warn">
          <div>The ${target.label} build failed${result.diagnostics?.length ? `: ${result.diagnostics.filter(d => d.severity === 'error').length} error(s)` : ''}.</div>
          <pre class="gf-desktop-log">${String(result.log || 'No compiler output.').slice(0, 6000)}</pre>
        </div>`}
    </div>`;
}
