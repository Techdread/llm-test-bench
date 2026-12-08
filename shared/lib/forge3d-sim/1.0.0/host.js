// Forge 3D simulation runtime 1.0.0 — the page (spec 354 phase 3).
//
// createSimulation() hosts a model (from defineModel, or any module with the model
// contract) and a three.js view. It owns everything the contract asks of a page:
//   - the fixed-step loop (accumulator, speed ×0.25–×64, interpolation alpha);
//   - checkpoints for rewind (when the model has checkpoint/restore; else replay);
//   - window.forgeSim, the bridge Forge's workbench and probes drive;
//   - the forge-tune/1 bridge (Forge's tuning panel: model values are cold — the
//     model is rebuilt from the same seed and replayed to the same step; values under
//     "view" are hot);
//   - cameras (presets, follow, free), picking and inspecting, overlays, and a panel
//     with the time bar, metrics with live plots, parameters, rules and the inspector.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TUNE_PROTOCOL, collectTunables, setTunable, configDiff } from './tune.js';
import { createOverlayManager } from './overlays.js';
import { createPanel } from './ui.js';

export const RUNTIME_VERSION = 'forge3d-sim/1.0.0';

const clone = value => JSON.parse(JSON.stringify(value));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sleep = () => new Promise(r => setTimeout(r, 0));
const vec = p => (Array.isArray(p) ? p : p && typeof p === 'object' ? [p.x, p.y, p.z] : null);

/**
 * @param {{
 *   id?: string, title?: string,
 *   model: object,                 the model module (import * as model from './model/model.js')
 *   view: { setup(ctx), update(ctx, state, alpha), capture?(ctx, state), pick?(ctx, state, x, y), positionOf?(ctx, state, id), teardown?(ctx) },
 *   config: object,                config/default.json (dt, seed, rules.<id>, view …)
 *   views?: Array<{ id, label?, kind?, position?: [x,y,z], target?: [x,y,z] }>,
 *   overlays?: Array<overlay>,     from trails(), vectors(), heatmap(), labels() or your own
 *   plot?: string[],               metrics plotted live (default: the first three)
 *   container?: HTMLElement, panel?: boolean, checkpointEvery?: number (model seconds)
 * }} options
 */
