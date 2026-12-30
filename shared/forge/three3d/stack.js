// The Three.js Forge family stack (spec 351): add-ons on request and the
// one-page export's three.js swap. Library pins themselves live in
// ./pins.js and are provisioned by ../services/projectLibraries.js.
//
// Projects always get the full-size, readable three.js build (models and
// people read it; add-ons import ../../../build/three.module.js). The one-page
// export swaps in the .min pair — but only when the project's file is
// byte-identical to the pinned full build, so an edited copy is never replaced.

import {
  getProjectFile, sha256Hex, sha256HexFromBytes, verifyBlob, writeProjectFile,
} from '../services/projectLibraries.js';
import { addonRefusalMessage, resolveAddons } from './addonPolicy.js';
import { PINNED_FILES } from './pinnedFiles.js';
import { THREE3D_VERSION } from './pins.js';

export { THREE3D_VERSION };

const T = `three/${THREE3D_VERSION}/build`;
export const THREE_MIN_SWAPS = Object.freeze([
  { path: 'lib/three/build/three.module.js', full: `${T}/three.module.js`, min: `${T}/three.module.min.js` },
  { path: 'lib/three/build/three.core.js', full: `${T}/three.core.js`, min: `${T}/three.core.min.js` },
  { path: 'lib/three/build/three.webgpu.js', full: `${T}/three.webgpu.js`, min: `${T}/three.webgpu.min.js` },
  { path: 'lib/three/build/three.tsl.js', full: `${T}/three.tsl.js`, min: `${T}/three.tsl.min.js` },
]);

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const toBytes = value => (typeof value === 'string' ? encoder.encode(value) : value);

/**
 * Substitutions for buildStandaloneHtml: the .min bytes for each pinned full
 * build the project holds unchanged. The vendored .min files import each other
 * (./three.core.min.js); inside the project they take the full files' names.
 * @param {Record<string, Uint8Array>} entries   the project's files
 * @param {Record<string, Uint8Array>} minBuilds  shared/lib path → bytes of the .min files
 * @returns {{ substitutions: Record<string, Uint8Array>, swapped: string[], kept: {path, reason}[] }}
 */
export function threeMinSubstitutions(entries, minBuilds) {
  const substitutions = {};
  const swapped = [];
  const kept = [];
  const present = THREE_MIN_SWAPS.filter(swap => entries[swap.path]);
  for (const swap of present) {
    const [, fullSha] = PINNED_FILES[swap.full] || [];
    const [, minSha] = PINNED_FILES[swap.min] || [];
    if (sha256HexFromBytes(toBytes(entries[swap.path])) !== fullSha) { kept.push({ path: swap.path, reason: 'not the pinned build' }); continue; }
    const min = minBuilds[swap.min];
    if (!min || sha256HexFromBytes(toBytes(min)) !== minSha) { kept.push({ path: swap.path, reason: 'minified build unavailable' }); continue; }
    substitutions[swap.path] = encoder.encode(decoder.decode(toBytes(min))
      .replace(/from"\.\/three\.core\.min\.js"/g, 'from"./three.core.js"')
      .replace(/from"\.\/three\.tsl\.min\.js"/g, 'from"./three.tsl.js"'));
    swapped.push(swap.path);
  }
  // All or nothing: half-swapped builds would load two copies of three.core.
  if (kept.length) return { substitutions: {}, swapped: [], kept: present.map(swap => ({ path: swap.path, reason: kept.find(k => k.path === swap.path)?.reason || 'kept with the others' })) };
  return { substitutions, swapped, kept };
}

/** Fetch the .min builds from shared/lib (relative to this module). */
export async function loadThreeMinBuilds({ fetchImpl = globalThis.fetch?.bind(globalThis), baseUrl = import.meta.url } = {}) {
  const out = {};
  for (const swap of THREE_MIN_SWAPS) {
    const response = await fetchImpl(new URL(`../../lib/${swap.min}`, baseUrl));
    if (response.ok) out[swap.min] = new Uint8Array(await response.arrayBuffer());
  }
  return out;
}

/**
 * Options for buildStandaloneHtml when exporting a Three.js Forge project:
 * assets and workers packed, three.js swapped to .min where it is unchanged.
 */
export async function threeExportOptions(entries, { includeLargeMedia = false, minBuilds = null, fetchImpl, baseUrl } = {}) {
  const builds = minBuilds || await loadThreeMinBuilds({ fetchImpl, baseUrl });
  const { substitutions, swapped, kept } = threeMinSubstitutions(entries, builds);
  return { options: { packAssets: true, packWorkers: true, includeLargeMedia, substitutions }, swapped, kept };
}

/**
 * Provision three.js add-ons into a project (the add_addon tool). Every file
 * is checked against the pinned size and hash; an existing different file is
 * never overwritten.
 * @returns {Promise<{ ok, message, addons: string[], files: object[], refused, unknown }>}
 */
export async function provisionThreeAddons(projectHandle, requested, {
  hasWebGPU = false,
  fetchImpl = globalThis.fetch?.bind(globalThis),
  baseUrl = import.meta.url,
  digestImpl = sha256Hex,
} = {}) {
  const plan = resolveAddons(requested);
  if (!plan.ok) return { ok: false, message: addonRefusalMessage(plan), addons: plan.addons, files: [], refused: plan.refused, unknown: plan.unknown };
  if (plan.needsWebGPU && !hasWebGPU) {
    return {
      ok: false, addons: [], files: [], refused: plan.addons.map(path => ({ path, reason: 'it needs the WebGPU build (three/webgpu, three/tsl)' })), unknown: [],
      message: `${plan.addons.join(', ')} ${plan.addons.length === 1 ? 'needs' : 'need'} the three-187-webgpu engine (it imports three/webgpu or three/tsl).`,
    };
  }
  const files = [];
  for (const item of plan.files) {
    const expected = { bytes: item.bytes, sha256: item.sha256 };
    const existing = await getProjectFile(projectHandle, item.projectPath);
    if (existing) {
      const check = await verifyBlob(existing, expected, digestImpl);
      if (!check.ok) return { ok: false, message: `${item.projectPath} already exists and differs from three.js ${THREE3D_VERSION}: ${check.reason}.`, addons: [], files, refused: [], unknown: [] };
      files.push({ path: item.projectPath, status: 'present', bytes: check.bytes, sha256: check.sha256 });
      continue;
    }
    const response = await fetchImpl(new URL(`../../lib/${item.sharedPath}`, baseUrl));
    if (!response.ok) return { ok: false, message: `${item.sharedPath}: ${response.status}`, addons: [], files, refused: [], unknown: [] };
    const blob = await response.blob();
    const check = await verifyBlob(blob, expected, digestImpl);
    if (!check.ok) return { ok: false, message: `${item.sharedPath} failed verification: ${check.reason}.`, addons: [], files, refused: [], unknown: [] };
    await writeProjectFile(projectHandle, item.projectPath, blob);
    files.push({ path: item.projectPath, status: 'provisioned', bytes: check.bytes, sha256: check.sha256 });
  }
  const added = files.filter(f => f.status === 'provisioned').length;
  return {
    ok: true, addons: plan.addons, files, refused: [], unknown: [],
    message: `Provisioned ${plan.addons.join(', ')} (${files.length} files${added < files.length ? `, ${files.length - added} already present` : ''}). Import with "three/addons/${plan.addons[0]}".`,
  };
}
