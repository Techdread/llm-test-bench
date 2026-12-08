/**
 * holo-sim-screen.js
 * ============================================================================
 * A live web page shown as a screen inside a three.js scene (spec 356).
 *
 * Hybrid rendering: the page is an <iframe> placed by CSS3DRenderer on a layer
 * *under* the transparent WebGL canvas. A WebGL "cutout" plane at the same
 * transform writes transparent pixels, punching a hole through which the iframe
 * shows; the frame, glow and title bar are drawn in WebGL around it, so 3D
 * objects in front of the screen still cover it correctly.
 *
 * The iframe loads lazily (only when the screen opens) and is emptied a moment
 * after it closes, so a game on a slide you have left stops running and stops
 * making sound.
 *
 * What may be loaded is the caller's decision: the HoloDeck page only passes
 * a bench's own sandboxed showcase player (`<bench>/#/showcase/<id>`, see
 * presentation-model.js liveUrl), never a generation's raw file.
 */

import { createGlowTexture } from './holo-code-stream.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const easeOutCubic = (x) => 1 - (1 - x) ** 3;
const BAR_PX = 34;          // title bar height in CSS pixels
const UNLOAD_AFTER = 1.5;   // seconds fully closed before the iframe is emptied

export class HoloSimScreen3D {
  /**
   * @param {object} THREE
   * @param {Function} CSS3DObject
   * @param {{ url?, title?, theme, width, height, pixelWidth, position, rotY, startOpen?, onRequestInteract? }} opts
   */
  constructor(THREE, CSS3DObject, opts = {}) {
    this.THREE = THREE;
    this.theme = opts.theme;
    this.width = opts.width ?? 8;
    this.height = opts.height ?? 5;
    this.pixelWidth = opts.pixelWidth ?? 1100;
    this.pixelHeight = Math.round(this.pixelWidth * (this.height / this.width));
    this.onRequestInteract = opts.onRequestInteract || (() => {});
    this.title = opts.title || '';
    this.url = '';
    this._loadedSrc = '';
    this._open = !!opts.startOpen;
    this._progress = this._open ? 1 : 0;
    this._closedFor = 0;
    this.interactive = false;

    // ── DOM: title bar + iframe ──────────────────────────────────────────
    const el = document.createElement('div');
    el.className = 'holo-sim';
    Object.assign(el.style, {
      width: `${this.pixelWidth}px`, height: `${this.pixelHeight}px`,
      // CSS3DRenderer rewrites this element's `display` every frame, so the
      // layout must not depend on it: the bar and the iframe get pixel sizes.
      overflow: 'hidden', boxSizing: 'border-box',
      background: '#060a14', borderRadius: '14px',
    });
    const bar = document.createElement('div');
    bar.className = 'holo-sim-bar';
    Object.assign(bar.style, {
      height: `${BAR_PX}px`, boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: '10px',
      padding: '0 14px', font: '600 13px "SF Mono", ui-monospace, Menlo, Consolas, monospace',
      letterSpacing: '0.06em', color: '#e2e8f0', background: 'rgba(14, 20, 36, 0.96)',
      borderBottom: '1px solid rgba(255,255,255,0.1)',
    });
    this.liveDot = document.createElement('span');
    Object.assign(this.liveDot.style, { width: '8px', height: '8px', borderRadius: '50%', background: '#64748b', flex: '0 0 8px' });
    this.titleEl = document.createElement('span');
    Object.assign(this.titleEl.style, { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: '1' });
    this.titleEl.textContent = this.title;
    this.hintEl = document.createElement('span');
    Object.assign(this.hintEl.style, { color: '#94a3b8', fontWeight: '500', whiteSpace: 'nowrap' });
    this.hintEl.textContent = 'click to play';
    bar.append(this.liveDot, this.titleEl, this.hintEl);

    this.iframe = document.createElement('iframe');
    this.iframe.title = 'Live generation';
    this.iframe.setAttribute('allow', 'fullscreen; gamepad; autoplay');
    this.iframe.setAttribute('referrerpolicy', 'same-origin');
    this.iframe.setAttribute('loading', 'eager');
    Object.assign(this.iframe.style, {
      display: 'block', width: `${this.pixelWidth}px`, height: `${this.pixelHeight - BAR_PX}px`,
      border: '0', background: '#060a14', pointerEvents: 'none',
    });
    this.iframe.addEventListener('load', () => {
      this.liveDot.style.background = this._loadedSrc ? '#76e0ad' : '#64748b';
      this.liveDot.style.boxShadow = this._loadedSrc ? '0 0 10px #76e0ad' : 'none';
    });
    el.append(bar, this.iframe);
    el.addEventListener('click', () => { if (!this.interactive) this.onRequestInteract(); });
    this.element = el;

    this.cssObject = new CSS3DObject(el);
    this._baseCssScale = this.width / this.pixelWidth;
    this.cssObject.scale.setScalar(this._baseCssScale);

    // ── WebGL: cutout + frame + glow ────────────────────────────────────
    this.webglGroup = new THREE.Group();
    this.webglGroup.position.set(...(opts.position || [0, 3.8, 0]));
    this.webglGroup.rotation.y = opts.rotY ?? 0;

    this.scaleGroup = new THREE.Group();
    this.webglGroup.add(this.scaleGroup);

    this.cutoutMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(this.width, this.height),
      new THREE.MeshBasicMaterial({ color: 0x000000, opacity: 0, transparent: false, blending: THREE.NoBlending, side: THREE.DoubleSide }),
    );
    this.scaleGroup.add(this.cutoutMesh);

