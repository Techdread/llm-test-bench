// Forge 3D animation runtime — createAnimation() (spec 353 phase 3). See CONTRACT.md.
//
// One call turns a timeline (src/timeline.json) and shot modules (src/shots/*.js)
// into a page that keeps the time contract: window.forgeAnimation with renderAt(t),
// the player, transitions between shots, look values over the forge-tune/1 bridge,
// and shots that can be switched off to see the film without them.

import * as THREE from 'three';
import { validateTimeline, layoutTimeline, shotsAt, shotMarkers } from './timeline.js';
import { createRng, hash, createStepper } from './simulate.js';
import { TUNE_PROTOCOL, collectTunables, setTunable, configDiff } from './tune.js';
import { createPlayer } from './player.js';

export const RUNTIME_VERSION = '1.0.0';
const TRANSITION_CODES = { crossfade: 1, wipe: 2, dip: 3 };

function aspectRatio(aspect) {
  if (typeof aspect === 'number' && aspect > 0) return aspect;
  const m = /^\s*(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)\s*$/.exec(String(aspect || ''));
  return m ? Number(m[1]) / Number(m[2]) : 16 / 9;
}

function mixer() {
  const material = new THREE.ShaderMaterial({
    uniforms: { a: { value: null }, b: { value: null }, amount: { value: 0 }, kind: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    // The inputs are copies of the finished picture, so they pass through unconverted.
    fragmentShader: `uniform sampler2D a; uniform sampler2D b; uniform float amount; uniform int kind; varying vec2 vUv;
      void main() {
        vec4 ca = texture2D(a, vUv); vec4 cb = texture2D(b, vUv); vec4 c;
        if (kind == 1) c = mix(ca, cb, amount);
        else if (kind == 2) c = mix(cb, ca, smoothstep(amount - 0.015, amount + 0.015, vUv.x));
        else c = amount < 0.5 ? ca * (1.0 - amount * 2.0) : cb * ((amount - 0.5) * 2.0);
        gl_FragColor = vec4(c.rgb, 1.0);
      }`,
    depthTest: false, depthWrite: false, toneMapped: false,
  });
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
  return { scene, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), material };
}

/**
 * @param {object} options see CONTRACT.md section 2
 * @returns {Promise<object>} window.forgeAnimation (also set on window)
 */
