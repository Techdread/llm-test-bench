// HoloDeck presentation editor (spec 356): Act I slides and the Act II
// Platonic vault, built from items already published to the showcase.
//
// A facet or a "Code → live" slide only stores a showcase id. Saving appends a
// revision on the server (functions/lib/presentation-store.js); nothing is
// overwritten, and any revision can be restored. Edits in progress are kept in
// this browser's localStorage until saved, so a reload or a crash loses nothing.
import { html } from 'htm/preact';
import { useState, useEffect, useMemo, useRef } from 'preact/hooks';

import * as api from './services/api.js';
import {
  checkPresentation, presentationSummary, LAYOUTS, ANIMATIONS, THEME_IDS, SHAPES, BENCH_LABEL, LIMITS, PRESENTATION_SCHEMA,
} from './services/presentation-model.js';

const WORK_KEY = 'holodeck-admin-work';     // edits not yet saved: { baseRev, presentation, at }
const PREVIEW_KEY = 'holodeck-admin-draft'; // read by holodeck.html?draft=1

const LAYOUT_LABEL = {
  'hero-title': 'Hero title', 'feature-spotlight': 'Feature + code', 'code-to-sim': 'Code → live generation',
  'code-morph': 'Code morph (--- between stages)', 'app-grid': 'All apps grid',
};
const SHAPE_ORDER = Object.keys(SHAPES);
const SHAPE_DEFAULTS = {
  tetrahedron: { name: 'Tetrahedron', theme: 'gold', accent: '#ffc86b', secondary: '#f97316' },
  cube: { name: 'Cube', theme: 'neuroviz', accent: '#70a7ff', secondary: '#a886ff' },
  octahedron: { name: 'Octahedron', theme: 'cyber', accent: '#76e0ad', secondary: '#38bdf8' },
  dodecahedron: { name: 'Dodecahedron', theme: 'pink', accent: '#f17bb6', secondary: '#a886ff' },
  icosahedron: { name: 'Icosahedron', theme: 'purple', accent: '#a886ff', secondary: '#f17bb6' },
};
const ratingScore = (r) => { const [a, b] = String(r || '').split('/').map(Number); return a > 0 && b > 0 ? a / b : -1; };
const clone = (v) => JSON.parse(JSON.stringify(v));
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const artOf = (item) => api.objectUrl(item.kind === 'svg' ? item.code_key : item.poster_key);

function newSlide() {
  return { layout: 'feature-spotlight', animation: 'ai-core', theme: 'neuroviz', duration: 12, eyebrow: '', title: 'New slide',
    body: '', bullets: [], linkLabel: '', linkUrl: '', codeTitle: '', code: '', itemId: '' };
}

function readWork() {
  try { return JSON.parse(localStorage.getItem(WORK_KEY) || 'null'); } catch { return null; }
}

// ── Item picker ────────────────────────────────────────────────────────────
function ItemPicker({ items, value, exclude = [], onPick, onClose }) {
  const [bench, setBench] = useState('all');
  const [query, setQuery] = useState('');
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter(i => i.status === 'published')
      .filter(i => bench === 'all' || i.bench === bench)
      .filter(i => !q || `${i.id} ${i.title} ${i.note}`.toLowerCase().includes(q))
      .sort((a, b) => ratingScore(b.rating) - ratingScore(a.rating) || a.title.localeCompare(b.title));
  }, [items, bench, query]);
  const used = new Set(exclude);
  return html`
    <div class="hd-picker">
      <div class="adm-filters">
        <select aria-label="Bench" value=${bench} onChange=${e => setBench(e.target.value)}>
          <option value="all">All benches</option>
          ${Object.entries(BENCH_LABEL).map(([k, v]) => html`<option value=${k}>${v}</option>`)}
        </select>
        <input type="search" placeholder="Search title, model or id" value=${query} onInput=${e => setQuery(e.target.value)} />
        ${onClose && html`<button class="button compact" onClick=${onClose}>Close</button>`}
      </div>
      <ul class="hd-picker-grid">
        ${list.map(i => html`
          <li key=${i.id}>
            <button class=${`hd-pick ${i.id === value ? 'is-current' : ''} ${used.has(i.id) && i.id !== value ? 'is-used' : ''}`}
              title=${`${i.title} — ${i.note}`} onClick=${() => onPick(i.id)}>
              <img src=${artOf(i)} alt="" loading="lazy" />
              <span class="hd-pick-title">${i.title}</span>
              <span class="hd-pick-sub">${BENCH_LABEL[i.bench]} · ${i.note || '—'}${i.rating ? ` · ${i.rating}` : ''}</span>
              ${used.has(i.id) && i.id !== value && html`<span class="adm-tag">already used</span>`}
            </button>
          </li>`)}
      </ul>
      ${!list.length && html`<p class="adm-muted">Nothing published matches.</p>`}
    </div>`;
}

