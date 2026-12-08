// Forge 3D simulation runtime 1.0.0 — overlays (spec 354 phase 3).
//
// An overlay is drawn over the scene and can be switched on and off by the user and
// by Forge (forgeSim.setOverlay). It only reads the state.
//
//   { id, label, on?, create(ctx) → THREE.Object3D, update(ctx, state, object, alpha)?,
//     step?(ctx, state, object) (after every model step), reset?(ctx, object), dispose?(object) }
//
// Ready-made ones: trails(), vectors(), heatmap(), labels().

import * as THREE from 'three';

export function createOverlayManager(ctx, root, list = []) {
  const items = list.map(o => ({ def: o, on: !!o.on, object: null }));
  const ids = new Set();
  for (const item of items) {
    if (!item.def?.id || typeof item.def.create !== 'function') throw new TypeError('an overlay needs { id, create(ctx) }');
    if (ids.has(item.def.id)) throw new TypeError(`two overlays are called "${item.def.id}"`);
    ids.add(item.def.id);
  }
  return {
    list: () => items.map(i => ({ id: i.def.id, label: i.def.label || i.def.id, on: i.on })),
    build() {
      for (const i of items) {
        if (i.object) { root.remove(i.object); i.def.dispose?.(i.object); }
        i.object = i.def.create(ctx) || new THREE.Group();
        i.object.visible = i.on;
        root.add(i.object);
      }
    },
    set(id, on) {
      const i = items.find(x => x.def.id === id);
      if (!i) return false;
      i.on = !!on;
      if (i.object) i.object.visible = i.on;
      if (!i.on) i.def.hide?.(ctx, i.object);
      return true;
    },
    step(state) { for (const i of items) if (i.object && i.def.step) i.def.step(ctx, state, i.object); },
    update(state, alpha) { for (const i of items) if (i.on && i.object && i.def.update) i.def.update(ctx, state, i.object, alpha); },
    reset() { for (const i of items) if (i.object && i.def.reset) i.def.reset(ctx, i.object); },
  };
}

const color = c => new THREE.Color(c ?? 0xffffff);

/**
 * Trails behind moving entities.
 * @param {{ id?, label?, of(state) → Iterable<[id, x, y, z]>, length?: number, every?: number (steps), color? }} o
 */
export function trails({ id = 'trails', label = 'Trails', of, length = 80, every = 2, color: c = 0x7dd3fc, on = false }) {
  const paths = new Map();
  let count = 0;
  return {
    id, label, on,
    create() {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: color(c), transparent: true, opacity: 0.7 }));
      lines.frustumCulled = false;
      return lines;
    },
    step(ctx, state) {
      if (++count % every) return;
      for (const [key, x, y, z] of of(state)) {
        let p = paths.get(key);
        if (!p) { p = []; paths.set(key, p); }
        p.push(x, y, z);
        if (p.length > length * 3) p.splice(0, p.length - length * 3);
      }
    },
    update(ctx, state, lines) {
      let n = 0;
      for (const p of paths.values()) n += Math.max(0, p.length / 3 - 1);
      let attr = lines.geometry.getAttribute('position');
      if (attr.array.length < n * 6) { attr = new THREE.BufferAttribute(new Float32Array(Math.ceil(n * 1.5) * 6), 3); lines.geometry.setAttribute('position', attr); }
      const a = attr.array;
      let k = 0;
      for (const p of paths.values()) for (let i = 3; i < p.length; i += 3) { a.set(p.subarray ? p.subarray(i - 3, i + 3) : p.slice(i - 3, i + 3), k); k += 6; }
      lines.geometry.setDrawRange(0, k / 3);
      attr.needsUpdate = true;
    },
    reset() { paths.clear(); count = 0; },
  };
}

/**
 * Arrows (as lines) from each point along a vector: velocities, forces.
 * @param {{ id?, label?, of(state) → Iterable<[x, y, z, vx, vy, vz]>, scale?: number, color? }} o
 */
