// HoloDeck page (spec 356): Act I, a 3D presentation; Act II, published
// generations on five Platonic solids.
//
// Data, in order of preference:
//   presentation  api/presentation (saved in the admin console) → holodeck/presentation.json (baked)
//   items         api/showcase → _showcase/index.json (baked), exactly like showcase.js
//   prompt/code   api/showcase/<id> → _showcase/<id>.json, fetched when a face opens
// A facet only names a showcase id; anything hidden or missing simply shows as
// an empty plate. Generations play through their bench's own sandboxed
// #/showcase/<id> player (presentation-model.js liveUrl), never as raw files.
//
// ?draft=1 previews the admin console's unsaved draft (localStorage, this
// browser only).

import * as THREE from 'three';
import { CSS3DRenderer, CSS3DObject } from 'three/addons/renderers/CSS3DRenderer.js';
import { HoloDeckEngine, ANIMATION_TYPES, DECK_THEMES } from './holo-deck.js';
import { HoloPlatonicVaultEngine } from './holo-platonic-vault.js';
import { checkPresentation, resolveSolid, liveUrl, codeExcerpt, BENCH_LABEL, SHAPES } from './presentation-model.js';

export const DRAFT_KEY = 'holodeck-admin-draft';

const APPS = [
  { name: 'Notebook Lab', url: 'notebook-lab/', accent: '#70a7ff', desc: 'Prompt-driven notebook: analyses, simulations and 3D scenes written as runnable cells.' },
  { name: 'Game Forge', url: 'game-forge-v2/', accent: '#ffc86b', desc: 'Agentic multi-file game builder over 415 briefs, arcade classics to modern indies.' },
  { name: 'VR Forge', url: 'vr-forge/', accent: '#70a7ff', desc: 'WebXR builder for Quest 3: 31 VR game and simulation briefs.' },
  { name: 'Understory Studio', url: 'understory-studio/', accent: '#76e0ad', desc: '1–3 pictures in, an editable 3D asset out at five levels of detail.' },
  { name: 'Code Morph Lab', url: 'code-morph-lab-v3/', accent: '#a886ff', desc: 'Write → run → observe → retry, in HTML/JS or Python (Pyodide).' },
  { name: 'Model Insights', url: 'model-insights/', accent: '#76e0ad', desc: 'What months of testing showed: ratings, speed and reliability for more than 60 models.' },
  { name: 'Prompt Gallery', url: 'prompt-gallery/', accent: '#f17bb6', desc: 'One prompt, many models: generated browser apps side by side.' },
  { name: 'p5 Sketch Gallery', url: 'p5-sketch-gallery/', accent: '#f17bb6', desc: 'Creative-coding prompts answered as p5.js sketches.' },
  { name: 'SVG Generation Bench', url: 'svg-benchmark/', accent: '#ffc86b', desc: 'Vector illustrations written as SVG code, scored side by side.' },
  { name: 'C Machine Lab', url: 'c-machine-lab/', accent: '#76e0ad', desc: 'See C memory, the stack and pointers as a program runs.' },
  { name: 'Algorithm Visualizer', url: 'algorithm-visualizer/', accent: '#70a7ff', desc: 'Step-by-step animated algorithms.' },
  { name: 'SQL Playground', url: 'sql-playground/', accent: '#a886ff', desc: 'An in-browser SQL database to query and explore.' },
  { name: 'AST Explorer & Refactor', url: 'ast-explorer-refactor-lab/', accent: '#76e0ad', desc: 'Inspect syntax trees and apply automated refactors.' },
];

