// One place that boots a project with the emulated Quest 3 attached.
//
// Every user of the probe runs through here: VR Forge's and Game Forge's validators (off-screen, scripted,
// produces evidence) and the Build view's XR pane (on-screen, driven by hand).
// Keeping them on the same harness is the point — what the user pokes at and
// what the report measures are the same session, not two approximations.

import { buildPreview, readProjectTree } from './previewer.js';
import {
  XR_PROBE_DEFAULTS, backgroundClockSource, loadEmulatorSource, xrProbeSource,
} from './xrProbe.js';

/**
 * @param {FileSystemDirectoryHandle} projectHandle
 * @param {object} options
 * @param {HTMLElement} [options.mount]  where to put the frame; off-screen when omitted
 * @param {Function} [options.onEvent]   every probe message, as it arrives
 * @param {Function} [options.buildPreviewFn] the app's own preview builder, when it is
 *   not the plain one (Game Forge's knows its manifests and libraries)
 * @returns {Promise<{ok, reason?, send, waitFor, state, dispose, url}>}
 */
export async function createXrHarness(projectHandle, {
  mount = null, manifest = null, config = XR_PROBE_DEFAULTS, onEvent = null, fetchImpl,
  buildPreviewFn = buildPreview,
} = {}) {
  const token = `vrx-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let emulator;
  try {
    emulator = await loadEmulatorSource(fetchImpl);
  } catch (error) {
    return { ok: false, reason: error.message };
  }

  const files = await readProjectTree(projectHandle);
  const preview = await buildPreviewFn(projectHandle, {
    files,
    entry: manifest?.entry || null,
    bootstrap: [backgroundClockSource(), emulator, xrProbeSource(token, config)],
  });
  if (!preview.ok) return { ok: false, reason: `Preview could not be assembled (${preview.reason}).` };

  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
  // Harmless with the emulator installed, and correct if this ever runs on a
  // machine with a real headset attached.
  frame.setAttribute('allow', 'xr-spatial-tracking');
  if (mount) {
    frame.style.cssText = 'width:100%;height:100%;border:0;display:block;background:#000;';
    mount.appendChild(frame);
  } else {
    // Off-screen, but laid out and composited: a display:none or detached frame
    // gets no requestAnimationFrame, and the whole lane depends on the loop
    // actually running.
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1024px;height:768px;opacity:0;pointer-events:none;border:0;';
    document.body.appendChild(frame);
  }

  const state = {
    installed: false, entered: null, report: null, fatal: null,
    frames: 0, lastCostMs: null, session: null,
  };
  const waiters = new Set();

  const onMessage = (event) => {
    const data = event.data;
    if (!data || data.__vrForgeXr !== token) return;
    switch (data.kind) {
      case 'installed': state.installed = true; break;
      case 'entered': state.entered = { via: data.via, exact: data.exact }; break;
      case 'session': state.session = { ...data.request, granted: data.granted }; break;
      case 'progress': state.frames = data.frames; state.lastCostMs = data.cost; break;
      case 'report': state.report = data.report; break;
      case 'ended': state.ended = true; break;
      case 'fatal': state.fatal = data.message; break;
      default: break;
    }
    onEvent?.(data, state);
    for (const waiter of [...waiters]) waiter();
  };
  window.addEventListener('message', onMessage);

  const loaded = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
  frame.src = preview.url;
  await loaded;

  const send = (cmd, args = {}) => frame.contentWindow?.postMessage({ __vrForgeCmd: token, cmd, args }, '*');

  /** Resolve true when `predicate()` holds, false on timeout. */
  const waitFor = (predicate, timeoutMs) => new Promise((resolve) => {
    if (predicate()) { resolve(true); return; }
    const check = () => { if (predicate()) { cleanup(); resolve(true); } };
    const cleanup = () => { clearTimeout(timer); clearInterval(poll); waiters.delete(check); };
    const timer = setTimeout(() => { cleanup(); resolve(false); }, timeoutMs);
    const poll = setInterval(check, 60);
    waiters.add(check);
  });

  return {
    ok: true,
    frame,
    url: preview.url,
    state,
    send,
    waitFor,
    dispose() {
      window.removeEventListener('message', onMessage);
      frame.remove();
      preview.revoke?.();
    },
  };
}

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Run the emulated XR session against a built project.
 *
 * Returns the probe's raw report plus what the app observed driving it. Never
 * throws for a project's own failure: an unusable project produces a report
 * that says so.
 */
export async function runXrDiagnostics(projectHandle, {
  config = XR_PROBE_DEFAULTS, manifest = null, onProgress = null, fetchImpl,
  buildPreviewFn, entryWaitMs = 0,
} = {}) {
  if (typeof document === 'undefined') {
    return { ran: false, reason: 'The XR lane needs a browser.', report: null, entered: null };
  }
  const harness = await createXrHarness(projectHandle, {
    manifest, config, fetchImpl, buildPreviewFn,
    onEvent: (event) => { if (event.kind === 'progress') onProgress?.(event); },
  });
  if (!harness.ok) return { ran: false, reason: harness.reason, report: null, entered: null };
  const { state, send, waitFor } = harness;
  const finish = (ran, reason) => ({ ran, reason, report: state.report, entered: state.entered });

  try {
    const installed = await waitFor(() => state.installed || state.fatal, 4000);
    if (state.fatal) return finish(false, state.fatal);
    if (!installed) {
      return finish(false, 'The XR probe never reported in; the project may have replaced the document.');
    }

    // Let the project finish its own start-up before asking for a session.
    await sleep(600);
    send('enter', { selector: manifest?.xr?.entryControl || '[data-forge-id="enter-xr"]', waitMs: entryWaitMs });
    await waitFor(() => state.entered, 2000 + entryWaitMs);
    // Nothing to click: no session can follow, so do not sit out its timeout.
    if (state.entered && state.entered.via === null) config = { ...config, sessionTimeoutMs: 0 };

    const reachedTarget = await waitFor(() => state.frames >= config.targetFrames, config.sessionTimeoutMs);
    if (reachedTarget) {
      // Input only matters once the loop is running.
      send('press', { hand: 'right', button: 'trigger', value: 1 });
      await sleep(200);
      send('press', { hand: 'right', button: 'trigger', value: 0 });
      await sleep(300);
    }
    send('end');
    await waitFor(() => state.report, 3000);
    if (!state.report) { send('report'); await waitFor(() => state.report, 1500); }
    return finish(true, null);
  } catch (error) {
    return finish(false, error.message);
  } finally {
    harness.dispose();
  }
}
