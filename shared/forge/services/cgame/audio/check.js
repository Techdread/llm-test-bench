// check — what the validator and run_project say about a C game's sound
// (<forge_audio.h>). A model cannot hear, so it gets evidence instead:
//   - the audio files parsed by the real engine (errors with file:line),
//   - every sound and song rendered on its own: length, peak, loudness,
//     clipping, silence,
//   - the names the code asks for (audio_sfx("…") / audio_music("…")) that
//     no file defines,
//   - what the game actually played while the check ran (session.js tally).
// DOM-free: runs in node, a worker or a page.

import { AUDIO_DIR, audioFilePaths } from './api.js';
import { FaeEngine, loadFaeWasm } from './engine.js';

const decoder = new TextDecoder();
const asText = (data) => (typeof data === 'string' ? data : decoder.decode(data));
const SOURCE_RE = /\.(c|h|cc|cpp|cxx|hpp|hh|inl)$/i;
const CALL_RE = /\baudio_(sfx|sfx_ex|music)\s*\(\s*"((?:[^"\\]|\\.)*)"/g;

/** Names the code plays as string literals: { sfx: Map(name -> "file:line"), music: Map }. */
export function referencedSounds(files) {
  const found = { sfx: new Map(), music: new Map(), usesAudio: false, callsInit: false };
  for (const [path, data] of files) {
    if (!SOURCE_RE.test(path)) continue;
    const text = asText(data);
    if (/#\s*include\s*[<"]forge_audio\.h[>"]/.test(text)) found.usesAudio = true;
    if (/\baudio_init\s*\(/.test(text)) found.callsInit = true;
    for (const m of text.matchAll(CALL_RE)) {
      const kind = m[1] === 'music' ? 'music' : 'sfx';
      const line = text.slice(0, m.index).split('\n').length;
      if (!found[kind].has(m[2])) found[kind].set(m[2], `${path}:${line}`);
    }
  }
  return found;
}

/**
 * Parse and measure a project's sounds. `files`: Map path -> bytes|string.
 * -> { paths, report: { sounds, songs, messages }, refs, problems: [{ severity, code, message, path, line }] }
 */
export async function checkAudioProject(files, { wasm = null } = {}) {
  const paths = audioFilePaths(files.keys());
  const refs = referencedSounds(files);
  const result = { paths, report: { sounds: [], songs: [], messages: '' }, refs: { sfx: [...refs.sfx.keys()], music: [...refs.music.keys()] }, problems: [] };
  const add = (severity, code, message, where = null) => {
    const m = where && /^(.*):(\d+)$/.exec(where);
    result.problems.push({ severity, code, message, path: m ? m[1] : null, line: m ? Number(m[2]) : null });
  };
  if (!paths.length && !refs.usesAudio) return result;

  const engine = new FaeEngine(wasm || await loadFaeWasm(), 48000);
  for (const path of paths) engine.load(asText(files.get(path)), path);
  result.report = engine.report();

  for (const line of engine.messages().split('\n').filter(Boolean)) {
    const m = /^(.*?):(\d+): (error|warning): (.*)$/.exec(line);
    if (m) add(m[3], m[3] === 'error' ? 'audio_file_error' : 'audio_file_warning', m[4], `${m[1]}:${m[2]}`);
  }
  const defined = new Set([...result.report.sounds.map(s => s.name), ...result.report.songs.map(s => s.name)]);
  const songs = new Set(result.report.songs.map(s => s.name));
  for (const [name, where] of refs.sfx) {
    if (!defined.has(name)) add('error', 'audio_missing_sound', `audio_sfx("${name}"): no sound is called ${name} in ${AUDIO_DIR}*.txt`, where);
  }
  for (const [name, where] of refs.music) {
    if (!songs.has(name)) add('error', 'audio_missing_song', `audio_music("${name}"): no song is called ${name} in ${AUDIO_DIR}*.txt`, where);
  }
  if (paths.length && !refs.usesAudio) add('warning', 'audio_unused', `${paths.join(', ')} define sounds, but no source file includes <forge_audio.h>`);
  if (refs.usesAudio && !refs.callsInit) add('warning', 'audio_no_init', 'the code uses <forge_audio.h> but never calls audio_init(), so the files in data/audio/ are never loaded');
  if (refs.usesAudio && !paths.length) add('warning', 'audio_no_files', `the code uses <forge_audio.h> but there are no ${AUDIO_DIR}*.txt files`);

  for (const s of result.report.sounds) {
    if (s.kind === 'sfx' && s.peak < 0.02) add('warning', 'audio_silent', `sfx ${s.name} is almost silent (peak ${s.peak.toFixed(3)}): raise volume= or check freq/lowpass`, `${s.source}:${s.line}`);
    if (s.kind === 'sfx' && s.seconds > 3) add('warning', 'audio_long_sfx', `sfx ${s.name} lasts ${s.seconds.toFixed(1)} s: effects are usually under a second`, `${s.source}:${s.line}`);
  }
  for (const s of result.report.songs) {
    if (s.clipped > 0) add('warning', 'audio_clipping', `song ${s.name} clips (peak ${s.peak.toFixed(2)}): lower the instruments' volume= or the song's volume`, `${s.source}:${s.line}`);
    if (s.quiet > 0.5) add('warning', 'audio_quiet_song', `song ${s.name} is silent ${Math.round(s.quiet * 100)}% of the time`, `${s.source}:${s.line}`);
    if (s.loops && s.seconds < 6) add('warning', 'audio_short_loop', `song ${s.name} loops every ${s.seconds.toFixed(1)} s, which gets repetitive fast: add patterns (order A A B A …)`, `${s.source}:${s.line}`);
  }
  return result;
}

/** Problems seen while the game ran (the session tally from a boot or headless run). */
export function audioRunProblems(check, tally) {
  const out = [];
  if (!tally) return out;
  for (const [name, count] of Object.entries(tally.unknown || {})) {
    out.push({ severity: 'error', code: 'audio_unknown_name', message: `the game asked for "${name}" ${count}× while running, and no sound or song has that name`, path: null, line: null });
  }
  if (tally.calls > 0 && !tally.init) out.push({ severity: 'warning', code: 'audio_no_init', message: 'sounds were played before (or without) audio_init()', path: null, line: null });
  if (check?.report?.songs?.length && tally.init && !tally.music?.length) {
    out.push({ severity: 'warning', code: 'audio_no_music', message: 'songs are defined but none started while the check ran (start the title music with audio_music)', path: null, line: null });
  }
  return out;
}

const dB = (x) => (x > 0 ? `${(20 * Math.log10(x)).toFixed(0)} dB` : 'silent');

/** The AUDIO part of run_project's report: compact, a few lines per thing. */
export function describeAudio(check, tally) {
  if (!check || (!check.paths.length && !check.refs.sfx.length && !check.refs.music.length && !tally?.calls)) return '';
  const lines = ['', `AUDIO (${check.paths.length ? check.paths.join(', ') : 'no data/audio/*.txt'})`];
  const sfx = check.report.sounds.filter(s => s.kind === 'sfx');
  const inst = check.report.sounds.filter(s => s.kind === 'instrument');
  if (sfx.length) lines.push(`  sfx: ${sfx.map(s => `${s.name} ${s.seconds.toFixed(2)}s ${dB(s.peak)}`).join(', ')}`);
  if (inst.length) lines.push(`  instruments: ${inst.map(s => s.name).join(', ')}`);
  for (const s of check.report.songs) {
    lines.push(`  song ${s.name}: ${s.seconds.toFixed(1)} s ${s.loops ? 'then loops' : 'once'}, tempo ${s.tempo}, ${s.channels} channels, ${s.patterns} patterns, ${s.notes} notes (${s.lowNote}..${s.highNote}), peak ${s.peak.toFixed(2)}, loudness ${dB(s.rms)}`);
  }
  if (tally) {
    const played = Object.entries(tally.sfx || {}).map(([n, c]) => `${n}×${c}`).join(', ');
    lines.push(`  while running: audio_init ${tally.init ? 'called' : 'NOT called'}; music ${tally.music?.length ? tally.music.join(' → ') : 'none'}; effects ${played || 'none'}`);
  }
  const problems = [...check.problems, ...audioRunProblems(check, tally)];
  for (const p of problems.slice(0, 15)) lines.push(`  ${p.severity.toUpperCase()}: ${p.path ? `${p.path}${p.line ? `:${p.line}` : ''}: ` : ''}${p.message}`);
  if (!problems.length) lines.push('  no problems found');
  return lines.join('\n');
}
