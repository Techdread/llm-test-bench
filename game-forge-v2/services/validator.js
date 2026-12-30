import { readProjectTree } from './previewer.js';
import { buildProjectPreview, readProjectManifest, validateProjectManifest } from './previewAdapters.js';
import {
  isVendoredLibraryPath, projectLibraryValidationIssues,
} from './projectLibraries.js';

const TEXT_EXT = new Set(['html', 'htm', 'css', 'js', 'mjs', 'json', 'svg', 'txt', 'md']);
const REF_ATTR_RE = /\b(?:src|href|data-src|poster)\s*=\s*(["'])(.*?)\1/gi;
const CSS_URL_RE = /url\(\s*(["']?)([^'")]+)\1\s*\)/gi;
const CSS_IMPORT_RE = /@import\s+(?:url\(\s*)?(["'])(.*?)\1\s*\)?/gi;
const JS_IMPORT_RE = /\b(?:import\s*(?:[^'"]*?\sfrom\s*)?|import\s*\(|export\s+(?:[^'"]*?\sfrom\s*))\s*(["'])(.*?)\1/gi;
const WORKER_RE = /\bnew\s+(?:Worker|SharedWorker)\s*\(\s*(["'])(.*?)\1/gi;
const FETCH_RE = /\bfetch\s*\(\s*(["'])(.*?)\1/gi;
const EXTERNAL_RE = /^(?:https?:)?\/\//i;
const IGNORE_RE = /^(?:data:|blob:|#|mailto:|tel:|javascript:|about:)/i;
const CLEAR_RECT_RE = /\bclearRect\s*\(\s*([^,]+),\s*([^,]+),\s*([^,]+),\s*([^)]+)\)/gi;

const extension = (path) => (String(path).split('.').pop() || '').toLowerCase();
const directory = (path) => {
  const i = String(path).lastIndexOf('/');
  return i < 0 ? '' : String(path).slice(0, i);
};

export function resolveProjectPath(baseDir, ref) {
  const clean = String(ref || '').split(/[?#]/)[0].replace(/^\/+/, '');
  const stack = baseDir ? baseDir.split('/').filter(Boolean) : [];
  for (const part of clean.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  return stack.join('/');
}

function addRefs(text, regex, kind, out) {
  regex.lastIndex = 0;
  let match;
  while ((match = regex.exec(text))) out.push({ ref: match[2], kind });
}

function referencesFor(path, text) {
  const refs = [];
  const ext = extension(path);
  if (ext === 'html' || ext === 'htm') addRefs(text, REF_ATTR_RE, 'html', refs);
  if (ext === 'css' || ext === 'html' || ext === 'htm' || ext === 'svg') {
    addRefs(text, CSS_URL_RE, 'css-url', refs);
    addRefs(text, CSS_IMPORT_RE, 'css-import', refs);
  }
  if (ext === 'js' || ext === 'mjs' || ext === 'html' || ext === 'htm') {
    addRefs(text, JS_IMPORT_RE, 'module-import', refs);
    addRefs(text, WORKER_RE, 'worker', refs);
    addRefs(text, FETCH_RE, 'runtime-fetch', refs);
  }
  return refs;
}

function issue(severity, code, message, detail = {}) {
  return { severity, code, message, ...detail };
}

function canvasIssues(path, text) {
  const issues = [];
  CLEAR_RECT_RE.lastIndex = 0;
  let match;
  while ((match = CLEAR_RECT_RE.exec(text))) {
    const width = match[3].trim();
    const height = match[4].trim();
    if (width === '0' || height === '0') {
      issues.push(issue(
        'warning',
        'canvas_clear_zero_dimension',
        `${path} calls clearRect with a zero ${width === '0' ? 'width' : 'height'}; animated sprites may leave trails.`,
        { path },
      ));
    }
  }
  return issues;
}

/**
 * Pure structural validation. `files` is Map<path,{text?,size?,type?}>.
 */
export function validateWebStructure(files, { offline = true } = {}) {
  const paths = [...files.keys()].sort();
  const issues = [];
  const entry = paths.includes('index.html')
    ? 'index.html'
    : paths.filter(p => /\.html?$/i.test(p)).sort((a, b) => a.split('/').length - b.split('/').length)[0] || null;

  if (!entry) {
    issues.push(issue('error', 'missing_entry', 'No HTML entry file exists.'));
  } else if (entry !== 'index.html') {
    issues.push(issue('warning', 'nonstandard_entry', `Using ${entry}; web projects should provide root index.html.`, { path: entry }));
  }

  let checkedReferences = 0;
  let externalReferences = 0;
  for (const [path, record] of files) {
    if (typeof record?.text !== 'string') continue;
    if (['html', 'htm', 'js', 'mjs'].includes(extension(path))) {
      issues.push(...canvasIssues(path, record.text));
    }
    for (const { ref, kind } of referencesFor(path, record.text)) {
      const value = String(ref || '').trim();
      if (!value || IGNORE_RE.test(value)) continue;
      checkedReferences++;
      if (EXTERNAL_RE.test(value)) {
        externalReferences++;
        if (offline) issues.push(issue('warning', 'external_dependency', `Offline project references ${value}`, { path, ref: value, kind }));
        continue;
      }
      let target = resolveProjectPath(directory(path), value);
      // A link to a folder ("./", "levels/") opens that folder's index.html.
      if (/\/(?:[?#].*)?$/.test(value) || value === '.' || target === '') {
        target = target ? `${target.replace(/\/$/, '')}/index.html` : 'index.html';
      }
      if (!files.has(target)) {
        issues.push(issue('error', 'missing_reference', `${path} references missing local file ${target}`, { path, ref: value, target, kind }));
      } else if (kind === 'worker' || kind === 'runtime-fetch' || kind === 'css-import') {
        issues.push(issue('warning', 'preview_runtime_limit', `${path} uses ${kind} for ${value}; the blob preview may not rewrite it.`, { path, ref: value, target, kind }));
      }
    }
  }

  if (entry && !String(files.get(entry)?.text || '').trim()) {
    issues.push(issue('error', 'empty_entry', `${entry} is empty.`, { path: entry }));
  }

  return {
    entry,
    fileCount: paths.length,
    totalBytes: paths.reduce((sum, path) => sum + (Number(files.get(path)?.size) || 0), 0),
    checkedReferences,
    externalReferences,
    issues,
  };
}

async function fileRecords(projectHandle) {
  const tree = await readProjectTree(projectHandle);
  const records = new Map();
  for (const [path, file] of tree) {
    const vendored = isVendoredLibraryPath(path);
    records.set(path, {
      size: file.size,
      type: file.type,
      vendored,
      text: TEXT_EXT.has(extension(path)) && !vendored ? await file.text() : null,
    });
  }
  return records;
}

export function statusFromIssues(issues = []) {
  if (issues.some(x => x.severity === 'error')) return 'failed';
  if (issues.some(x => x.severity === 'warning')) return 'warned';
  return 'passed';
}

/**
 * Load a diagnostic preview in an off-screen, controlled iframe. The preview
 * injects an error/console/resource listener before generated scripts execute.
 */
export async function runWebDiagnostics(projectHandle, { settleMs = 1400 } = {}) {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { errors: [], warnings: ['Runtime diagnostics require a browser.'], dimensions: null, screenshot: null };
  }
  const token = `gfdiag-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const preview = await buildProjectPreview(projectHandle, { diagnosticsToken: token, stack: 'web' });
  if (!preview.ok) return { errors: ['Preview could not be assembled.'], warnings: [], dimensions: null, screenshot: null };

  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:600px;opacity:0;pointer-events:none;';
  const errors = [];
  const warnings = [];
  let dimensions = null;
  const onMessage = (event) => {
    const data = event.data;
    if (!data || data.__gameForgeDiagnostic !== token) return;
    if (data.kind === 'error' || data.kind === 'unhandledrejection' || data.kind === 'resource-error' || data.kind === 'console-error') {
      errors.push(data);
    } else if (data.kind === 'dimensions') {
      dimensions = data.value;
    }
  };

  window.addEventListener('message', onMessage);
  document.body.appendChild(frame);
  frame.src = preview.url;
  await new Promise(resolve => {
    let done = false;
    let fallbackTimer = null;
    const finish = () => {
      if (!done) {
        done = true;
        clearTimeout(fallbackTimer);
        resolve();
      }
    };
    frame.addEventListener('load', () => setTimeout(finish, settleMs), { once: true });
    fallbackTimer = setTimeout(() => {
      warnings.push('Diagnostic frame timed out before a stable load event.');
      finish();
    }, settleMs + 2500);
  });

  let screenshot = null;
  try {
    const { default: html2canvas } = await import('../../shared/lib/html2canvas/1.4.1/index.mjs');
    const doc = frame.contentDocument;
    if (!doc?.documentElement) throw new Error('diagnostic frame document is unavailable');
    const canvas = await html2canvas(doc.documentElement, {
      width: 800, height: 600, windowWidth: 800, windowHeight: 600,
      backgroundColor: '#000000', logging: false, useCORS: false,
    });
    screenshot = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!screenshot) throw new Error('canvas returned no PNG');
  } catch (error) {
    warnings.push(`Screenshot capture failed: ${error.message}`);
  }

  window.removeEventListener('message', onMessage);
  frame.remove();
  preview.revoke?.();
  return { errors, warnings, dimensions, screenshot };
}

export async function validateWebProject(projectHandle, options = {}) {
  const records = await fileRecords(projectHandle);
  const structure = validateWebStructure(records, options);
  const manifestInfo = await readProjectManifest(projectHandle, { stack: 'web' });
  let runtime = { errors: [], warnings: [], dimensions: null, screenshot: null };
  if (structure.entry) {
    try {
      runtime = await runWebDiagnostics(projectHandle, options);
    } catch (error) {
      runtime.warnings.push(`Runtime diagnostics failed to start: ${error.message}`);
    }
  }

  const issues = [
    ...structure.issues,
    ...validateProjectManifest(manifestInfo, [...records.keys()]),
  ];
  for (const error of runtime.errors) {
    const message = typeof error === 'string' ? error : error.message || error.value || error.kind;
    issues.push(issue('error', 'runtime_error', String(message), { runtime: error }));
  }
  for (const warning of runtime.warnings) issues.push(issue('warning', 'runtime_warning', warning));
  if (!runtime.dimensions) issues.push(issue('warning', 'missing_render_dimensions', 'The diagnostic frame did not report render dimensions.'));
  if (!runtime.screenshot) issues.push(issue('warning', 'missing_screenshot', 'No diagnostic screenshot was captured.'));

  return {
    schemaVersion: 1,
    kind: 'web',
    checkedAt: new Date().toISOString(),
    status: statusFromIssues(issues),
    structure: { ...structure, issues: undefined },
    runtime: { errors: runtime.errors, warnings: runtime.warnings, dimensions: runtime.dimensions },
    projectManifest: manifestInfo.manifest,
    previewAdapter: manifestInfo.manifest.runtime,
    issues,
    screenshot: runtime.screenshot,
  };
}

/**
 * A C game (runtime c-wasm): compile it exactly as the preview does, run it
 * headless untouched and then with the input probe, and turn what happened
 * into issues. The screenshot is the probed run's last frame.
 */
/** <forge_audio.h>: the sound files' problems and what went wrong while the game ran. */
async function audioIssues(audio, tally) {
  if (!audio || audio.error) return audio?.error ? [issue('warning', 'audio_check_failed', `The sound check did not run: ${audio.error}`)] : [];
  const { audioRunProblems } = await import('../../shared/forge/services/cgame/audio/check.js');
  return [...audio.problems, ...audioRunProblems(audio, tally)]
    .map(p => issue(p.severity, p.code, `${p.path ? `${p.path}${p.line ? `:${p.line}` : ''}: ` : ''}${p.message}`, { path: p.path || undefined, line: p.line || undefined }));
}

export async function validateCGameProject(projectHandle) {
  const { checkCGameProject, frameToPng } = await import('../../shared/forge/services/cgame/client.js');
  const records = await fileRecords(projectHandle);
  const report = await checkCGameProject(projectHandle);
  const { compile, idle, probed, input } = report;
  const issues = [];
  const paths = [...records.keys()];
  if (paths.some(path => /(?:^|\/)gf\.h$/i.test(path))) {
    issues.push(issue('warning', 'c_own_gf_header', 'The project ships its own gf.h; the runtime supplies <gf.h>, and a stale copy can disagree with it.'));
  }
  if (!compile.ok) {
    const errors = (compile.diagnostics || []).filter(d => d.severity === 'error');
    if (errors.length) {
      for (const d of errors.slice(0, 20)) {
        issues.push(issue('error', 'c_compile_error', `${d.path ? `${d.path}:${d.line}: ` : ''}${d.message}${d.hint ? ` — ${d.hint}` : ''}`, { path: d.path || undefined, line: d.line || undefined }));
      }
    } else {
      issues.push(issue('error', 'c_compile_failed', compile.log || 'The C sources did not compile.'));
    }
  } else {
    for (const d of (compile.diagnostics || []).filter(x => x.severity === 'warning').slice(0, 10)) {
      issues.push(issue('warning', 'c_compile_warning', `${d.path}:${d.line}: ${d.message}`, { path: d.path, line: d.line }));
    }
    for (const [label, run] of [['without input', idle], ['with input', probed]]) {
      if (!run) continue;
      if (run.error) issues.push(issue('error', run.timedOut ? 'c_runtime_hang' : 'c_runtime_failed', run.error));
      else if (run.trap) issues.push(issue('error', 'c_runtime_crash', `Crashed ${label} after ${run.frames} frame(s): ${run.trap}`));
    }
    // Once either run hung or crashed, its frames are not evidence about the
    // game's look or input handling; the hang/crash issue above says it all.
    const runsFailed = [idle, probed].some(r => r && (r.error || r.trap));
    const run = probed || idle;
    if (run && !runsFailed) {
      if (!run.initialized) {
        issues.push(run.stdoutBytes
          ? issue('warning', 'c_text_mode', 'The program never called gf_init, so it runs as a console program; a Game Forge game should draw with <gf.h>.')
          : issue('error', 'c_no_output', 'The program never called gf_init and printed nothing.'));
      } else if (!run.frames) {
        issues.push(issue('error', 'c_no_frames', 'gf_init was called but no frame was ever presented with gf_present.'));
      } else {
        if (run.exitCode !== null && run.frames < Math.min(30, run.framesRequested)) {
          issues.push(issue(run.exitCode ? 'error' : 'warning', 'c_exited_early', `The game exited with code ${run.exitCode} after only ${run.frames} frame(s).`));
        }
        if (run.lastStats && run.lastStats.distinctColors <= 1) {
          issues.push(issue('warning', 'c_blank_frame', 'The last frame is a single flat colour.'));
        }
        if (!idle?.changedFrames && !probed?.changedFrames) {
          issues.push(issue('warning', 'c_static_screen', 'No frame differed from the one before it, with or without input.'));
        }
        if (input && !input.respondsToInput) {
          issues.push(issue('warning', 'c_no_input_response', 'The screen was identical with and without input (Enter, Space, a click, arrows, WASD, Z/X).'));
        }
      }
    }
  }
  if (report.project.manifestError) {
    issues.push(issue('error', 'invalid_project_manifest', `forge-project.json is not valid JSON: ${report.project.manifestError}`));
  }
  issues.push(...await audioIssues(report.audio, probed?.audio));

  let screenshot = null;
  const frame = probed?.lastFrame || idle?.lastFrame;
  if (frame) {
    try { screenshot = await frameToPng(frame); } catch { screenshot = null; }
  }
  const summarizeRun = (run) => (run ? {
    exitCode: run.exitCode, trap: run.trap, stopped: run.stopped, error: run.error || null,
    frames: run.frames, framesRequested: run.framesRequested, changedFrames: run.changedFrames,
    initialized: run.initialized, width: run.width, height: run.height, title: run.title,
    lastStats: run.lastStats, texts: run.texts, soundCount: run.soundCount,
    stdout: String(run.stdout || '').slice(-2000), stderr: String(run.stderr || '').slice(-2000),
  } : null);
  return {
    schemaVersion: 1,
    kind: 'c-wasm',
    checkedAt: new Date().toISOString(),
    status: statusFromIssues(issues),
    structure: {
      fileCount: records.size,
      totalBytes: [...records.values()].reduce((sum, record) => sum + (record.size || 0), 0),
      checkedReferences: compile.sources?.length || 0,
    },
    compile: {
      ok: compile.ok, command: compile.command, compiler: compile.compiler, sources: compile.sources,
      compileMs: compile.compileMs, wasmBytes: compile.wasmBytes, log: String(compile.log || '').slice(0, 8000),
      diagnostics: (compile.diagnostics || []).slice(0, 50),
    },
    runtime: { idle: summarizeRun(idle), probed: summarizeRun(probed), input },
    issues,
    screenshot,
  };
}

/**
 * A C game linked with real libraries (runtime c-emscripten): compile it with
 * the Hub's build service exactly as the preview does, boot it in a hidden
 * page, poke it with input, and turn what happened into issues.
 */
export async function validateEmGameProject(projectHandle) {
  const { checkEmGameProject } = await import('../../shared/forge/services/cgame/emgame/check.js');
  const { emGameIssues, summarizeBoot } = await import('../../shared/forge/services/cgame/emgame/report.js');
  const records = await fileRecords(projectHandle);
  const report = await checkEmGameProject(projectHandle);
  const { compile, boot } = report;
  const issues = emGameIssues({ compile, boot }, issue);
  if ([...records.keys()].some(path => /(?:^|\/)(raylib|raygui|nuklear|clay|lvgl|sokol_app|sokol_gfx|SDL)\.h$/i.test(path))) {
    issues.push(issue('warning', 'c_own_library_header', 'The project ships its own copy of a library header; the Hub links its vendored version, and a stale copy can disagree with it.'));
  }
  if (report.project.manifestError) {
    issues.push(issue('error', 'invalid_project_manifest', `forge-project.json is not valid JSON: ${report.project.manifestError}`));
  }
  issues.push(...await audioIssues(report.audio, boot?.audio));
  const summary = summarizeBoot(boot);
  return {
    schemaVersion: 1,
    kind: 'c-emscripten',
    checkedAt: new Date().toISOString(),
    status: statusFromIssues(issues),
    structure: {
      fileCount: records.size,
      totalBytes: [...records.values()].reduce((sum, record) => sum + (record.size || 0), 0),
      checkedReferences: compile.sources?.length || 0,
    },
    compile: {
      ok: compile.ok, command: compile.command, compiler: compile.compiler, sources: compile.sources,
      compileMs: compile.compileMs, cached: compile.cached, build: compile.spec, libraries: compile.libraries,
      log: String(compile.log || '').slice(0, 8000), diagnostics: (compile.diagnostics || []).slice(0, 50),
    },
    runtime: summary ? { ...summary, last: undefined, stdout: summary.stdout.slice(-2000), stderr: summary.stderr.slice(-2000) } : null,
    issues,
    screenshot: boot?.screenshot || null,
  };
}

export async function validateNativeProject(projectDir, stack, { maxNativeSeconds = 60 } = {}) {
  try {
    const response = await fetch('/__agent/validate-native', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectDir, stack, timeoutSeconds: maxNativeSeconds }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `bridge returned ${response.status}`);
    const issues = result.exitCode === 0
      ? []
      : [issue('error', 'native_build_failed', `Native validation command exited ${result.exitCode}.`)];
    return {
      schemaVersion: 1, kind: 'native', checkedAt: new Date().toISOString(),
      status: statusFromIssues(issues), command: result.command,
      exitCode: result.exitCode, stdout: result.stdout || '', stderr: result.stderr || '',
      elapsedMs: result.elapsedMs, timedOut: !!result.timedOut, issues, screenshot: null,
    };
  } catch (error) {
    const issues = [issue('warning', 'native_validation_unavailable', `Native build was not verified: ${error.message}`)];
    return {
      schemaVersion: 1, kind: 'native', checkedAt: new Date().toISOString(),
      status: 'warned', command: null, exitCode: null, stdout: '', stderr: '',
      elapsedMs: null, timedOut: false, issues, screenshot: null,
    };
  }
}

export async function validateProject({
  projectHandle, projectDir, stack = 'web', budgets, stopReason, libraries = [], questMode = null,
}) {
  const isWeb = !stack || String(stack).toLowerCase() === 'web';
  // A C project whose manifest names (or infers) the in-browser runtime is
  // compiled and played here; an older runtime:"native" C run keeps the
  // native bridge check it was built for.
  const runtime = isWeb ? null : (await readProjectManifest(projectHandle, { stack })).manifest.runtime;
  const report = isWeb
    ? await validateWebProject(projectHandle, { offline: true })
    : runtime === 'c-wasm'
      ? await validateCGameProject(projectHandle)
      : runtime === 'c-emscripten'
        ? await validateEmGameProject(projectHandle)
        : await validateNativeProject(projectDir, stack, budgets);
  if (!isWeb) {
    const info = await readProjectManifest(projectHandle, { stack });
    report.projectManifest = info.manifest;
    report.previewAdapter = info.manifest.runtime;
    report.issues.push(...validateProjectManifest(info, info.fileList));
    report.status = statusFromIssues(report.issues);
  }
  if (isWeb && libraries.length) {
    const integrity = await projectLibraryValidationIssues(projectHandle, libraries);
    report.libraryIntegrity = integrity.records;
    report.issues.push(...integrity.issues);
    report.status = statusFromIssues(report.issues);
  }
  // Asked for Quest 3 (or a VR brief): play it on the simulated headset too.
  if (isWeb && questMode && report.structure?.entry) {
    const { runQuestCheck } = await import('./questCheck.js');
    const { issues: found, ...quest } = await runQuestCheck(projectHandle, { mode: questMode, manifest: report.projectManifest });
    report.quest = quest;
    report.issues.push(...found);
    report.status = statusFromIssues(report.issues);
  }
  if (stopReason && stopReason !== 'done') {
    report.issues.push(issue('warning', 'generation_stopped_early', `Generation stopped with reason "${stopReason}" before validation.`));
    report.status = statusFromIssues(report.issues);
  }
  return report;
}
