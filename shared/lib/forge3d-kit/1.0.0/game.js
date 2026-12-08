// Forge 3D kit — createGame(): the core plus everything a PC game needs in the
// browser. See CONTRACT.md for the full contract.
//
//   import * as THREE from 'three';
//   import { createGame } from 'forge3d';
//   const game = await createGame({
//     id: 'tidewall', title: 'Tidewall', version: 1, config,
//     pointerLock: true,
//     setup(ctx) { … build ctx.scene, fill ctx.state … },
//     update(ctx, dt) { … fixed step: read ctx.input, change ctx.state … },
//     render(ctx, alpha) { … copy ctx.state into meshes, then ctx.renderer.render(ctx.scene, ctx.camera) … },
//     snapshot: { save: ctx => ctx.state, load: (ctx, s) => Object.assign(ctx.state, s) },
//   });

import * as THREE from 'three';
import { createAssets } from './assets.js';
import { createAudio } from './audio.js';
import { createGameCore } from './core.js';
import { createDebug } from './debug.js';
import { attachDevices } from './devices.js';
import { createMenus } from './menus.js';
import { createTuneBridge } from './tune.js';

const PAGE_CSS = 'html,body{margin:0;height:100%;overflow:hidden;background:#000}canvas.forge3d-canvas{display:block;width:100%;height:100%;outline:none;touch-action:none}';

export async function createGame(options = {}) {
  const core = createGameCore(options);
  const { ctx } = core;
  const { settings } = ctx;
  const title = options.title || options.id;

  if (!document.getElementById('forge3d-page-style') && !options.canvas) {
    const style = document.createElement('style');
    style.id = 'forge3d-page-style';
    style.textContent = PAGE_CSS;
    document.head.append(style);
  }
  const canvas = options.canvas || Object.assign(document.createElement('canvas'), { className: 'forge3d-canvas', tabIndex: 0 });
  if (!canvas.isConnected) (options.container || document.body).prepend(canvas);

  let preset = settings.quality();
  const renderer = options.renderer || new THREE.WebGLRenderer({ canvas, antialias: preset.antialias, powerPreference: 'high-performance' });
  if (renderer.shadowMap) renderer.shadowMap.enabled = preset.shadows;
  const scene = options.scene || new THREE.Scene();
  const camera = options.camera || new THREE.PerspectiveCamera(settings.get().fov, 1, options.near ?? 0.1, options.far ?? 2000);
  const audio = createAudio(settings);
  const assets = createAssets();
  const debug = createDebug({ game: core, renderer, scene });
  Object.assign(ctx, { THREE, renderer, scene, camera, canvas, audio, assets, debug });

  // ── size and quality ──
  const resize = () => {
    const width = canvas.clientWidth || innerWidth;
    const height = canvas.clientHeight || innerHeight;
    const ratio = Math.min(globalThis.devicePixelRatio || 1, preset.pixelRatio) * settings.get().resolutionScale;
    renderer.setPixelRatio(Math.max(0.25, ratio));
    renderer.setSize(width, height, false);
    if (camera.isPerspectiveCamera) { camera.aspect = width / Math.max(1, height); camera.updateProjectionMatrix(); }
    options.onResize?.(ctx, width, height);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  settings.onChange((next, before) => {
    preset = settings.quality();
    if (renderer.shadowMap && renderer.shadowMap.enabled !== preset.shadows) { renderer.shadowMap.enabled = preset.shadows; scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); }
    if (camera.isPerspectiveCamera && next.fov !== before.fov) { camera.fov = next.fov; camera.updateProjectionMatrix(); }
    debug.showFps(next.showFps);
    resize();
    options.onSettings?.(ctx, next, before);
  });
  debug.showFps(settings.get().showFps);

  // ── play state, menus and pointer lock ──
  const canSave = !!(options.snapshot?.save && options.snapshot?.load) && options.saves !== false;
  let started = false;
  const playing = () => core.playing && !core.paused;
  // The bridge starts after boot, so its hello lists every mechanic's values.
  let bridge = { active: false, post() {}, stop() {} };

  const pauseToMenu = (reason = 'menu') => {
    if (!core.playing || core.paused) return;
    core.pause(reason);
    devices.unlock();
    audio.suspend();
    menus?.showPause();
  };
  const resumePlay = () => {
    menus?.hide();
    core.resume();
    audio.resume();
    if (options.pointerLock) devices.lock();
    canvas.focus({ preventScroll: true });
  };
  const beginPlay = async ({ fromSave = false } = {}) => {
    menus?.hide();
    await audio.unlock();
    if (started && !fromSave) await core.restart();
    if (fromSave) {
      const loaded = core.loadGame('auto');
      if (!loaded.ok) menus?.toast(`Could not continue (${loaded.reason}); starting a new game.`);
    }
    started = true;
    core.start();
    if (options.pointerLock) devices.lock();
    canvas.focus({ preventScroll: true });
    options.onStart?.(ctx);
  };
  const toggleFullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch?.(() => {});

  const menus = options.menus === false ? null : createMenus({
    game: core, title, subtitle: options.subtitle || '', actionLabels: options.actionLabels || {}, canSave,
    onStart: () => beginPlay(),
    onContinue: () => beginPlay({ fromSave: true }),
    onResume: resumePlay,
    onRestart: async () => { menus.hide(); await core.restart(); core.start(); resumePlay(); },
    onQuit: () => { if (canSave) core.saveGame('auto', 'Autosave'); core.pause('title'); devices.unlock(); menus.showTitle(); },
    toggleFullscreen,
  });

  const onKey = event => {
    if (menus && menus.onKey(event) === false) return false;
    if (event.code === 'F3') { event.preventDefault(); debug.toggle(); return false; }
    if (event.code === 'F8') {
      event.preventDefault();
      if (bridge.active) { bridge.post('note', { frame: core.frame, snapshot: core.describe().supports.snapshot ? core.snapshot('note') : null }); menus?.toast('Note sent to Forge'); }
      return false;
    }
    if (event.code === 'Escape' && core.playing && !core.paused && !menus?.visible) { event.preventDefault(); pauseToMenu('escape'); return false; }
    return true;
  };
  const devices = attachDevices({
    input: ctx.input, canvas, isPlaying: playing, pointerLock: !!options.pointerLock, dragLook: !!options.dragLook, onKey,
    // Lost focus or lost pointer lock while playing: pause, as PC games do.
    onBlur: () => pauseToMenu('blur'),
    onPointerLockChange: locked => { if (!locked && options.pointerLock && playing()) pauseToMenu('pointer-lock'); },
  });

  core.render = alpha => {
    if (options.render) options.render(ctx, alpha);
    else renderer.render(scene, camera);
    debug.frame();
  };
  core.dispose = () => {
    renderer.setAnimationLoop(null);
    observer.disconnect();
    devices.detach();
    bridge.stop();
    menus?.remove();
    debug.remove();
  };
  core.pauseToMenu = pauseToMenu;
  core.resumePlay = resumePlay;
  core.beginPlay = beginPlay;
  core.toggleFullscreen = toggleFullscreen;
  core.menus = menus;

  resize();
  await core.boot();
  bridge = createTuneBridge(core);
  core.bridge = bridge;
  if (options.expose !== false) globalThis.forge3d = core;
  renderer.setAnimationLoop(now => { devices.poll(); core.tick(now); });
  if (menus && !options.autoStart) menus.showTitle();
  else await beginPlay();
  return core;
}
