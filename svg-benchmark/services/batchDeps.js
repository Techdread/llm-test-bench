// SVG Benchmark batch dependencies: what one batch item does (generate, validate,
// fix, score, motion-check, save). The app's Batch Run dialog and the Batch API's
// headless page (batch/adapter.js, spec 355) both build them here, so a batch
// started either way makes the same submissions.

import * as benchmarks from './benchmarks.js';
import * as openrouter from './openrouter.js';
import { analyzeSvg, compareSvgToReference, renderSvgToCanvas } from './pixeldiff.js';
import { checkAnimation } from './animationCheck.js';
import { promptSetOf } from './promptLibrary.js';
import { extractSvgText } from '../../shared/services/output-sanitizer.js';
import { paramsSignature } from '../../shared/services/gen-params.js';

// Thinking models wrap their monologue in <think>…</think> ahead of the markup,
// which used to survive into the saved SVG and fail validation. extractSvgText
// strips think tokens and code fences, then pulls out the <svg> element.
// Mid-stream (no closing </svg> yet) it falls back to the sanitized text, so the
// live preview still updates.
export function stripSvgFences(text) {
  return extractSvgText(String(text || ''));
}

// A friendly title for a benchmark prompt: the "Name:" prefix if there is one,
// otherwise the slug title-cased.
export function deriveTitle(prompt, slug) {
  const p = String(prompt || '').trim();
  if (p.includes(':')) {
    const head = p.split(':', 1)[0].trim();
    if (head && head.length <= 40 && !head.includes('.')) return head;
  }
  const t = String(slug || '').replace(/-/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : 'Untitled';
}

// Validity check used by the batch runner to decide whether to auto-fix an SVG.
export function validateSvg(svg) {
  const text = String(svg || '').trim();
  if (!/<svg[\s>]/i.test(text)) return { ok: false, reason: 'No <svg> element found in the output' };
  try {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    const err = doc.querySelector('parsererror');
    if (err) return { ok: false, reason: 'SVG failed to parse: ' + (err.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200) };
  } catch (e) {
    return { ok: false, reason: 'SVG parse threw: ' + e.message };
  }
  return { ok: true, reason: '' };
}

// Prompts to offer: the harvested seed library merged with any live benchmarks
// (keyed by slug; live data wins for submission counts/models).
export function mergeBatchPrompts(seedPrompts, benchmarkList) {
  const bySlug = new Map();
  for (const s of seedPrompts) {
    bySlug.set(s.slug, {
      id: s.id, slug: s.slug, title: s.title, prompt: s.prompt,
      category: s.category, difficulty: s.difficulty,
      set: promptSetOf(s), basedOn: s.basedOn || null,
      tags: s.tags || [], notes: s.notes || '', source: s.source || 'seed',
      // Harvest counts describe the private source collection, not this
      // user's data root. Only live benchmarks count as represented here.
      existingSubmissions: 0, submissionModels: [], hasReference: false,
    });
  }
  for (const b of benchmarkList) {
    const existing = bySlug.get(b.slug);
    bySlug.set(b.slug, {
      id: existing?.id,
      slug: b.slug,
      set: existing?.set || b.meta?.set || 'core',
      basedOn: existing?.basedOn || b.meta?.basedOn || null,
      title: existing?.title || deriveTitle(b.prompt, b.slug),
      prompt: b.prompt || existing?.prompt || '',
      category: existing?.category || b.meta?.category || 'general',
      difficulty: existing?.difficulty || b.meta?.difficulty || 'moderate',
      tags: existing?.tags || [],
      notes: existing?.notes || '',
      source: existing ? 'seed' : 'saved',
      existingSubmissions: b.submissionCount || 0,
      submissionModels: b.submissionModels || [],
      hasReference: !!b.hasReference,
    });
  }
  return Array.from(bySlug.values()).sort((a, b) => a.title.localeCompare(b.title));
}

/**
 * @param {object} cfg
 * @param {FileSystemDirectoryHandle} cfg.rootHandle
 * @param {{ providerId, modelId, label, isAgent }} cfg.model
 * @param {Array} cfg.benchmarkList   listBenchmarks() rows (for "skip existing")
 * @param {() => string} cfg.batchId  the run id every submission is tagged with
 * @param {object} [cfg.launch]       extra batch provenance, e.g. { launchedBy: 'api', apiJobId }
 */
export function createBatchDeps({ rootHandle, model, benchmarkList, batchId, launch = null }) {
  return {
    // Creates the folder under the prompt's own slug. createBenchmark names it
    // slugify(prompt), which for curated and animated seeds is a different
    // folder from the one submissions are saved to.
    ensureBenchmark: (p) => benchmarks.ensureBenchmark(rootHandle, {
      slug: p.slug || benchmarks.slugify(p.prompt),
      prompt: p.prompt, category: p.category, difficulty: p.difficulty,
      set: p.set, basedOn: p.basedOn,
    }),
    generate: async (promptText, { onChunk, params, onStats, onAgentEvent, onAgentLive } = {}) => {
      let final = '';
      await openrouter.generateSvg(promptText, model.providerId, model.modelId, (partial) => {
        final = stripSvgFences(partial);
        if (!model.isAgent || /<svg/i.test(final)) onChunk?.(final);
      }, { params, onStats, onAgentEvent, onAgentLive });
      return final;
    },
    validate: (svg) => validateSvg(svg),
    heal: async ({ prompt, svg, reason, params, onChunk, onStats, onAgentEvent, onAgentLive }) => {
      const out = await openrouter.healSvg(prompt, svg, reason, model.providerId, model.modelId,
        (partial) => {
          const stripped = stripSvgFences(partial);
          // An agent's narration is not SVG: keep it in the trace, not the preview.
          if (!model.isAgent || /<svg/i.test(stripped)) onChunk?.(stripped);
        }, { params, onStats, onAgentEvent, onAgentLive });
      return stripSvgFences(out);
    },
    score: async (svg, slug) => {
      let ref = null;
      try { ref = await benchmarks.loadReference(rootHandle, slug); } catch (e) { ref = null; }
      if (!ref) return null;
      try { const r = await compareSvgToReference(svg, ref); return r.score; } catch (e) { return null; }
    },
    checkAnimation: (svg) => checkAnimation(svg, {
      renderFrame: async (markup, size) => (await renderSvgToCanvas(markup, size, size))
        .getContext('2d').getImageData(0, 0, size, size),
    }),
    save: async ({ prompt, svg, model: mdl, slug, autoScore, animation, kind, healed, healAttempts, valid, params, stats }) => {
      const modelSlug = (mdl.label || mdl.modelId || 'manual')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
      const submissionId = `${modelSlug}-batch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const analysis = analyzeSvg(svg);
      const metadata = {
        model: mdl.label || mdl.modelId || 'unknown',
        modelId: mdl.modelId || null,
        manualScore: 0,
        autoScore: autoScore ?? null,
        dimensions: null,
        elementCount: analysis.elementCount,
        fileSize: analysis.fileSize,
        tags: ['ai-gen', 'batch', ...(launch?.launchedBy === 'api' ? ['batch-api'] : [])],
        aiGenerated: true,
        valid: valid !== false,
        notes: kind === 'healed'
          ? `Batch auto-fixed (${healAttempts} attempt${healAttempts === 1 ? '' : 's'})`
          : 'Batch generated',
        submittedAt: new Date().toISOString(),
        batch: {
          id: batchId(), kind, healed: !!healed, healAttempts: healAttempts || 0,
          promptSet: promptSetOf(prompt),
          ...(launch || {}),
        },
        // Motion check result for animated prompts: { animated, moves, motion, loops, issues, ... }.
        animation: animation || null,
        // What was asked for, and what actually happened — the raw material for
        // "which settings suit this model+quant".
        params: params && Object.keys(params).length ? params : null,
        paramsLabel: paramsSignature(params || {}),
        stats: stats || null,
      };
      await benchmarks.saveSubmission(rootHandle, slug, submissionId, svg, metadata);
      return { id: submissionId };
    },
    listRuns: async () => {
      const runs = await benchmarks.listBatchRuns(rootHandle);
      return runs.map(r => ({
        ...r,
        items: r.items.map(it => ({ ...it, title: deriveTitle(it.prompt, it.slug) })),
      }));
    },
    loadRunSvgs: (items) => benchmarks.loadRunSvgs(rootHandle, items),
    hasExistingForModel: (p, mdl) => {
      const slug = p.slug || benchmarks.slugify(p.prompt);
      const b = benchmarkList.find(x => x.slug === slug);
      if (!b || !b.submissionModels) return false;
      return b.submissionModels.some(m =>
        (mdl.modelId && m.modelId === mdl.modelId) || (mdl.label && m.model === mdl.label));
    },
  };
}
