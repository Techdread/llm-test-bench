// Forge 3D simulation runtime 1.0.0 — the model half (spec 354 phase 3).
// DOM-free and three.js-free: it runs in Forge's Web Worker as well as the page.
// Import it in src/model/ as "forge3d-sim/model".
//
// A model is a world plus RULES. Each rule is one module with its own config
// section (config.rules.<id>) and its own invariants, so a change can be made to
// one rule at a time. defineModel() turns them into the model contract Forge
// checks: createModel, step, metrics, invariants, snapshot (+ inspect, done,
// apply, checkpoint, restore, rules).

export const MODEL_RUNTIME = 'forge3d-sim/1.0.0';

/** mulberry32 with its state in a plain object, so a snapshot carries it. */
export function createRng(seed = 1) {
  const rng = {
    s: (Number(seed) >>> 0) || 0x9e3779b9,
    next() {
      rng.s = (rng.s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(rng.s ^ (rng.s >>> 15), rng.s | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    range: (min, max) => min + (max - min) * rng.next(),
    int: (min, max) => Math.floor(min + (max - min + 1) * rng.next()),
    pick: list => list[Math.floor(rng.next() * list.length)],
    chance: p => rng.next() < p,
    /** A standard normal number (Box–Muller; two draws). */
    normal: (mean = 0, sd = 1) => { const u = 1 - rng.next(); const v = rng.next(); return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); },
  };
  return rng;
}

const isObject = v => v && typeof v === 'object' && !Array.isArray(v);
const stripMeta = value => (Array.isArray(value) ? value.map(stripMeta) : isObject(value)
  ? Object.fromEntries(Object.entries(value).filter(([k]) => !k.startsWith('$')).map(([k, v]) => [k, stripMeta(v)])) : value);

/** A rule's own config section: config.rules[id] (its $meta removed). */
export function ruleConfig(config, id) {
  return stripMeta(config?.rules?.[id] || {});
}
/** A rule runs unless its section says enabled: false. */
export const ruleEnabled = (config, id) => config?.rules?.[id]?.enabled !== false;

function checkRule(rule, i) {
  if (!rule || typeof rule !== 'object') throw new TypeError(`rule ${i} is not an object (export default { id, title, step(state, dt, ctx) })`);
  if (!/^[a-z][a-z0-9-]*$/.test(String(rule.id || ''))) throw new TypeError(`rule ${i} needs an id like "movement" (lower case, digits, dashes)`);
  if (typeof rule.step !== 'function') throw new TypeError(`rule "${rule.id}" needs step(state, dt, ctx)`);
}

/** Invariant results as [{ id, message, rule }]. A check returns true, or a string saying what is wrong. */
function runChecks(list, state, config, rule = null) {
  const out = [];
  for (const inv of list || []) {
    let r;
    try { r = inv.check(state, rule ? ruleConfig(config, rule) : config); } catch (error) { r = `threw: ${error?.message || error}`; }
    if (r === true || r === undefined || r === null) continue;
    out.push({ id: rule ? `${rule}/${inv.id}` : String(inv.id), message: r === false ? `${inv.id} does not hold` : String(r), ...(rule ? { rule } : {}) });
  }
  return out;
}

/**
 * The model contract from a world and its rules.
 * @param {{
 *   create(config, rng, seed): object|Promise<object>,   the world at step 0 (use rng, never Math.random)
 *   rules: Array<{ id, title?, step(state, dt, ctx), setup?(state, ctx), invariants?: [{ id, check(state, cfg) }] }>,
 *   metrics(state): Record<string, number>,
 *   snapshot?(state): object,       JSON-safe; default: the state without engine objects is not guessed — give one if the state holds a physics world
 *   invariants?: [{ id, check(state, config) }],
 *   inspect?(state, id), done?(state), apply?(state, action),
 *   checkpoint?(state): object, restore?(config, data): object,   both or neither: fast rewind
 *   stochastic?: boolean,
 * }} spec
 */
export function defineModel(spec) {
  if (typeof spec?.create !== 'function') throw new TypeError('defineModel needs create(config, rng, seed)');
  if (typeof spec.metrics !== 'function') throw new TypeError('defineModel needs metrics(state)');
  const rules = [...(spec.rules || [])];
  rules.forEach(checkRule);
  const ids = rules.map(r => r.id);
  const dup = ids.find((id, i) => ids.indexOf(id) !== i);
  if (dup) throw new TypeError(`two rules are called "${dup}"`);

  const ctxOf = (state, rule) => ({ rng: state.$.rng, cfg: ruleConfig(state.$.config, rule.id), config: state.$.config, t: state.$.t, steps: state.$.steps, rule: rule.id });
  const userSnapshot = spec.snapshot || (state => {
    const { $: _, ...rest } = state;
    return JSON.parse(JSON.stringify(rest));
  });

  async function createModel(config, seed = 1) {
    const rng = createRng(seed);
    const state = (await spec.create(config, rng, seed)) || {};
    Object.defineProperty(state, '$', { value: { config, rng, seed, steps: 0, t: 0 }, enumerable: false, writable: true });
    for (const rule of rules) if (ruleEnabled(config, rule.id) && rule.setup) await rule.setup(state, ctxOf(state, rule));
    return state;
  }
  function step(state, dt) {
    for (const rule of rules) if (ruleEnabled(state.$.config, rule.id)) rule.step(state, dt, ctxOf(state, rule));
    state.$.steps++;
    state.$.t = state.$.steps * dt;
  }
  const model = {
    runtime: MODEL_RUNTIME,
    stochastic: spec.stochastic !== false,
    rules: rules.map(r => ({ id: r.id, title: r.title || r.id, invariants: (r.invariants || []).map(i => i.id) })),
    createModel,
    step,
    metrics: state => spec.metrics(state),
    invariants: state => [
      ...runChecks(spec.invariants, state, state.$.config),
      ...rules.filter(r => ruleEnabled(state.$.config, r.id)).flatMap(r => runChecks(r.invariants, state, state.$.config, r.id)),
    ],
    snapshot: state => ({ steps: state.$.steps, rng: state.$.rng.s, world: userSnapshot(state) }),
    inspect: (state, id) => (spec.inspect ? spec.inspect(state, id) : null),
    done: state => (spec.done ? !!spec.done(state) : false),
    apply: (state, action) => (spec.apply ? spec.apply(state, action, { rng: state.$.rng, config: state.$.config }) : undefined),
    /** Which rules are on, for the page and Forge. */
    rulesOf: config => rules.map(r => ({ id: r.id, title: r.title || r.id, enabled: ruleEnabled(config, r.id) })),
  };
  if (typeof spec.checkpoint === 'function' && typeof spec.restore === 'function') {
    model.checkpoint = state => ({ steps: state.$.steps, t: state.$.t, rng: state.$.rng.s, data: spec.checkpoint(state) });
    model.restore = async (config, cp) => {
      const rng = createRng(1);
      rng.s = cp.rng;
      const state = (await spec.restore(config, cp.data, rng)) || {};
      Object.defineProperty(state, '$', { value: { config, rng, seed: null, steps: cp.steps, t: cp.t }, enumerable: false, writable: true });
      return state;
    };
  }
  return model;
}

/** The steps a model has taken, and its time, for any state from defineModel. */
export const stepsOf = state => state?.$?.steps ?? 0;
