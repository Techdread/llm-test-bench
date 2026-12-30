// questCheck — plays a finished web game on a simulated Quest 3 and turns what
// happened into validation issues. The simulated headset is VR Forge's
// (shared/forge/services/xrHarness.js, spec 334): it presses the game's Enter VR
// button, lets the VR session run, pulls a trigger and leaves again.
//
// It shows that the game enters VR and draws a real picture for each eye. It
// says nothing about comfort, frame rate on the headset, or whether every
// action can be reached on the controllers.

import { promptPlatform } from './promptCategories.js';

/** How long a game may take to load and show its Enter VR button. */
const ENTRY_WAIT_MS = 5000;
const MAX_ERRORS = 8;
/** The Touch controllers are always there; a game need not rumble to pass. */
const CONTROLLERS = Object.freeze({ interaction: Object.freeze({ controllers: 'touch' }) });

/**
 * Should this build be played on the simulated headset?
 *   'required'  the brief itself is a VR game: broken VR fails the build
 *   'option'    Quest 3 was added to a flat game: broken VR is a warning, since
 *               the game the brief asked for may be fine
 *   null        VR was never asked for
 * Takes a task or a saved run's record.
 */
export function questCheckMode(source) {
  if (String(source?.targetStack || 'web').toLowerCase() !== 'web') return null;
  const tags = source?.tags?.length ? source.tags : source?.promptSnapshot?.tags;
  if (promptPlatform({ category: source?.category, collections: source?.collections, tags }) === 'vr') return 'required';
  return source?.buildOptions?.quest ? 'option' : null;
}

/** One entry per distinct problem: a frame loop that throws does so 100 times. */
function mergeRepeats(issues) {
  const seen = new Map();
  for (const item of issues) {
    const key = `${item.code}|${item.message}`;
    if (seen.has(key)) seen.get(key).count++;
    else seen.set(key, { item, count: 1 });
  }
  const merged = [...seen.values()].map(({ item, count }) => (count > 1 ? { ...item, message: `${item.message} (${count} times)` } : item));
  const errors = merged.filter(item => item.code === 'xr_runtime_error');
  return merged.filter(item => item.code !== 'xr_runtime_error' || errors.indexOf(item) < MAX_ERRORS);
}

/** What the simulated session found, as validation issues. `evaluate` is the shared evaluateXrReport. */
export function questIssues(xr, { mode = 'option', evaluate, config } = {}) {
  if (!xr?.ran) {
    return [{
      severity: 'warning', code: 'quest_check_unavailable',
      message: `The simulated Quest 3 check could not run, so VR is unchecked: ${xr?.reason || 'unknown reason'}`,
    }];
  }
  const found = mergeRepeats(evaluate(xr.report, {
    entered: xr.entered, brief: CONTROLLERS, declared: false, ...(config ? { config } : {}),
  }));
  return found.map(item => ({
    ...item,
    severity: mode === 'required' ? item.severity : 'warning',
    message: `Quest 3: ${item.message}`,
  }));
}

/** Without WebGL no game can enter VR, and that would be this browser's fault. */
function browserHasWebGl() {
  const gl = document.createElement('canvas').getContext('webgl');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return !!gl;
}

/** Run the check on a saved project. Never throws for the game's own failures. */
export async function runQuestCheck(projectHandle, { mode = 'option', manifest = null } = {}) {
  const [{ runXrDiagnostics }, { evaluateXrReport, summarizeXrReport }, { buildProjectPreview }] = await Promise.all([
    import('../../shared/forge/services/xrHarness.js'),
    import('../../shared/forge/services/xrProbe.js'),
    import('./previewAdapters.js'),
  ]);
  let xr;
  try {
    if (!browserHasWebGl()) throw new Error('this browser has no WebGL, which VR needs');
    xr = await runXrDiagnostics(projectHandle, {
      manifest, entryWaitMs: ENTRY_WAIT_MS,
      buildPreviewFn: (handle, options) => buildProjectPreview(handle, { ...options, stack: 'web' }),
    });
  } catch (error) {
    xr = { ran: false, reason: error.message, report: null, entered: null };
  }
  const issues = questIssues(xr, { mode, evaluate: evaluateXrReport });
  return {
    lane: 'emulated-quest3',
    checkedAt: new Date().toISOString(),
    mode,
    ran: xr.ran,
    reason: xr.reason || null,
    entered: xr.entered,
    ok: xr.ran && issues.length === 0,
    summary: xr.report ? summarizeXrReport(xr.report) : null,
    issues,
    // What the left eye saw: a small PNG, kept with the report.
    eyeCapture: xr.report?.captures?.at(-1)?.dataUrl || null,
  };
}