    const accent = this.theme?.accent || '#70a7ff';
    this.glowMat = new THREE.MeshBasicMaterial({
      map: createGlowTexture(THREE, accent, `${accent}44`, 'rgba(0,0,0,0)'),
      transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(this.width * 1.5, this.height * 1.7), this.glowMat);
    glow.position.z = -0.08;
    this.scaleGroup.add(glow);

    const x = this.width / 2 + 0.07;
    const y = this.height / 2 + 0.07;
    const frameGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-x, -y, 0.01), new THREE.Vector3(x, -y, 0.01),
      new THREE.Vector3(x, y, 0.01), new THREE.Vector3(-x, y, 0.01),
    ]);
    this.frameMat = new THREE.LineBasicMaterial({ color: this.theme?.border || accent, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending });
    this.scaleGroup.add(new THREE.LineLoop(frameGeo, this.frameMat));

    // A bright seam that sweeps across while the screen opens.
    this.seamMat = new THREE.MeshBasicMaterial({ color: this.theme?.accentBright || '#ffffff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    this.seam = new THREE.Mesh(new THREE.PlaneGeometry(this.width * 1.04, 0.05), this.seamMat);
    this.seam.position.z = 0.02;
    this.webglGroup.add(this.seam);

    this._applyOpen();
    if (opts.url) this.loadUrl(opts.url, this.title);
  }

  /** 0 = closed, 1 = fully open (eased). */
  get openProgress() { return easeOutCubic(this._progress); }

  loadUrl(url, title) {
    this.url = String(url || '');
    if (title !== undefined) {
      this.title = String(title);
      this.titleEl.textContent = this.title;
    }
    if (this._open) this._ensureLoaded();
    else if (this._loadedSrc && this._loadedSrc !== this.url) this._unload();
  }

  _ensureLoaded() {
    if (!this.url || this._loadedSrc === this.url) return;
    this._loadedSrc = this.url;
    this.liveDot.style.background = '#fbbf24';
    this.liveDot.style.boxShadow = '0 0 10px #fbbf24';
    this.iframe.src = this.url;
  }

  _unload() {
    if (!this._loadedSrc) return;
    this._loadedSrc = '';
    this.iframe.src = 'about:blank';
    this.liveDot.style.background = '#64748b';
    this.liveDot.style.boxShadow = 'none';
  }

  /** Empty the iframe now (e.g. when leaving the act). */
  unload() { this._unload(); }

  setOpen(open) {
    this._open = !!open;
    if (this._open) {
      this._closedFor = 0;
      this._ensureLoaded();
    }
  }

  setInteractive(on) {
    this.interactive = !!on;
    this.iframe.style.pointerEvents = this.interactive ? 'auto' : 'none';
    this.element.style.cursor = this.interactive ? 'auto' : 'pointer';
    this.hintEl.textContent = this.interactive ? 'live — Esc to leave' : 'click to play';
    if (this.interactive) {
      try { this.iframe.focus(); } catch { /* not focusable yet */ }
    }
  }

  setTheme(theme) {
    if (!theme) return;
    this.theme = theme;
    this.frameMat.color.set(theme.border || theme.accent);
    this.seamMat.color.set(theme.accentBright || '#ffffff');
    this.glowMat.map = createGlowTexture(this.THREE, theme.accent, `${theme.accent}44`, 'rgba(0,0,0,0)');
    this.glowMat.needsUpdate = true;
  }

  _applyOpen() {
    const p = this._progress;
    // CRT-style: a line grows across, then opens downwards.
    const sx = Math.max(0.001, easeOutCubic(clamp(p / 0.45, 0, 1)));
    const sy = Math.max(0.001, easeOutCubic(clamp((p - 0.3) / 0.7, 0, 1)));
    this.scaleGroup.scale.set(sx, sy, 1);
    const visible = p > 0.001;
    this.webglGroup.visible = visible;
    this.cssObject.visible = visible && sy > 0.02;
    this.seam.visible = visible && p < 0.999;
    this.seam.scale.set(sx, 1, 1);
    this.seamMat.opacity = Math.sin(clamp(p, 0, 1) * Math.PI) * 0.9;

    this.cssObject.position.copy(this.webglGroup.position);
    this.cssObject.quaternion.copy(this.webglGroup.quaternion);
    this.cssObject.scale.set(this._baseCssScale * sx, this._baseCssScale * sy, this._baseCssScale);
  }

  update(dt) {
    const target = this._open ? 1 : 0;
    const speed = this._open ? 1.6 : 2.6;
    if (this._progress < target) this._progress = Math.min(target, this._progress + dt * speed);
    else if (this._progress > target) this._progress = Math.max(target, this._progress - dt * speed);
    if (!this._open && this._progress === 0) {
      this._closedFor += dt;
      if (this._closedFor > UNLOAD_AFTER) this._unload();
    }
    this.webglGroup.updateMatrixWorld(true);
    this._applyOpen();
    this.frameMat.opacity = this.interactive ? 1 : 0.7 + 0.2 * Math.sin(performance.now() / 420);
    this.glowMat.opacity = 0.32 * this._progress;
  }

  /** A camera position that fills `fillRatio` of the view with the screen. */
  getCameraFraming(camera, { fillRatio = 0.9 } = {}) {
    const THREE = this.THREE;
    const center = new THREE.Vector3();
    this.webglGroup.getWorldPosition(center);
    const q = new THREE.Quaternion();
    this.webglGroup.getWorldQuaternion(q);
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(q).normalize();
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const fill = clamp(fillRatio, 0.1, 1);
    const dist = Math.max((this.height / 2) / (tanV * fill), (this.width / 2) / (tanV * camera.aspect * fill));
    return { position: center.clone().addScaledVector(normal, dist), lookAt: center };
  }
}