const SOLID_SVGS = {
  tetrahedron: '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="12,3 3,19 21,19"/><line x1="12" y1="3" x2="12" y2="14"/><line x1="3" y1="19" x2="12" y2="14"/><line x1="21" y1="19" x2="12" y2="14"/></svg>',
  cube: '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="12,2.5 20.5,7.3 20.5,16.7 12,21.5 3.5,16.7 3.5,7.3"/><polyline points="3.5,7.3 12,12 20.5,7.3"/><line x1="12" y1="12" x2="12" y2="21.5"/></svg>',
  octahedron: '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="12,2 21,12 12,22 3,12"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/></svg>',
  dodecahedron: '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="12,2 21,8.5 17.5,19.5 6.5,19.5 3,8.5"/><polygon points="12,6.8 16.8,10.3 15,15.8 9,15.8 7.2,10.3"/></svg>',
  icosahedron: '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="12,2 20.5,7 20.5,17 12,22 3.5,17 3.5,7"/><polygon points="12,6 17.5,15.5 6.5,15.5"/><line x1="12" y1="2" x2="12" y2="6"/><line x1="3.5" y1="7" x2="12" y2="6"/><line x1="20.5" y1="7" x2="12" y2="6"/></svg>',
};

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ── Data ─────────────────────────────────────────────────────────────────
async function getJson(url) {
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

async function loadItems() {
  const live = (await getJson('api/showcase'))?.showcase;
  if (Array.isArray(live) && live.length) return live;
  const baked = (await getJson('_showcase/index.json'))?.showcase;
  return (baked || []).map((it) => ({
    ...it,
    posterUrl: it.poster ? `_showcase/${it.poster}` : '',
    artUrl: it.poster ? '' : `_showcase/${it.id}${it.ext || '.svg'}`,
  }));
}

function readDraft() {
  if (new URLSearchParams(location.search).get('draft') !== '1') return null;
  try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { return null; }
}

async function loadPresentation() {
  const draft = readDraft();
  if (draft) return { body: draft, draft: true };
  const live = await getJson('api/presentation');
  if (live?.presentation) return { body: live.presentation, rev: live.rev };
  return { body: await getJson('holodeck/presentation.json') };
}

const payloads = new Map();
function loadPayload(id) {
  if (!payloads.has(id)) {
    const name = encodeURIComponent(id);
    payloads.set(id, (async () => {
      for (const url of [`api/showcase/${name}`, `_showcase/${name}.json`]) {
        const data = await getJson(url);
        if (data && typeof data.code === 'string') return data;
      }
      return null;
    })());
  }
  return payloads.get(id);
}

// ── Boot ─────────────────────────────────────────────────────────────────
const boot = $('boot');
function fail(message) {
  boot.classList.remove('gone');
  boot.innerHTML = `<p>${message} <a href="showcase.html">Open the showcase instead</a>.</p>`;
}

const [items, loaded] = await Promise.all([loadItems(), loadPresentation()]);
const { presentation, problems } = checkPresentation(loaded.body || {});
if (problems.length) console.warn('[holodeck] presentation problems:', problems);
const itemsById = new Map(items.map((it) => [it.id, it]));
// A face or slide naming a piece that has since been replaced shows its successor.
for (const it of items) for (const id of it.replaces || []) if (!itemsById.has(id)) itemsById.set(id, it);

if (loaded.draft) {
  const flag = document.createElement('div');
  flag.className = 'draft-flag';
  flag.textContent = 'Preview of an unsaved draft';
  document.body.append(flag);
}

// Act I slides: a "Code → live" slide whose item is missing or hidden is dropped.
const slides = presentation.slides
  .map((s) => {
    const item = s.itemId ? itemsById.get(s.itemId) : null;
    if (s.layout === 'code-to-sim' && !(item && liveUrl(item))) return null;
    return {
      ...s,
      _item: item || null,
      simUrl: s.layout === 'code-to-sim' ? liveUrl(item, { framed: true }) : '',
      simTitle: item ? `${(BENCH_LABEL[item.bench] || item.bench).toLowerCase()} :: ${item.title}` : '',
      code: s.code || (item && s.layout !== 'hero-title' && s.layout !== 'app-grid' ? '// loading the model\'s code…' : ''),
      codeTitle: s.codeTitle || (item ? `${item.id} · ${item.note || 'model'}` : ''),
      _ownCode: !!s.code,
    };
  })
  .filter(Boolean);

// Act II solids: only those with at least one published face.
const solids = presentation.solids
  .map((s) => resolveSolid(s, itemsById))
  .filter((s) => s.items.some(Boolean));

if (!slides.length) {
  fail('This presentation has no slides yet.');
  throw new Error('no slides');
}

// ── DOM ──────────────────────────────────────────────────────────────────
const act1Stage = $('act1Stage');
const act2Stage = $('act2Stage');
const tabAct1 = $('tabAct1');
const tabAct2 = $('tabAct2');
const deckDock = $('deckDock');
const vaultDock = $('vaultDock');
const slideStage = $('slideStage');
const slideDots = $('slideDots');
const statusCounter = $('statusCounter');
const progressBar = $('progressBar');
const btnPlaySim = $('btnPlaySim');
const btnAutoPlay = $('btnAutoPlay');
const overviewModal = $('overviewModal');
const ovGrid = $('ovGrid');
const solidBar = $('solidBar');
const faceTooltip = $('faceTooltip');
const peelStrip = $('peelStrip');
const psCompareBtn = $('psCompareBtn');
const psToggleCodeBtn = $('psToggleCodeBtn');
const psOpenLink = $('psOpenLink');
const vFaceReadout = $('vFaceReadout');
const vBtnPlayLive = $('vBtnPlayLive');
const vBtnFoldBack = $('vBtnFoldBack');
const vBtnAutoTour = $('vBtnAutoTour');

let currentAct = 'deck';
let deck = null;
let vault = null;
let compareTarget = '';
let peeledItem = null;

function setAccent(accent, secondary) {
  document.documentElement.style.setProperty('--accent', accent);
  document.documentElement.style.setProperty('--accent-2', secondary);
}

function updateTopStatus() {
  if (currentAct === 'deck' && deck) {
    const s = slides[deck.currentIndex] || {};
    const anim = ANIMATION_TYPES.find((a) => a.id === s.animation);
    statusCounter.innerHTML = `<b>${pad(deck.currentIndex + 1)}</b> / ${pad(slides.length)} &middot; ${esc((anim?.label || '').toUpperCase())}`;
  } else if (currentAct === 'vault' && vault?.activeSolid) {
    const sol = vault.activeSolid;
    const filled = sol.items.filter(Boolean).length;
    const state = vault.peeledFaceIdx >= 0 ? `FACE ${pad(vault.peeledFaceIdx + 1)} OPEN` : `${filled} OF ${sol.faceCount} FACES`;
    statusCounter.innerHTML = `<b>${esc(sol.name.toUpperCase())}</b> &middot; ${state}`;
  }
}

// ── Act I overlay ────────────────────────────────────────────────────────
function linkHtml(slide) {
  if (!slide.linkUrl) return '';
  return `<a class="cta primary" href="${esc(slide.linkUrl)}" target="_blank" rel="noopener">${esc(slide.linkLabel || 'Open →')}</a>`;
}

function renderSlideOverlay(slide, idx, total) {
  if (currentAct === 'deck') {
    const th = DECK_THEMES[slide.theme] || DECK_THEMES.neuroviz;
    setAccent(th.accent, th.secondary);
  }
  updateTopStatus();
  btnPlaySim.classList.toggle('hidden', !(slide.layout === 'code-to-sim' && slide.simUrl));

  slideDots.innerHTML = '';
  for (let i = 0; i < total; i++) {
    const d = document.createElement('button');
    d.className = `slide-dot${i === idx ? ' active' : ''}`;
    d.title = `Slide ${i + 1}: ${slides[i]?.title || ''}`;
    d.setAttribute('aria-label', d.title);
    d.addEventListener('click', () => deck.goTo(i));
    slideDots.appendChild(d);
  }

  const eyebrow = slide.eyebrow ? `<div class="eyebrow"><span class="eyebrow-dot"></span>${esc(slide.eyebrow)}</div>` : '';
  const body = slide.body ? `<p class="s-body">${esc(slide.body)}</p>` : '';
  const bullets = slide.bullets.map((b, i) =>
    `<li style="animation-delay:${0.14 + i * 0.09}s"><span class="b-mark"></span><span>${esc(b)}</span></li>`).join('');
  const item = slide._item;
  const credit = item ? `<p class="s-credit">${esc(item.title)} &middot; ${esc(item.note || 'model unknown')}${item.rating ? ` &middot; rated ${esc(item.rating)}` : ''}</p>` : '';

  if (slide.layout === 'hero-title') {
    slideStage.innerHTML = `
      <section class="slide-card layout-hero">
        ${eyebrow}<h1 class="s-title">${esc(slide.title)}</h1>${body}
        ${bullets ? `<ul class="bullets">${bullets}</ul>` : ''}
        <div class="cta-row">
          <button class="cta primary" id="heroStartBtn">Start the tour &rarr;</button>
          ${solids.length ? '<button class="cta vault-cta" id="heroVaultBtn">&#9672; Go to the vault</button>' : ''}
          ${slide.linkUrl ? linkHtml(slide).replace('cta primary', 'cta') : ''}
        </div>
      </section>`;
    $('heroStartBtn')?.addEventListener('click', () => deck.next());
    $('heroVaultBtn')?.addEventListener('click', () => switchAct('vault'));
  } else if (slide.layout === 'code-to-sim') {
    slideStage.innerHTML = `
      <section class="slide-card layout-top-banner">
        ${eyebrow}<h2 class="s-title">${esc(slide.title)}</h2>${body}${credit}
      </section>`;
  } else if (slide.layout === 'app-grid') {
    const tiles = APPS.map((app, i) => `
      <a class="app-tile" href="${esc(app.url)}" target="_blank" rel="noopener" style="--tile-accent:${app.accent}; animation-delay:${0.05 + i * 0.035}s">
        <div class="app-tile-head"><span class="app-tile-dot"></span>${esc(app.name)}</div>
        <div class="app-tile-desc">${esc(app.desc)}</div>
      </a>`).join('');
    slideStage.innerHTML = `
      <section class="slide-card layout-app-grid">
        <div>${eyebrow}<h2 class="s-title">${esc(slide.title)}</h2></div>
        <div class="apps-grid">${tiles}</div>
        <div class="cta-row">
          ${solids.length ? '<button class="cta vault-cta" id="finaleEnterVaultBtn">&#9672; Act II: the vault &rarr;</button>' : ''}
          ${linkHtml(slide)}
          <button class="cta" id="replayTourBtn">&#8635; Replay Act I</button>
        </div>
      </section>`;
    $('finaleEnterVaultBtn')?.addEventListener('click', () => switchAct('vault'));
    $('replayTourBtn')?.addEventListener('click', () => deck.goTo(0));
  } else {
    slideStage.innerHTML = `
      <section class="slide-card layout-left">
        ${eyebrow}<h2 class="s-title">${esc(slide.title)}</h2>${body}${credit}
        ${bullets ? `<ul class="bullets">${bullets}</ul>` : ''}
        <div class="cta-row">${linkHtml(slide)}</div>
      </section>`;
  }
  renderOverviewGrid(idx);
  streamRealCode(slide);
}

/** Replace a slide's placeholder with the opening of its generation's real code. */
async function streamRealCode(slide) {
  if (!slide._item || slide._ownCode || slide._codeLoaded) return;
  const payload = await loadPayload(slide._item.id);
  const excerpt = codeExcerpt(payload, { maxLines: slide.layout === 'code-to-sim' ? 30 : 22 });
  slide._codeLoaded = true;
  if (!excerpt.text) return;
  slide.code = excerpt.text;
  slide.codeTitle = `${excerpt.title} · ${slide._item.note || 'model'}`;
  if (deck.currentSlide === slide && currentAct === 'deck') {
    deck.codeScreen.setText(slide.code, slide.codeTitle, { resetCursor: true });
  }
}

function renderOverviewGrid(activeIdx = deck ? deck.currentIndex : 0) {
  ovGrid.innerHTML = '';
  slides.forEach((s, i) => {
    const c = document.createElement('button');
    c.className = `ov-card${i === activeIdx ? ' active' : ''}`;
    const th = DECK_THEMES[s.theme] || DECK_THEMES.neuroviz;
    c.style.setProperty('--accent', th.accent);
    c.innerHTML = `
      <div class="ov-meta">${pad(i + 1)} &middot; ${esc(s.layout)}</div>
      <div class="ov-title">${esc(s.title)}</div>
      <div class="ov-meta" style="text-transform:none;opacity:0.75;">${esc((s.body || '').slice(0, 90))}</div>`;
    c.addEventListener('click', () => { overviewModal.classList.remove('open'); deck.goTo(i); });
    ovGrid.appendChild(c);
  });
}

// ── Act II HUD ───────────────────────────────────────────────────────────
function renderSolidBar() {
  solidBar.innerHTML = '';
  solids.forEach((s, idx) => {
    const btn = document.createElement('button');
    btn.className = `solid-pill${vault && idx === vault.activeSolidIdx ? ' active' : ''}`;
    btn.style.setProperty('--pill-col', s.accent);
    btn.innerHTML = `${SOLID_SVGS[s.shape] || ''}<span>${esc(s.subtitle || s.name)}</span><span class="f-cnt">${s.items.filter(Boolean).length}</span>`;
    btn.title = `${s.name}${s.subtitle ? ` · ${s.subtitle}` : ''} (${idx + 1})`;
    btn.addEventListener('click', () => vault.selectSolid(idx));
    solidBar.appendChild(btn);
  });
}

function renderSolidInfo(solid) {
  if (!solid) return;
  if (currentAct === 'vault') setAccent(solid.accent, solid.secondary);
  renderSolidBar();
  $('viCategory').textContent = solid.category || `${solid.faceCount} FACES`;
  $('viTitle').textContent = solid.subtitle ? `${solid.name} · ${solid.subtitle}` : solid.name;
  $('viDesc').textContent = solid.description || '';
  const list = $('viQuickList');
  list.innerHTML = '';
  solid.items.forEach((item, idx) => {
    if (!item) return;
    const chip = document.createElement('button');
    chip.className = 'facet-chip';
    chip.innerHTML = `<span class="live-dot"></span><span>${pad(idx + 1)} &middot; ${esc(item.shortTitle)}</span>`;
    chip.title = `${item.title} (${item.model || item.source})`;
    chip.addEventListener('click', () => vault.peelFace(idx));
    list.appendChild(chip);
  });
  vFaceReadout.innerHTML = `<b>${solid.items.filter(Boolean).length}</b> faces`;
  updateTopStatus();
}

async function handlePeelChange(item, faceIdx, solid) {
  const open = !!(item && faceIdx >= 0);
  peeledItem = open ? item : null;
  document.body.classList.toggle('vault-peeled', open);
  vBtnPlayLive.classList.toggle('hidden', !open);
  vBtnFoldBack.classList.toggle('hidden', !open);
  faceTooltip.classList.remove('visible');
  if (currentAct === 'vault') setHash(open ? `${solid.shape}/${item.id}` : solid?.shape || 'vault');

  if (!open) {
    peelStrip.classList.remove('expanded');
    psToggleCodeBtn.classList.remove('active');
    psToggleCodeBtn.setAttribute('aria-expanded', 'false');
    vFaceReadout.innerHTML = `<b>${solid?.items.filter(Boolean).length || 0}</b> faces`;
    updateTopStatus();
    return;
  }

  const filled = solid.items.map((it, i) => (it ? i : -1)).filter((i) => i >= 0);
  vFaceReadout.innerHTML = `<b>${filled.indexOf(faceIdx) + 1}</b> / ${filled.length}`;
  $('psMeta').textContent = `${solid.name} · face ${pad(faceIdx + 1)} · ${item.source}${item.rating ? ` · rated ${item.rating}` : ''}`;
  $('psTitle').textContent = `${item.title} — ${item.model || 'model unknown'}`;
  psOpenLink.href = item.url;
  compareTarget = item.compareWith || '';
  psCompareBtn.textContent = item.compareLabel || '⇄ Compare';
  psCompareBtn.classList.toggle('hidden', !compareTarget);
  $('psPrompt').textContent = 'Loading…';
  $('psCode').textContent = '';
  updateTopStatus();

  const payload = await loadPayload(item.id);
  if (peeledItem !== item) return;   // another face opened meanwhile
  $('psPrompt').textContent = payload?.prompt || 'No prompt was published with this generation.';
  const excerpt = codeExcerpt(payload, { maxLines: 40 });
  $('psCodeLabel').textContent = excerpt.title ? `The model's code · ${excerpt.title}` : "The model's code";
  $('psCode').textContent = excerpt.text || 'Not available.';
}

/** Open an item anywhere in the vault (used by Compare and #shape/id links). */
function openItem(id) {
  const sIdx = solids.findIndex((s) => s.items.some((it) => it?.id === id));
  if (sIdx < 0) return false;
  if (sIdx !== vault.activeSolidIdx) vault.selectSolid(sIdx);
  vault.peelByItemId(id);
  return true;
}

// ── Engines ──────────────────────────────────────────────────────────────
try {
  deck = new HoloDeckEngine({ THREE, CSS3DRenderer, CSS3DObject }, {
    webglCanvas: $('deckWebglStage'),
    css3dContainer: $('deckCss3dLayer'),
    slides,
    autoPlay: !matchMedia('(prefers-reduced-motion: reduce)').matches,
    onSlideChange: renderSlideOverlay,
    onInteractiveChange: (active) => {
      if (currentAct !== 'deck') return;
      document.body.classList.toggle('sim-interactive', active);
      btnPlaySim.classList.toggle('active', active);
    },
  });
} catch (error) {
  console.error(error);
  fail('This page needs WebGL, which this browser could not start.');
  throw error;
}
if (!deck.autoPlay) { btnAutoPlay.textContent = 'Auto: Off'; btnAutoPlay.classList.remove('active'); }
renderSlideOverlay(slides[0], 0, slides.length);

// The end of Act I leads into Act II.
const deckNext = deck.next.bind(deck);
deck.next = function next() {
  if (this.currentIndex >= this.slides.length - 1 && solids.length) { switchAct('vault'); return; }
  deckNext();
};

if (solids.length) {
  vault = new HoloPlatonicVaultEngine({ THREE, CSS3DRenderer, CSS3DObject }, {
    webglCanvas: $('vaultWebglStage'),
    css3dContainer: $('vaultCss3dLayer'),
    solids,
    sound: deck.sound,
    onSolidChange: (solid) => { if (vault) renderSolidInfo(solid); },
    onFaceHover: (item, idx, mx, my) => {
      if (!item || idx < 0 || currentAct !== 'vault') { faceTooltip.classList.remove('visible'); return; }
      $('ftTitle').textContent = `${pad(idx + 1)} · ${item.title}`;
      $('ftMeta').textContent = `${item.source} · ${item.model}`;
      faceTooltip.style.left = `${Math.min(window.innerWidth - 300, mx)}px`;
      faceTooltip.style.top = `${Math.min(window.innerHeight - 110, my)}px`;
      faceTooltip.classList.add('visible');
    },
    onFacePeelChange: (item, idx, solid) => { if (vault) handlePeelChange(item, idx, solid); },
    onInteractiveChange: (active) => {
      if (currentAct !== 'vault') return;
      document.body.classList.toggle('sim-interactive', active);
      vBtnPlayLive.classList.toggle('active', active);
      $('psPlayBtn').classList.toggle('active', active);
    },
  });
  renderSolidInfo(vault.activeSolid);
} else {
  tabAct2.hidden = true;
  $('btnJumpVault').hidden = true;
}

// Esc must work while a generation has focus: the bench player is same-origin,
// so listen inside it too (a nested sandboxed frame can still swallow keys,
// which is why the banner also has a Leave button).
for (const screen of [deck.simScreen, vault?.simScreen].filter(Boolean)) {
  screen.iframe.addEventListener('load', () => {
    try {
      screen.iframe.contentWindow.addEventListener('keydown', (e) => { if (e.key === 'Escape') leavePlay(); });
    } catch { /* not same-origin: the Leave button still works */ }
  });
}

function leavePlay() {
  deck.setSimInteractive(false);
  vault?.setSimInteractive(false);
  window.focus();
}

// ── Acts + URL hash (#vault, #cube, #cube/<item-id>) ──────────────────────
function setHash(value) {
  const next = value ? `#${value}` : location.pathname + location.search;
  if (location.hash !== (value ? `#${value}` : '')) history.replaceState(null, '', next);
}

function switchAct(name, { solidShape = '', itemId = '' } = {}) {
  const isVault = name === 'vault' && !!vault;
  currentAct = isVault ? 'vault' : 'deck';
  leavePlay();
  document.body.classList.remove('sim-interactive');
  overviewModal.classList.remove('open');

  document.body.classList.toggle('act-vault', isVault);
  act1Stage.classList.toggle('hidden-act', isVault);
  act2Stage.classList.toggle('hidden-act', !isVault);
  deckDock.classList.toggle('hidden', isVault);
  vaultDock.classList.toggle('hidden', !isVault);
  tabAct1.classList.toggle('active', !isVault);
  tabAct1.setAttribute('aria-selected', String(!isVault));
  tabAct2.classList.toggle('active', isVault);
  tabAct2.setAttribute('aria-selected', String(isVault));

  if (isVault) {
    deck.setAutoPlay(false);
    btnAutoPlay.textContent = 'Auto: Off';
    btnAutoPlay.classList.remove('active');
    deck.simScreen.setOpen(false);
    deck.simScreen.unload();          // a paused deck never ticks, so empty it now
    deck.setPaused(true);
    vault.setActive(true);
    const sIdx = solidShape ? solids.findIndex((s) => s.shape === solidShape) : -1;
    if (sIdx >= 0 && sIdx !== vault.activeSolidIdx) vault.selectSolid(sIdx);
    renderSolidInfo(vault.activeSolid);
    if (itemId) openItem(itemId);
    else setHash(vault.activeSolid.shape);
  } else {
    if (vault) {
      vault.returnFace({ silent: true });
      vault.simScreen.unload();
      vault.setActive(false);
    }
    deck.setPaused(false);
    if (deck.currentSlide) renderSlideOverlay(deck.currentSlide, deck.currentIndex, slides.length);
    setHash('');
  }
  updateTopStatus();
}

tabAct1.addEventListener('click', () => switchAct('deck'));
tabAct2.addEventListener('click', () => switchAct('vault'));
$('btnJumpVault').addEventListener('click', () => switchAct('vault'));
$('vBtnBackDeck').addEventListener('click', () => switchAct('deck'));

(function updateProgress() {
  if (currentAct === 'deck') {
    progressBar.style.width = `${(deck.getSlideProgress() * 100).toFixed(2)}%`;
  } else if (vault?.activeSolid) {
    const filled = vault.filledFaces;
    const pct = vault.peeledFaceIdx >= 0
      ? ((filled.indexOf(vault.peeledFaceIdx) + 1) / filled.length) * 100
      : ((vault.activeSolidIdx + 1) / solids.length) * 100;
    progressBar.style.width = `${pct.toFixed(1)}%`;
  }
  requestAnimationFrame(updateProgress);
}());

// ── Controls ─────────────────────────────────────────────────────────────
function toggleAudio() {
  const on = deck.sound.toggle();
  for (const b of [$('btnAudio'), $('vBtnAudio')]) {
    b.classList.toggle('active', on);
    b.textContent = on ? 'Sound: On' : 'Sound: Off';
  }
}
function toggleFullscreen() {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  else document.exitFullscreen?.().catch(() => {});
}
function toggleAutoPlay() {
  const next = !deck.autoPlay;
  deck.setAutoPlay(next);
  btnAutoPlay.textContent = `Auto: ${next ? 'On' : 'Off'}`;
  btnAutoPlay.classList.toggle('active', next);
}
function toggleTour() {
  const next = !vault.autoTour;
  vault.setAutoTour(next);
  vBtnAutoTour.textContent = `Tour: ${next ? 'On' : 'Off'}`;
  vBtnAutoTour.classList.toggle('active', next);
}
function toggleCode() {
  const open = peelStrip.classList.toggle('expanded');
  psToggleCodeBtn.classList.toggle('active', open);
  psToggleCodeBtn.setAttribute('aria-expanded', String(open));
}

$('btnPrev').addEventListener('click', () => deck.prev());
$('btnNext').addEventListener('click', () => deck.next());
btnAutoPlay.addEventListener('click', toggleAutoPlay);
btnPlaySim.addEventListener('click', () => deck.setSimInteractive(!deck.simInteractive));
$('btnExitSim').addEventListener('click', leavePlay);
$('btnOverview').addEventListener('click', () => { renderOverviewGrid(); overviewModal.classList.toggle('open'); });
$('btnCloseOverview').addEventListener('click', () => overviewModal.classList.remove('open'));
$('btnAudio').addEventListener('click', toggleAudio);
$('btnFull').addEventListener('click', toggleFullscreen);

if (vault) {
  $('vBtnPrevFace').addEventListener('click', () => vault.prevFace());
  $('vBtnNextFace').addEventListener('click', () => vault.nextFace());
  vBtnAutoTour.addEventListener('click', toggleTour);
  vBtnPlayLive.addEventListener('click', () => vault.setSimInteractive(!vault.simInteractive));
  $('psPlayBtn').addEventListener('click', () => vault.setSimInteractive(true));
  vBtnFoldBack.addEventListener('click', () => vault.returnFace());
  $('psFoldBtn').addEventListener('click', () => vault.returnFace());
  psToggleCodeBtn.addEventListener('click', toggleCode);
  psCompareBtn.addEventListener('click', () => { if (compareTarget) openItem(compareTarget); });
  $('vBtnAudio').addEventListener('click', toggleAudio);
  $('vBtnFull').addEventListener('click', toggleFullscreen);
}

window.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  if (e.key === 'Escape') {
    if (deck.simInteractive || vault?.simInteractive) leavePlay();
    else if (overviewModal.classList.contains('open')) overviewModal.classList.remove('open');
    else if (currentAct === 'vault' && vault.peeledFaceIdx >= 0) vault.returnFace();
    return;
  }
  if (e.key === 'v' || e.key === 'V') { switchAct(currentAct === 'deck' ? 'vault' : 'deck'); return; }
  if (e.key === 'm' || e.key === 'M') { toggleAudio(); return; }
  if (e.key === 'h' || e.key === 'H') { document.body.classList.toggle('cinema-mode'); return; }
  if (e.key === 'f' || e.key === 'F') { toggleFullscreen(); return; }

  if (currentAct === 'deck') {
    if (e.key === 'ArrowRight' || e.key === 'PageDown') deck.next();
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') deck.prev();
    else if (e.code === 'Space') { e.preventDefault(); toggleAutoPlay(); }
    else if (e.key === 'o' || e.key === 'O') { renderOverviewGrid(); overviewModal.classList.toggle('open'); }
    else if ((e.key === 'p' || e.key === 'P') && deck.currentSlide?.layout === 'code-to-sim') deck.setSimInteractive(!deck.simInteractive);
  } else if (vault) {
    if (e.key === 'ArrowRight') vault.nextFace();
    else if (e.key === 'ArrowLeft') vault.prevFace();
    else if (e.code === 'Space') { e.preventDefault(); toggleTour(); }
    else if ((e.key === 'p' || e.key === 'P') && vault.peeledFaceIdx >= 0) vault.setSimInteractive(!vault.simInteractive);
    else if ((e.key === 'c' || e.key === 'C') && vault.peeledFaceIdx >= 0) toggleCode();
    else if (/^[1-5]$/.test(e.key) && Number(e.key) <= solids.length) vault.selectSolid(Number(e.key) - 1);
  }
});

// Deep links: #vault, #<shape>, #<shape>/<item-id> — on load and when the hash
// changes later (a link from another page section, the back button).
function followHash() {
  let raw = '';
  try { raw = decodeURIComponent((location.hash || '').slice(1)); } catch { return; }
  const [hashShape, hashItem] = raw.split('/');
  if (vault && (hashShape === 'vault' || hashShape in SHAPES)) {
    switchAct('vault', { solidShape: hashShape in SHAPES ? hashShape : '', itemId: hashItem || '' });
  } else if (!raw && currentAct === 'vault') {
    switchAct('deck');
  }
}
followHash();
window.addEventListener('hashchange', followHash);

boot.classList.add('gone');
window.holodeck = { deck, vault, presentation, solids };
