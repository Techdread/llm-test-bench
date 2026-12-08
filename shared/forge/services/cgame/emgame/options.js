// options — the build choices for a game: whether it must ship a level editor
// and its own music and sound (any game), and for a C game which graphics API
// and which UI library.
//
// One registry (shared/native/game-libs.json) says what exists; the build
// service (native_lanes.py, lane wasm-game) links from it and the prompts and
// the picker describe from it, so they can never disagree.
//
//   graphics "gf" + ui "none"  → runtime "c-wasm"       (xcc, compiled in the page)
//   anything else              → runtime "c-emscripten" (the Hub's emsdk, real libraries)
//
// DOM-free: Game Forge's adapter, the batch runner and node tests import it.

import { AUDIO_API_VERSION } from '../audio/api.js';
import registry from '../../../../native/game-libs.json' with { type: 'json' };

export const GAME_LIBS = registry;

export const DEFAULT_BUILD_OPTIONS = Object.freeze({ levelEditor: false, sound: false, graphics: 'gf', ui: 'none' });

/** Display order of the choices. */
export const GRAPHICS_IDS = Object.freeze(['gf', 'raylib', 'sdl2', 'sdl3', 'gles']);
export const UI_IDS = Object.freeze(['none', 'nuklear', 'sokol', 'clay', 'lvgl', 'raygui']);

const libraryOf = (name) => registry.libraries?.[name] || null;

function describeLibraries(names = []) {
  return names.map(libraryOf).filter(lib => lib && lib.path)
    .map(lib => `${lib.label} ${lib.version}`);
}

export const GRAPHICS_OPTIONS = Object.freeze(GRAPHICS_IDS.map(id => {
  const entry = registry.graphics?.[id] || { label: id, libraries: [] };
  return Object.freeze({
    id,
    label: entry.label,
    versions: describeLibraries(entry.libraries),
    title: ({
      gf: 'The Hub\'s own tiny API: your own framebuffer + gf_present. Plain <gf.h> compiles in the page (xcc) and gets the full headless check.',
      raylib: `raylib ${libraryOf('raylib')?.version}: windows, 2D/3D drawing, input and audio (WebGL backend).`,
      sdl2: `SDL ${libraryOf('sdl2')?.version}: window, 2D renderer, events and audio.`,
      sdl3: `SDL ${libraryOf('sdl3')?.version}: window, 2D renderer (with debug text), events and audio streams.`,
      gles: 'GLFW for the window and input, OpenGL ES 3.0 (WebGL 2) for drawing: write your own shaders.',
    })[id],
  });
}));

export const UI_OPTIONS = Object.freeze(UI_IDS.map(id => {
  const entry = registry.ui?.[id] || { label: id, libraries: [], graphics: [] };
  return Object.freeze({
    id,
    label: entry.label,
    versions: describeLibraries(entry.libraries),
    graphics: Object.freeze([...(entry.graphics || [])]),
    title: ({
      none: 'No UI library: menus and HUD are drawn with the graphics API itself.',
      nuklear: `Nuklear ${libraryOf('nuklear')?.version}: single-header immediate-mode GUI (windows, buttons, sliders, lists).`,
      sokol: 'sokol (sokol_app + sokol_gfx + sokol_gl/debugtext): an app framework that owns the window and the GL context, so it pairs with OpenGL ES / WebGL only.',
      clay: `Clay ${libraryOf('clay')?.version}: flexbox-style layout that outputs render commands you draw.`,
      lvgl: `LVGL ${libraryOf('lvgl')?.version}: retained-mode widget toolkit rendering into a pixel buffer you show.`,
      raygui: `raygui ${libraryOf('raygui')?.version}: immediate-mode controls drawn with raylib, so raylib only.`,
    })[id],
  });
}));

export function uiSupportsGraphics(ui, graphics) {
  return (registry.ui?.[ui]?.graphics || []).includes(graphics);
}

/** Why a UI library cannot be used with a graphics API, or '' when it can. */
export function uiIncompatibility(ui, graphics) {
  if (!registry.ui?.[ui] || uiSupportsGraphics(ui, graphics)) return '';
  const needs = (registry.ui[ui].graphics || []).map(id => registry.graphics?.[id]?.label || id);
  return `${registry.ui[ui].label} needs ${needs.join(' or ')}`;
}

/** Any stored/requested value → a valid { levelEditor, sound, graphics, ui }. An incompatible UI falls back to none. */
export function normalizeBuildOptions(value = {}) {
  const v = value && typeof value === 'object' ? value : {};
  const graphics = GRAPHICS_IDS.includes(v.graphics) ? v.graphics : DEFAULT_BUILD_OPTIONS.graphics;
  let ui = UI_IDS.includes(v.ui) ? v.ui : DEFAULT_BUILD_OPTIONS.ui;
  if (!uiSupportsGraphics(ui, graphics)) ui = 'none';
  return { levelEditor: !!v.levelEditor, sound: !!v.sound, graphics, ui };
}

/** The preview/validation runtime a C game with these options declares. */
export function cRuntimeFor(options) {
  const { graphics, ui } = normalizeBuildOptions(options);
  return graphics === 'gf' && ui === 'none' ? 'c-wasm' : 'c-emscripten';
}

/** Whether the options change anything about a build of this stack. */
export function buildOptionsApply(options, targetStack = 'web') {
  const o = normalizeBuildOptions(options);
  const stack = String(targetStack || 'web').toLowerCase();
  return o.levelEditor || o.sound || (stack === 'c' && (o.graphics !== 'gf' || o.ui !== 'none'));
}

/**
 * What a run records: only what applies to its stack (graphics/UI mean
 * nothing for a web game), plus library versions so a later run with an
 * upgraded library is distinguishable.
 */
export function buildOptionsRecord(options, targetStack = 'web') {
  const o = normalizeBuildOptions(options);
  const stack = String(targetStack || 'web').toLowerCase();
  if (stack !== 'c') return { levelEditor: o.levelEditor, sound: o.sound };
  const libs = [
    ...(registry.graphics?.[o.graphics]?.libraries || []),
    ...(registry.ui?.[o.ui]?.libraries || []),
  ].map(name => ({ name, version: libraryOf(name)?.version || null }));
  return {
    levelEditor: o.levelEditor, sound: o.sound, graphics: o.graphics, ui: o.ui, runtime: cRuntimeFor(o), libraries: libs,
    ...(o.sound ? { audio: { api: 'forge_audio', version: AUDIO_API_VERSION } } : {}),
  };
}

/** A short label for chips and run lists, e.g. "raylib + raygui · level editor". */
export function buildOptionsLabel(options, targetStack = 'web') {
  const o = normalizeBuildOptions(options);
  const parts = [];
  if (String(targetStack || 'web').toLowerCase() === 'c' && (o.graphics !== 'gf' || o.ui !== 'none')) {
    parts.push(o.ui === 'none' ? registry.graphics?.[o.graphics]?.label : `${registry.graphics?.[o.graphics]?.label} + ${registry.ui?.[o.ui]?.label}`);
  }
  if (o.levelEditor) parts.push('level editor');
  if (o.sound) parts.push('music & sound');
  return parts.join(' · ');
}
