// Which three.js add-ons a generated project may have, and exactly which files
// each one brings (spec 351, "Add-ons on demand"). DOM-free.
//
// A project never loads anything from the network and must still work as one
// exported page, so an add-on is refused when it — or anything it imports —
// loads code or data from a URL, reaches outside examples/jsm, or needs a
// decoder fetched at runtime. Refusals name the alternative.

import { THREE_ADDONS, THREE_ADDONS_VERSION } from './threeAddons.js';

export { THREE_ADDONS_VERSION };

// http(s) strings that are names, not loads: XML namespaces and links shown to
// people. Anything else in an add-on's code is treated as a network load.
export const HARMLESS_URL_PREFIXES = Object.freeze([
  'http://www.w3.org/', 'http://schemas.microsoft.com/', 'http://khronos.org/', 'https://gpuweb.github.io/', 'https://immersiveweb.dev/',
]);

// Refused by name, with the alternative. Most are also caught by the scan; the
// rest load a decoder or library from a path set at runtime, which the scan
// cannot see.
export const REFUSED_ADDONS = Object.freeze({
  'physics/RapierPhysics.js': 'it loads Rapier from outside the project. Select the rapier-021 library and import RAPIER from "rapier" directly.',
  'physics/JoltPhysics.js': 'it loads Jolt from outside the project. Select the jolt library and import initJolt from "jolt-physics" directly.',
  'physics/AmmoPhysics.js': 'it downloads Ammo.js from a CDN. Use the rapier-021 or jolt library instead.',
  'loaders/DRACOLoader.js': 'Draco decoders load a WASM file by URL at runtime. Compress models with meshopt instead and select the meshopt library.',
  'loaders/KTX2Loader.js': 'the Basis transcoder is loaded by URL at runtime. Use PNG, JPEG or WebP textures.',
  'exporters/DRACOExporter.js': 'it needs a Draco encoder loaded from a CDN.',
  'exporters/KTX2Exporter.js': 'it needs a Basis encoder loaded at runtime.',
  'loaders/3DMLoader.js': 'it loads rhino3dm by URL at runtime.',
  'loaders/TTFLoader.js': 'it downloads opentype.js from a CDN. Use troika-three-text with a vendored font, or FontLoader with typeface JSON you write into the project.',
  'libs/demuxer_mp4.js': 'it downloads mp4box from a CDN.',
  'webxr/XRControllerModelFactory.js': 'controller models are downloaded from a CDN. VR projects belong in VR Forge.',
  'webxr/XRHandMeshModel.js': 'hand models are downloaded from a CDN. VR projects belong in VR Forge.',
  'inspector/extensions/tsl-graph/TSLGraphEditor.js': 'it opens an external website.',
});

const isHarmless = url => HARMLESS_URL_PREFIXES.some(prefix => url.startsWith(prefix));

/** Why this one file (not its imports) cannot go into a project, or null. */
export function ownRefusal(path, addons = THREE_ADDONS) {
  if (REFUSED_ADDONS[path]) return REFUSED_ADDONS[path];
  const record = addons[path];
  if (!record) return null;
  const network = record.urls.filter(url => !isHarmless(url));
  if (network.length) return `it loads ${network[0]} at runtime; projects make no network requests.`;
  if (record.escapes.length) return `it reaches outside the project (${record.escapes[0]}).`;
  return null;
}

export function normalizeAddonPath(value) {
  let p = String(value || '').trim().replaceAll('\\', '/');
  p = p.replace(/^(\.\/)?(lib\/three\/)?examples\/jsm\//, '').replace(/^three\/(addons|examples\/jsm)\//, '').replace(/^\/+/, '');
  return p;
}

/**
 * Resolve requested add-ons into the files to provision.
 * @returns {{ ok, addons: string[], files: {path, projectPath, sharedPath, bytes, sha256}[],
 *   refused: {path, reason, via?}[], unknown: string[], needsWebGPU: boolean }}
 */
export function resolveAddons(requested = [], { addons = THREE_ADDONS, version = THREE_ADDONS_VERSION } = {}) {
  const wanted = [...new Set((Array.isArray(requested) ? requested : [requested]).map(normalizeAddonPath).filter(Boolean))];
  const unknown = wanted.filter(p => !addons[p]);
  const refused = [];
  const files = new Map();
  let needsWebGPU = false;
  for (const start of wanted.filter(p => addons[p])) {
    const seen = new Set();
    const stack = [start];
    let blocked = null;
    while (stack.length) {
      const p = stack.pop();
      if (seen.has(p) || !addons[p]) continue;
      seen.add(p);
      const reason = ownRefusal(p, addons);
      if (reason) { blocked = { path: start, reason, ...(p === start ? {} : { via: p }) }; break; }
      stack.push(...addons[p].imports);
    }
    if (blocked) { refused.push(blocked); continue; }
    for (const p of seen) {
      const record = addons[p];
      if (record.bare.some(spec => spec === 'three/webgpu' || spec === 'three/tsl')) needsWebGPU = true;
      files.set(p, {
        path: p,
        projectPath: `lib/three/examples/jsm/${p}`,
        sharedPath: `three/${version}/examples/jsm/${p}`,
        bytes: record.bytes,
        sha256: record.sha256,
      });
    }
  }
  return {
    ok: !refused.length && !unknown.length,
    addons: wanted.filter(p => addons[p] && !refused.some(r => r.path === p)),
    files: [...files.values()].sort((a, b) => a.path.localeCompare(b.path)),
    refused,
    unknown,
    needsWebGPU,
  };
}

/** Every add-on a project may request, for the add_addon tool's description. */
export function allowedAddons(addons = THREE_ADDONS) {
  return Object.keys(addons).filter(p => /\.m?js$/.test(p) && resolveAddons([p], { addons }).ok);
}

/** A short message for the add_addon tool when a request cannot be met. */
export function addonRefusalMessage(result) {
  const lines = [];
  for (const r of result.refused) lines.push(`${r.path} is not available: ${r.via ? `it imports ${r.via}, and ` : ''}${r.reason}`);
  for (const p of result.unknown) lines.push(`${p} is not a three.js ${THREE_ADDONS_VERSION} add-on (paths are relative to examples/jsm, e.g. controls/OrbitControls.js).`);
  return lines.join('\n');
}
