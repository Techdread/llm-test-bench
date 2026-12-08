// desktopExport — turn a Game Forge C game into a Windows or Linux program.
//
// The Hub's build service (serve.py /__native/build, lanes desktop-windows and
// desktop-linux in native_lanes.py) compiles the run's own browser-first
// source with mingw-w64 or gcc against the desktop builds of the same
// libraries (shared/native/game-libs.json "desktop"), and packages the
// program with its data files, its source + a CMakeLists.txt, and the
// libraries' licences. This module only asks for that and fetches the result;
// it never edits the run. DOM-free apart from fetch (node tests use a fake).

import { GAME_LIBS } from './emgame/options.js';
import { buildNativeProject, artifactUrl, fetchNativeToolchains } from '../nativeLanes/client.js';

/** The desktop targets the registry knows: [{ id, lane, label, package }]. */
export const DESKTOP_TARGETS = Object.entries(GAME_LIBS.desktop?.targets || {})
  .map(([id, t]) => ({ id, lane: t.lane, label: t.label, package: t.package, exe: t.exe || '' }));

export function desktopTarget(idOrLane) {
  return DESKTOP_TARGETS.find(t => t.id === idOrLane || t.lane === idOrLane) || null;
}

/** Is this project a C game (either C runtime)? Reads the forge-project.json manifest. */
export function isCGameManifest(manifest) {
  return manifest?.runtime === 'c-wasm' || manifest?.runtime === 'c-emscripten';
}

/** A file-system-safe export name from a title. */
export function exportName(title) {
  return String(title || 'game').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/, '') || 'game';
}

/**
 * The build spec for a desktop export: the graphics/UI the game was written
 * for (a plain <gf.h> game on xcc has none: gf + no UI), plus what the
 * package's README shows.
 */
export function desktopBuildSpec(manifest, { title = null, name = null } = {}) {
  const build = manifest?.build && typeof manifest.build === 'object' ? manifest.build : {};
  const shownTitle = String(title || manifest?.title || 'Game').slice(0, 120);
  const spec = {
    graphics: manifest?.runtime === 'c-emscripten' ? (build.graphics || 'gf') : 'gf',
    ui: manifest?.runtime === 'c-emscripten' ? (build.ui || 'none') : 'none',
    export: {
      title: shownTitle,
      name: exportName(name || shownTitle),
      controls: Array.isArray(manifest?.declaredControls) ? manifest.declaredControls.map(String).slice(0, 40) : [],
    },
  };
  if (Array.isArray(build.sources)) spec.sources = build.sources.filter(s => typeof s === 'string');
  if (Array.isArray(build.includeDirs)) spec.includeDirs = build.includeDirs.filter(s => typeof s === 'string');
  return spec;
}

/** What a desktop build links, in words: "<gf.h> on SDL2 2.32.10", "GLFW 3.5.1 (raylib 6.2)", "sokol 09558a1". */
export function desktopLibrariesLabel(spec) {
  const desk = GAME_LIBS.desktop || {};
  const ui = desk.ui?.[spec.ui] || {};
  const names = [...(ui.replacesGraphics ? [] : desk.graphics?.[spec.graphics]?.libraries || []), ...(GAME_LIBS.ui?.[spec.ui]?.libraries || [])];
  const label = [...new Set(names)].map(name => GAME_LIBS.libraries?.[name]).filter(Boolean).map(lib => `${lib.label} ${lib.version}`).join(' + ');
  return spec.graphics === 'gf' && !ui.replacesGraphics ? `<gf.h> on ${label}` : label;
}

/** Which desktop lanes this Hub can build right now: { [lane]: { available, reason, cc } }. */
export async function desktopToolchains({ fetchImpl = globalThis.fetch } = {}) {
  try {
    const tools = await fetchNativeToolchains({ fetchImpl });
    const lanes = tools?.lanes || {};
    return Object.fromEntries(DESKTOP_TARGETS.map(t => [t.lane, lanes[t.lane] || {
      available: false,
      reason: 'This Hub\'s build service has no desktop lanes yet: restart serve.py (python3 serve.py 8084).',
    }]));
  } catch (error) {
    return Object.fromEntries(DESKTOP_TARGETS.map(t => [t.lane, { available: false, reason: error.message }]));
  }
}

/**
 * Build one desktop export from the project's files (Map path → bytes, the
 * forge-project.json manifest included). Resolves to
 * { ok, target, record, fileName, bytes, url, log, diagnostics, adjusted }.
 */
export async function buildDesktopExport(files, manifest, { target, title = null, name = null, signal, fetchImpl } = {}) {
  const t = desktopTarget(target);
  if (!t) throw new Error(`unknown desktop target ${target}`);
  const spec = desktopBuildSpec(manifest, { title, name });
  const record = await buildNativeProject(files, { runtime: t.lane, build: spec, signal, fetchImpl });
  const result = {
    ok: !!record.ok && !!record.export,
    target: t,
    record,
    log: record.log || record.error || '',
    diagnostics: record.diagnostics || [],
    spec,
  };
  if (!result.ok) return result;
  return {
    ...result,
    fileName: record.export.fileName,
    bytes: record.export.bytes,
    adjusted: record.export.adjusted || [],
    url: artifactUrl(record, record.export.package),
  };
}

/** Fetch a finished export's package bytes. */
export async function fetchDesktopPackage(result, { fetchImpl = globalThis.fetch, signal } = {}) {
  const response = await fetchImpl(result.url, { signal });
  if (!response.ok) throw new Error(`could not fetch ${result.fileName}: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}
