// Showcase tiles for the landing-page hero and the full showcase page.
//
// Items come from the showcase backend (GET api/showcase, spec 342: D1 + R2)
// and fall back to _showcase/index.json, which tools/build-public-mvp.mjs bakes
// into every build. With neither, every showcase panel simply stays hidden, so
// a build without a showcase degrades to the old single-column hero.
//
// Markup contract:
//   <div data-showcase-panel hidden>          shown once tiles exist
//     <span data-showcase-count></span>       "N hand-picked"
//     <div data-showcase-grid data-hero data-limit="6">
//                                             tiles; data-hero shows only items
//                                             flagged `hero` (all of them when
//                                             none are), spread over titles and
//                                             apps; data-limit caps them,
//                                             data-bench="<app>" shows one app only
//     <div data-showcase-filters>             optional bench filter chips
//     <span data-showcase-updated hidden>Updated <time></time></span>
//                                             the day the newest piece went up
//
// Every item keeps a stable `id` (also the tile's DOM id), so showcase.html#<id>
// is a shareable permalink — and future per-item voting can key on the same id.

const BENCH = {
  'prompt-gallery': { cls: 'pg', label: 'Prompt Gallery' },
  'p5-sketch-gallery': { cls: 'p5', label: 'p5 Sketch' },
  'svg-benchmark': { cls: 'svg', label: 'SVG Bench' },
  'game-forge-v2': { cls: 'gf', label: 'Game Forge' },
  'vr-forge': { cls: 'vr', label: 'VR Forge' },
};

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// "9/10" -> 0.9; unrated sorts last.
const ratingScore = (rating) => {
  const [got, max] = String(rating || '').split('/').map(Number);
  return got > 0 && max > 0 ? got / max : -1;
};

// `added` is the day a piece went up ("2026-12-31"). A piece is new for two weeks.
const DAY = 86_400_000;
const daysUp = (it) => (Date.now() - Date.parse(it.added)) / DAY;
const isNew = (it) => daysUp(it) < 14;
const newestFirst = (a, b) => String(b.added || '').localeCompare(String(a.added || ''));

function tile(it, i) {
  const bench = BENCH[it.bench] || { cls: 'pg', label: it.bench };
  const href = `${it.bench}/#/showcase/${encodeURIComponent(it.id)}`;
  const src = it.posterUrl || it.artUrl;
  return `
    <a class="showcase-tile ${bench.cls}" id="${esc(it.id)}" href="${esc(href)}" style="--d:${Math.min(i, 12) * 50}ms"
       aria-label="${esc(`${it.title} — ${bench.label}, ${it.note || 'unknown model'}${isNew(it) ? ', new' : ''}`)}">
      <span class="showcase-art"><img alt="" loading="lazy" decoding="async" src="${esc(src)}">
        <span class="showcase-chip">${esc(bench.label)}</span>
        ${it.rating ? `<span class="showcase-score" title="Maintainer rating">${esc(it.rating)}</span>` : ''}
      </span>
      <span class="showcase-meta">
        <span class="showcase-title">${esc(it.title)}</span>
        ${isNew(it) ? '<span class="showcase-new">New</span>' : ''}
        <span class="showcase-go" aria-hidden="true">&rarr;</span>
      </span>
      <span class="showcase-sub">${esc(it.note || '')}</span>
    </a>`;
}

// A short row shows more of the range when it is not the same prompt or the same
// app over and over: each title once, no more than a third of the tiles from any
// one app, in the order given. What that leaves out only fills empty places.
function spread(list, limit) {
  if (list.length <= limit) return list;
  const perApp = Math.ceil(limit / 3);
  const titles = new Set();
  const apps = {};
  const picked = [];
  const rest = [];
  for (const it of list) {
    if (titles.has(it.title) || (apps[it.bench] || 0) >= perApp) { rest.push(it); continue; }
    titles.add(it.title);
    apps[it.bench] = (apps[it.bench] || 0) + 1;
    picked.push(it);
  }
  const unseen = rest.filter((it) => !titles.has(it.title) && titles.add(it.title));
  return [...picked, ...unseen, ...rest.filter((it) => !unseen.includes(it))].slice(0, limit);
}

// The home page's row: the two newest pieces lead for as long as they are new,
// then the maintainer's own picks.
function landingRow(pool) {
  const picks = pool.some((it) => it.hero) ? pool.filter((it) => it.hero) : pool;
  const fresh = pool.filter(isNew).sort(newestFirst).slice(0, 2);
  return [...fresh, ...picks.filter((it) => !fresh.includes(it))];
}

async function fetchList(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const list = (await res.json()).showcase;
    return Array.isArray(list) && list.length ? list : null;
  } catch {
    return null;
  }
}

