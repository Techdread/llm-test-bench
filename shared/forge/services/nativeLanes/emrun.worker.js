// emrun.worker — runs one emscripten-lane program in its own module worker, so
// a program stuck in a loop never freezes the page and terminate() always ends
// it. Pthread workers are spawned by the program itself from its own URL.
//
// In:  run { url, args, stdin, files: [[path, Uint8Array]], evidence }
// Out: output { fd, text } (batched) · done { result } · fatal { message }

import { runEmscriptenModule } from './emrun.js';

const batch = { 1: '', 2: '' };
let timer = null;
function flush() {
  timer = null;
  for (const fd of [1, 2]) {
    if (!batch[fd]) continue;
    self.postMessage({ type: 'output', fd, text: batch[fd] });
    batch[fd] = '';
  }
}

self.onmessage = async ({ data }) => {
  if (data?.type !== 'run') return;
  try {
    const { default: factory } = await import(data.url);
    const base = new URL('.', data.url).href;
    const result = await runEmscriptenModule(factory, {
      args: data.args || [],
      stdin: data.stdin || '',
      files: new Map(data.files || []),
      evidence: data.evidence || [],
      locateFile: (path) => base + path,
      onOutput: (fd, line) => {
        batch[fd] += line + '\n';
        if (batch[fd].length > 16384) flush();
        else if (!timer) timer = setTimeout(flush, 50);
      },
    });
    flush();
    self.postMessage({ type: 'done', result }, Object.values(result.evidence).filter(Boolean).map(bytes => bytes.buffer));
  } catch (error) {
    flush();
    self.postMessage({ type: 'fatal', message: error?.message || String(error) });
  }
};
