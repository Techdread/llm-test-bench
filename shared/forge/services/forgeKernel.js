// The Forge kernel — the adapter-driven surface every Forge app drives. It
// holds no domain knowledge itself: prompts, capabilities, validation and
// preview all come from the registered domain adapter.

import { iterationMetadata } from './projectWorkbench.js';
import { assertDomainAdapter, validatePromptAgainstSchema } from '../adapters/contract.js';
import { createAdapterVisualInspector } from './visualEvidence.js';
import { imageUrlPart, videoUrlPart } from '../../services/multimodal-parts.js';

export const VISUAL_INSPECTION_ADDENDUM = `

VISUAL SELF-INSPECTION (enabled)
- You have the \`inspect_visual\` tool to SEE what your code actually renders and animates in a real browser.
- After wiring the entry page and main visuals, call \`inspect_visual\` (use mode:"clip" with 3-5s for games/animations/3D/motion, or mode:"still" for static layout/UI; pass \`actions\` like [{"kind":"clickStart"},{"kind":"key","code":"ArrowRight","holdMs":600}] to test interaction).
- Examine the returned image or video carefully for blank screens, clipping, poor camera framing, unreadable HUD/contrast, frozen motion, or glitches. Fix what you see with \`edit_file\`, re-check once if needed, then call \`report_done\`.
- Keep inspections focused (typically 1-3 calls per build).`;

