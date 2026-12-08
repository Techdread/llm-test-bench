// Shared WAN2GP output-image discovery.
//
// The Agent API keeps its recent jobs (up to the server's configured history
// limit) and exposes every generated file through /api/file. This module turns
// that job history into a provider-neutral image-library shape for reusable UI.

const IMAGE_EXTENSION = /\.(?:png|jpe?g|webp|gif|bmp|avif)$/i;

function filePath(file) {
  if (typeof file === 'string') return file;
  return String(file?.path || file?.file || file?.name || '');
}

function fileName(path) {
  const parts = String(path || '').split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || 'image';
}

function jobId(job) {
  return String(job?.job_id || job?.jobId || job?.id || '');
}

function jobTime(job) {
  const value = job?.completed_at || job?.created_at || job?.generated_at || '';
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Convert WAN2GP job records into newest-first, de-duplicated image entries. */
export function normalizeWan2gpImages(payload) {
  const jobs = Array.isArray(payload)
    ? payload
    : (payload?.jobs || payload?.items || payload?.results || []);
  const seen = new Set();
  const images = [];

  for (const job of jobs) {
    if (String(job?.status || '').toLowerCase() !== 'completed') continue;
    const id = jobId(job);
    const createdAt = jobTime(job);
    const request = job?.request && typeof job.request === 'object' ? job.request : {};
    const files = Array.isArray(job?.files) ? job.files : [];

    files.forEach((file, index) => {
      const path = filePath(file);
      if (!IMAGE_EXTENSION.test(path) || seen.has(path)) return;
      seen.add(path);
      images.push({
        id: `${id || 'job'}:${index}:${path}`,
        jobId: id,
        path,
        name: fileName(path),
        createdAt,
        createdAtIso: job?.completed_at || job?.created_at || '',
        prompt: String(request.prompt || request.text || ''),
        negativePrompt: String(request.negative_prompt || ''),
        modelType: String(job?.model_type || request.model_type || ''),
        capability: String(job?.capability || ''),
        seed: Number.isFinite(request.seed) ? request.seed : null,
        resolution: String(request.resolution || request.size || ''),
      });
    });
  }

  // Array#sort is stable: files emitted by the same job keep the server's
  // output order while jobs themselves remain newest-first.
  return images.sort((a, b) => b.createdAt - a.createdAt);
}

const NODE_TIMEOUT_MS = 8000;

/**
 * Merge per-node job lists into one newest-first library.
 *
 * `results` is in priority order (the app's resolved node first), each
 * `{ node, payload }` or `{ node, error }`. Two registry entries can point at
 * the same server (the seeded "Local proxy" forwards to the 3090), so a node
 * whose job ids overlap a node already kept is folded into it instead of
 * listing every image twice. Job ids are server-minted ULIDs, so an overlap
 * only happens when it really is the same machine.
 */
export function mergeWan2gpNodeImages(results) {
  const kept = [];
  const nodes = [];
  const images = [];

  for (const result of results || []) {
    const node = result?.node || {};
    const summary = { id: node.id, name: node.name || node.id, count: 0, error: '', sameAs: '' };
    nodes.push(summary);
    if (result?.error) {
      summary.error = String(result.error?.message || result.error);
      continue;
    }
    const jobs = normalizeJobList(result?.payload);
    const ids = new Set(jobs.map(jobId).filter(Boolean));
    const twin = kept.find(entry => [...ids].some(id => entry.ids.has(id)));
    if (twin) {
      summary.sameAs = twin.summary.name;
      continue;
    }
    kept.push({ ids, summary });
    const nodeImages = normalizeWan2gpImages(jobs).map(image => ({
      ...image,
      id: `${node.id}:${image.id}`,
      nodeId: node.id,
      nodeName: summary.name,
    }));
    summary.count = nodeImages.length;
    images.push(...nodeImages);
  }

  return { images: images.sort((a, b) => b.createdAt - a.createdAt), nodes };
}

function normalizeJobList(payload) {
  return Array.isArray(payload)
    ? payload
    : (payload?.jobs || payload?.items || payload?.results || []);
}

function withTimeout(signal, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`no answer in ${Math.round(ms / 1000)} s`)), ms);
  const onAbort = () => controller.abort(signal.reason);
  if (signal) {
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    done: () => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); },
  };
}

/**
 * Fetch recent output-image metadata.
 *
 * With an explicit `nodeId` only that node is read. Otherwise every node in
 * the WAN2GP registry is read in parallel (the app's resolved node first) and
 * the results merged, so images made on any GPU show up. A node that is off
 * or slow is reported in `nodes[].error` and does not hide the others.
 */
export async function listWan2gpImages({ limit = 96, nodeId, appId, signal, allNodes = !nodeId } = {}) {
  const wan = await import('./wan2gp.js');
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 96));
  const primary = wan.resolveNode({ nodeId, appId });
  const targets = allNodes
    ? [primary, ...wan.getNodes().filter(node => node.id !== primary.id)]
    : [primary];

  const results = await Promise.all(targets.map(async node => {
    const timed = withTimeout(signal, NODE_TIMEOUT_MS);
    try {
      const payload = await wan.listJobs(safeLimit, { nodeId: node.id, signal: timed.signal });
      return { node, payload };
    } catch (error) {
      if (signal?.aborted) throw error;
      return { node, error: timed.signal.aborted ? (timed.signal.reason || error) : error };
    } finally {
      timed.done();
    }
  }));

  const merged = mergeWan2gpNodeImages(results);
  const reachable = merged.nodes.filter(entry => !entry.error);
  if (!reachable.length) {
    const reasons = merged.nodes.map(entry => `${entry.name}: ${entry.error}`).join('; ');
    throw new Error(`No WAN2GP node answered (${reasons})`);
  }
  return { images: merged.images, nodes: merged.nodes, node: primary, limit: safeLimit };
}

/** Download one selected or thumbnail image as a Blob, from the node that made it. */
export async function loadWan2gpImageBlob(image, { nodeId, appId, signal } = {}) {
  if (!image?.path) throw new Error('WAN2GP image path is missing');
  const wan = await import('./wan2gp.js');
  return wan.downloadFile(image.path, { nodeId: image.nodeId || nodeId, appId, signal });
}
