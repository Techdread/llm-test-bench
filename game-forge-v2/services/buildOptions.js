// buildOptions — which build options a Game Forge run uses (level editor, music
// and sound; for web games gamepad and Quest 3 controls; for C games the
// graphics API and UI library). The C choices live in
// shared/forge/services/cgame/emgame/options.js. DOM-free.

import {
  buildOptionsRecord, normalizeBuildOptions,
} from '../../shared/forge/services/cgame/emgame/options.js';
import { promptPlatform } from './promptCategories.js';

/** What a new build asks for until the user unticks it (web games only). */
const NEW_BUILD_CONTROLS = Object.freeze({ gamepad: true, quest: true });

const isWeb = task => String(task?.targetStack || 'web').toLowerCase() === 'web';

/** Any stored/requested value → valid options. A control not mentioned is off: the brief as written. */
export function normalizeGameOptions(value = {}) {
  const v = value && typeof value === 'object' ? value : {};
  return { ...normalizeBuildOptions(v), gamepad: !!v.gamepad, quest: !!v.quest };
}

/** The Build view's saved choices. Controls start ticked, also for choices saved before they existed. */
export function toolbarOptions(stored = {}) {
  return normalizeGameOptions({ ...NEW_BUILD_CONTROLS, ...(stored && typeof stored === 'object' ? stored : {}) });
}

/** Which of the control options mean something for this game. A VR brief already defines its own VR play. */
export function controlsAvailable(task) {
  const web = isWeb(task);
  return { gamepad: web, quest: web && promptPlatform(task) !== 'vr' };
}

/** The options as they really apply to this game: the ones that cannot apply are off. */
export function effectiveOptions(task) {
  const options = normalizeGameOptions(task?.buildOptions);
  const available = controlsAvailable(task);
  return {
    ...options,
    gamepad: options.gamepad && available.gamepad,
    quest: options.quest && available.quest,
  };
}

/** What a run records: only what applied to it. */
export function gameOptionsRecord(task) {
  const record = buildOptionsRecord(task?.buildOptions, task?.targetStack || 'web');
  if (!isWeb(task)) return record;
  const { gamepad, quest } = effectiveOptions(task);
  return { ...record, gamepad, quest };
}

/** Did a saved run have every add-on this task asks for? ("Skip existing" in a batch.) */
export function runCoversOptions(meta, task) {
  const wanted = gameOptionsRecord(task);
  return ['levelEditor', 'sound', 'gamepad', 'quest'].every(key => !wanted[key] || !!meta?.buildOptions?.[key]);
}

/** A short label for the add-ons, e.g. "music & sound · gamepad · Quest 3". */
export function addOnsLabel(value) {
  const o = normalizeGameOptions(value);
  return [
    o.levelEditor && 'level editor', o.sound && 'music & sound', o.gamepad && 'gamepad', o.quest && 'Quest 3',
  ].filter(Boolean).join(' · ');
}

/**
 * The build options a run uses. A fresh build takes the toolbar's choices. A
 * revision keeps its source run's graphics and UI library (an older run with
 * none recorded was plain <gf.h>), and adds a level editor or music and
 * sound if either asks.
 *
 * Gamepad and Quest 3 are ticked by default for new builds, so a revision does
 * NOT take them from the toolbar: repairing an old game must not quietly turn
 * into adding VR. It keeps the source run's, plus any ticked for this revision
 * (`iteration.controls`).
 */
export function runBuildOptions(current, iteration) {
  const chosen = normalizeGameOptions(current);
  const parent = iteration?.sources?.[0]?.meta;
  if (!parent) return chosen;
  const inherited = normalizeGameOptions(parent.buildOptions);
  // A sound pass is the Music & sound requirement applied to an existing game.
  return {
    ...inherited,
    levelEditor: inherited.levelEditor || chosen.levelEditor,
    sound: inherited.sound || chosen.sound || iteration?.kind === 'sound',
    gamepad: inherited.gamepad || !!iteration.controls?.gamepad,
    quest: inherited.quest || !!iteration.controls?.quest,
  };
}
