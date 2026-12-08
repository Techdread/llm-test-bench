// cgame.worker — compiles C game projects with xcc and runs them headless,
// off the page's thread. The client keeps one warm for compiles (the toolchain
// is prepared once) and gives each headless run its own, terminated after, so a
// game stuck in a loop that never presents can always be ended.
//
// In:  { id, type: 'compile', files: [[path, Uint8Array]], build }
//      { id, type: 'headless', wasm: Uint8Array, files: [[path, Uint8Array]], options }
// Out: { id, ok, result } | { id, ok: false, error }

import { createToolchain, compileCProject } from './compile.js';
import { runCGameHeadless } from './headless.js';

// Named file by file so the public-site builder sees (and ships) both.
const XCC_FILES = {
  cc: new URL('../../../lib/xcc/0.1.13-631e318/cc.wasm', import.meta.url),
  sysroot: new URL('../../../lib/xcc/0.1.13-631e318/sysroot.json', import.meta.url),
};

let toolchain = null;

async function loadToolchain() {
  if (toolchain) return toolchain;
  const get = async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load the C compiler (${url.pathname.split('/').pop()}: ${response.status})`);
    return response;
  };
  const [cc, sysroot] = await Promise.all([
    get(XCC_FILES.cc).then(r => r.arrayBuffer()),
    get(XCC_FILES.sysroot).then(r => r.json()),
  ]);
  toolchain = await createToolchain(cc, sysroot);
  return toolchain;
}

self.onmessage = async ({ data }) => {
  const { id, type } = data;
  try {
    if (type === 'compile') {
      const result = await compileCProject(await loadToolchain(), new Map(data.files), { build: data.build || null });
      self.postMessage({ id, ok: true, result }, result.wasm ? [result.wasm.buffer] : []);
      return;
    }
    if (type === 'headless') {
      const module = await WebAssembly.compile(data.wasm);
      const result = await runCGameHeadless(module, { ...(data.options || {}), files: new Map(data.files) });
      const transfer = [];
      if (result.lastFrame) transfer.push(result.lastFrame.pixels.buffer);
      for (const shot of result.snapshots) transfer.push(shot.pixels.buffer);
      self.postMessage({ id, ok: true, result }, transfer);
      return;
    }
    throw new Error(`Unknown request ${type}`);
  } catch (error) {
    self.postMessage({ id, ok: false, error: error?.message || String(error) });
  }
};