// The static index predates the backend: resolve its file names to URLs and
// treat its first six as the hero, which is what the build has always shown.
function fromStaticIndex(list) {
  return list.map((it, i) => ({
    ...it,
    // SVG submissions have no poster: the file itself is the artwork.
    posterUrl: it.poster ? `_showcase/${it.poster}` : '',
    artUrl: it.poster ? '' : `_showcase/${it.id}${it.ext || '.svg'}`,
    hero: i < 6,
  }));
}

async function loadItems() {
  const live = await fetchList('api/showcase');
  if (live) return live;
  const baked = await fetchList('_showcase/index.json');
  return baked ? fromStaticIndex(baked) : [];
}

function renderFilters(host, items, apply) {
  const counts = items.reduce((m, it) => (m[it.bench] = (m[it.bench] || 0) + 1, m), {});
  const chips = [['all', 'All', items.length],
    ...Object.keys(BENCH).filter((b) => counts[b]).map((b) => [b, BENCH[b].label, counts[b]])];
  host.innerHTML = chips.map(([key, label, n]) =>
    `<button type="button" class="filter-chip" data-bench="${esc(key)}" aria-pressed="${key === 'all'}">
       ${esc(label)} <span>${n}</span></button>`).join('');
  host.addEventListener('click', (e) => {
    const chip = e.target.closest('.filter-chip');
    if (!chip) return;
    for (const c of host.querySelectorAll('.filter-chip')) c.setAttribute('aria-pressed', String(c === chip));
    apply(chip.dataset.bench);
  });
}

async function render() {
  const panels = document.querySelectorAll('[data-showcase-panel]');
  if (!panels.length) return;
  let moved = false;
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
    window.addEventListener(type, () => { moved = true; }, { once: true, passive: true });
  }
  const items = await loadItems();
  if (!items.length) {
    for (const empty of document.querySelectorAll('.showcase-empty')) {
      empty.textContent = 'This build carries no showcase examples.';
    }
    return;
  }

  // Nothing new for two months: better no date than an old one.
  const newest = items.slice().sort(newestFirst)[0];
  for (const line of daysUp(newest) < 60 ? document.querySelectorAll('[data-showcase-updated]') : []) {
    const time = line.querySelector('time');
    time.dateTime = newest.added;
    time.textContent = new Date(newest.added).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    line.hidden = false;
  }

  for (const panel of panels) {
    const grid = panel.querySelector('[data-showcase-grid]');
    if (!grid) continue;
    const limit = Number(grid.dataset.limit) || Infinity;
    const heroOnly = 'hero' in grid.dataset;
    const sortSelect = panel.querySelector('[data-showcase-sort]');
    // data-bench pins a panel to one app (the write-up pages); it stays hidden
    // until that app has something published.
    const fixed = grid.dataset.bench || '';
    if (fixed && !items.some((it) => it.bench === fixed)) continue;
    let bench = fixed || 'all';

    const draw = () => {
      const pool = bench === 'all' ? items.slice() : items.filter((it) => it.bench === bench);
      let list = heroOnly ? landingRow(pool) : pool;
      if (sortSelect?.value === 'rating') list.sort((a, b) => ratingScore(b.rating) - ratingScore(a.rating));
      if (sortSelect?.value === 'newest') list.sort(newestFirst);
      list = heroOnly ? spread(list, limit) : list.slice(0, limit);
      grid.innerHTML = list.map(tile).join('');
      for (const count of panel.querySelectorAll('[data-showcase-count]')) {
        count.textContent = list.length < pool.length
          ? `${list.length} of ${pool.length} hand-picked`
          : `${pool.length} hand-picked`;
      }
    };

    const filters = panel.querySelector('[data-showcase-filters]');
    if (filters) renderFilters(filters, items, (b) => { bench = b; draw(); });
    sortSelect?.addEventListener('change', draw);
    draw();
    panel.hidden = false;
  }

  // Permalink: showcase.html#<id> scrolls to and highlights that tile, or the
  // one that has since taken its place.
  let target = null;
  try {
    const id = decodeURIComponent(location.hash.slice(1));
    if (id) target = document.getElementById(id) || document.getElementById(items.find((it) => it.replaces?.includes(id))?.id);
  } catch { /* malformed escape in the hash: no permalink */ }
  if (target?.classList.contains('showcase-tile')) {
    target.classList.add('is-target');
    // Instant, after layout: the page's smooth scroll-behavior gets cancelled
    // while the freshly inserted grid is still settling.
    requestAnimationFrame(() => target.scrollIntoView({ block: 'center', behavior: 'instant' }));
  } else if (target && !moved && performance.getEntriesByType('navigation')[0]?.type === 'navigate') {
    // Opened at a section from another page (/#about). The browser set off for
    // it before the tiles above it existed, so it would stop short: aim again,
    // unless the visitor has moved. Not 'instant': a jump during the page's
    // smooth scroll lands a few pixels off. Back and reload restore their own place.
    target.scrollIntoView();
  }
}

render();