export function createForgeKernel(adapter) {
  adapter = assertDomainAdapter(adapter);
  return Object.freeze({
    adapter,
    buildTask(task) {
      return adapter.buildTask(task);
    },
    systemPrompt(task, options) {
      return adapter.systemPromptForTask(task, options);
    },
    validateTask(task) {
      return validatePromptAgainstSchema(task, adapter.promptSchema);
    },
    capabilities(task, options) {
      return [...new Set(adapter.capabilitiesForTask(task, options))];
    },
    externalAgentTask(task, options) {
      if (typeof adapter.externalAgentTask !== 'function') {
        throw new Error(`Adapter ${adapter.id} does not support external agents.`);
      }
      return adapter.externalAgentTask(task, options);
    },
    async runModelBuild({
      task, revisionTask = '', imageAssets = false,
      // Visual/video self-inspection ("Eyes for the Forge"): grants
      // `inspect_visual` and persists compact stills/clips to `<runDir>/evidence/`.
      visualInspection = false,
      visualCritic = null,
      runDir = null,
      // Pictures and short videos that go with the task (data URLs), e.g. the
      // frames a "Change this moment" points at or a reference clip.
      taskImages = [],
      taskVideos = [],
      // Any further per-run toggles an adapter understands (webSearch, and a
      // Forge's own switches) ride along in `runOptions` untouched.
      runOptions = {},
      ...params
    }) {
      const taskErrors = validatePromptAgainstSchema(task, adapter.promptSchema);
      if (taskErrors.length) throw new Error(`Invalid ${adapter.id} task: ${taskErrors.join(' ')}`);
      // Keep the reusable kernel importable under node:test. The provider stack
      // contains browser settings integration, so it is loaded only when a real
      // model build begins.
      const { runBuild } = await import('./buildLoop.js');
      const revision = !!String(revisionTask || '').trim();
      const options = { imageAssets, visualInspection: !!visualInspection, revision, ...runOptions };
      const baseCapabilities = adapter.capabilitiesForTask(task, options);
      const capabilities = [...new Set([
        ...baseCapabilities,
        ...(visualInspection ? ['browser.visual.inspect'] : []),
      ])];
      const basePrompt = adapter.systemPromptForTask(task, options);
      const systemPrompt = visualInspection && !basePrompt.includes('inspect_visual')
        ? `${basePrompt}${VISUAL_INSPECTION_ADDENDUM}`
        : basePrompt;
      const taskText = `${adapter.buildTask(task)}${revisionTask ? `\n\n${revisionTask}` : ''}`;
      const hasTaskMedia = taskImages.length > 0 || taskVideos.length > 0;
      const formattedTask = hasTaskMedia
        ? [
          { type: 'text', text: taskText },
          ...taskImages.map(img => (typeof img === 'string'
            ? imageUrlPart(img)
            : imageUrlPart(img.url || img.dataUrl, {
              detail: img.detail || 'auto',
              evidenceRef: img.evidenceRef || null,
            }))),
          ...taskVideos.map(v => (typeof v === 'string'
            ? videoUrlPart(v)
            : videoUrlPart(v.url || v.dataUrl, { fallbackImageUrl: v.fallbackImageUrl || '' }))),
        ]
        : taskText;
      const visualInspector = typeof params.visualInspector === 'function'
        ? params.visualInspector
        : (typeof adapter.visualInspector === 'function'
          ? (dir, opts = {}) => adapter.visualInspector(dir, { ...opts, task })
          : (visualInspection ? createAdapterVisualInspector(adapter) : null));
      return runBuild({
        ...params,
        task: formattedTask,
        imageAssets,
        systemPrompt,
        capabilities,
        capabilityPolicies: adapter.capabilityPolicies || {},
        ...(visualInspector ? { visualInspector } : {}),
        ...(runDir ? { runDir } : {}),
        ...(visualCritic ? { visualCritic } : {}),
        // An adapter that offers preview_app or run_project, or has its own
        // completion rule, supplies them; buildLoop keeps its defaults otherwise.
        ...(typeof adapter.previewInspector === 'function'
          ? { previewInspector: adapter.previewInspector }
          : {}),
        // The task rides along so a runner can tell how this build is meant to
        // run before the model has written its manifest.
        ...(typeof adapter.projectRunner === 'function'
          ? { projectRunner: (dir, runnerOptions = {}) => adapter.projectRunner(dir, { ...runnerOptions, task }) }
          : {}),
        ...(typeof adapter.addonProvider === 'function'
          ? { addonProvider: (dir, paths) => adapter.addonProvider(dir, paths, { task }) }
          : {}),
        ...(typeof adapter.completionEvidence === 'function'
          ? { completionEvidence: adapter.completionEvidence }
          : {}),
        // Explicit only: `adapter.id` is the domain ("game"), not the app id,
        // and using it would silently retag an existing Forge's provider
        // attribution and media-generation records.
        ...(adapter.appId ? { appId: adapter.appId } : {}),
        ...(adapter.appTitle ? { appTitle: adapter.appTitle } : {}),
      });
    },
    validate(params) {
      return adapter.validator(params);
    },
    preview(projectHandle, options) {
      return adapter.preview(projectHandle, options);
    },
    coachContext(params) {
      return adapter.coachContext(params);
    },
    baseRunMetadata({ task, runId, artifactSlug, backend, budgets, createdAt }) {
      const taskErrors = validatePromptAgainstSchema(task, adapter.promptSchema);
      if (taskErrors.length) throw new Error(`Invalid ${adapter.id} task: ${taskErrors.join(' ')}`);
      const taskSnapshot = adapter.snapshotTask(task);
      return {
        schemaVersion: 3,
        forgeKernelVersion: 1,
        adapterId: adapter.id,
        adapterContractVersion: adapter.contractVersion,
        artifactLabel: adapter.artifactLabel,
        runId,
        taskId: taskSnapshot.id,
        taskTitle: taskSnapshot.title,
        artifactSlug,
        taskSnapshot,
        promptSnapshot: taskSnapshot,
        backend,
        status: 'created',
        stopReason: null,
        error: null,
        budgets,
        rating: 0,
        createdAt,
        ...(typeof adapter.metadataForTask === 'function'
          ? adapter.metadataForTask(task, { artifactSlug })
          : {}),
      };
    },
    iterationMetadata,
  });
}
