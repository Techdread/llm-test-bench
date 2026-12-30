// Vision & video input capability detection for models returned by
// model-providers.js `fetchEnabledModels`.
//
// Providers advertise input modalities differently:
//  - OpenRouter: model.raw.architecture.input_modalities includes "image" and/or "video".
//  - LM Studio:  the OpenAI-compat /v1/models does NOT advertise modality;
//    /api/v0/models does, as `type: "vlm"` (vs "llm"/"embeddings"). The
//    LM Studio adapter best-effort merges that onto model.raw.type.
//  - OpenAI-compatible / CLI agents: rarely advertise video explicitly, so
//    detection returns null ("unknown") unless capabilities are declared.
//
// Detection is deliberately three-valued so callers can distinguish
// "definitely can't" from "we just don't know":
//   true  = supported
//   false = definitely not
//   null  = unknown (allow with fallback or warn)

function rawInputModalities(model) {
  return model?.raw?.architecture?.input_modalities
    || model?.raw?.architecture?.modality
    || model?.raw?.input_modalities
    || model?.inputModalities
    || null;
}

export function modelSupportsVision(model) {
  if (!model) return null;

  // OpenRouter (and any OpenAI-style catalogue that exposes modalities)
  const mods = rawInputModalities(model);
  if (Array.isArray(mods)) return mods.includes('image');
  if (typeof mods === 'string') return /image|vision/i.test(mods);

  // LM Studio: type discriminator from /api/v0/models
  const t = String(
    model.modelType || model.type || model.raw?.type || ''
  ).toLowerCase();
  if (t === 'vlm') return true;
  if (t === 'llm' || t === 'embeddings' || t === 'embedding') return false;

  return null; // unknown
}

export function modelSupportsVideo(model) {
  if (!model) return null;

  // LM Studio's chat API currently accepts image parts, not raw video parts.
  if (model.providerType === 'lmstudio') return false;

  const mods = rawInputModalities(model);
  if (Array.isArray(mods)) {
    if (mods.includes('video')) return true;
    // Explicit modality list without video means the provider reports it cannot take video.
    if (mods.length > 0) return false;
  }
  if (typeof mods === 'string') {
    if (/video/i.test(mods)) return true;
    if (/->/.test(mods)) return false; // e.g. "text+image->text"
  }

  const t = String(
    model.modelType || model.type || model.raw?.type || ''
  ).toLowerCase();
  if (t === 'llm' || t === 'embeddings' || t === 'embedding') return false;

  return null; // unknown
}

/**
 * Unified modality summary for visual code-generation loops.
 * `preferredVisual` tells the capture engine whether to emit a compact video
 * clip ('video'), a still / WebP contact sheet ('image'), or nothing ('none').
 */
export function modelModalities(model) {
  const image = modelSupportsVision(model);
  const video = modelSupportsVideo(model);
  const preferredVisual = video === true
    ? 'video'
    : (image !== false ? 'image' : 'none');
  return { image, video, preferredVisual };
}

// Keep everything that isn't *definitely* text-only. Unknown models (e.g. most
// LM Studio entries) stay in — the caller warns rather than hides.
export function filterVisionModels(models) {
  return (models || []).filter(m => modelSupportsVision(m) !== false);
}

// Keep everything that isn't *definitely* incapable of video.
export function filterVideoModels(models) {
  return (models || []).filter(m => modelSupportsVideo(m) !== false);
}

// Convenience for a picker that wants to visibly mark, not remove.
export function visionLabel(model) {
  const v = modelSupportsVision(model);
  if (v === true) return 'vision';
  if (v === false) return 'text-only';
  return 'vision?';
}

export function modalityLabel(model) {
  const { image, video } = modelModalities(model);
  if (video === true) return image === false ? 'video' : 'video+image';
  if (image === true) return 'vision';
  if (image === false) return 'text-only';
  return 'vision?';
}
