import { html } from 'htm/preact';
import { useState, useEffect, useRef } from 'preact/hooks';
import { buildProjectPreview } from '../services/previewAdapters.js';
import { projectSignature, readProjectTree } from '../services/previewer.js';

// How long a burst of file events is allowed to settle before the live preview
// reboots. An agent writing 16 files fires 16 nonces in a few seconds; without
// this the game is re-executed once per file.
const LIVE_SETTLE_MS = 1200;

// A C project that did not compile: the compiler's own words, one diagnostic
// per row with its file:line and the offending source line. Mid-build this is
// ordinary (main.c lands before game.c), so it is not shown as an error then.
function CompileErrors({ compile, live }) {
  const diagnostics = compile?.diagnostics || [];
  return html`
    <div class=${`gf-preview-msg gf-compile ${live ? '' : 'gf-err'}`}>
      <b><i class=${`fas ${live ? 'fa-spinner fa-spin' : 'fa-triangle-exclamation'}`}></i>
        ${live ? ' Building… the C sources do not compile yet.' : ' The C sources did not compile.'}</b>
      ${compile?.command && html`<div class="gf-compile-cmd"><code>${compile.command}</code></div>`}
      ${diagnostics.length
        ? html`<div class="gf-compile-list">${diagnostics.slice(0, 40).map(d => html`
            <div class=${`gf-compile-row ${d.severity}`}>
              <span class="gf-compile-where">${d.path ? `${d.path}:${d.line}` : d.severity}</span>
              <span>${d.message}${d.hint ? html` <i>— ${d.hint}</i>` : ''}</span>
              ${d.excerpt && html`<pre>${d.excerpt}</pre>`}
            </div>`)}</div>`
        : html`<pre class="gf-compile-log">${compile?.log || 'No compiler output.'}</pre>`}
    </div>`;
}

// Boots a built project directory into a sandboxed iframe.
export function GamePreview({ projectHandle, nonce, stack, live, domainAdapter }) {
  const nonWeb = stack && String(stack).toLowerCase() !== 'web';
  const [state, setState] = useState({ status: 'idle' });
  const [paused, setPaused] = useState(false);
  const [skipped, setSkipped] = useState(0);
  const revokeRef = useRef(null);
  const signatureRef = useRef('');

  useEffect(() => {
    let cancelled = false;
    let timer = null;
    if (!projectHandle) { setState({ status: 'idle' }); return; }
    // A paused live preview keeps whatever is already on screen. The generated
    // game runs in the same process as this page, so a half-written game with a
    // hot loop freezes the app — pausing is the user's escape hatch.
    if (paused) return;

    const build = async () => {
      try {
        const files = await readProjectTree(projectHandle);
        if (cancelled) return;
        const signature = projectSignature(files);
        // Nothing on disk changed, so re-executing the game would achieve
        // nothing and cost a full restart of its loop, audio and timers.
        if (signature === signatureRef.current && state.status === 'ok') {
          setSkipped(value => value + 1);
          return;
        }
        signatureRef.current = signature;
        setState(current => (current.status === 'ok' ? current : { status: 'loading' }));
        const result = domainAdapter
          ? await domainAdapter.preview(projectHandle, { stack, files })
          : await buildProjectPreview(projectHandle, { stack, files });
        if (cancelled) { result.revoke?.(); return; }
        if (revokeRef.current) revokeRef.current();
        revokeRef.current = result.revoke || null;
        setState(result.ok ? { status: 'ok', ...result } : { status: 'no-entry', ...result });
      } catch (e) {
        if (!cancelled) setState({ status: 'error', message: e.message });
      }
    };

    if (live) timer = setTimeout(build, LIVE_SETTLE_MS);
    else build();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [projectHandle, nonce, stack, domainAdapter, paused]);

  // A fresh project starts a fresh signature, so switching runs always rebuilds.
  useEffect(() => { signatureRef.current = ''; setSkipped(0); setPaused(false); }, [projectHandle]);

  useEffect(() => () => { if (revokeRef.current) revokeRef.current(); }, []);

  return html`
    <div class="gf-preview">
      <div class="gf-preview-bar">
        <span><i class="fas fa-play"></i> Preview</span>
        ${live && !paused && html`<span class="gf-live"><span class="gf-live-dot"></span> live</span>`}
        ${live && paused && html`<span class="gf-preview-paused">paused</span>`}
        ${state.entry && html`<span class="gf-preview-entry">${state.entry}</span>`}
        ${state.adapterLabel && html`<span class="gf-preview-entry">${state.adapterLabel}</span>`}
        ${state.fileList && html`<span class="gf-preview-files">${state.fileList.length} files</span>`}
        ${live && html`
          <button class=${`gf-btn gf-preview-pause ${paused ? 'active' : ''}`}
            onClick=${() => setPaused(!paused)}
            title=${paused
              ? 'Resume live preview. The generated game runs in this page\u2019s process, so a half-written game can slow the app down.'
              : 'Pause the live preview. The game stops being restarted as files land \u2014 use this if the page becomes sluggish mid-build.'}>
            <i class=${`fas ${paused ? 'fa-play' : 'fa-pause'}`}></i> ${paused ? 'Resume' : 'Pause'}
          </button>`}
        ${state.status === 'ok' && html`<button class="gf-icon-btn" title="Open in new tab" onClick=${() => window.open(state.url, '_blank')}><i class="fas fa-up-right-from-square"></i></button>`}
      </div>
      <div class="gf-preview-body">
        ${state.adapterWarning && html`<div class="gf-preview-adapter-warn"><i class="fas fa-triangle-exclamation"></i> ${state.adapterWarning}</div>`}
        ${state.status === 'idle' && html`<div class="gf-preview-msg">Run a build to preview the game here.</div>`}
        ${state.status === 'loading' && html`<div class="gf-preview-msg"><i class="fas fa-spinner fa-spin"></i> Assembling preview…</div>`}
        ${state.status === 'error' && html`<div class="gf-preview-msg gf-err">Preview error: ${state.message}</div>`}
        ${state.status === 'no-entry' && state.reason === 'compile-error' && html`
          <${CompileErrors} compile=${state.compile} live=${live} />`}
        ${state.status === 'no-entry' && state.reason !== 'compile-error' && html`
          <div class=${`gf-preview-msg ${nonWeb || live ? '' : 'gf-err'}`}>
            ${nonWeb
              ? html`<b><i class="fas fa-box-archive"></i> Built in ${String(stack).toUpperCase()} — archived for review.</b><br/>${String(stack).toLowerCase() === 'c'
                ? html`This run declares <code>runtime: "native"</code> (a desktop C build from before C games ran in the browser), so it is not played here. New C builds target the in-browser runtime.`
                : html`Live in-browser running of ${String(stack).toUpperCase()} games is a later phase; the project tree is on disk and gradeable now.`}`
              : live
                ? html`<b><i class="fas fa-spinner fa-spin"></i> Building…</b><br/>Waiting for <code>index.html</code> — the preview will boot as soon as the entry file lands.`
                : html`No <code>index.html</code> entry — archived only (the model didn't produce a web entry).`}
            ${(state.fileList || []).length > 0 && html`<div class="gf-filelist">${state.fileList.map(f => html`<div>${f}</div>`)}</div>`}
          </div>`}
        ${state.status === 'ok' && html`
          <iframe class="gf-iframe" src=${state.url}
            sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-modals"
            allow="autoplay; fullscreen; gamepad; xr-spatial-tracking"></iframe>`}
      </div>
    </div>`;
}
