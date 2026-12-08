// Preview URLs for provisioned library files (spec 351).
//
// Every file a Three.js Forge pin (or the three.js add-on set) provisions into a
// project's lib/ is a byte-for-byte copy of a file the hub serves from
// shared/lib/. The preview loads those from their real hub URL instead of a
// blob: native module loading handles circular imports (anime.js 5 has them,
// and the blob rewrite cannot express a cycle), relative imports between
// library files keep working, and nothing is re-read or re-encoded.
//
// A file whose size differs from the vendored copy has been edited, so the
// project's own bytes are used (null). The exported page is not affected.

import { PIN_FILES, PINNED_FILES } from './pinnedFiles.js';
import { THREE_ADDONS, THREE_ADDONS_VERSION } from './threeAddons.js';

let index = null;
function buildIndex() {
  const map = new Map();
  const add = (projectPath, sharedPath, bytes) => {
    if (!map.has(projectPath)) map.set(projectPath, []);
    if (!map.get(projectPath).some(c => c.sharedPath === sharedPath)) map.get(projectPath).push({ sharedPath, bytes });
  };
  for (const entries of Object.values(PIN_FILES)) for (const [sharedPath, projectPath] of entries) add(projectPath, sharedPath, PINNED_FILES[sharedPath]?.[0]);
  for (const [path, meta] of Object.entries(THREE_ADDONS)) add(`lib/three/examples/jsm/${path}`, `three/${THREE_ADDONS_VERSION}/examples/jsm/${path}`, meta.bytes);
  return map;
}

/**
 * The hub URL for a project's library file, or null to use the project's bytes.
 * @param {string} path project-relative path
 * @param {{ size: number }} file
 */
export function vendoredPreviewUrl(path, file, { base = '/shared/lib/', origin = globalThis.location?.href } = {}) {
  if (!path.startsWith('lib/') || !file || !origin) return null;
  index ||= buildIndex();
  const match = (index.get(path) || []).find(c => c.bytes === file.size);
  return match ? new URL(base + match.sharedPath, origin).href : null;
}
