import { html } from 'htm/preact';
import {
  GRAPHICS_OPTIONS, UI_OPTIONS, normalizeBuildOptions, uiIncompatibility, cRuntimeFor,
} from '../../shared/forge/services/cgame/emgame/options.js';

// The build options row: a level editor for any game, and for a C game the
// graphics API and UI library it is built with. They change the prompt and
// are recorded with the run; the brief itself stays as written.
export function BuildOptions({ value, onChange, targetStack = 'web', disabled = false, inherited = false }) {
  const options = normalizeBuildOptions(value);
  const isC = String(targetStack || 'web').toLowerCase() === 'c';
  const set = patch => onChange(normalizeBuildOptions({ ...options, ...patch }));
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
