import { describeAudio } from '../audio/check.js';

// report — turn a wasm-game boot check (check.js) into evidence: issues for the
// validator and plain text for a model's run_project. DOM-free (node tests).

/** Fraction (0..1) of sketch cells whose luma differs by more than `threshold`. */
export function sketchDifference(a, b, threshold = 12) {
  if (!a?.luma || !b?.luma || a.luma.length !== b.luma.length) return null;
  let changed = 0;
  for (let i = 0; i < a.luma.length; i++) if (Math.abs(a.luma[i] - b.luma[i]) > threshold) changed++;
  return changed / a.luma.length;
}

/** A contrast-stretched ASCII picture of a sample (what a text-only model can "see"). */
export function lumaSketch(sample, columns = 48) {
  if (!sample?.luma) return '';
  const ramp = ' .:-=+*#%@';
  const sw = sample.sketchWidth;
  const sh = sample.sketchHeight;
  const cols = Math.min(columns, sw);
  const aspect = sample.height && sample.width ? sample.height / sample.width : sh / sw;
  const rows = Math.max(4, Math.round(cols * aspect / 2));
  const values = [];
  let lo = Infinity;
  let hi = -Infinity;
  for (let r = 0; r < rows; r++) {
    const y0 = Math.floor((r * sh) / rows);
    const y1 = Math.max(y0 + 1, Math.floor(((r + 1) * sh) / rows));
    for (let c = 0; c < cols; c++) {
      const x0 = Math.floor((c * sw) / cols);
      const x1 = Math.max(x0 + 1, Math.floor(((c + 1) * sw) / cols));
      let sum = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sum += sample.luma[y * sw + x];
      const v = sum / ((y1 - y0) * (x1 - x0));
      values.push(v);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }
  const span = hi - lo || 1;
  const lines = [];
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) line += ramp[Math.min(ramp.length - 1, Math.floor(((values[r * cols + c] - lo) / span) * ramp.length))];
    lines.push(line.replace(/\s+$/, ''));
  }
  return lines.join('\n');
}

const pct = (value) => `${Math.round((value || 0) * 100)}%`;

/** Facts about the boot: did it start, crash, freeze, draw, change, respond. */
export function summarizeBoot(boot) {
  if (!boot) return null;
  const samples = boot.samples || [];
  const first = samples.find(s => s.label === 'start')?.sample;
  const beforeInput = samples.find(s => s.label === 'before-input')?.sample;
  const afterInput = samples.find(s => s.label === 'after-input')?.sample;
  const last = samples[samples.length - 1]?.sample || null;
  return {
    started: !!boot.started,
    stuck: !!boot.stuck,
    loadError: boot.loadError || null,
    errors: boot.errors || [],
    exitCode: boot.exitCode ?? null,
    frames: boot.frames || 0,
    canvas: last ? { width: last.width, height: last.height } : null,
    lastStats: last ? { distinctColors: last.distinctColors, dominantShare: last.dominantShare } : null,
    blank: !!last && last.distinctColors <= 1,
    changedOverTime: sketchDifference(first, beforeInput),
    changedByInput: sketchDifference(beforeInput, afterInput),
    stdout: boot.stdout || '',
    stderr: boot.stderr || '',
    last,
  };
}

