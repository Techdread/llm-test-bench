// Names and ZIP contents for downloading generations as plain .html files —
// one at a time under a name you choose, or a batch run / a project's variants
// as a ZIP. Pure (no DOM), so tests drive it; saving is in
// components/DownloadHtmlDialog.js over shared/services/save-file.js.

import { localDay, slugPart, suggestHtmlName } from '../../shared/services/html-export.js';
import { shortModelLabel } from './gallery.js';
import { deriveSubject } from './runs.js';
import { ratingOf } from './rating.js';

// Chrome remembers one folder per picker id: one for pages, one for ZIPs.
export const PICKER_IDS = { html: 'prompt-gallery-html', zip: 'prompt-gallery-html-zip' };

const encoder = new TextEncoder();

/** When a generation was made, as ms (0 when unknown). */
export function generationTime(generation) {
  const meta = generation?.metadata || {};
  return Date.parse(meta.createdAt || meta.batch?.generatedAt || '') || 0;
}

function isHealed(generation) {
  const meta = generation?.metadata || {};
  return meta.batch?.kind === 'healed' || (meta.tags || []).includes('healed');
}

/**
 * The name offered for a generation: subject, model, day —
 * `neon-city-flythrough_laguna-s-2_2026-11-13.html`. A healed variant says so,
 * so it sits next to its original instead of replacing it in a folder.
 */
export function generationFileName(generation) {
  const subject = deriveSubject(generation || {});
  return suggestHtmlName({
    title: isHealed(generation) ? `${subject} healed` : subject,
    label: shortModelLabel(generation || {}),
    startedAt: generationTime(generation),
  });
}

/** ZIP name for a batch run: `run_<model>_<day>-html.zip` (the model without its provider). */
export function runZipName(run) {
  const started = Date.parse(run?.startedAt || '') || 0;
  const model = String(run?.model || '').split(' / ').pop();
  return ['run', slugPart(model) || 'model', localDay(started)].filter(Boolean).join('_') + '-html.zip';
}

/** ZIP name for several runs at once. */
export function runsZipName(runs = []) {
  if (runs.length === 1) return runZipName(runs[0]);
  const days = runs.map(run => Date.parse(run.startedAt || '') || 0).filter(Boolean).sort();
  return `runs-${runs.length}${days.length ? `_${localDay(days[days.length - 1])}` : ''}-html.zip`;
}

/** ZIP name for a project's variants: `<project>-variants-html.zip`. */
export function projectZipName(project) {
  // A leading ordinal ("01 Space Shooter") is dropped, as for generation names.
  const slug = slugPart(project?.title || project?.id).replace(/^\d+-(?=.)/, '');
  return `${slug || 'project'}-variants-html.zip`;
}

/**
 * The runs buildHtmlZip() takes, one per generation: each is a single page,
 * so each becomes `<name>.html`. The manifest row keeps the generation id,
 * gallery folder, batch run and prompt, so a collection can be traced back.
 * @param {Array<{ generation, html }>} items
 */
export function zipRunsFor(items = []) {
  return items.map(({ generation, html }) => {
    const meta = generation?.metadata || {};
    return {
      name: generationFileName(generation),
      entries: html ? { 'index.html': encoder.encode(html) } : {},
      title: deriveSubject(generation || {}),
      label: shortModelLabel(generation || {}),
      extra: {
        generationId: generation?.id || null,
        folder: generation?.folderId || null,
        batchRunId: meta.batch?.id || null,
        createdAt: meta.createdAt || meta.batch?.generatedAt || null,
        rating: ratingOf(meta) || null,
        prompt: generation?.prompt || null,
      },
    };
  });
}
