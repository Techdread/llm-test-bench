// Closed-loop visual & video self-check for external CLI agents (agy, Claude Code,
// Codex, etc.) in the Forge family.
//
// Because CLI agents run out-of-process through serve.py's bridge (not the in-app
// tool loop), they cannot call `inspect_visual` directly. Instead, when Visual check
// is enabled for a CLI-agent build:
//   1. Capture a compact model-resolution clip (+ in-memory WebP contact sheet)
//      of the freshly built project in the browser, saved once under `<runDir>/evidence/`.
//   2. Launch a focused follow-up CLI-agent pass in the SAME project directory with
//      the clip and contact sheet staged via serve.py's `attachments` (.agent-inputs/).
//   3. If the agent finishes cleanly, capture a quick "after" clip (deduplicated by
//      SHA-256 if unchanged) so Before -> After evidence stays in the trace.
//
// DOM-free at import time so every helper and orchestration path is unit-tested in Node.

import { createAdapterVisualInspector } from './visualEvidence.js';

/** Default capture plan tailored to each Forge adapter. */
export function defaultCaptureOptionsForAdapter(adapterId = '') {
  const id = String(adapterId || '').toLowerCase();
  if (id === 'animation3d') {
    return { mode: 'clip', durationSec: 4, fps: 8, startSec: 0 };
  }
  if (id === 'simulation3d') {
    return {
      mode: 'clip',
      durationSec: 4,
      fps: 8,
      actions: [{ kind: 'clickStart' }, { kind: 'wait', ms: 500 }],
    };
  }
  if (id === 'game' || id === 'game3d') {
    return {
      mode: 'clip',
      durationSec: 4,
      fps: 8,
      actions: [
        { kind: 'clickStart' },
        { kind: 'wait', ms: 400 },
        { kind: 'key', code: 'ArrowRight', holdMs: 500 },
        { kind: 'key', code: 'Space', holdMs: 250 },
      ],
    };
  }
  return { mode: 'clip', durationSec: 4, fps: 8 };
}

/**
 * Extract bridge attachments from a capture result:
 * - Video-capable agents (e.g. Antigravity) can inspect the compact MP4/WebM clip.
 * - Image-only agents (e.g. Claude Code, Codex) can inspect the timestamped WebP
 *   contact sheet even when they cannot open video files.
 */
export function attachmentsFromCapture(captured) {
  const out = [];
  const primary = captured?.media?.dataUrl;
  const fallback = captured?.media?.fallbackImageDataUrl;
  if (typeof primary === 'string' && /^data:(?:image|video)\//i.test(primary)) {
    out.push({ dataUrl: primary });
  }
  if (typeof fallback === 'string' && /^data:image\//i.test(fallback) && fallback !== primary) {
    out.push({ dataUrl: fallback });
  }
  return out;
}

/** Focused visual-review prompt for the follow-up CLI agent pass. */
export function buildAgentVisualReviewPrompt({
  taskTitle = '',
  taskPrompt = '',
  watchFor = '',
  summary = '',
  hasVideo = false,
  hasSheet = false,
} = {}) {
  const mediaDesc = hasVideo && hasSheet
    ? 'a short video clip AND a timestamped contact sheet of your running build'
    : (hasVideo ? 'a short video clip of your running build' : 'a captured screenshot/contact sheet of your running build');

  return [
    `VISUAL CHECK PASS${taskTitle ? ` — ${taskTitle}` : ''}`,
    '',
    `The Forge booted your current project in a real browser and captured ${mediaDesc} (staged in .agent-inputs/ below).`,
    '',
    'Automated capture telemetry:',
    summary || '(no telemetry)',
    '',
    'What to do now:',
    '1. Inspect the attached visual file(s) with your file-reading tool BEFORE editing anything.',
    '2. Check closely for: blank or dark canvas, broken layout/overflow, clipped/overlapping HUD text, poor camera framing or lighting, missing geometry/sprites, frozen animation, unresponsive controls, or console errors.',
    '3. Compare what you actually see against the brief' + (watchFor ? ` and acceptance note ("${watchFor}")` : '') + '.',
    '4. Make targeted fixes directly in the project files (never modify anything under lib/).',
    '5. If everything already looks sharp, legible, and animated as requested, make NO unnecessary edits and briefly confirm what you verified.',
    taskPrompt ? `\nOriginal brief reminder:\n${String(taskPrompt).slice(0, 1200)}` : '',
  ].filter(Boolean).join('\n');
}

