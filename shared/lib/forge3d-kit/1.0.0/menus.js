// Forge 3D kit — title, pause and settings screens as a DOM overlay.
//
// Styled with CSS variables a game can override:
//   --forge3d-bg, --forge3d-panel, --forge3d-text, --forge3d-muted,
//   --forge3d-accent, --forge3d-font, --forge3d-title-font
// Keyboard: Tab / Shift+Tab move, Enter activates, Escape goes back.

import { codeLabel } from './input.js';

const CSS = `
.forge3d-menu{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;z-index:1000;
  background:var(--forge3d-bg,rgba(6,8,14,.72));color:var(--forge3d-text,#eef1f7);font:15px/1.4 var(--forge3d-font,system-ui,sans-serif);backdrop-filter:blur(3px)}
.forge3d-menu[hidden]{display:none}
.forge3d-panel{background:var(--forge3d-panel,rgba(18,22,34,.92));border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:28px 32px;min-width:320px;max-width:min(560px,92vw);max-height:88vh;overflow:auto;box-shadow:0 12px 48px rgba(0,0,0,.5)}
.forge3d-title{font:700 clamp(28px,5vw,52px)/1.05 var(--forge3d-title-font,var(--forge3d-font,system-ui));margin:0 0 6px;letter-spacing:.02em}
.forge3d-sub{color:var(--forge3d-muted,#9aa3b5);margin:0 0 22px}
.forge3d-panel h2{font-size:20px;margin:0 0 16px}
.forge3d-buttons{display:flex;flex-direction:column;gap:10px}
.forge3d-panel button{font:inherit;color:inherit;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);border-radius:6px;padding:10px 14px;cursor:pointer;text-align:left}
.forge3d-panel button:hover,.forge3d-panel button:focus-visible{background:var(--forge3d-accent,#f97316);border-color:transparent;color:#111;outline:none}
.forge3d-panel button.forge3d-primary{background:var(--forge3d-accent,#f97316);color:#111;font-weight:600}
.forge3d-tabs{display:flex;gap:6px;margin:0 0 16px}.forge3d-tabs button{flex:1;text-align:center;padding:7px}
.forge3d-tabs button[aria-selected=true]{background:rgba(255,255,255,.18)}
.forge3d-row{display:grid;grid-template-columns:1fr 1.2fr;gap:12px;align-items:center;margin:10px 0}
.forge3d-row output{color:var(--forge3d-muted,#9aa3b5);font-variant-numeric:tabular-nums;margin-left:8px}
.forge3d-row input[type=range]{width:100%;accent-color:var(--forge3d-accent,#f97316)}
.forge3d-row select{font:inherit;background:#1b2130;color:inherit;border:1px solid rgba(255,255,255,.15);border-radius:5px;padding:5px}
.forge3d-bind{display:grid;grid-template-columns:1fr 1.4fr;gap:8px;align-items:center;margin:6px 0}
.forge3d-bind button{text-align:center;padding:6px 8px;font-size:13px}
.forge3d-hint{color:var(--forge3d-muted,#9aa3b5);font-size:13px;margin:14px 0 0}
.forge3d-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:1001;background:rgba(18,22,34,.92);color:#eef1f7;padding:8px 14px;border-radius:6px;font:14px system-ui,sans-serif;pointer-events:none}
`;

const words = name => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase()).replace(/ ([A-Z])/g, (m, c) => ` ${c.toLowerCase()}`);

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter(child => child != null && child !== false));
  return node;
}

