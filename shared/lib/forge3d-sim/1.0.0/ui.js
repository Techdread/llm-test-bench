// Forge 3D simulation runtime 1.0.0 — the page's panel (spec 354 phase 3).
// Plain DOM, no framework: the time bar, cameras, overlays, metrics with live plots,
// rules, parameters (from config $meta) and the inspector. Styles are injected once
// and scoped under .f3s-.

import { createPlot } from './plot.js';

const CSS = `
.f3s-root{position:fixed;inset:0;display:flex;font:13px system-ui,sans-serif;color:#e5e7eb;background:#0b1015}
.f3s-stage{position:relative;flex:1;min-width:0;overflow:hidden}
.f3s-stage canvas{display:block;width:100%;height:100%}
.f3s-panel{width:300px;flex:none;overflow:auto;background:#111827;border-left:1px solid #1f2937;padding:8px 10px;display:flex;flex-direction:column;gap:8px}
.f3s-panel h1{font-size:14px;margin:0}.f3s-panel h2{font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#9ca3af;margin:4px 0 2px}
.f3s-row{display:flex;gap:4px;flex-wrap:wrap;align-items:center}
.f3s-panel button,.f3s-panel select,.f3s-panel input{font:inherit;color:inherit;background:#1f2937;border:1px solid #374151;border-radius:4px;padding:2px 6px}
.f3s-panel button.on{border-color:#14b8a6;color:#5eead4}
.f3s-time{font-family:ui-monospace,monospace;font-size:12px;color:#9ca3af}
.f3s-metric{display:grid;grid-template-columns:1fr auto;gap:0 8px;font-family:ui-monospace,monospace;font-size:12px}
.f3s-metric canvas{grid-column:1/-1;width:100%;height:34px}
.f3s-param{display:grid;grid-template-columns:1fr 90px 48px;gap:4px;align-items:center;font-size:12px}
.f3s-param input[type=range]{width:90px}
.f3s-inspect{margin:0;font:11.5px ui-monospace,monospace;white-space:pre-wrap;background:#0b1015;border-radius:4px;padding:4px;max-height:220px;overflow:auto}
.f3s-note{font-size:11.5px;color:#9ca3af;border-left:3px solid #14b8a6;padding-left:6px}
.f3s-labels{position:absolute;inset:0;pointer-events:none}.f3s-labels span{position:absolute;left:0;top:0;font:11px system-ui;color:#fff;text-shadow:0 0 3px #000;white-space:nowrap}
details.f3s-sec>summary{cursor:pointer;color:#9ca3af;font-size:12px}
`;

const fmt = v => (typeof v !== 'number' ? String(v) : Number.isInteger(v) ? String(v) : Math.abs(v) >= 1000 || (Math.abs(v) < 0.01 && v !== 0) ? v.toPrecision(4) : v.toFixed(3));
const el = (tag, attrs = {}, ...children) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v != null) e.setAttribute(k, v); }
  for (const c of children) if (c != null) e.append(c);
  return e;
};

