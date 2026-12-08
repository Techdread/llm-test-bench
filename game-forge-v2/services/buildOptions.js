// buildOptions — which build options a Game Forge run uses (level editor, music
// and sound; for C games the graphics API and UI library). The choices
// themselves live in shared/forge/services/cgame/emgame/options.js. DOM-free.

import { normalizeBuildOptions } from '../../shared/forge/services/cgame/emgame/options.js';

/**
 * The build options a run uses. A fresh build takes the toolbar's choices. A
 * revision keeps its source run's graphics and UI library (an older run with
 * none recorded was plain <gf.h>), and adds a level editor or music and
 * sound if either asks.
 */
export function runBuildOptions(current, iteration) {
  const chosen = normalizeBuildOptions(current);
  const parent = iteration?.sources?.[0]?.meta;
  if (!parent) return chosen;
  const inherited = normalizeBuildOptions(parent.buildOptions || {});
  // A sound pass is the Music & sound requirement applied to an existing game.
  return {
    ...inherited,
    levelEditor: inherited.levelEditor || chosen.levelEditor,
    sound: inherited.sound || chosen.sound || iteration?.kind === 'sound',
  };
}