/** Combine usage figures from the initial CLI pass and the visual-check pass. */
export function mergeAgentDoneUsage(firstDone, secondDone) {
  if (!secondDone) return firstDone || null;
  if (!firstDone) return secondDone;
  const sumNum = (a, b) => (a == null && b == null ? null : (Number(a) || 0) + (Number(b) || 0));
  const u1 = firstDone.usage || {};
  const u2 = secondDone.usage || {};
  const hasUsage = firstDone.usage || secondDone.usage;
  return {
    ...firstDone,
    ...secondDone,
    summary: secondDone.summary || firstDone.summary || null,
    costUsd: sumNum(firstDone.costUsd, secondDone.costUsd),
    numTurns: sumNum(firstDone.numTurns, secondDone.numTurns),
    ...(hasUsage ? {
      usage: {
        inputTokens: sumNum(u1.inputTokens, u2.inputTokens),
        outputTokens: sumNum(u1.outputTokens, u2.outputTokens),
      },
    } : {}),
  };
}

/**
 * Run one closed-loop visual check pass for a CLI agent after its initial build.
 */
export async function runAgentVisualCheckPass({
  adapter,
  projectHandle,
  projectDir,
  runDir = null,
  task = {},
  agentId,
  agentOptions = {},
  budgets = {},
  signal = null,
  runAgentFn,
  captureFn = null,
  onEvent = () => {},
  onLive = () => {},
  onStart = () => {},
  onFilesChanged = () => {},
} = {}) {
  if (signal?.aborted) return { skippedReason: 'cancelled', before: null, after: null, doneEvent: null };
  if (typeof runAgentFn !== 'function') throw new Error('runAgentVisualCheckPass requires runAgentFn.');
  const inspector = typeof captureFn === 'function' ? captureFn : createAdapterVisualInspector(adapter);
  const captureOpts = defaultCaptureOptionsForAdapter(adapter?.id);

  onEvent({ type: 'visual', text: 'Visual check: capturing rendered clip of build…' });
  let before;
  try {
    before = await inspector(projectHandle, {
      ...captureOpts,
      runDir,
      turn: 1,
      preferFormat: 'video',
      question: 'Before visual review',
    });
  } catch (err) {
    const msg = `Visual check capture failed (kept original build): ${err?.message || err}`;
    onEvent({ type: 'visual', text: msg });
    return { skippedReason: 'capture_failed', error: msg, before: null, after: null, doneEvent: null };
  }

  const attachments = attachmentsFromCapture(before);
  if (before?.ref) {
    onEvent({
      type: 'visual',
      text: `Visual check captured (${before.ref.path}) — sending to ${agentId} for visual review…`,
      refs: [before.ref],
    });
  }
  if (!attachments.length) {
    return { skippedReason: 'no_media', before, after: null, doneEvent: null };
  }
  if (signal?.aborted) return { skippedReason: 'cancelled', before, after: null, doneEvent: null };

  const hasVideo = attachments.some(a => a.dataUrl.startsWith('data:video/'));
  const hasSheet = attachments.some(a => a.dataUrl.startsWith('data:image/'));
  const prompt = buildAgentVisualReviewPrompt({
    taskTitle: task?.title || '',
    taskPrompt: task?.prompt || '',
    watchFor: task?.watchFor || '',
    summary: before.summary || '',
    hasVideo,
    hasSheet,
  });

  let editedDuringCheck = false;
  const reviewRes = await runAgentFn({
    agent: agentId,
    prompt,
    projectDir,
    options: agentOptions,
    budgets,
    attachments,
    signal,
    onStart,
    onLive,
    onEvent: (ev) => {
      if (ev?.type === 'file') {
        editedDuringCheck = true;
        onFilesChanged(ev);
      }
      onEvent(ev);
    },
  });

  const doneEvent = reviewRes?.doneEvent || null;
  let after = null;
  if (!signal?.aborted && editedDuringCheck && (!doneEvent || (doneEvent.exitCode ?? 0) === 0)) {
    try {
      after = await inspector(projectHandle, {
        ...captureOpts,
        runDir,
        turn: 2,
        preferFormat: 'video',
        question: 'After visual check fixes',
      });
      if (after?.ref) {
        onEvent({
          type: 'visual',
          text: `Visual check after fixes (${after.ref.path}${after.ref.deduplicated ? ', unchanged pixels' : ''}).`,
          refs: [after.ref],
        });
      }
    } catch { /* after-capture is best-effort evidence only */ }
  }

  return {
    skippedReason: null,
    before,
    after,
    editedDuringCheck,
    doneEvent,
    bridgeRunId: reviewRes?.runId || null,
  };
}