export function vectors({ id = 'velocity', label = 'Velocity', of, scale = 0.25, color: c = 0xfbbf24, on = false }) {
  return {
    id, label, on,
    create() {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: color(c) }));
      lines.frustumCulled = false;
      return lines;
    },
    update(ctx, state, lines) {
      const list = [...of(state)];
      let attr = lines.geometry.getAttribute('position');
      if (attr.array.length < list.length * 6) { attr = new THREE.BufferAttribute(new Float32Array(Math.ceil(list.length * 1.5) * 6), 3); lines.geometry.setAttribute('position', attr); }
      const a = attr.array;
      list.forEach(([x, y, z, vx, vy, vz], i) => { a.set([x, y, z, x + vx * scale, y + vy * scale, z + vz * scale], i * 6); });
      lines.geometry.setDrawRange(0, list.length * 2);
      attr.needsUpdate = true;
    },
  };
}

/**
 * A coloured grid on the ground: density, temperature, burn state …
 * @param {{ id?, label?, grid(state) → { nx, nz, values: ArrayLike<number> }, size: [width, depth],
 *   centre?: [x, z], y?: number, range?: [min, max], opacity? }} o   values row by row along x, then z
 */
export function heatmap({ id = 'heatmap', label = 'Heatmap', grid, size, centre = [0, 0], y = 0.02, range = null, opacity = 0.65, on = false }) {
  let texture = null;
  const ramp = t => { const c = new THREE.Color().setHSL(0.66 * (1 - t), 0.9, 0.5); return [c.r * 255, c.g * 255, c.b * 255]; };
  return {
    id, label, on,
    create() {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), new THREE.MeshBasicMaterial({ transparent: true, opacity, depthWrite: false }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(centre[0], y, centre[1]);
      mesh.renderOrder = 1;
      return mesh;
    },
    update(ctx, state, mesh) {
      const g = grid(state);
      if (!g) return;
      if (!texture || texture.image.width !== g.nx || texture.image.height !== g.nz) {
        texture?.dispose();
        texture = new THREE.DataTexture(new Uint8Array(g.nx * g.nz * 4), g.nx, g.nz);
        texture.magFilter = THREE.NearestFilter;
        mesh.material.map = texture;
        mesh.material.needsUpdate = true;
      }
      let lo = range?.[0]; let hi = range?.[1];
      if (lo == null || hi == null) { lo = Infinity; hi = -Infinity; for (const v of g.values) { if (v < lo) lo = v; if (v > hi) hi = v; } }
      const span = hi - lo || 1;
      const data = texture.image.data;
      for (let z = 0; z < g.nz; z++) for (let x = 0; x < g.nx; x++) {
        const v = g.values[z * g.nx + x];
        const [r, gg, b] = ramp(Math.max(0, Math.min(1, (v - lo) / span)));
        const k = ((g.nz - 1 - z) * g.nx + x) * 4;   // the plane's v runs the other way
        data[k] = r; data[k + 1] = gg; data[k + 2] = b; data[k + 3] = v > lo ? 255 : 60;
      }
      texture.needsUpdate = true;
    },
  };
}

/**
 * Text labels that follow points (HTML over the canvas).
 * @param {{ id?, label?, of(state) → Iterable<[text, x, y, z]>, max?: number }} o
 */
export function labels({ id = 'labels', label = 'Labels', of, max = 60, on = false }) {
  let layer = null;
  const v = new THREE.Vector3();
  return {
    id, label, on,
    create(ctx) {
      layer = document.createElement('div');
      layer.className = 'f3s-labels';
      ctx.renderer.domElement.parentElement?.append(layer);
      return new THREE.Group();
    },
    update(ctx, state) {
      if (!layer) return;
      const list = [...of(state)].slice(0, max);
      while (layer.children.length < list.length) layer.append(document.createElement('span'));
      const w = ctx.renderer.domElement.clientWidth; const h = ctx.renderer.domElement.clientHeight;
      [...layer.children].forEach((el, i) => {
        const item = list[i];
        if (!item) { el.style.display = 'none'; return; }
        v.set(item[1], item[2], item[3]).project(ctx.camera);
        const visible = v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1;
        el.style.display = visible ? '' : 'none';
        el.textContent = String(item[0]);
        el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`;
      });
    },
    hide() { if (layer) for (const el of layer.children) el.style.display = 'none'; },
  };
}
