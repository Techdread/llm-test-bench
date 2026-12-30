import { html } from 'htm/preact';
import {
  GRAPHICS_OPTIONS, UI_OPTIONS, uiIncompatibility, cRuntimeFor,
} from '../../shared/forge/services/cgame/emgame/options.js';
import { controlsAvailable, normalizeGameOptions } from '../services/buildOptions.js';

// The build options row: a level editor and sound for any game, gamepad and
// Quest 3 controls for a web game, and for a C game the graphics API and UI
// library it is built with. They change the prompt and are recorded with the
// run; the brief itself stays as written. `kept` is what the source run of a
// revision already had: those controls cannot be unticked.
export function BuildOptions({ value, onChange, game, kept = null, disabled = false, inherited = false }) {
  const options = normalizeGameOptions(value);
  const targetStack = game?.targetStack || 'web';
  const isC = String(targetStack).toLowerCase() === 'c';
  const available = controlsAvailable(game);
  const set = patch => onChange(normalizeGameOptions({ ...options, ...patch }));
  const locked = disabled || inherited;
  const runtime = isC ? cRuntimeFor(options) : null;

  return html`
    <div class="gf-build-options" role="group" aria-label="Build options">
      <label class="gf-toggle" title="Add a level-editor requirement to the prompt: an editor reachable from the title screen that edits, playtests and saves the same levels the game plays. The brief text is unchanged; the run records the option.">
        <input type="checkbox" checked=${options.levelEditor} disabled=${disabled}
          onChange=${e => set({ levelEditor: e.target.checked })} />
        <i class="fas fa-pen-ruler"></i> Level editor
      </label>
      <label class="gf-toggle" title=${isC
        ? 'Add a music-and-sound requirement: effects for every action and music per scene, written for <forge_audio.h> as text files in data/audio/ (checked by the validator). The brief text is unchanged; the run records the option.'
        : 'Add a music-and-sound requirement: effects for every action and music per scene, synthesised with Web Audio. The brief text is unchanged; the run records the option.'}>
        <input type="checkbox" checked=${options.sound} disabled=${disabled}
          onChange=${e => set({ sound: e.target.checked })} />
        <i class="fas fa-music"></i> Music & sound
      </label>
      ${available.gamepad && html`
        <label class="gf-toggle" title=${kept?.gamepad
          ? 'Kept from the source run, which was built with it.'
          : 'Add a gamepad requirement: the whole game, menus included, plays on a standard pad, with analogue sticks, rumble and on-screen button hints. Keyboard and mouse still work. The brief text is unchanged; the run records the option.'}>
          <input type="checkbox" checked=${options.gamepad} disabled=${disabled || !!kept?.gamepad}
            onChange=${e => set({ gamepad: e.target.checked })} />
          <i class="fas fa-gamepad"></i> Gamepad
        </label>
        <label class="gf-toggle" title=${!available.quest
          ? 'This brief is already a VR game, with its own headset and controller rules.'
          : kept?.quest
            ? 'Kept from the source run, which was built with it.'
            : 'Add a Quest 3 requirement: an Enter VR button and Touch controller controls. First-person and cockpit games put you inside the world; others play on a big virtual screen. It still plays as a normal game on a PC. A bigger job for the model. The brief text is unchanged; the run records the option.'}>
          <input type="checkbox" checked=${options.quest && available.quest} disabled=${disabled || !available.quest || !!kept?.quest}
            onChange=${e => set({ quest: e.target.checked })} />
          <i class="fas fa-vr-cardboard"></i> Quest 3
        </label>`}
      ${isC && html`
        <div class="gf-option-group" role="radiogroup" aria-label="Graphics API">
          <span class="gf-option-label"><i class="fas fa-display"></i> Graphics</span>
          ${GRAPHICS_OPTIONS.map(option => html`
            <button type="button" role="radio" aria-checked=${options.graphics === option.id}
              class=${`gf-option ${options.graphics === option.id ? 'active' : ''}`}
              disabled=${locked}
              title=${`${option.title}${option.versions.length ? ` (${option.versions.join(', ')})` : ''}`}
              onClick=${() => set({ graphics: option.id })}>${option.label}</button>`)}
        </div>
        <div class="gf-option-group" role="radiogroup" aria-label="UI library">
          <span class="gf-option-label"><i class="fas fa-table-cells-large"></i> UI library</span>
          ${UI_OPTIONS.map(option => {
            const why = uiIncompatibility(option.id, options.graphics);
            return html`
              <button type="button" role="radio" aria-checked=${options.ui === option.id}
                class=${`gf-option ${options.ui === option.id ? 'active' : ''}`}
                disabled=${locked || !!why}
                title=${why ? `${option.title} (${why})` : option.title}
                onClick=${() => set({ ui: option.id })}>${option.label}</button>`;
          })}
        </div>
        <span class="gf-option-note">
          ${inherited
            ? 'Kept from the source run: its code is written for these libraries.'
            : runtime === 'c-wasm'
              ? 'Compiled in the page by xcc.'
              : 'Linked with the real libraries by the Hub’s emsdk (needs serve.py).'}
        </span>`}
    </div>`;
}
