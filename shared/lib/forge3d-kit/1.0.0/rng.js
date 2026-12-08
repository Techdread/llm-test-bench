// Forge 3D kit — seeded random numbers (sfc32). Same seed, same sequence, on
// every machine: game code uses ctx.rng, never Math.random, so snapshots and
// replays reproduce exactly.

function seedWords(seed) {
  const text = String(seed);
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  const next = () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
  return [next(), next(), next(), next()];
}

export function createRng(seed = 1) {
  let a = 0, b = 0, c = 0, d = 0;
  function next() {
    const t0 = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t0) | 0;
    return (t0 >>> 0) / 4294967296;
  }
  function reseed(value) {
    [a, b, c, d] = seedWords(value);
    for (let i = 0; i < 15; i++) next();
  }
  reseed(seed);
  return {
    next,
    float: (min = 0, max = 1) => min + (max - min) * next(),
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    chance: p => next() < p,
    pick: list => list[Math.floor(next() * list.length)],
    sign: () => (next() < 0.5 ? -1 : 1),
    /** An independent stream derived from the current state (does not advance it). */
    fork: label => createRng(`${a >>> 0}:${b >>> 0}:${c >>> 0}:${d >>> 0}:${label}`),
    getState: () => [a >>> 0, b >>> 0, c >>> 0, d >>> 0],
    setState: state => { [a, b, c, d] = state.map(x => x | 0); },
    reseed,
  };
}
