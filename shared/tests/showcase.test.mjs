import test from 'node:test';
import assert from 'node:assert/strict';

import { listShowcaseItems, loadShowcaseItem, resolveShowcaseRoute, showcaseBackHref, showcaseFramed, showcaseIdFromHash } from '../services/showcase.js';

// A fetch stub that answers from a url -> body map and records what was asked.
function stubFetch(routes) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (!(url in routes)) return { ok: false, status: 404, json: async () => ({}) };
    const body = routes[url];
    if (body instanceof Error) throw body;
    return { ok: true, status: 200, json: async () => body };
  };
  return { fetchImpl, calls };
}

const payload = (code) => ({ id: 'tetris', bench: 'prompt-gallery', title: 'Tetris', prompt: 'p', code });

test('showcase routes are recognised and anything else is not', () => {
  assert.equal(showcaseIdFromHash('#/showcase/lava-planet'), 'lava-planet');
  assert.equal(showcaseIdFromHash('#/create'), '');
  assert.equal(showcaseIdFromHash('#/showcase/../x'), '');
});

test('the public build asks the backend first', async () => {
  const { fetchImpl, calls } = stubFetch({ '../api/showcase/tetris': payload('live') });
  const item = await loadShowcaseItem('tetris', { useApi: true, fetchImpl });
  assert.equal(item.code, 'live');
  assert.deepEqual(calls, ['../api/showcase/tetris']);
});

test('the baked-in file is the fallback when the backend is missing, down or unaware', async () => {
  const baked = { '../_showcase/tetris.json': payload('baked') };
  for (const api of [{}, { '../api/showcase/tetris': new Error('offline') }, { '../api/showcase/tetris': { error: 'x' } }]) {
    const { fetchImpl, calls } = stubFetch({ ...baked, ...api });
    const item = await loadShowcaseItem('tetris', { useApi: true, fetchImpl });
    assert.equal(item.code, 'baked');
    assert.deepEqual(calls, ['../api/showcase/tetris', '../_showcase/tetris.json']);
  }
});

test('the private hub never asks a backend it does not have', async () => {
  const { fetchImpl, calls } = stubFetch({});
  assert.equal(await loadShowcaseItem('tetris', { fetchImpl }), null); // node: no document => private hub
  assert.deepEqual(calls, ['../_showcase/tetris.json']);
});

// resolveShowcaseRoute reads and writes location.hash; give it a stand-in.
async function withHash(hash, fn) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'location');
  const saved = globalThis.location;
  globalThis.location = { hash };
  try { return await fn(globalThis.location); } finally {
    if (had) globalThis.location = saved; else delete globalThis.location;
  }
}

test('a showcase link resolves to its item and keeps the permalink', async () => {
  const { fetchImpl } = stubFetch({ '../_showcase/tetris.json': payload('baked') });
  await withHash('#/showcase/tetris', async (location) => {
    const found = await resolveShowcaseRoute({ fetchImpl });
    assert.equal(found.id, 'tetris');
    assert.equal(found.item.code, 'baked');
    assert.equal(location.hash, '#/showcase/tetris');
  });
});

test('an unknown showcase id moves the app to Create', async () => {
  const { fetchImpl } = stubFetch({});
  await withHash('#/showcase/nope', async (location) => {
    assert.equal(await resolveShowcaseRoute({ fetchImpl }), null);
    assert.equal(location.hash, '#/create');
  });
});

test('other routes are left alone and fetch nothing', async () => {
  const { fetchImpl, calls } = stubFetch({});
  await withHash('#/gallery', async (location) => {
    assert.equal(await resolveShowcaseRoute({ fetchImpl }), null);
    assert.equal(location.hash, '#/gallery');
    assert.deepEqual(calls, []);
  });
});

test('the back link returns to the tile on the showcase page', () => {
  assert.equal(showcaseBackHref('mini-planet'), '../showcase.html#mini-planet');
  assert.equal(showcaseBackHref(''), '../showcase.html');
});

test('the gallery lists one bench from the backend, with posters chosen in admin', async () => {
  const { fetchImpl, calls } = stubFetch({ '../api/showcase': { showcase: [
    { id: 'a', bench: 'prompt-gallery', posterUrl: 'https://media.example/a.jpg' },
    { id: 'b', bench: 'svg-benchmark', artUrl: '_showcase/b.svg' },
    { id: 'c', bench: 'prompt-gallery', posterUrl: 'api/posters/c.jpg' },
  ] } });
  const items = await listShowcaseItems({ bench: 'prompt-gallery', useApi: true, fetchImpl });
  assert.deepEqual(items.map(it => [it.id, it.posterUrl]), [['a', 'https://media.example/a.jpg'], ['c', '../api/posters/c.jpg']]);
  assert.deepEqual(calls, ['../api/showcase']);
});

test('without the backend the baked index supplies the posters', async () => {
  const { fetchImpl } = stubFetch({ '../_showcase/index.json': { showcase: [
    { id: 'a', bench: 'prompt-gallery', poster: 'a.jpg' },
    { id: 'b', bench: 'svg-benchmark', ext: '.svg' },
  ] } });
  const all = await listShowcaseItems({ useApi: true, fetchImpl });
  assert.deepEqual(all.map(it => [it.id, it.posterUrl, it.artUrl]), [['a', '../_showcase/a.jpg', ''], ['b', '', '../_showcase/b.svg']]);
  assert.deepEqual(await listShowcaseItems({ fetchImpl: stubFetch({}).fetchImpl }), []);
});

test('only the HoloDeck frame flag turns on the framed player', () => {
  assert.equal(showcaseFramed('?frame=holodeck'), true);
  assert.equal(showcaseFramed('?x=1&frame=holodeck'), true);
  for (const other of ['', '?frame=1', '?frame=HoloDeck', '?holodeck']) assert.equal(showcaseFramed(other), false, other);
});