export function createPanel({ title, container, stage, presets, overlays, plot, get, act }) {
  if (!document.getElementById('f3s-style')) document.head.append(el('style', { id: 'f3s-style' }, CSS));
  const root = el('div', { class: 'f3s-root' });
  const panel = el('div', { class: 'f3s-panel' });
  root.append(stage, panel);
  container.append(root);

  // time bar
  const time = el('span', { class: 'f3s-time' });
  const playBtn = el('button', { title: 'Play / pause (Space)', onclick: () => act.toggle() }, 'Pause');
  const speedSel = el('select', { title: 'Speed', onchange: e => act.speed(Number(e.target.value)) },
    ...[0.25, 0.5, 1, 2, 4, 8, 16, 32, 64].map(s => el('option', { value: String(s), ...(s === 1 ? { selected: '' } : {}) }, `×${s}`)));
  const seedIn = el('input', { type: 'number', title: 'Seed', style: 'width:64px' });
  panel.append(
    el('h1', {}, title || document.title || 'Simulation'),
    el('div', { class: 'f3s-row' }, playBtn,
      el('button', { title: 'One step', onclick: () => act.step(1) }, 'Step'),
      el('button', { title: 'One model second', onclick: () => act.step(Math.max(1, Math.round(1 / get().dt))) }, '+1 s'),
      el('button', { title: 'Back 5 model seconds', onclick: () => act.back(5) }, '−5 s'),
      el('button', { title: 'Back to the start', onclick: () => act.restart() }, '⏮'), speedSel),
    el('div', { class: 'f3s-row' }, time),
    el('div', { class: 'f3s-row' }, 'Seed', seedIn, el('button', { onclick: () => act.reset(Number(seedIn.value)) }, 'Reset')),
  );

  // cameras and overlays
  const viewRow = el('div', { class: 'f3s-row' });
  for (const v of presets) viewRow.append(el('button', { onclick: () => act.view(v.id) }, v.label || v.id));
  viewRow.append(el('button', { title: 'Follow the inspected entity', onclick: () => act.follow(get().selected) }, 'Follow selected'));
  panel.append(el('h2', {}, 'Camera'), viewRow);
  const overlayRow = el('div', { class: 'f3s-row' });
  if (overlays.list().length) panel.append(el('h2', {}, 'Overlays'), overlayRow);

  // metrics + plots
  const metricsBox = el('div');
  panel.append(el('h2', {}, 'Metrics'), metricsBox);
  const plots = new Map();
  let plotted = plot;
  let lastSample = -1;

  // rules, parameters, inspector
  const rulesBox = el('div', { class: 'f3s-row' });
  const paramsBox = el('div');
  const inspectBox = el('pre', { class: 'f3s-inspect' }, 'Click an entity to inspect it.');
  panel.append(el('h2', {}, 'Rules'), rulesBox, el('h2', {}, 'Parameters'), paramsBox, el('h2', {}, 'Inspector'), inspectBox,
    el('div', { class: 'f3s-note' }, 'A simulation answers questions about its own model. Agreement with the real world is a separate claim that needs real data.'));

  let built = '';
  function buildParams(tunables, config) {
    const key = JSON.stringify(tunables.map(t => t.path));
    if (key === built) return;
    built = key;
    paramsBox.textContent = '';
    const groups = new Map();
    for (const t of tunables) { const g = t.path.split('.').slice(0, -1).join('.') || 'world'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(t); }
    for (const [g, list] of groups) {
      const sec = el('details', { class: 'f3s-sec', ...(groups.size <= 3 ? { open: '' } : {}) }, el('summary', {}, g));
      for (const t of list) {
        const value = t.path.split('.').reduce((o, k) => o?.[k], config);
        const out = el('span', {}, fmt(value));
        let input;
        if (t.type === 'number') input = el('input', { type: 'range', min: t.min ?? 0, max: t.max ?? Math.max(1, value * 2), step: t.step ?? 'any', value });
        else if (t.type === 'boolean') input = el('input', { type: 'checkbox', ...(value ? { checked: '' } : {}) });
        else if (t.type === 'enum') input = el('select', {}, ...t.options.map(o => el('option', { value: o, ...(o === value ? { selected: '' } : {}) }, o)));
        else input = el('input', { type: 'color', value });
        input.dataset.path = t.path;
        input.addEventListener('change', async () => {
          const v = t.type === 'boolean' ? input.checked : t.type === 'number' ? Number(input.value) : input.value;
          out.textContent = '…';
          const r = await act.set(t.path, v);
          out.textContent = r.ok ? fmt(r.value) : '!';
        });
        input.addEventListener('input', () => { if (t.type === 'number') out.textContent = fmt(Number(input.value)); });
        sec.append(el('div', { class: 'f3s-param', title: `${t.path}${t.units ? ` (${t.units})` : ''}${t.path.startsWith('view.') ? '' : ' — changing it rebuilds the model and replays to the same step'}` }, el('span', {}, t.label), input, out));
      }
      paramsBox.append(sec);
    }
  }

  let lastRules = '';
  return {
    plotReset() { for (const p of plots.values()) p.plot?.clear(); lastSample = -1; },
    frame(force = false) {
      const s = get();
      playBtn.textContent = s.playing ? 'Pause' : 'Play';
      time.textContent = `step ${s.steps} · t = ${s.t.toFixed(s.t < 100 ? 2 : 1)} s`;
      if (document.activeElement !== seedIn && seedIn.value !== String(s.seed)) seedIn.value = String(s.seed);
      if (speedSel.value !== String(s.speed) && document.activeElement !== speedSel) speedSel.value = String(s.speed);
      // overlays (their on/off can change from Forge)
      const ol = overlays.list();
      if (overlayRow.children.length !== ol.length) { overlayRow.textContent = ''; for (const o of ol) overlayRow.append(el('button', { 'data-overlay': o.id, onclick: () => { act.overlay(o.id, !overlays.list().find(x => x.id === o.id)?.on); } }, o.label)); }
      [...overlayRow.children].forEach((b, i) => b.classList.toggle('on', !!ol[i]?.on));
      // metrics: values every frame, a plot sample every model step change (at most ~20 a second)
      const names = Object.keys(s.metrics || {}).filter(k => typeof s.metrics[k] === 'number');
      plotted ||= names.slice(0, 3);
      for (const name of names) {
        if (!plots.has(name)) {
          const value = el('span');
          const canvas = plotted.includes(name) ? el('canvas') : null;
          metricsBox.append(el('div', { class: 'f3s-metric' }, el('span', {}, name), value, canvas));
          plots.set(name, { value, plot: canvas ? createPlot(canvas) : null });
        }
        const p = plots.get(name);
        p.value.textContent = fmt(s.metrics[name]);
        if (p.plot && s.steps !== lastSample) p.plot.push(s.t, s.metrics[name]);
      }
      lastSample = s.steps;
      // rules
      const rulesKey = JSON.stringify(s.rules);
      if (rulesKey !== lastRules) {
        lastRules = rulesKey;
        rulesBox.textContent = '';
        for (const r of s.rules || []) rulesBox.append(el('button', { class: r.enabled ? 'on' : '', title: `${r.title}: click to switch ${r.enabled ? 'off' : 'on'} (the model is rebuilt and replayed to this step)`, onclick: () => act.rule(r.id, !r.enabled) }, r.id));
        if (!(s.rules || []).length) rulesBox.textContent = '—';
      }
      buildParams(s.tunables, s.config);
      if (force || s.selected != null) inspectBox.textContent = s.selected == null ? 'Nothing there.' : `${s.selected}\n${JSON.stringify(s.inspected, (k, v) => (typeof v === 'number' && !Number.isInteger(v) ? +v.toPrecision(5) : v), 1)}`;
    },
  };
}