export async function createAnimation(options = {}) {
  const {
    id, title = id, timeline, shots: modules = [], look = {}, fps = 30, aspect = '16:9', seed = 1,
    audio = null, render: renderHook = null, setup: sharedSetup = null, markers: extraMarkers = [],
    player = true, container = document.body,
  } = options;
  const problems = validateTimeline(timeline);
  const byId = new Map(modules.map(m => [m?.id, m]));
  for (const shot of timeline?.shots || []) {
    const m = byId.get(shot.id);
    if (!m) problems.push(`no shot module with id "${shot.id}" (export default { id: '${shot.id}', setup, renderAt } from src/shots/${shot.id}.js)`);
    else if (typeof m.setup !== 'function' || typeof m.renderAt !== 'function') problems.push(`shot "${shot.id}" needs setup(ctx, shot) and renderAt(ctx, t, stage, shot)`);
  }
  if (problems.length) throw new Error(`createAnimation: ${problems.join('; ')}`);
  for (const m of modules) if (!(timeline.shots || []).some(s => s.id === m.id)) console.warn(`[forge3d-anim] shot module "${m.id}" is not in the timeline`);

  const ratio = aspectRatio(aspect);
  const renderer = options.renderer || new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  const defaults = structuredClone(look);
  const disabled = new Set();
  let layout = layoutTimeline(timeline, { disabled: [] });
  let lastT = 0;
  const titles = Object.fromEntries(modules.map(m => [m.id, m.title || m.id]));

  const ctx = {
    THREE, renderer, look, fps, seed, aspect: ratio, width: 0, height: 0,
    rng: (s = seed) => createRng(s), hash, createStepper,
    shared: {},          // anything setup() builds for every shot: rigs, materials, characters
    get time() { return lastT; },
  };
  await sharedSetup?.(ctx);

  const stages = new Map();
  const setupShot = async shot => {
    const info = { id: shot.id, length: shot.length, title: titles[shot.id] };
    const stage = await byId.get(shot.id).setup(ctx, info);
    if (!stage?.scene?.isScene || !stage?.camera?.isCamera) throw new Error(`shot "${shot.id}": setup must return { scene, camera } (a THREE.Scene and a THREE.Camera)`);
    stages.set(shot.id, { module: byId.get(shot.id), stage, info });
  };
  const setupAll = async () => { for (const shot of timeline.shots) await setupShot(shot); };
  const teardownAll = () => {
    for (const { module, stage } of stages.values()) { try { module.teardown?.(ctx, stage); } catch (error) { console.error(`[forge3d-anim] teardown of "${module.id}" failed`, error); } }
    stages.clear();
  };
  await setupAll();

  // ── drawing ──
  const mix = mixer();
  let copies = null;
  const size = new THREE.Vector2();
  const copyTextures = () => {
    renderer.getDrawingBufferSize(size);
    if (!copies || copies.w !== size.x || copies.h !== size.y) {
      copies?.a.dispose(); copies?.b.dispose();
      copies = { w: size.x, h: size.y, a: new THREE.FramebufferTexture(size.x, size.y), b: new THREE.FramebufferTexture(size.x, size.y) };
    }
    return copies;
  };
  const drawShot = ({ id, local }) => {
    const s = stages.get(id);
    s.module.renderAt(ctx, local, s.stage, s.info);
    const { scene, camera } = s.stage;
    if (camera.isPerspectiveCamera && Math.abs(camera.aspect - ratio) > 1e-6) { camera.aspect = ratio; camera.updateProjectionMatrix(); }
    renderer.setRenderTarget(null);
    if (s.module.render) s.module.render(ctx, s.stage);
    else if (renderHook) renderHook(ctx, scene, camera, s.stage);
    else renderer.render(scene, camera);
  };
  const renderAt = t => {
    lastT = Number(t) || 0;
    const at = shotsAt(layout, lastT);
    if (!at) { renderer.setRenderTarget(null); renderer.clear(); return; }
    if (!at.b) { drawShot(at.a); return; }
    const tex = copyTextures();
    drawShot(at.a);
    renderer.copyFramebufferToTexture(tex.a);
    drawShot(at.b);
    renderer.copyFramebufferToTexture(tex.b);
    const u = mix.material.uniforms;
    u.a.value = tex.a; u.b.value = tex.b; u.amount.value = at.mix; u.kind.value = TRANSITION_CODES[at.type] || 1;
    renderer.setRenderTarget(null);
    renderer.render(mix.scene, mix.camera);
  };
  const setSize = (w, h, pixelRatio = 1) => {
    const width = Math.max(1, Math.min(w, h * ratio));
    const height = Math.max(1, width / ratio);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(Math.round(width), Math.round(height));
    ctx.width = Math.round(width); ctx.height = Math.round(height);
    for (const s of stages.values()) s.module.resize?.(ctx, s.stage, s.info);
  };

  // ── the soundtrack (whole timeline, rendered offline; cached per sample rate) ──
  const soundtracks = new Map();
  const audioApi = audio ? {
    render(sampleRate = 48000) {
      if (!soundtracks.has(sampleRate)) soundtracks.set(sampleRate, Promise.resolve(audio(sampleRate, ctx, layoutTimeline(timeline))));
      return soundtracks.get(sampleRate);
    },
  } : null;

  // ── shots on and off (a viewing aid: the soundtrack keeps the full timeline) ──
  let playerApi = null;
  const shotList = () => {
    const on = new Map(layout.shots.map(s => [s.id, s]));
    return timeline.shots.map(s => ({ id: s.id, title: titles[s.id], length: s.length, enabled: !disabled.has(s.id), start: on.get(s.id)?.start ?? null, end: on.get(s.id)?.end ?? null, transition: on.get(s.id)?.transition || null }));
  };
  const setShotEnabled = (shotId, enabled = true) => {
    if (!timeline.shots.some(s => s.id === shotId)) return false;
    if (enabled) disabled.delete(shotId); else disabled.add(shotId);
    if (disabled.size >= timeline.shots.length) { disabled.delete(shotId); return false; }
    layout = layoutTimeline(timeline, { disabled: [...disabled] });
    playerApi?.refresh();
    renderAt(Math.min(lastT, layout.duration));
    return true;
  };

  const animation = {
    version: 1,
    runtime: `forge3d-anim/${RUNTIME_VERSION}`,
    id, title,
    get duration() { return layout.duration; },
    loopLength: null,
    fps,
    get markers() { return [...shotMarkers(layout, titles), ...extraMarkers].sort((a, b) => a.t - b.t); },
    async ready() {},
    renderAt,
    setSize,
    audio: audioApi,
    get shots() { return shotList(); },
    setShotEnabled,
    get look() { return look; },
  };
  if (options.loop) Object.defineProperties(animation, { duration: { get: () => Infinity }, loopLength: { get: () => layout.duration } });

  // ── forge-tune/1: look values from Forge's tuning panel ──
  startBridge({ id, animation, look, defaults, ctx, renderAt, setShotEnabled, shotList, resetup: async () => { teardownAll(); await setupAll(); } });

  globalThis.forgeAnimation = animation;
  if (player) {
    renderAt(0);
    playerApi = createPlayer(animation, { container, canvas: renderer.domElement });
  } else if (!renderer.domElement.isConnected) container.append(renderer.domElement);
  return animation;
}

