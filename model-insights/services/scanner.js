// Progressive multi-app scanner + payload/thinking/rating dispatcher.

import { INSIGHTS_APPS } from './apps.js';
import { enrichWithTelemetry } from './normalize.js';
import { readMachineLabels } from '../../shared/services/artefact-telemetry.js';
import {
  scanPromptGallery, loadPromptGalleryPayload, loadPromptGalleryThinking, savePromptGalleryRating,
} from './adapters/promptGallery.js';
import {
  scanSvgBenchmark, loadSvgBenchmarkPayload, saveSvgBenchmarkRating,
} from './adapters/svgBenchmark.js';
import {
  scanForgeApp, loadForgePayload, loadForgeThinking, saveForgeRating,
} from './adapters/forgeApps.js';
import {
  scanLlmMeshStudio, loadLlmMeshPayload, loadLlmMeshThinking, saveLlmMeshRating,
} from './adapters/llmMeshStudio.js';

async function fetchRecentTelemetry(fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') return [];
  try {
    const now = new Date();
    const from = new Date(now.getTime() - 180 * 86_400_000);
    const qs = `from=${from.toISOString().slice(0, 7)}&to=${now.toISOString().slice(0, 7)}`;
    const res = await fetchImpl(`/__telemetry/generations?${qs}`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.records) ? data.records : [];
  } catch {
    return [];
  }
}

async function scanOneApp(rootHandle, app, context) {
  switch (app.kind) {
    case 'prompt-gallery': return scanPromptGallery(rootHandle, context);
    case 'svg-benchmark':  return scanSvgBenchmark(rootHandle, context);
    case 'forge':          return scanForgeApp(rootHandle, app.id, context);
    case 'llm-mesh-studio':return scanLlmMeshStudio(rootHandle, context);
    default:               return [];
  }
}

/**
 * Scan every supported app namespace progressively.
 * Missing app folders or unreadable individual files never abort the scan.
 */
export async function scanAllApps(rootHandle, {
  apps = INSIGHTS_APPS,
  providers = null,
  machineLabels = null,
  includeTelemetryJoin = true,
  fetchImpl = globalThis.fetch,
  onProgress = null,
} = {}) {
  if (!rootHandle) return { records: [], errors: [], telemetryJoined: 0 };

  let resolvedProviders = providers;
  if (!resolvedProviders) {
    resolvedProviders = [];
    if (typeof document !== 'undefined') {
      try {
        const mod = await import('../../shared/services/model-providers.js');
        resolvedProviders = mod.getProviders?.() || [];
      } catch { /* optional */ }
    }
  }
  const context = {
    providers: resolvedProviders,
    machineLabels: machineLabels ?? readMachineLabels(),
  };

  const telemetryPromise = includeTelemetryJoin ? fetchRecentTelemetry(fetchImpl) : Promise.resolve([]);
  const byApp = new Map();
  const errors = [];
  let doneApps = 0;

  await Promise.all(apps.map(async (app) => {
    try {
      const items = await scanOneApp(rootHandle, app, context);
      byApp.set(app.id, items);
    } catch (err) {
      byApp.set(app.id, []);
      errors.push({ appId: app.id, message: err?.message || String(err) });
    }
    doneApps++;
    const combined = [...byApp.values()].flat().sort((a, b) => b.timestamp - a.timestamp);
    onProgress?.({ appId: app.id, doneApps, totalApps: apps.length, records: combined });
  }));

  let records = [...byApp.values()].flat().sort((a, b) => b.timestamp - a.timestamp);
  let telemetryJoined = 0;
  const telemetry = await telemetryPromise;
  if (telemetry.length) {
    records = enrichWithTelemetry(records, telemetry);
    telemetryJoined = records.filter(r => r.statsSource === 'telemetry-join').length;
  }

  return { records, errors, telemetryJoined };
}

export async function loadArtefactPayload(rootHandle, record) {
  if (!rootHandle || !record) return null;
  switch (record.appId) {
    case 'prompt-gallery': return loadPromptGalleryPayload(rootHandle, record);
    case 'svg-benchmark':  return loadSvgBenchmarkPayload(rootHandle, record);
    case 'llm-mesh-studio':return loadLlmMeshPayload(rootHandle, record);
    default:               return loadForgePayload(rootHandle, record);
  }
}

export async function loadArtefactThinking(rootHandle, record) {
  if (!rootHandle || !record) return '';
  switch (record.appId) {
    case 'prompt-gallery': return loadPromptGalleryThinking(rootHandle, record);
    case 'llm-mesh-studio':return loadLlmMeshThinking(rootHandle, record);
    case 'svg-benchmark':  return '';
    default:               return loadForgeThinking(rootHandle, record);
  }
}

export async function saveArtefactRating(rootHandle, record, rating) {
  if (!rootHandle || !record) return;
  switch (record.appId) {
    case 'prompt-gallery': return savePromptGalleryRating(rootHandle, record, rating);
    case 'svg-benchmark':  return saveSvgBenchmarkRating(rootHandle, record, rating);
    case 'llm-mesh-studio':return saveLlmMeshRating(rootHandle, record, rating);
    default:               return saveForgeRating(rootHandle, record, rating);
  }
}