/** Validator issues from a compile summary + boot. `issue(severity, code, message, extra)`. */
export function emGameIssues({ compile, boot }, issue) {
  const issues = [];
  if (!compile.ok) {
    const errors = (compile.diagnostics || []).filter(d => d.severity === 'error' || d.severity === 'fatal error');
    if (errors.length) {
      for (const d of errors.slice(0, 20)) {
        issues.push(issue('error', 'c_compile_error', `${d.path ? `${d.path}:${d.line}: ` : ''}${d.message}`, { path: d.path || undefined, line: d.line || undefined }));
      }
    } else {
      issues.push(issue('error', 'c_compile_failed', String(compile.log || 'The C sources did not compile.').slice(0, 2000)));
    }
    return issues;
  }
  for (const d of (compile.diagnostics || []).filter(x => x.severity === 'warning').slice(0, 10)) {
    issues.push(issue('warning', 'c_compile_warning', `${d.path}:${d.line}: ${d.message}`, { path: d.path, line: d.line }));
  }
  const s = summarizeBoot(boot);
  if (!s) {
    issues.push(issue('warning', 'c_boot_unchecked', 'The game compiled but was not started (the boot check needs a browser page).'));
    return issues;
  }
  if (s.loadError) issues.push(issue('error', 'c_runtime_failed', s.loadError));
  if (s.stuck) issues.push(issue('error', 'c_runtime_hang', 'The page stopped responding while the game ran: a loop that never reaches its frame call (EndDrawing/WindowShouldClose, SDL_Delay, glfwSwapBuffers + emscripten_sleep, gf_present) freezes the browser.'));
  for (const error of s.errors.slice(0, 5)) issues.push(issue('error', 'c_runtime_crash', String(error).slice(0, 1500)));
  if (s.errors.length || s.stuck || s.loadError) return issues;
  if (!s.started) {
    issues.push(issue('error', 'c_no_start', 'The game never reached main() within the check.'));
    return issues;
  }
  // Returning 0 is how sokol_app and emscripten_set_main_loop programs hand the
  // loop to the browser; a frozen picture is caught by c_static_screen below.
  if (s.exitCode) {
    issues.push(issue('error', 'c_exited_early', `The game returned from main with code ${s.exitCode} during the check (a game keeps running until the player quits).`));
  }
  if (s.blank) issues.push(issue('warning', 'c_blank_frame', 'The canvas is a single flat colour at the end of the check.'));
  else if (s.changedOverTime === 0 && s.changedByInput === 0) {
    issues.push(issue('warning', 'c_static_screen', 'Nothing on the canvas changed over time or after input.'));
  }
  return issues;
}

/** What run_project hands back to a model: compact, actionable, no pictures. */
export function describeEmGameReport({ compile, boot, audio = null }) {
  const lines = [];
  lines.push(`COMPILE ${compile.ok ? 'ok' : 'FAILED'} (emscripten, ${compile.spec?.graphics || 'gf'} + ui ${compile.spec?.ui || 'none'}${compile.cached ? ', cached' : ''}): ${compile.command || 'emcc'}`);
  if (!compile.ok) {
    lines.push(String(compile.log || 'no compiler output').slice(0, 6000));
    lines.push('', 'Fix these, then call run_project again.');
    return lines.join('\n');
  }
  const warnings = (compile.diagnostics || []).filter(d => d.severity === 'warning');
  if (warnings.length) lines.push(`${warnings.length} warning(s):`, ...warnings.slice(0, 10).map(d => `  ${d.path}:${d.line}: ${d.message}`));
  const s = summarizeBoot(boot);
  if (!s) {
    lines.push('', 'RUN: not started (no browser page to run it in).');
    return lines.join('\n');
  }
  lines.push('', 'RUN (in a hidden page: ~2 s untouched, then Enter, Space, a click, arrows, WASD, Z/X, Escape)');
  if (s.loadError) lines.push(`  FAILED TO LOAD: ${s.loadError}`);
  if (s.stuck) lines.push('  FROZE: the page stopped responding — some loop never reaches the frame call, so the browser never gets control back.');
  for (const error of s.errors.slice(0, 5)) lines.push(`  CRASHED: ${String(error).slice(0, 1200)}`);
  if (!s.started && !s.loadError) lines.push('  never reached main()');
  if (s.exitCode) lines.push(`  main returned ${s.exitCode} during the check (the game gave up)`);
  else if (s.exitCode === 0) lines.push('  main returned 0 and the program kept running on browser frames (normal for sokol_app / emscripten_set_main_loop)');
  if (s.started && !s.errors.length && !s.stuck) {
    lines.push('  still running at the end of the check (good for a game)');
    if (s.canvas) lines.push(`  canvas ${s.canvas.width}x${s.canvas.height}; last frame: ${s.lastStats?.distinctColors ?? 0} colour bins, commonest covers ${pct(s.lastStats?.dominantShare)}`);
    if (s.changedOverTime !== null) lines.push(`  screen change while untouched: ${pct(s.changedOverTime)} of the picture`);
    if (s.changedByInput !== null) lines.push(`  screen change across the scripted input: ${pct(s.changedByInput)} of the picture`);
  }
  if (s.stdout.trim()) lines.push('  stdout:', ...s.stdout.trimEnd().split('\n').slice(-15).map(l => `    ${l}`));
  if (s.stderr.trim()) lines.push('  stderr:', ...s.stderr.trimEnd().split('\n').slice(-15).map(l => `    ${l}`));
  if (s.last?.luma) lines.push('', 'LAST FRAME, contrast-stretched luma sketch:', lumaSketch(s.last, 48));
  const sound = describeAudio(audio, boot?.audio);
  if (sound) lines.push(sound);
  return lines.join('\n');
}
