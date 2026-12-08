// Forge 3D kit — the F3 debug overlay: frame rate and frame time, draw calls,
// triangles, geometries and textures (renderer.info), simulation frame and
// time, and an optional wireframe of Rapier colliders. Measured, never scored.

import * as THREE from 'three';

export function createDebug({ game, renderer, scene }) {
  const panel = document.createElement('pre');
  panel.style.cssText = 'position:fixed;left:8px;top:8px;z-index:999;margin:0;padding:6px 8px;background:rgba(0,0,0,.6);color:#9ef;font:11px/1.35 ui-monospace,monospace;pointer-events:none;white-space:pre';
  panel.hidden = true;
  document.body.append(panel);
  let visible = false;
  let fpsOnly = false;
  let frames = 0;
  let windowStart = performance.now();
  let last = performance.now();
  let worst = 0;
  let fps = 0;
  let rapier = null;
  let lines = null;

  const watchRapier = world => {
    rapier = world;
    if (!lines) {
      lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false }));
      lines.renderOrder = 999;
      lines.frustumCulled = false;
    }
  };

  return {
    get visible() { return visible; },
    toggle(on = !visible) {
      visible = on;
      panel.hidden = !visible && !fpsOnly;
      if (lines) { if (visible && rapier) scene.add(lines); else lines.removeFromParent(); }
    },
    showFps(on) { fpsOnly = on; panel.hidden = !visible && !fpsOnly; },
    watchRapier,
    /** Called once per display frame, after rendering. */
    frame() {
      const now = performance.now();
      worst = Math.max(worst, now - last);
      last = now;
      frames++;
      if (visible && rapier && lines) {
        const { vertices, colors } = rapier.debugRender();
        lines.geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
        lines.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
      }
      if (now - windowStart < 500) return;
      fps = (frames * 1000) / (now - windowStart);
      const info = renderer.info;
      panel.textContent = visible ? [
        `${fps.toFixed(0)} fps   worst ${worst.toFixed(1)} ms`,
        `draw calls ${info.render.calls}   triangles ${info.render.triangles.toLocaleString()}`,
        `geometries ${info.memory.geometries}   textures ${info.memory.textures}`,
        `frame ${game.frame}   t ${game.time.toFixed(2)} s   ${game.paused ? 'paused' : 'running'}${game.recording ? '   ● recording' : ''}`,
        `kit ${game.kitVersion}   F3 hide   F8 note`,
      ].join('\n') : `${fps.toFixed(0)} fps`;
      frames = 0;
      worst = 0;
      windowStart = now;
    },
    remove() { panel.remove(); lines?.removeFromParent(); },
  };
}
