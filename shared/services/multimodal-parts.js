// Shared multimodal content-part helpers (image + video) for DevTools Hub.
//
// DOM-free so providers, Forge buildLoop and node:test suites can share the
// exact same wire shapes, modality fallbacks, and trace-sanitization rules.
//
// Design rule for storage: NEVER persist inline base64 data URLs inside
// trace.json or trace.jsonl. Binary stills/clips live once under runDir/evidence/
// and traces store compact `{ type: 'video_ref'|'image_ref', path, sha256, bytes, ... }`
// pointers instead.

export const IMAGE_MIME_TYPES = Object.freeze([
  'image/webp', 'image/png', 'image/jpeg', 'image/gif',
]);

export const VIDEO_MIME_TYPES = Object.freeze([
  'video/mp4', 'video/webm',
]);

export function isImagePart(part) {
  return !!(part && part.type === 'image_url' && part.image_url);
}

export function isVideoPart(part) {
  return !!(part && (part.type === 'video_url' || part.type === 'input_video') && (part.video_url || part.input_video));
}

export function isMediaPart(part) {
  return isImagePart(part) || isVideoPart(part);
}

export function mediaUrlFromPart(part) {
  if (!part || typeof part !== 'object') return '';
  if (isImagePart(part)) {
    return typeof part.image_url === 'string' ? part.image_url : (part.image_url?.url || '');
  }
  if (isVideoPart(part)) {
    const val = part.video_url ?? part.input_video;
    return typeof val === 'string' ? val : (val?.url || '');
  }
  return '';
}

export function fallbackImageFromPart(part) {
  if (!part || typeof part !== 'object') return '';
  if (typeof part.fallbackImageUrl === 'string' && part.fallbackImageUrl) return part.fallbackImageUrl;
  if (typeof part.fallback_image_url === 'string' && part.fallback_image_url) return part.fallback_image_url;
  if (typeof part.video_url?.fallbackImageUrl === 'string' && part.video_url.fallbackImageUrl) {
    return part.video_url.fallbackImageUrl;
  }
  return '';
}

export function mediaMimeFromDataUrl(url) {
  const m = /^data:([^;,]+);base64,/i.exec(String(url || ''));
  return m ? m[1].toLowerCase() : '';
}

