// Forge 3D animation runtime — seeded randomness and simulations you can seek.
// DOM-free and three.js-free.
//
// renderAt(t) must depend only on t. Closed-form motion (sin, easing, keyframes)
// needs nothing more. Anything SIMULATED (particles, flocks, springs, physics) is
// stepped from t = 0 with a fixed step; createStepper caches a checkpoint every
// `checkpointEvery` seconds, so seeking backwards replays from the nearest one.

/** mulberry32: a seeded generator of numbers in [0, 1). Same seed, same sequence. */
export function createRng(seed = 1) {
  let a = (Number(seed) >>> 0) || 0x9e3779b9;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return Object.assign(next, {
    range: (min, max) => min + (max - min) * next(),
    int: (min, max) => Math.floor(min + (max - min + 1) * next()),
    pick: list => list[Math.floor(next() * list.length)],
    sign: () => (next() < 0.5 ? -1 : 1),
  });
}

/** A number in [0, 1) from integers, with no state: hash(i), hash(i, j) … (for "random" per particle). */
export function hash(...values) {
  let h = 0x811c9dc5;
  for (const v of values) {
    h = Math.imul(h ^ (Math.floor(v) | 0), 0x01000193);
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995);
    h ^= h >>> 15;
  }
  return (h >>> 0) / 4294967296;
}

/**
 * A simulation that can be asked for any time, in any order.
 *   const sim = createStepper({ init: () => ({ x: 0, v: 1 }), step: (s, dt, t) => { s.x += s.v * dt; } });
 *   sim.at(4.2)   // the state at 4.2 s (stepped from the nearest checkpoint)
 * `init()` makes the state at t = 0 (use a seeded rng inside, never Math.random).
 * `step(state, dt, t)` advances it IN PLACE by dt from time t.
 * `clone(state)` copies a state (structuredClone by default; pass one for typed arrays in objects with methods).
 */
export function createStepper({ init, step, dt = 1 / 60, checkpointEvery = 1, clone = s => structuredClone(s), maxTime = 3600 }) {
  if (typeof init !== 'function' || typeof step !== 'function') throw new TypeError('createStepper needs init() and step(state, dt, t)');
  const stepsPerCheckpoint = Math.max(1, Math.round(checkpointEvery / dt));
  const checkpoints = [clone(init())];   // checkpoints[k] = the state after k * stepsPerCheckpoint steps
  let current = null;                    // { n, state } the last state handed out
  const stepsAt = t => Math.max(0, Math.min(Math.round(maxTime / dt), Math.floor((Number(t) || 0) / dt + 1e-9)));
  function advance(state, from, to) {
    for (let n = from; n < to; n++) {
      step(state, dt, n * dt);
      const k = (n + 1) / stepsPerCheckpoint;
      if (Number.isInteger(k) && k === checkpoints.length) checkpoints.push(clone(state));
    }
    return state;
  }
  return {
    dt,
    /** The state at time t. Do not modify it: it may be the cached one. */
    at(t) {
      const n = stepsAt(t);
      if (current && current.n === n) return current.state;
      if (current && current.n < n && n - current.n < stepsPerCheckpoint * 2) {
        advance(current.state, current.n, n);
        current.n = n;
        return current.state;
      }
      const k = Math.min(Math.floor(n / stepsPerCheckpoint), checkpoints.length - 1);
      const state = clone(checkpoints[k]);
      advance(state, k * stepsPerCheckpoint, n);
      current = { n, state };
      return state;
    },
    /** How many checkpoints are cached (for tests and the debug overlay). */
    get checkpoints() { return checkpoints.length; },
  };
}