function startBridge({ id, animation, look, defaults, ctx, renderAt, setShotEnabled, shotList, resetup }) {
  const parent = globalThis.parent;
  if (!parent || parent === globalThis) return;
  const post = (type, data = {}, msgId = undefined) => {
    try { parent.postMessage({ protocol: TUNE_PROTOCOL, type, id: msgId, game: id, ...data }, '*'); } catch { /* parent gone */ }
  };
  const describe = () => ({
    animation: id, runtime: animation.runtime, version: 1, frame: Math.round(ctx.time * animation.fps), t: ctx.time,
    tunables: collectTunables(look), mechanics: [], shots: shotList(),
    supports: { snapshot: false, record: false, shots: true }, actions: {},
  });
  const handlers = {
    hello: () => { post('hello', describe()); },
    'config.get': () => ({ type: 'config', data: { config: look, changed: configDiff(defaults, look) } }),
    set: async msg => {
      const result = setTunable(look, msg.path, msg.value);
      if (!result.ok) return { type: 'error', data: { reason: result.reason } };
      if (!result.hot) await resetup();
      renderAt(ctx.time);
      return { type: 'ack', data: { path: result.path, value: result.value, hot: result.hot } };
    },
    'shot.toggle': msg => (setShotEnabled(msg.shot, msg.enabled !== false)
      ? { type: 'ack', data: { shots: shotList(), duration: animation.duration } }
      : { type: 'error', data: { reason: `cannot switch "${msg.shot}" ${msg.enabled === false ? 'off' : 'on'}` } }),
  };
  addEventListener('message', event => {
    if (event.source !== parent) return;
    const msg = event.data;
    if (!msg || msg.protocol !== TUNE_PROTOCOL || !handlers[msg.type]) return;
    Promise.resolve().then(() => handlers[msg.type](msg))
      .then(reply => { if (reply) post(reply.type, reply.data, msg.id); })
      .catch(error => post('error', { reason: String(error?.message || error) }, msg.id));
  });
  post('hello', describe());
}