export async function createSimulation(options) {
  const {
    id = 'simulation', title = '', model, view, views: viewList = [], overlays: overlayList = [],
    plot = null, container = document.body, panel: showPanel = true, checkpointEvery = 1, maxCheckpoints = 600,
  } = options;
  if (!model || typeof model.createModel !== 'function' || typeof model.step !== 'function') throw new TypeError('createSimulation needs the model module (createModel, step, metrics, invariants, snapshot)');
  if (!view || typeof view.setup !== 'function' || typeof view.update !== 'function') throw new TypeError('createSimulation needs a view { setup(ctx), update(ctx, state, alpha) }');
  const defaults = clone(options.config || {});
  let config = clone(defaults);
  const dt = Number(config.dt);
  if (!(dt > 0)) throw new TypeError('config.dt (the fixed model step in seconds) is missing');
  let seed = Number.isFinite(Number(options.seed)) ? Number(options.seed) : Number.isFinite(Number(config.seed)) ? Number(config.seed) : 1;

  // ── three.js ──
  const stage = document.createElement('div');
  stage.className = 'f3s-stage';
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2));
  stage.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 5000);
  camera.position.set(10, 10, 10);
  const controls = new OrbitControls(camera, renderer.domElement);
  const overlayRoot = new THREE.Group();
  overlayRoot.name = 'overlays';

  // ── the model ──
  let state = null;
  let steps = 0;
  let playing = true;
  let speed = 1;
  let acc = 0;
  let last = null;
  let busy = false;
  let following = null;
  let selected = null;
  let currentView = null;
  let checkpoints = [];
  const stepsPerCheckpoint = Math.max(1, Math.round(checkpointEvery / dt));
  const ctx = {
    THREE, scene, camera, renderer, controls, container, shared: {},
    get config() { return config; }, get view() { return config.view || {}; }, get state() { return state; },
    get steps() { return steps; }, get t() { return steps * dt; }, dt,
  };

  const overlays = createOverlayManager(ctx, overlayRoot, overlayList);
  ctx.overlays = overlays;
  const stepsOfState = () => (state?.$?.steps ?? steps);

  async function buildModel() {
    state = await model.createModel(clone(config), seed);
    steps = 0; acc = 0;
    checkpoints = model.checkpoint ? [{ steps: 0, cp: model.checkpoint(state) }] : [];
    overlays.reset();
    ui?.plotReset();
  }
  function setupView() {
    for (const child of [...scene.children]) { if (child !== overlayRoot) scene.remove(child); }
    scene.add(overlayRoot);
    const extra = view.setup(ctx) || {};
    ctx.viewApi = extra;
    overlays.build();
  }
  function advanceOne() {
    view.capture?.(ctx, state);
    model.step(state, dt);
    steps++;
    if (model.checkpoint && steps % stepsPerCheckpoint === 0) {
      checkpoints.push({ steps, cp: model.checkpoint(state) });
      if (checkpoints.length > maxCheckpoints) checkpoints = checkpoints.filter((c, i) => i === 0 || i % 2 === 1);   // thin out, keep step 0
    }
    overlays.step(state);
  }
  function draw(alpha = 1) {
    if (following != null) {
      const p = positionOf(following);
      if (p) { controls.target.set(p[0], p[1], p[2]); }
    }
    controls.update();
    view.update(ctx, state, alpha);
    overlays.update(state, alpha);
    renderer.render(scene, camera);
    ui?.frame();
  }
  function positionOf(entity) {
    try {
      const p = ctx.viewApi?.positionOf?.(ctx, state, entity) ?? view.positionOf?.(ctx, state, entity) ?? model.inspect?.(state, entity)?.position;
      return vec(p);
    } catch { return null; }
  }

  /** Step to exactly `target`: forward from here, or from the nearest checkpoint (else from the start). */
  async function seekStep(target) {
    const goal = Math.max(0, Math.round(Number(target) || 0));
    busy = true;
    try {
      if (goal < steps) {
        const cp = [...checkpoints].reverse().find(c => c.steps <= goal);
        if (cp && model.restore) {
          state = await model.restore(clone(config), cp.cp);
          steps = cp.steps;
        } else {
          state = await model.createModel(clone(config), seed);
          steps = 0;
        }
        overlays.reset();
      }
      while (steps < goal) {
        const end = Math.min(goal, steps + 2000);
        while (steps < end) advanceOne();
        if (steps < goal) await sleep();
      }
      acc = 0;
      view.capture?.(ctx, state);
      draw(1);
    } finally { busy = false; }
    return steps;
  }

  async function reset({ seed: nextSeed, config: nextConfig } = {}) {
    busy = true;
    try {
      if (nextSeed != null && Number.isFinite(Number(nextSeed))) seed = Number(nextSeed);
      const changed = nextConfig && !same(nextConfig, config);
      if (changed) config = clone(nextConfig);
      await buildModel();
      if (changed) setupView();
      view.capture?.(ctx, state);
      draw(1);
    } finally { busy = false; }
  }

  /** A config change from the panel or Forge: view.* is applied at once; anything else rebuilds the model and replays to the same step. */
  async function setValue(path, value) {
    const next = clone(config);
    const result = setTunable(next, path, value);
    if (!result.ok) return result;
    const hot = path.startsWith('view.');
    if (hot) { config = next; draw(1); return { ...result, hot: true }; }
    const at = steps;
    await reset({ config: next });
    await seekStep(at);
    return { ...result, hot: false };
  }
  const rulesList = () => (typeof model.rulesOf === 'function' ? model.rulesOf(config) : (model.rules || []).map(r => ({ ...r, enabled: config.rules?.[r.id]?.enabled !== false })));
  async function setRuleEnabled(rule, on) {
    if (!rulesList().some(r => r.id === rule)) return false;
    const next = clone(config);
    next.rules ||= {};
    next.rules[rule] ||= {};
    next.rules[rule].enabled = !!on;
    const at = steps;
    await reset({ config: next });
    await seekStep(at);
    return true;
  }

  // ── cameras ──
  const presets = viewList.length ? viewList.map(v => ({ ...v })) : [{ id: 'overview', label: 'Overview', kind: 'orbit' }, { id: 'top', label: 'Top', kind: 'top-down' }];
  if (!presets.some(v => v.id === 'free')) presets.push({ id: 'free', label: 'Free', kind: 'free' });
  function sceneBounds() {
    const box = new THREE.Box3();
    for (const child of scene.children) if (child !== overlayRoot) box.expandByObject(child);
    return box.isEmpty() ? new THREE.Box3(new THREE.Vector3(-5, 0, -5), new THREE.Vector3(5, 5, 5)) : box;
  }
  function setView(viewId) {
    const v = presets.find(x => x.id === viewId);
    if (!v) return false;
    currentView = v.id;
    following = v.kind === 'follow-entity' ? (selected ?? following) : null;
    if (v.kind === 'free') { controls.enabled = true; return true; }
    const box = sceneBounds();
    const centre = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3()).length() || 10;
    const target = v.target || [centre.x, centre.y, centre.z];
    const position = v.position || (v.kind === 'top-down'
      ? [centre.x, centre.y + size * 1.1, centre.z + 0.001]
      : [centre.x + size * 0.7, centre.y + size * 0.55, centre.z + size * 0.7]);
    camera.position.set(...position);
    controls.target.set(...target);
    controls.update();
    camera.updateMatrixWorld();
    return true;
  }

  // ── picking ──
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function entityOf(hit) {
    for (let o = hit.object; o; o = o.parent) {
      const ud = o.userData || {};
      if (o.isInstancedMesh && hit.instanceId != null && ud.entityIds) return typeof ud.entityIds === 'function' ? ud.entityIds(hit.instanceId, state) : ud.entityIds[hit.instanceId];
      if (ud.entityId != null) return ud.entityId;
    }
    return null;
  }
  function pick(x, y) {
    if (ctx.viewApi?.pick) return ctx.viewApi.pick(ctx, state, x, y) ?? null;
    if (view.pick) return view.pick(ctx, state, x, y) ?? null;
    camera.updateMatrixWorld();
    ndc.set(x * 2 - 1, -(y * 2 - 1));
    raycaster.setFromCamera(ndc, camera);
    scene.traverse(o => { if (o.isInstancedMesh) o.computeBoundingSphere(); });   // instances move; the cached sphere is stale
    for (const hit of raycaster.intersectObjects(scene.children.filter(c => c !== overlayRoot), true)) {
      const entity = entityOf(hit);
      if (entity != null) return entity;
    }
    return null;
  }
  const inspect = entity => (entity == null ? null : model.inspect?.(state, entity) ?? null);

  // ── layout, panel ──
  const ui = showPanel ? createPanel({
    title, container, stage, presets, overlays, plot,
    get: () => ({ steps, dt, t: steps * dt, playing, speed, seed, config, metrics: safeMetrics(), selected, inspected: inspect(selected), rules: rulesList(), tunables: tunables() }),
    act: {
      play: () => { playing = true; }, pause: () => { playing = false; }, toggle: () => { playing = !playing; },
      step: n => { playing = false; stepN(n); }, back: s => seekStep(steps - Math.round(s / dt)), restart: () => seekStep(0),
      speed: x => { speed = x; }, reset: s => reset({ seed: s }), view: setView, overlay: (o, on) => overlays.set(o, on),
      set: setValue, rule: setRuleEnabled, follow: entity => { following = entity; }, deselect: () => { selected = null; },
    },
  }) : null;
  if (!ui) container.append(stage);
  function safeMetrics() { try { return state ? model.metrics(state) : {}; } catch (error) { return { error: error.message }; } }
  function tunables() { return collectTunables(config).filter(t => t.path !== 'dt' && t.path !== 'seed'); }
  function stepN(n) { for (let i = 0; i < Math.max(1, Math.round(n)); i++) advanceOne(); acc = 0; view.capture?.(ctx, state); draw(1); }
  function resize() {
    const w = Math.max(1, stage.clientWidth); const h = Math.max(1, stage.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(stage);
  addEventListener('resize', resize);
  let down = null;
  renderer.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('click', e => {
    if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;   // a drag of the camera, not a click
    const r = renderer.domElement.getBoundingClientRect();
    selected = pick((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    ui?.frame(true);
  });
  addEventListener('keydown', e => { if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || '')) { e.preventDefault(); playing = !playing; } });

  await buildModel();
  setupView();
  resize();
  setView(presets[0].id);
  view.capture?.(ctx, state);

  renderer.setAnimationLoop(now => {
    const frame = last == null ? 0 : Math.min(Math.max(0, (now - last) / 1000), 0.25);
    last = now;
    if (playing && !busy) {
      acc += frame * speed;
      const max = Math.max(8, Math.ceil(4 * speed));
      let n = 0;
      while (acc >= dt && n < max) { advanceOne(); acc -= dt; n++; }
      if (n === max) acc = Math.min(acc, dt);
    }
    draw(playing && !busy ? acc / dt : 1);
  });

  // ── window.forgeSim ──
  const sim = {
    version: 1,
    runtime: RUNTIME_VERSION,
    id, dt,
    get steps() { return steps; },
    get seed() { return seed; },
    get config() { return config; },
    get playing() { return playing; },
    get speed() { return speed; },
    get state() { return state; },
    snapshot: () => model.snapshot(state),
    metrics: () => model.metrics(state),
    play() { playing = true; },
    pause() { playing = false; },
    stepOnce(n = 1) { playing = false; stepN(n); },
    setSpeed(x) { speed = Math.max(0.25, Math.min(64, Number(x) || 1)); },
    reset,
    seekStep,
    get views() { return presets.map(v => ({ id: v.id, label: v.label || v.id })); },
    setView,
    follow(entity) { following = entity ?? null; },
    get overlays() { return overlays.list(); },
    setOverlay: (o, on) => overlays.set(o, on),
    pick,
    inspect,
    get rules() { return rulesList(); },
    setRuleEnabled,
    setValue,
    get checkpoints() { return checkpoints.length; },
  };
  globalThis.forgeSim = sim;
  startTuneBridge({ id, sim, defaults, getConfig: () => config, tunables, setValue, setRuleEnabled, rulesList, stepN });
  return sim;
}

function startTuneBridge({ id, sim, defaults, getConfig, tunables, setValue, setRuleEnabled, rulesList, stepN }) {
  const parent = globalThis.parent;
  if (!parent || parent === globalThis) return;
  const post = (type, data = {}, msgId = undefined) => {
    try { parent.postMessage({ protocol: TUNE_PROTOCOL, type, id: msgId, game: id, ...data }, '*'); } catch { /* parent gone */ }
  };
  const describe = () => ({
    simulation: id, runtime: sim.runtime, version: 1, frame: sim.steps,
    tunables: tunables().map(t => ({ ...t, hot: t.path.startsWith('view.') })),
    mechanics: rulesList().map(r => ({ id: r.id, title: r.title, enabled: r.enabled })),
    supports: { snapshot: false, record: false, rules: true }, actions: {},
  });
  const handlers = {
    hello: () => { post('hello', describe()); },
    'config.get': () => ({ type: 'config', data: { config: getConfig(), changed: configDiff(defaults, getConfig()) } }),
    set: async msg => {
      const result = await setValue(msg.path, msg.value);
      return result.ok ? { type: 'ack', data: { path: result.path, value: result.value, hot: result.hot } } : { type: 'error', data: { reason: result.reason } };
    },
    pause: () => { sim.pause(); return { type: 'ack' }; },
    resume: () => { sim.play(); return { type: 'ack' }; },
    step: msg => { stepN(Math.max(1, Math.min(6000, msg.steps | 0 || 1))); return { type: 'ack', data: { frame: sim.steps } }; },
    'mechanic.toggle': async msg => ((await setRuleEnabled(msg.mechanic, msg.enabled !== false))
      ? { type: 'ack', data: { mechanics: rulesList() } } : { type: 'error', data: { reason: `no rule "${msg.mechanic}"` } }),
  };
  addEventListener('message', event => {
    if (event.source !== parent) return;
    const msg = event.data;
    if (!msg || msg.protocol !== TUNE_PROTOCOL) return;
    if (!handlers[msg.type]) { post('error', { reason: `${msg.type} is not supported by ${RUNTIME_VERSION}` }, msg.id); return; }
    Promise.resolve().then(() => handlers[msg.type](msg))
      .then(reply => { if (reply) post(reply.type, reply.data, msg.id); })
      .catch(error => post('error', { reason: String(error?.message || error) }, msg.id));
  });
  post('hello', describe());
}
