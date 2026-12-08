// Forge 3D kit — loading project files so they work both in the project and in
// its one-page export. Paths are project-relative ('assets/level1.json').
// In an exported page, the export's hook script answers them from inside the
// page; here, url() also asks it directly, for code that builds its own URLs.

import * as THREE from 'three';

export function createAssets({ manager = THREE.DefaultLoadingManager } = {}) {
  const url = path => globalThis.__forgeAssetURL?.(path) || path;
  let pending = 0, loaded = 0;
  const listeners = new Set();
  const track = async promise => {
    pending++;
    for (const fn of listeners) fn({ pending, loaded });
    try { return await promise; } finally { pending--; loaded++; for (const fn of listeners) fn({ pending, loaded }); }
  };
  const get = async (path, as) => {
    const response = await fetch(url(path));
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return response[as]();
  };
  return {
    url,
    json: path => track(get(path, 'json')),
    text: path => track(get(path, 'text')),
    arrayBuffer: path => track(get(path, 'arrayBuffer')),
    texture(path, { colorSpace = THREE.SRGBColorSpace } = {}) {
      return track(new THREE.TextureLoader(manager).loadAsync(url(path)).then(texture => { texture.colorSpace = colorSpace; return texture; }));
    },
    /** gltf(GLTFLoader, 'assets/models/ship.glb') — pass the loader class (provision it with add_addon). */
    gltf(LoaderClass, path, configure) {
      const loader = new LoaderClass(manager);
      configure?.(loader);
      return track(loader.loadAsync(url(path)));
    },
    async audioBuffer(path, context) { return context.decodeAudioData(await this.arrayBuffer(path)); },
    onProgress(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    get pending() { return pending; },
  };
}