function ItemBadge({ item, id }) {
  if (!id) return html`<span class="adm-muted">none</span>`;
  if (!item) return html`<span class="adm-warn">${id} (not in the showcase)</span>`;
  return html`<span class="hd-badge"><img src=${artOf(item)} alt="" /> <span>${item.title}</span>
    <span class="adm-muted">${item.note}</span>${item.status === 'hidden' && html` <span class="adm-tag">hidden</span>`}</span>`;
}

// ── Act I: slides ──────────────────────────────────────────────────────────
function SlidesEditor({ draft, setDraft, items, byId }) {
  const [sel, setSel] = useState(0);
  const [picking, setPicking] = useState(false);
  const slides = draft.slides;
  const i = Math.min(sel, slides.length - 1);
  const s = slides[i];
  const update = (patch) => setDraft({ ...draft, slides: slides.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const move = (d) => {
    const j = i + d;
    if (j < 0 || j >= slides.length) return;
    const next = slides.slice();
    [next[i], next[j]] = [next[j], next[i]];
    setDraft({ ...draft, slides: next });
    setSel(j);
  };
  const insert = (slide) => {
    const next = slides.slice();
    next.splice(i + 1, 0, slide);
    setDraft({ ...draft, slides: next });
    setSel(i + 1);
  };
  const remove = () => {
    if (slides.length <= 1) return;
    setDraft({ ...draft, slides: slides.filter((_, j) => j !== i) });
    setSel(Math.max(0, i - 1));
  };
  const field = (key, label, { area = false, max } = {}) => html`
    <label class="adm-field">${label}
      ${area
        ? html`<textarea rows=${key === 'code' ? 10 : 3} maxlength=${max} value=${s[key]} onInput=${e => update({ [key]: e.target.value })} class=${key === 'code' ? 'hd-code' : ''}></textarea>`
        : html`<input maxlength=${max} value=${s[key]} onInput=${e => update({ [key]: e.target.value })} />`}
    </label>`;

  return html`
    <div class="hd-split">
      <div>
        <div class="adm-toolbar">
          <button class="button compact" onClick=${() => insert(newSlide())}>+ Slide</button>
          <button class="button compact" onClick=${() => insert({ ...clone(s), title: `${s.title} (copy)` })}>Duplicate</button>
          <button class="button compact" aria-label="Move up" disabled=${i === 0} onClick=${() => move(-1)}>↑</button>
          <button class="button compact" aria-label="Move down" disabled=${i === slides.length - 1} onClick=${() => move(1)}>↓</button>
          <button class="button compact danger" disabled=${slides.length <= 1} onClick=${remove}>Remove</button>
        </div>
        <ol class="adm-list hd-slide-list">
          ${slides.map((x, j) => html`
            <li key=${j} class=${`adm-row ${j === i ? 'is-selected' : ''}`} onClick=${() => { setSel(j); setPicking(false); }}>
              <span class="adm-row-score">${String(j + 1).padStart(2, '0')}</span>
              <span class="adm-row-title">${x.title || 'Untitled'}</span>
              <span></span>
              <span class="adm-row-sub">${LAYOUT_LABEL[x.layout] || x.layout}${x.itemId ? ` · ${x.itemId}` : ''}</span>
            </li>`)}
        </ol>
      </div>
      <div class="adm-publish">
        <div class="adm-form">
          <label class="adm-field">Layout
            <select value=${s.layout} onChange=${e => update({ layout: e.target.value })}>
              ${LAYOUTS.map(l => html`<option value=${l}>${LAYOUT_LABEL[l]}</option>`)}
            </select></label>
          <label class="adm-field">3D animation
            <select value=${s.animation} onChange=${e => update({ animation: e.target.value })}>
              ${ANIMATIONS.map(a => html`<option value=${a}>${a}</option>`)}
            </select></label>
          <label class="adm-field">Colour theme
            <select value=${s.theme} onChange=${e => update({ theme: e.target.value })}>
              ${THEME_IDS.map(t => html`<option value=${t}>${t}</option>`)}
            </select></label>
          <label class="adm-field">Seconds on screen
            <input type="number" min="4" max="90" value=${s.duration} onInput=${e => update({ duration: Number(e.target.value) })} /></label>
        </div>
        ${field('eyebrow', 'Eyebrow', { max: LIMITS.eyebrow })}
        ${field('title', 'Headline', { max: LIMITS.title })}
        ${field('body', 'Text', { area: true, max: LIMITS.body })}
        <label class="adm-field">Bullets (one per line, up to ${LIMITS.bullets})
          <textarea rows="3" value=${s.bullets.join('\n')} onInput=${e => update({ bullets: e.target.value.split('\n') })}></textarea></label>
        <div class="adm-form">
          ${field('linkLabel', 'Button label', { max: LIMITS.linkLabel })}
          ${field('linkUrl', 'Button link (https:// or a site path such as notebook-lab/)', { max: LIMITS.linkUrl })}
        </div>
        <div class="hd-item-row">
          <span class="adm-field">Showcase item ${s.layout === 'code-to-sim' ? '(required: it plays on the right)' : '(optional: its real code streams on the screen)'}</span>
          <${ItemBadge} item=${byId[s.itemId]} id=${s.itemId} />
          <button class="button compact" onClick=${() => setPicking(!picking)}>${picking ? 'Close' : 'Choose…'}</button>
          ${s.itemId && html`<button class="button compact" onClick=${() => update({ itemId: '' })}>Clear</button>`}
        </div>
        ${picking && html`<${ItemPicker} items=${items} value=${s.itemId} onPick=${id => { update({ itemId: id }); setPicking(false); }} />`}
        ${field('codeTitle', 'Code screen title (blank: the generation\'s file name)', { max: LIMITS.codeTitle })}
        ${field('code', s.itemId ? 'Code screen text (blank: the opening of the item\'s real code)' : 'Code screen text (blank: no code screen)', { area: true, max: LIMITS.code })}
        <p class="adm-muted">Lines starting with + are green, - red, ✓ a result, > a note. Write illustrative code as a "sketch", and don't add numbers you have not measured.</p>
      </div>
    </div>`;
}

// ── Act II: the vault ──────────────────────────────────────────────────────
function VaultEditor({ draft, setDraft, items, byId }) {
  const solids = draft.solids;
  const [shape, setShape] = useState(solids[0]?.shape || 'tetrahedron');
  const [face, setFace] = useState(null);   // face index being picked
  const solid = solids.find(s => s.shape === shape);
  const count = SHAPES[shape];

  const putSolids = (next) => setDraft({ ...draft, solids: next.sort((a, b) => SHAPE_ORDER.indexOf(a.shape) - SHAPE_ORDER.indexOf(b.shape)) });
  const updateSolid = (patch) => putSolids(solids.map(s => (s.shape === shape ? { ...s, ...patch } : s)));
  const enable = () => putSolids([...solids, {
    shape, subtitle: '', category: '', description: '', ...SHAPE_DEFAULTS[shape], faces: Array(count).fill(null),
  }]);
  const disable = () => putSolids(solids.filter(s => s.shape !== shape));
  const faces = solid ? Array.from({ length: count }, (_, f) => solid.faces[f] || null) : [];
  const setFaceAt = (f, value) => updateSolid({ faces: faces.map((x, j) => (j === f ? value : x)) });
  const swap = (f, d) => {
    const g = f + d;
    if (g < 0 || g >= count) return;
    const next = faces.slice();
    [next[f], next[g]] = [next[g], next[f]];
    updateSolid({ faces: next });
    setFace(g);
  };
  const used = faces.filter(Boolean).map(x => x.itemId);
  const usedElsewhere = new Set(solids.filter(s => s.shape !== shape).flatMap(s => s.faces.filter(Boolean).map(x => x.itemId)));

  return html`
    <div>
      <div class="adm-toolbar hd-shapes" role="tablist">
        ${SHAPE_ORDER.map((sh) => {
          const s = solids.find(x => x.shape === sh);
          const n = s ? s.faces.filter(Boolean).length : 0;
          return html`<button role="tab" aria-selected=${sh === shape} class=${`button compact ${sh === shape ? 'primary' : ''}`}
            onClick=${() => { setShape(sh); setFace(null); }}>${SHAPE_DEFAULTS[sh].name} ${s ? `${n}/${SHAPES[sh]}` : '(off)'}</button>`;
        })}
      </div>
      ${!solid
        ? html`<div class="adm-publish adm-empty"><p class="adm-muted">The ${shape} is not in the vault.</p>
            <button class="button primary" onClick=${enable}>Add the ${shape} (${count} faces)</button></div>`
        : html`
          <div class="adm-publish">
            <div class="adm-form">
              <label class="adm-field">Name<input maxlength=${LIMITS.solidName} value=${solid.name} onInput=${e => updateSolid({ name: e.target.value })} /></label>
              <label class="adm-field">Subtitle (shown on its button)<input maxlength=${LIMITS.subtitle} value=${solid.subtitle} onInput=${e => updateSolid({ subtitle: e.target.value })} /></label>
              <label class="adm-field">Category line<input maxlength=${LIMITS.category} value=${solid.category} onInput=${e => updateSolid({ category: e.target.value })} /></label>
              <label class="adm-field">Theme
                <select value=${solid.theme} onChange=${e => updateSolid({ theme: e.target.value })}>${THEME_IDS.map(t => html`<option value=${t}>${t}</option>`)}</select></label>
              <label class="adm-field">Accent<input type="color" value=${solid.accent} onInput=${e => updateSolid({ accent: e.target.value })} /></label>
              <label class="adm-field">Second colour<input type="color" value=${solid.secondary} onInput=${e => updateSolid({ secondary: e.target.value })} /></label>
            </div>
            <label class="adm-field">Description
              <textarea rows="2" maxlength=${LIMITS.description} value=${solid.description} onInput=${e => updateSolid({ description: e.target.value })}></textarea></label>
            <div class="adm-toolbar">
              <span class="adm-muted">${used.length} of ${count} faces filled. Empty faces show as dark plates.</span>
              <button class="button compact danger" onClick=${disable}>Take the ${shape} out of the vault</button>
            </div>
            <ol class="hd-faces">
              ${faces.map((f, idx) => {
                const item = f && byId[f.itemId];
                return html`
                  <li key=${idx} class=${`hd-face ${face === idx ? 'is-selected' : ''} ${f ? '' : 'is-empty'}`}>
                    <button class="hd-face-main" onClick=${() => setFace(face === idx ? null : idx)}>
                      <span class="adm-row-score">${String(idx + 1).padStart(2, '0')}</span>
                      ${item ? html`<img src=${artOf(item)} alt="" loading="lazy" />` : html`<span class="hd-face-blank">${f ? '?' : '+'}</span>`}
                      <span class="hd-face-title">${f ? (f.label || item?.title || f.itemId) : 'Empty'}</span>
                      ${item?.status === 'hidden' && html`<span class="adm-tag">hidden</span>`}
                      ${f && !item && html`<span class="adm-warn">not in showcase</span>`}
                    </button>
                  </li>`;
              })}
            </ol>
            ${face !== null && html`
              <div class="hd-face-edit">
                <div class="adm-toolbar">
                  <strong>Face ${face + 1}</strong>
                  <button class="button compact" disabled=${face === 0} onClick=${() => swap(face, -1)}>← Move</button>
                  <button class="button compact" disabled=${face === count - 1} onClick=${() => swap(face, 1)}>Move →</button>
                  ${faces[face] && html`<button class="button compact" onClick=${() => setFaceAt(face, null)}>Empty this face</button>`}
                  <button class="button compact" onClick=${() => setFace(null)}>Done</button>
                </div>
                ${faces[face] && html`
                  <div class="adm-form">
                    <label class="adm-field">Short label on the face (blank: the title)
                      <input maxlength=${LIMITS.faceLabel} value=${faces[face].label || ''} onInput=${e => setFaceAt(face, { ...faces[face], label: e.target.value })} /></label>
                    <label class="adm-field">Compare button opens
                      <select value=${faces[face].compareWith || ''} onChange=${e => setFaceAt(face, { ...faces[face], compareWith: e.target.value })}>
                        <option value="">(no compare button)</option>
                        ${items.filter(x => x.status === 'published' && x.id !== faces[face].itemId).map(x => html`<option value=${x.id}>${x.title} — ${x.note}</option>`)}
                      </select></label>
                  </div>
                  <p class="adm-muted">Compare works only if that item is also on a face somewhere in the vault.</p>`}
                <${ItemPicker} items=${items} value=${faces[face]?.itemId} exclude=${[...used, ...usedElsewhere]}
                  onPick=${id => setFaceAt(face, { ...(faces[face] || {}), itemId: id })} />
              </div>`}
          </div>`}
    </div>`;
}

// ── Revisions ──────────────────────────────────────────────────────────────
function RevisionsList({ revisions, currentRev, onLoad, onRestore }) {
  if (!revisions.length) return html`<p class="adm-muted">Nothing saved yet. The site shows the default presentation built into it until the first save.</p>`;
  return html`
    <ol class="adm-history">
      ${revisions.map(r => html`
        <li key=${r.rev}>
          <span class="adm-history-at">${r.at.replace('T', ' ').slice(0, 16)}</span>
          <strong>Revision ${r.rev}</strong>${r.rev === currentRev && html` <span class="adm-tag">live</span>`}
          <span class="adm-muted"> by ${r.actor}</span>
          <div class="adm-history-diff">${r.slides} slides · ${r.solids} solids · ${r.faces}/${r.slots} faces filled${r.note ? ` · ${r.note}` : ''}</div>
          <button class="button compact" onClick=${() => onLoad(r.rev)}>Open in the editor</button>
          ${r.rev !== currentRev && html`<button class="button compact" onClick=${() => onRestore(r.rev)}>Make this live again</button>`}
        </li>`)}
    </ol>`;
}

// ── Tab ────────────────────────────────────────────────────────────────────
export function PresentationTab({ items, toast }) {
  const [server, setServer] = useState(null);      // { current, revisions }
  const [draft, setDraft] = useState(null);
  const [base, setBase] = useState(null);           // what the draft started from
  const [baseRev, setBaseRev] = useState(0);
  const [view, setView] = useState('slides');
  const [note, setNote] = useState('');
  const [resume, setResume] = useState(null);
  const [saving, setSaving] = useState(false);
  const first = useRef(true);

  const byId = useMemo(() => Object.fromEntries(items.map(i => [i.id, i])), [items]);
  const knownIds = useMemo(() => items.map(i => i.id), [items]);

  const load = async () => {
    try {
      const data = await api.getPresentation();
      setServer(data);
      let start = data.current?.presentation;
      if (!start) {
        const res = await fetch('../holodeck/presentation.json', { cache: 'no-cache' });
        start = res.ok ? await res.json() : { schema: PRESENTATION_SCHEMA, slides: [newSlide()], solids: [] };
      }
      const normal = checkPresentation(start).presentation;
      setDraft(clone(normal));
      setBase(normal);
      setBaseRev(data.current?.rev ?? 0);
      const work = readWork();
      if (work?.presentation && !sameJson(work.presentation, normal)) setResume(work);
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  useEffect(() => { load(); }, []);

  const dirty = draft && base && !sameJson(draft, base);
  useEffect(() => {
    if (!draft) return;
    if (first.current) { first.current = false; return; }
    if (dirty) localStorage.setItem(WORK_KEY, JSON.stringify({ baseRev, presentation: draft, at: new Date().toISOString() }));
  }, [draft]);
  useEffect(() => {
    const guard = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);

  if (!draft) return html`<p class="adm-muted">Loading the presentation…</p>`;

  const { problems } = checkPresentation(draft, { knownIds });
  const summary = presentationSummary(draft);
  const known = new Set(knownIds);
  const missing = [...new Set([
    ...draft.slides.map(x => x.itemId).filter(id => id && !known.has(id)),
    ...draft.solids.flatMap(x => x.faces.filter(f => f && !known.has(f.itemId)).map(f => f.itemId)),
  ])];
  // Faces with an item that is no longer in the showcase become empty; a
  // "Code → live" slide without one becomes a plain feature slide.
  const dropMissing = () => setDraft({
    ...draft,
    slides: draft.slides.map(x => (!x.itemId || known.has(x.itemId) ? x
      : { ...x, itemId: '', layout: x.layout === 'code-to-sim' ? 'feature-spotlight' : x.layout })),
    solids: draft.solids.map(x => ({
      ...x,
      faces: x.faces.map(f => (f && known.has(f.itemId) ? { ...f, compareWith: f.compareWith && known.has(f.compareWith) ? f.compareWith : '' } : null)),
    })),
  });

  const save = async () => {
    setSaving(true);
    try {
      const saved = await api.savePresentation({ presentation: draft, baseRev, note });
      localStorage.removeItem(WORK_KEY);
      setNote('');
      toast(saved.unchanged ? 'Nothing changed since the live revision.' : `Saved revision ${saved.rev}. The page updates within a minute.`);
      for (const w of saved.warnings || []) toast(w, 'warn');
      await load();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };
  const preview = () => {
    localStorage.setItem(PREVIEW_KEY, JSON.stringify(draft));
    window.open('../holodeck.html?draft=1', '_blank', 'noopener');
  };
  const openRevision = async (rev) => {
    if (dirty && !window.confirm('Replace the edits on screen with this revision? They stay in this browser until you open another one.')) return;
    try {
      const found = await api.getPresentationRevision(rev);
      setDraft(clone(checkPresentation(found.presentation).presentation));
      setView('slides');
      toast(`Revision ${rev} is in the editor. Saving it makes a new revision.`);
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const restore = async (rev) => {
    try {
      const saved = await api.restorePresentation(rev);
      toast(`Revision ${rev} is live again, as revision ${saved.rev}.`);
      await load();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return html`
    <section aria-label="HoloDeck presentation" class="hd-tab">
      ${resume && html`
        <div class="adm-folder">
          <span class="adm-warn">You have edits from ${resume.at.replace('T', ' ').slice(0, 16)} that were not saved.</span>
          <button class="button compact primary" onClick=${() => { setDraft(checkPresentation(resume.presentation).presentation); setResume(null); }}>Bring them back</button>
          <button class="button compact" onClick=${() => setResume(null)}>Not now</button>
        </div>`}
      <div class="adm-toolbar">
        <span>${server?.current ? `Live: revision ${server.current.rev}` : 'Live: the default built into the site'}</span>
        <span class="adm-muted">${summary.slides} slides · ${summary.solids} solids · ${summary.faces}/${summary.slots} faces</span>
        ${dirty ? html`<span class="adm-warn">Unsaved changes</span>` : html`<span class="adm-muted">No unsaved changes</span>`}
        <a href="../holodeck.html" target="_blank" rel="noopener">View live</a>
        <button class="button compact" onClick=${preview}>Preview draft</button>
        <input class="hd-note" aria-label="Note for this revision" placeholder="Note (optional)" maxlength=${LIMITS.note} value=${note} onInput=${e => setNote(e.target.value)} />
        <button class="button compact primary" disabled=${saving || problems.length > 0 || !dirty} onClick=${save}>${saving ? 'Saving…' : 'Save as new revision'}</button>
        ${dirty && html`<button class="button compact" onClick=${() => { setDraft(clone(base)); localStorage.removeItem(WORK_KEY); }}>Undo all</button>`}
      </div>
      ${problems.length > 0 && html`
        <ul class="adm-report">
          ${problems.slice(0, 12).map(p => html`<li class="is-fail">${p}</li>`)}
          ${problems.length > 12 && html`<li class="is-fail">…and ${problems.length - 12} more</li>`}
        </ul>`}
      ${missing.length > 0 && html`
        <div class="adm-toolbar">
          <span class="adm-warn">${missing.length} item${missing.length === 1 ? ' is' : 's are'} not in the showcase.</span>
          <button class="button compact" onClick=${dropMissing}>Remove the missing items from the draft</button>
        </div>`}
      <div class="adm-tabs" role="tablist">
        ${[['slides', `Act I · Slides (${draft.slides.length})`], ['vault', `Act II · Vault (${summary.faces})`], ['revisions', `Revisions (${server?.revisions?.length || 0})`]].map(([k, label]) => html`
          <button role="tab" aria-selected=${view === k} class=${`adm-tab ${view === k ? 'is-active' : ''}`} onClick=${() => setView(k)}>${label}</button>`)}
      </div>
      ${view === 'slides' && html`<${SlidesEditor} draft=${draft} setDraft=${setDraft} items=${items} byId=${byId} />`}
      ${view === 'vault' && html`<${VaultEditor} draft=${draft} setDraft=${setDraft} items=${items} byId=${byId} />`}
      ${view === 'revisions' && html`<${RevisionsList} revisions=${server?.revisions || []} currentRev=${server?.current?.rev} onLoad=${openRevision} onRestore=${restore} />`}
    </section>`;
}