export function createMenus({ game, title = 'Untitled', subtitle = '', actionLabels = {}, canSave = false, onStart, onContinue, onResume, onRestart, onQuit, toggleFullscreen }) {
  if (!document.getElementById('forge3d-menu-style')) document.head.append(el('style', { id: 'forge3d-menu-style' }, CSS));
  const root = el('div', { class: 'forge3d-menu', role: 'dialog', 'aria-modal': 'true' });
  document.body.append(root);
  const { settings, input, saves } = game.ctx;
  let screen = null;
  let back = null;
  let capture = null;

  const show = (name, panel, onBack = null) => {
    screen = name;
    back = onBack;
    root.replaceChildren(panel);
    root.hidden = false;
    (panel.querySelector('.forge3d-primary') || panel.querySelector('button, input, select'))?.focus();
  };

  const titleScreen = () => {
    const hasSave = canSave && saves.has('auto');
    show('title', el('div', { class: 'forge3d-panel' },
      el('h1', { class: 'forge3d-title' }, title),
      subtitle ? el('p', { class: 'forge3d-sub' }, subtitle) : null,
      el('div', { class: 'forge3d-buttons' },
        hasSave ? el('button', { class: 'forge3d-primary', 'data-action': 'continue', onclick: () => onContinue?.() }, 'Continue') : null,
        el('button', { class: hasSave ? '' : 'forge3d-primary', 'data-action': 'start', onclick: () => onStart?.() }, hasSave ? 'New game' : 'Start'),
        el('button', { 'data-action': 'settings', onclick: () => settingsScreen(titleScreen) }, 'Settings'),
      )));
  };

  const pauseScreen = () => show('pause', el('div', { class: 'forge3d-panel' },
    el('h2', {}, 'Paused'),
    el('div', { class: 'forge3d-buttons' },
      el('button', { class: 'forge3d-primary', 'data-action': 'resume', onclick: () => onResume?.() }, 'Resume'),
      el('button', { 'data-action': 'settings', onclick: () => settingsScreen(pauseScreen) }, 'Settings'),
      el('button', { 'data-action': 'restart', onclick: () => onRestart?.() }, 'Restart'),
      el('button', { 'data-action': 'quit', onclick: () => onQuit?.() }, canSave ? 'Save and quit to title' : 'Quit to title'),
    )), () => onResume?.());

  const slider = (label, value, min, max, stepValue, format, onInput) => {
    const out = el('output', {}, format(value));
    const range = el('input', { type: 'range', min, max, step: stepValue, value, 'aria-label': label,
      oninput: e => { out.textContent = format(+e.target.value); onInput(+e.target.value); } });
    return el('label', { class: 'forge3d-row' }, el('span', {}, label), el('span', { style: 'display:flex;align-items:center' }, range, out));
  };
  const checkbox = (label, checked, onChange) => el('label', { class: 'forge3d-row' }, el('span', {}, label),
    el('span', {}, el('input', { type: 'checkbox', checked, onchange: e => onChange(e.target.checked) })));

  const graphicsTab = s => [
    el('label', { class: 'forge3d-row' }, el('span', {}, 'Graphics quality'),
      el('select', { 'aria-label': 'Graphics quality', onchange: e => settings.set({ quality: e.target.value }) },
        ...['low', 'medium', 'high', 'ultra'].map(q => el('option', { value: q, selected: s.quality === q }, words(q))))),
    slider('Resolution scale', s.resolutionScale, 0.5, 2, 0.05, v => `${Math.round(v * 100)}%`, v => settings.set({ resolutionScale: v })),
    slider('Field of view', s.fov, 50, 110, 1, v => `${v}°`, v => settings.set({ fov: v })),
    checkbox('Show frame rate', s.showFps, v => settings.set({ showFps: v })),
    el('div', { class: 'forge3d-buttons', style: 'margin-top:12px' }, el('button', { onclick: () => toggleFullscreen?.() }, 'Toggle fullscreen (F11)')),
  ];
  const controlsTab = s => [
    slider('Mouse sensitivity', s.sensitivity, 0.1, 5, 0.05, v => v.toFixed(2), v => settings.set({ sensitivity: v })),
    checkbox('Invert Y axis', s.invertY, v => settings.set({ invertY: v })),
    el('h2', { style: 'margin:18px 0 8px;font-size:16px' }, 'Keys'),
    ...input.actions().map(name => {
      const codes = input.bindingsFor(name);
      const keyboard = codes.filter(code => !code.startsWith('Pad'));
      return el('div', { class: 'forge3d-bind' },
        el('span', {}, actionLabels[name] || words(name)),
        el('button', { 'data-bind': name, title: codes.map(codeLabel).join(', '), onclick: e => startCapture(name, e.currentTarget) },
          keyboard.length ? keyboard.map(codeLabel).join(' / ') : 'Unbound'));
    }),
    el('div', { class: 'forge3d-buttons', style: 'margin-top:12px' },
      el('button', { onclick: () => { settings.resetBindings(); settingsScreen(back, 'controls'); } }, 'Reset keys to defaults')),
    el('p', { class: 'forge3d-hint' }, 'Click an action, then press a key or mouse button. Gamepad buttons stay as they are.'),
  ];
  const audioTab = s => ['master', 'music', 'sfx', 'voice'].map(bus =>
    slider({ master: 'Master volume', music: 'Music', sfx: 'Sound effects', voice: 'Voice' }[bus], s.volume[bus], 0, 1, 0.01, v => `${Math.round(v * 100)}%`, v => settings.set({ volume: { [bus]: v } })));

  function settingsScreen(returnTo, tab = 'graphics') {
    const s = settings.get();
    const tabs = { graphics: graphicsTab, controls: controlsTab, audio: audioTab };
    const panel = el('div', { class: 'forge3d-panel' },
      el('h2', {}, 'Settings'),
      el('div', { class: 'forge3d-tabs', role: 'tablist' }, ...Object.keys(tabs).map(name =>
        el('button', { role: 'tab', 'aria-selected': name === tab, onclick: () => settingsScreen(returnTo, name) }, words(name)))),
      el('div', { role: 'tabpanel' }, ...tabs[tab](s)),
      el('div', { class: 'forge3d-buttons', style: 'margin-top:18px' }, el('button', { class: 'forge3d-primary', 'data-action': 'back', onclick: () => returnTo() }, 'Back')));
    show('settings', panel, returnTo);
    panel.querySelector(`[role=tab][aria-selected=true]`)?.focus();
  }

  function startCapture(action, button) {
    button.textContent = 'Press a key…';
    capture = code => {
      capture = null;
      if (code !== 'Escape') {
        const pads = input.bindingsFor(action).filter(c => c.startsWith('Pad'));
        settings.set({ bindings: { [action]: [code, ...pads] } });
      }
      settingsScreen(back, 'controls');
    };
  }

  const onKey = event => {
    if (root.hidden) return true;
    if (capture) { event.preventDefault(); capture(event.code); return false; }
    if (event.code === 'Escape') { event.preventDefault(); back?.(); return false; }
    return true;
  };
  const onMouse = event => {
    if (capture && !root.hidden && event.target.closest?.('[data-bind]') == null) { event.preventDefault(); capture(`Mouse${event.button}`); }
  };
  root.addEventListener('mousedown', onMouse);

  const toast = (text, ms = 1800) => {
    const node = el('div', { class: 'forge3d-toast', role: 'status' }, text);
    document.body.append(node);
    setTimeout(() => node.remove(), ms);
  };

  return {
    root,
    get screen() { return root.hidden ? null : screen; },
    get visible() { return !root.hidden; },
    showTitle: titleScreen,
    showPause: pauseScreen,
    showSettings: () => settingsScreen(pauseScreen),
    hide() { root.hidden = true; screen = null; capture = null; },
    onKey,
    toast,
    remove() { root.remove(); },
  };
}