/** Approximate decoded byte size of a base64 data URL without allocating buffers. */
export function dataUrlByteLength(url) {
  const s = String(url || '');
  const idx = s.indexOf(';base64,');
  if (idx < 0) return 0;
  const b64 = s.slice(idx + 8);
  const padding = b64.endsWith('==') ? 2 : (b64.endsWith('=') ? 1 : 0);
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

/** Build an OpenAI/OpenRouter image_url part with optional trace metadata. */
export function imageUrlPart(url, { detail = 'auto', evidenceRef = null } = {}) {
  const part = { type: 'image_url', image_url: { url, ...(detail ? { detail } : {}) } };
  if (evidenceRef) part._evidenceRef = evidenceRef;
  return part;
}

/**
 * Build an OpenAI/OpenRouter video_url part.
 * `fallbackImageUrl` (typically a compact WebP contact sheet) lets image-only
 * models and adapters that do not accept video downgrade seamlessly without
 * failing the request.
 */
export function videoUrlPart(url, { fallbackImageUrl = '', evidenceRef = null } = {}) {
  const part = { type: 'video_url', video_url: { url } };
  if (fallbackImageUrl) part.fallbackImageUrl = fallbackImageUrl;
  if (evidenceRef) part._evidenceRef = evidenceRef;
  return part;
}

/**
 * Strip internal non-wire fields (`_evidenceRef`, `fallbackImageUrl`) before
 * sending a message array over HTTP to a provider.
 */
export function cleanMediaPartsForWire(messages = []) {
  return (messages || []).map(msg => {
    if (!msg || typeof msg !== 'object') return msg;
    const hasInternalMsgKeys = '_visualObservation' in msg || '_evidenceRef' in msg;
    let nextMsg = hasInternalMsgKeys ? { ...msg } : msg;
    if (hasInternalMsgKeys) {
      delete nextMsg._visualObservation;
      delete nextMsg._evidenceRef;
    }
    if (!Array.isArray(nextMsg.content)) return nextMsg;
    const content = nextMsg.content.map(part => {
      if (!part || typeof part !== 'object') return part;
      if (!('_evidenceRef' in part) && !('fallbackImageUrl' in part) && !('fallback_image_url' in part)) {
        return part;
      }
      const next = { ...part };
      delete next._evidenceRef;
      delete next.fallbackImageUrl;
      delete next.fallback_image_url;
      return next;
    });
    return { ...nextMsg, content };
  });
}

/**
 * Adapt multimodal messages to what the target model/provider can actually read:
 * - Video-capable model (or unknown on OpenRouter/OpenAI-compat/CLI): keep `video_url`
 * - Image-only model (or LM Studio, which accepts images only): downgrade `video_url`
 *   to its `fallbackImageUrl` contact sheet when present, or a short text note
 * - Text-only model (`supportsImage === false`): replace media parts with text notes
 */
export function adaptMessagesForModalities(messages = [], {
  supportsVideo = null,
  supportsImage = null,
  providerType = '',
} = {}) {
  const isLmStudio = providerType === 'lmstudio';
  const allowVideo = !isLmStudio && supportsVideo !== false;
  const allowImage = supportsImage !== false;

  const adapted = (messages || []).map(msg => {
    if (!msg || !Array.isArray(msg.content)) return msg;
    const nextParts = [];
    for (const part of msg.content) {
      if (isVideoPart(part)) {
        if (allowVideo) {
          nextParts.push(part);
        } else {
          const fallback = fallbackImageFromPart(part);
          if (allowImage && fallback) {
            nextParts.push(imageUrlPart(fallback, { evidenceRef: part._evidenceRef || null }));
          } else {
            const label = part._evidenceRef?.path ? ` (${part._evidenceRef.path})` : '';
            nextParts.push({ type: 'text', text: `[Captured video clip omitted — this model does not accept video input${label}]` });
          }
        }
      } else if (isImagePart(part)) {
        if (allowImage) {
          nextParts.push(part);
        } else {
          const label = part._evidenceRef?.path ? ` (${part._evidenceRef.path})` : '';
          nextParts.push({ type: 'text', text: `[Captured image omitted — this model is text-only${label}]` });
        }
      } else {
        nextParts.push(part);
      }
    }
    return { ...msg, content: nextParts };
  });

  return cleanMediaPartsForWire(adapted);
}

/**
 * Convert a media content part into a compact trace pointer (never base64).
 */
export function mediaPartToTraceRef(part, refLookup = null) {
  const url = mediaUrlFromPart(part);
  const existing = part?._evidenceRef
    || (refLookup && typeof refLookup.get === 'function' ? refLookup.get(url) : null)
    || null;
  const isVideo = isVideoPart(part) || mediaMimeFromDataUrl(url).startsWith('video/');
  const mimeType = existing?.mimeType || mediaMimeFromDataUrl(url) || (isVideo ? 'video/mp4' : 'image/webp');
  const bytes = existing?.bytes ?? (url.startsWith('data:') ? dataUrlByteLength(url) : null);
  return {
    type: isVideo ? 'video_ref' : 'image_ref',
    ...(existing?.path ? { path: existing.path } : {}),
    ...(existing?.sha256 ? { sha256: existing.sha256 } : {}),
    ...(existing?.recipePath ? { recipePath: existing.recipePath } : {}),
    ...(existing?.label ? { label: existing.label } : {}),
    ...(existing?.width != null ? { width: existing.width } : {}),
    ...(existing?.height != null ? { height: existing.height } : {}),
    ...(existing?.fps != null ? { fps: existing.fps } : {}),
    ...(existing?.durationMs != null ? { durationMs: existing.durationMs } : {}),
    mimeType,
    ...(bytes != null ? { bytes } : {}),
  };
}

/**
 * Recursively clone a trace/request payload while replacing EVERY inline
 * `data:image/*` or `data:video/*` payload with a compact metadata reference.
 * Guarantees trace.json / trace.jsonl stay small even across long visual loops.
 */
export function stripInlineMediaForTrace(value, refLookup = null) {
  if (value == null) return value;
  if (typeof value === 'string') {
    if (/^data:(?:image|video)\/[^;,]+;base64,/i.test(value)) {
      const ref = refLookup && typeof refLookup.get === 'function' ? refLookup.get(value) : null;
      const mime = ref?.mimeType || mediaMimeFromDataUrl(value);
      const bytes = ref?.bytes ?? dataUrlByteLength(value);
      return ref?.path
        ? `[media_ref:${ref.path} (${mime}, ${bytes} B)]`
        : `[inline_media_omitted (${mime}, ${bytes} B)]`;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(item => stripInlineMediaForTrace(item, refLookup));
  }
  if (typeof value === 'object') {
    if (isMediaPart(value)) {
      const url = mediaUrlFromPart(value);
      if (url.startsWith('data:') || value._evidenceRef) {
        return mediaPartToTraceRef(value, refLookup);
      }
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === 'fallbackImageUrl' || k === 'fallback_image_url') {
        if (typeof v === 'string' && v.startsWith('data:')) continue;
      }
      out[k] = stripInlineMediaForTrace(v, refLookup);
    }
    return out;
  }
  return value;
}
