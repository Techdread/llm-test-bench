/**
 * holo-deck.js (v0.1.0)
 * ============================================================================
 * Reusable 3D Animated Spatial Presentation Engine ("NeuroViz HoloDeck").
 *
 * Combines:
 *   - 6 bespoke per-slide 3D centerpiece animations:
 *     'ai-core' | 'neural-lattice' | 'agent-swarm' | 'morph-helix' | 'mesh-forge' | 'constellation'
 *   - Auto-growing live code screen (`HoloCodeStream3D`) with multi-stage morph chunking
 *   - Hybrid playable simulation/app portal (`HoloSimScreen3D`) embedded directly inside slides
 *   - Smooth 3D camera choreography, theme-synced accent lighting, particle field,
 *     auto-play tour timer, and optional Web Audio slide transition chimes.
 */

import { HoloCodeStream3D, THEMES, createGlowTexture } from './holo-code-stream.js';
import { HoloSimScreen3D } from './holo-sim-screen.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

export const ANIMATION_TYPES = [
  { id: 'ai-core',        label: 'AI Prism Core' },
  { id: 'neural-lattice', label: 'Neural Lattice' },
  { id: 'agent-swarm',    label: 'Agent Swarm Ring' },
  { id: 'morph-helix',    label: 'Code Morph Helix' },
  { id: 'mesh-forge',     label: '3D Mesh Forge' },
  { id: 'constellation',  label: 'Star Constellation' },
];

export const LAYOUT_TYPES = [
  { id: 'hero-title',        label: 'Hero Title' },
  { id: 'feature-spotlight', label: 'Feature + Holo Code' },
  { id: 'code-to-sim',       label: 'Code \u2192 Live Playable Sim' },
  { id: 'code-morph',        label: 'Iterative Code Morph' },
  { id: 'app-grid',          label: '12-App Launcher Grid' },
];

export const DECK_THEMES = {
  neuroviz: { label: 'NeuroViz Blue',   accent: '#70a7ff', secondary: '#a886ff', holo: THEMES.neuroviz },
  purple:   { label: 'Code Morph Purple', accent: '#a886ff', secondary: '#f17bb6', holo: THEMES.purple },
  gold:     { label: 'Game Forge Amber', accent: '#ffc86b', secondary: '#f59e0b', holo: THEMES.gold },
  cyber:    { label: 'Understory Green', accent: '#76e0ad', secondary: '#38bdf8', holo: THEMES.cyber },
  pink:     { label: 'Benches Pink',    accent: '#f17bb6', secondary: '#a886ff', holo: THEMES.pink },
  claude:   { label: 'Claude Coral',    accent: '#f3a183', secondary: '#eab96f', holo: THEMES.claude },
};

// Subtle procedural Web Audio transition chimes
class DeckSound {
  constructor() { this.enabled = false; this.ctx = null; this.master = null; }
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.22;
    this.master.connect(this.ctx.destination);
  }
  toggle() {
    if (!this.enabled) {
      this.init();
      if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
      this.enabled = true;
      this.chime(523.25, 0.28, 0.14);
    } else {
      this.enabled = false;
    }
    return this.enabled;
  }
  chime(freq = 523.25, dur = 0.28, vol = 0.1) {
    if (!this.enabled || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g); g.connect(this.master);
    o.start(now); o.stop(now + dur + 0.03);
  }
  slideTransition(idx) {
    const notes = [392.0, 440.0, 493.88, 523.25, 587.33, 659.25, 739.99, 783.99];
    const base = notes[idx % notes.length];
    this.chime(base, 0.34, 0.09);
    setTimeout(() => this.chime(base * 1.25, 0.42, 0.07), 55);
  }
}

export class HoloDeckEngine {
  /**
   * @param {object} deps { THREE, CSS3DRenderer, CSS3DObject }
   * @param {object} opts { webglCanvas, css3dContainer, slides, onSlideChange, onInteractiveChange }
   */
  constructor(deps, opts = {}) {
    const { THREE, CSS3DRenderer, CSS3DObject } = deps;
    this.THREE = THREE;
    this.CSS3DObject = CSS3DObject;
    this.webglCanvas = opts.webglCanvas;
    this.css3dContainer = opts.css3dContainer;
    this.onSlideChange = opts.onSlideChange || (() => {});
    this.onInteractiveChange = opts.onInteractiveChange || (() => {});

    this.slides = opts.slides || [];
    this.currentIndex = 0;
    this.autoPlay = opts.autoPlay !== false;
    this.slideElapsed = 0;
    this.simInteractive = false;
    this.editorOpen = false;
    this.paused = false;
    this.sound = new DeckSound();

    // Morph-slide multi-stage chunk queue
    this._morphStages = [];
    this._morphStageIdx = 0;
    this._morphHold = 0;

    // 1. Dual Hybrid Renderers (CSS3D live sim at z=1, transparent WebGL at z=2)
    this.webglRenderer = new THREE.WebGLRenderer({
      canvas: this.webglCanvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.webglRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.webglRenderer.setSize(window.innerWidth, window.innerHeight);
    this.webglRenderer.setClearColor(0x000000, 0);
    this.webglRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.webglRenderer.toneMappingExposure = 1.15;

    this.cssRenderer = new CSS3DRenderer();
    this.cssRenderer.setSize(window.innerWidth, window.innerHeight);
    this.cssRenderer.domElement.style.position = 'absolute';
    this.cssRenderer.domElement.style.top = '0';
    this.cssRenderer.domElement.style.left = '0';
    this.css3dContainer.appendChild(this.cssRenderer.domElement);

    this.webglScene = new THREE.Scene();
    this.cssScene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 180);
    this.camera.position.set(0, 4.4, 16.5);

    this.camPosSmooth = this.camera.position.clone();
    this.camLookSmooth = new THREE.Vector3(0, 3.6, 0);
    this.mouse = { nx: 0, ny: 0, sx: 0, sy: 0 };

    // 2. Dynamic Theme-Synced Lights
    this.webglScene.add(new THREE.HemisphereLight('#93c5fd', '#0c1020', 0.72));
    this.keyLight = new THREE.DirectionalLight('#f2f5fb', 1.35);
    this.keyLight.position.set(8, 14, 11);
    this.webglScene.add(this.keyLight);

    this.accentLight = new THREE.PointLight('#70a7ff', 3.4, 34);
    this.accentLight.position.set(-4, 6, 4);
    this.webglScene.add(this.accentLight);

    this.secondaryLight = new THREE.PointLight('#a886ff', 2.4, 30);
    this.secondaryLight.position.set(6, 5, -3);
    this.webglScene.add(this.secondaryLight);

    this._targetAccentColor = new THREE.Color('#70a7ff');
    this._targetSecondaryColor = new THREE.Color('#a886ff');

    // 3. Architectural Floor Grid & Ambient Starfield Motes
    this.grid = new THREE.GridHelper(68, 36, '#335599', '#11182c');
    this.grid.position.y = -0.35;
    this.grid.material.transparent = true;
    this.grid.material.opacity = 0.34;
    this.webglScene.add(this.grid);

    this.floorRings = [1, 2, 3].map((r) => {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(r * 5.2 - 0.035, r * 5.2 + 0.035, 72),
        new THREE.MeshBasicMaterial({
          color: '#70a7ff', side: THREE.DoubleSide, transparent: true,
          opacity: 0.22 - r * 0.048, blending: THREE.AdditiveBlending,
        })
      );
      m.rotation.x = -Math.PI * 0.5;
      m.position.y = -0.33;
      this.webglScene.add(m);
      return m;
    });

    const MOTE_N = 96;
    const mPos = new Float32Array(MOTE_N * 3);
    for (let i = 0; i < MOTE_N; i++) {
      mPos[i * 3] = (Math.random() - 0.5) * 40;
      mPos[i * 3 + 1] = 0.4 + Math.random() * 14;
      mPos[i * 3 + 2] = (Math.random() - 0.5) * 32;
    }
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
    this.moteMat = new THREE.PointsMaterial({
      map: createGlowTexture(THREE, '#ffffff', '#70a7ff', 'rgba(0,0,0,0)'),
      size: 0.24, transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.motes = new THREE.Points(mGeo, this.moteMat);
    this.webglScene.add(this.motes);

    // 4. Build All 6 Bespoke Per-Slide 3D Animations!
    this.animRoot = new THREE.Group();
    this.webglScene.add(this.animRoot);
    this.anims = {};
    this._buildAllSlideAnimations();

    // 5. Shared Auto-Growing Holo Code Screen (`HoloCodeStream3D`)
    this.codeScreen = new HoloCodeStream3D(THREE, {
      title: 'neuroviz :: live.ts',
      text: '',
      theme: THEMES.neuroviz,
      mode: 'stream',
      autoGrow: true,
      minWidth: 4.0,
      maxWidth: 8.2,
      minHeight: 1.6,
      maxHeight: 5.5,
      growLerp: 5.5,
      charsPerSec: 72,
      pixelsPerUnit: 96,
      fontSize: 18,
      lineHeight: 31,
      terminalPos: [3.6, 3.85, -0.3],
      terminalRotY: -0.2,
      sourcePos: [-3.5, 3.8, 0.2],
      apexPos: [0.0, 5.9, 0.0],
      orbCount: 20,
    });
    this.webglScene.add(this.codeScreen.group);

    // 6. Shared Hybrid Playable Simulation Screen (`HoloSimScreen3D`)
    this.simScreen = new HoloSimScreen3D(THREE, CSS3DObject, {
      url: '',
      title: 'sim :: live',
      theme: THEMES.neuroviz,
      width: 8.4,
      height: 5.3,
      pixelWidth: 1120,
      position: [4.35, 3.85, -0.2],
      rotY: -0.15,
      startOpen: false,
      onRequestInteract: () => this.setSimInteractive(true),
    });
    this.webglScene.add(this.simScreen.webglGroup);
    this.cssScene.add(this.simScreen.cssObject);

    // Energy orbs bridging Code Screen -> Sim Screen on `code-to-sim` slides
    const bTex = createGlowTexture(THREE, '#ffffff', '#76e0ad', 'rgba(0,0,0,0)');
    this.bridgeOrbs = Array.from({ length: 14 }, (_, i) => {
      const mat = new THREE.SpriteMaterial({
        map: bTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      this.webglScene.add(sp);
      return { sp, mat, phase: i / 14, idx: i };
    });

    this._lastLoadedSimUrl = '';
    this._bindEvents();

    if (this.slides.length > 0) this.goTo(0, { silent: true });
    this._lastNow = performance.now();
    this._elapsed = 0;
    this._raf = requestAnimationFrame((now) => this._tick(now));
  }

  // ==========================================================================
  // BUILD ALL 6 BESPOKE PER-SLIDE 3D ANIMATIONS
  // ==========================================================================
  _buildAllSlideAnimations() {
    const THREE = this.THREE;

    // 1. 'ai-core': Sculpted iridescent floating prism core + dual gyro rings
    (() => {
      const g = new THREE.Group();
      const coreMat = new THREE.MeshStandardMaterial({
        color: '#70a7ff', emissive: '#3b82f6', emissiveIntensity: 1.0, roughness: 0.18, metalness: 0.65,
      });
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.2, 0), coreMat);
      const wire = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.OctahedronGeometry(1.55, 0)),
        new THREE.LineBasicMaterial({ color: '#c4b5fd', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending })
      );
      const r1 = new THREE.Mesh(
        new THREE.TorusGeometry(2.1, 0.032, 12, 64),
        new THREE.MeshBasicMaterial({ color: '#70a7ff', transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending })
      );
      const r2 = new THREE.Mesh(
        new THREE.TorusGeometry(2.65, 0.022, 12, 64),
        new THREE.MeshBasicMaterial({ color: '#a886ff', transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending })
      );
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: createGlowTexture(THREE, '#ffffff', '#70a7ff', 'rgba(0,0,0,0)'),
        transparent: true, opacity: 0.58, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      halo.scale.set(6.5, 6.5, 1);
      g.add(core, wire, r1, r2, halo);
      g.userData = { core, coreMat, wire, r1, r2, halo };
      this.animRoot.add(g);
      this.anims['ai-core'] = g;
    })();

    // 2. 'neural-lattice': 3-layer 3D neural network with firing synaptic pulses
    (() => {
      const g = new THREE.Group();
      const layers = [
        { x: -1.7, count: 5, r: 1.15 },
        { x:  0.0, count: 7, r: 1.55 },
        { x:  1.7, count: 5, r: 1.15 },
      ];
      const nodeGeo = new THREE.SphereGeometry(0.14, 14, 14);
      const nodeMat = new THREE.MeshStandardMaterial({ color: '#70a7ff', emissive: '#70a7ff', emissiveIntensity: 1.2, roughness: 0.2 });
      const nodeCols = [];
      layers.forEach((lay, li) => {
        const arr = [];
        for (let i = 0; i < lay.count; i++) {
          const a = (i / lay.count) * TAU + li * 0.45;
          const p = new THREE.Vector3(lay.x, Math.cos(a) * lay.r, Math.sin(a) * lay.r);
          const m = new THREE.Mesh(nodeGeo, nodeMat);
          m.position.copy(p);
          g.add(m);
          arr.push(p);
        }
        nodeCols.push(arr);
      });
      const edges = [];
      const linePts = [];
      for (let l = 0; l < nodeCols.length - 1; l++) {
        for (const a of nodeCols[l]) {
          for (const b of nodeCols[l + 1]) {
            linePts.push(a.x, a.y, a.z, b.x, b.y, b.z);
            edges.push([a, b]);
          }
        }
      }
      const lGeo = new THREE.BufferGeometry();
      lGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
      const lineMat = new THREE.LineBasicMaterial({ color: '#a886ff', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending });
      g.add(new THREE.LineSegments(lGeo, lineMat));

      const pTex = createGlowTexture(THREE, '#ffffff', '#76e0ad', 'rgba(0,0,0,0)');
      const pulses = Array.from({ length: 18 }, (_, i) => {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({
          map: pTex, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false,
        }));
        sp.scale.setScalar(0.32);
        g.add(sp);
        return { sp, edge: edges[(i * 7) % edges.length], phase: i / 18 };
      });
      g.userData = { nodeMat, lineMat, pulses };
      this.animRoot.add(g);
      this.anims['neural-lattice'] = g;
    })();

    // 3. 'agent-swarm': Central orchestrator hub + 8 orbiting agent cores firing beams
    (() => {
      const g = new THREE.Group();
      const hubMat = new THREE.MeshStandardMaterial({ color: '#ffc86b', emissive: '#f59e0b', emissiveIntensity: 1.1, roughness: 0.2, metalness: 0.6 });
      const hub = new THREE.Mesh(new THREE.IcosahedronGeometry(0.82, 1), hubMat);
      g.add(hub);
      const trackMat = new THREE.MeshBasicMaterial({ color: '#ffc86b', transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending });
      const track = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.025, 10, 64), trackMat);
      track.rotation.x = Math.PI * 0.5;
      g.add(track);

      const agents = [];
      const agentGeo = new THREE.OctahedronGeometry(0.28, 0);
      const agentMat = new THREE.MeshStandardMaterial({ color: '#70a7ff', emissive: '#70a7ff', emissiveIntensity: 0.9, roughness: 0.25 });
      for (let i = 0; i < 8; i++) {
        const m = new THREE.Mesh(agentGeo, agentMat);
        g.add(m);
        agents.push({ mesh: m, baseAng: (i / 8) * TAU });
      }
      const bGeo = new THREE.BufferGeometry();
      bGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(8 * 6), 3));
      const bMat = new THREE.LineBasicMaterial({ color: '#fde68a', transparent: true, opacity: 0.48, blending: THREE.AdditiveBlending });
      const beams = new THREE.LineSegments(bGeo, bMat);
      g.add(beams);

      g.userData = { hub, hubMat, trackMat, agentMat, agents, beams, bGeo };
      this.animRoot.add(g);
      this.anims['agent-swarm'] = g;
    })();

    // 4. 'morph-helix': Twin glowing code-evolution double helix
    (() => {
      const g = new THREE.Group();
      const pairs = [];
      const nGeo = new THREE.OctahedronGeometry(0.16, 0);
      const matA = new THREE.MeshStandardMaterial({ color: '#a886ff', emissive: '#a886ff', emissiveIntensity: 1.1, roughness: 0.2 });
      const matB = new THREE.MeshStandardMaterial({ color: '#76e0ad', emissive: '#76e0ad', emissiveIntensity: 1.1, roughness: 0.2 });
      const rungMat = new THREE.LineBasicMaterial({ color: '#f17bb6', transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending });
      const rungPts = new Float32Array(16 * 6);
      for (let i = 0; i < 16; i++) {
        const a = new THREE.Mesh(nGeo, matA);
        const b = new THREE.Mesh(nGeo, matB);
        g.add(a, b);
        pairs.push({ a, b, i });
      }
      const rGeo = new THREE.BufferGeometry();
      rGeo.setAttribute('position', new THREE.BufferAttribute(rungPts, 3));
      const rungs = new THREE.LineSegments(rGeo, rungMat);
      g.add(rungs);
      g.userData = { pairs, rGeo, matA, matB };
      this.animRoot.add(g);
      this.anims['morph-helix'] = g;
    })();

    // 5. 'mesh-forge': Sculpted iridescent 3D asset turntable + wireframe scan sweep
    (() => {
      const g = new THREE.Group();
      const tkGeo = new THREE.TorusKnotGeometry(1.18, 0.32, 130, 22, 3, 5);
      const solidMat = new THREE.MeshStandardMaterial({
        color: '#76e0ad', emissive: '#10b981', emissiveIntensity: 0.78, roughness: 0.22, metalness: 0.65,
      });
      const solid = new THREE.Mesh(tkGeo, solidMat);
      const wire = new THREE.LineSegments(
        new THREE.EdgesGeometry(tkGeo, 24),
        new THREE.LineBasicMaterial({ color: '#ccfbf1', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending })
      );
      const scanRing = new THREE.Mesh(
        new THREE.TorusGeometry(1.85, 0.032, 10, 64),
        new THREE.MeshBasicMaterial({ color: '#76e0ad', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending })
      );
      scanRing.rotation.x = Math.PI * 0.5;
      g.add(solid, wire, scanRing);
      g.userData = { solid, solidMat, wire, scanRing };
      this.animRoot.add(g);
      this.anims['mesh-forge'] = g;
    })();

    // 6. 'constellation': Grand celestial astrolabe rings framing the 12-app finale
    (() => {
      const g = new THREE.Group();
      const rings = [3.6, 5.1, 6.6].map((rad, idx) => {
        const m = new THREE.Mesh(
          new THREE.TorusGeometry(rad, 0.028, 12, 84),
          new THREE.MeshBasicMaterial({
            color: idx === 1 ? '#a886ff' : (idx === 2 ? '#f17bb6' : '#70a7ff'),
            transparent: true, opacity: 0.32 - idx * 0.06, blending: THREE.AdditiveBlending,
          })
        );
        m.rotation.set(idx * 0.4, idx * 0.6, 0);
        g.add(m);
        return m;
      });
      g.userData = { rings };
      this.animRoot.add(g);
      this.anims['constellation'] = g;
    })();
  }

  // ==========================================================================
  // SLIDE NAVIGATION, HOT-RELOAD & SIM INTERACTIVITY
  // ==========================================================================
  setSlides(newSlides, keepIndex = true) {
    this.slides = newSlides || [];
    const nextIdx = keepIndex ? clamp(this.currentIndex, 0, Math.max(0, this.slides.length - 1)) : 0;
    if (this.slides.length > 0) this.goTo(nextIdx, { silent: true });
  }

  get currentSlide() {
    return this.slides[this.currentIndex] || null;
  }

  goTo(index, { silent = false } = {}) {
    if (!this.slides.length) return;
    const nextIdx = ((index % this.slides.length) + this.slides.length) % this.slides.length;
    this.currentIndex = nextIdx;
    this.slideElapsed = 0;
    this.setSimInteractive(false);

    const slide = this.slides[nextIdx];
    const themeInfo = DECK_THEMES[slide.theme] || DECK_THEMES.neuroviz;

    this._targetAccentColor.set(themeInfo.accent);
    this._targetSecondaryColor.set(themeInfo.secondary);
    this.codeScreen.setTheme(themeInfo.holo);
    this.simScreen.setTheme(themeInfo.holo);

    // Configure code screen content (single snippet OR multi-stage '---' morph chunks!)
    this._morphStages = [];
    this._morphStageIdx = 0;
    this._morphHold = 0;

    if (slide.layout === 'code-morph' && slide.code) {
      this._morphStages = slide.code.split(/\n---\n/).map((s) => s.trim()).filter(Boolean);
      const first = this._morphStages[0] || '';
      this.codeScreen.setText(first, slide.codeTitle || 'code-morph :: iter_01.ts', { resetCursor: true });
    } else if ((slide.layout === 'feature-spotlight' || slide.layout === 'code-to-sim') && slide.code) {
      this.codeScreen.setText(slide.code, slide.codeTitle || 'neuroviz :: live.ts', { resetCursor: true });
    } else {
      this.codeScreen.clear(slide.codeTitle || '');
    }

    // Configure Hybrid Live Simulation Screen for `code-to-sim` slides!
    if (slide.layout === 'code-to-sim' && slide.simUrl) {
      if (this._lastLoadedSimUrl !== slide.simUrl) {
        this._lastLoadedSimUrl = slide.simUrl;
        this.simScreen.loadUrl(slide.simUrl, slide.simTitle || 'sim :: live');
      } else if (slide.simTitle) {
        this.simScreen.title = slide.simTitle;
        this.simScreen.titleEl.textContent = slide.simTitle;
      }
      this.simScreen.setOpen(false); // Will open gracefully as code streams in!
    } else {
      this.simScreen.setOpen(false);
    }

    if (!silent) this.sound.slideTransition(nextIdx);
    this.onSlideChange(slide, nextIdx, this.slides.length);
  }

  next() { this.goTo(this.currentIndex + 1); }
  prev() { this.goTo(this.currentIndex - 1); }

  setAutoPlay(on) { this.autoPlay = !!on; }
  setEditorOpen(open) { this.editorOpen = !!open; }
  setPaused(paused) {
    this.paused = !!paused;
    if (!this.paused) this._lastNow = performance.now();
  }

  setSimInteractive(enabled) {
    const slide = this.currentSlide;
    const allow = enabled && slide && slide.layout === 'code-to-sim' && !!slide.simUrl;
    this.simInteractive = !!allow;
    if (allow) this.simScreen.setOpen(true);
    this.simScreen.setInteractive(this.simInteractive);
    this.onInteractiveChange(this.simInteractive);
  }

  getSlideProgress() {
    const slide = this.currentSlide;
    if (!slide) return 0;
    const dur = Math.max(4, Number(slide.duration) || 12);
    return clamp(this.slideElapsed / dur, 0, 1);
  }

  _bindEvents() {
    window.addEventListener('pointermove', (e) => {
      this.mouse.nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      this.mouse.ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
    });
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.webglRenderer.setSize(window.innerWidth, window.innerHeight);
      this.cssRenderer.setSize(window.innerWidth, window.innerHeight);
    });

    // Click directly on the Live Sim Screen in WebGL stage to enter Play Mode
    const raycaster = new this.THREE.Raycaster();
    this.webglCanvas.addEventListener('click', (e) => {
      if (this.simInteractive || this.editorOpen) return;
      const slide = this.currentSlide;
      if (!slide || slide.layout !== 'code-to-sim') return;
      const ndc = new this.THREE.Vector2(
        (e.clientX / window.innerWidth) * 2 - 1,
        -(e.clientY / window.innerHeight) * 2 + 1
      );
      raycaster.setFromCamera(ndc, this.camera);
      if (raycaster.intersectObject(this.simScreen.cutoutMesh).length > 0) {
        this.setSimInteractive(true);
      }
    });
  }

  // ==========================================================================
  // 60FPS ANIMATION, MORPH CHUNKING & CAMERA CHOREOGRAPHY LOOP
  // ==========================================================================
  _tick(now) {
    if (this.paused) {
      this._lastNow = now;
      this._raf = requestAnimationFrame((n) => this._tick(n));
      return;
    }
    const THREE = this.THREE;
    const dt = Math.min(0.05, Math.max(0.001, (now - this._lastNow) / 1000));
    this._lastNow = now;
    this._elapsed += dt;
    const t = this._elapsed;

    this.mouse.sx += (this.mouse.nx - this.mouse.sx) * Math.min(1, dt * 5.5);
    this.mouse.sy += (this.mouse.ny - this.mouse.sy) * Math.min(1, dt * 5.5);

    const slide = this.currentSlide;
    if (!slide) {
      this._raf = requestAnimationFrame((n) => this._tick(n));
      return;
    }

    // Advance slide auto-play timer (pauses cleanly when playing live sim or editing!)
    if (this.autoPlay && !this.simInteractive && !this.editorOpen) {
      this.slideElapsed += dt;
      const dur = Math.max(4, Number(slide.duration) || 12);
      if (this.slideElapsed >= dur) this.next();
    }

    // Smoothly blend lighting & floor accent colors toward current slide theme
    const cEase = Math.min(1, dt * 4.0);
    this.accentLight.color.lerp(this._targetAccentColor, cEase);
    this.secondaryLight.color.lerp(this._targetSecondaryColor, cEase);
    this.floorRings.forEach((r) => r.material.color.lerp(this._targetAccentColor, cEase));
    this.motes.rotation.y = t * 0.025;

    // Show & animate ONLY the current slide's chosen 3D centerpiece animation!
    const activeAnimId = slide.animation || 'ai-core';
    const layout = slide.layout || 'hero-title';

    // Position centerpiece based on slide layout so it frames typography & holo screens cleanly!
    let animPos = [0, 3.8, -1.6];
    let animScale = 1.0;
    if (layout === 'hero-title') {
      animPos = [3.6, 3.9, -0.6]; animScale = 1.25;
    } else if (layout === 'feature-spotlight') {
      animPos = [-0.4, 3.8, -1.6]; animScale = 0.88;
    } else if (layout === 'code-to-sim') {
      animPos = [-8.1, 3.8, 0.3]; animScale = 0.62;
    } else if (layout === 'code-morph') {
      animPos = [-4.6, 3.8, -0.2]; animScale = 0.92;
    } else if (layout === 'app-grid') {
      animPos = [0, 3.9, -3.5]; animScale = 1.15;
    }

    this.animRoot.position.lerp(new this.THREE.Vector3(...animPos), Math.min(1, dt * 4.5));
    const curS = lerp(this.animRoot.scale.x, animScale, Math.min(1, dt * 4.5));
    this.animRoot.scale.setScalar(curS);

    for (const [id, grp] of Object.entries(this.anims)) {
      grp.visible = id === activeAnimId;
      if (!grp.visible) continue;
      if (id === 'ai-core') {
        const u = grp.userData;
        u.coreMat.color.lerp(this._targetAccentColor, cEase);
        u.coreMat.emissive.lerp(this._targetSecondaryColor, cEase);
        u.core.rotation.y = t * 0.9;
        u.core.rotation.x = Math.sin(t * 0.7) * 0.3;
        u.wire.rotation.y = -t * 0.55;
        u.r1.rotation.x = t * 0.85; u.r1.rotation.y = t * 0.4;
        u.r2.rotation.y = -t * 0.75; u.r2.rotation.z = t * 0.35;
      } else if (id === 'neural-lattice') {
        const u = grp.userData;
        u.nodeMat.color.lerp(this._targetAccentColor, cEase);
        u.nodeMat.emissive.lerp(this._targetAccentColor, cEase);
        u.lineMat.color.lerp(this._targetSecondaryColor, cEase);
        grp.rotation.y = t * 0.38;
        grp.rotation.x = Math.sin(t * 0.5) * 0.14;
        for (const p of u.pulses) {
          const frac = (t * 0.95 + p.phase) % 1;
          p.sp.position.lerpVectors(p.edge[0], p.edge[1], frac);
          p.sp.material.opacity = Math.sin(frac * Math.PI);
        }
      } else if (id === 'agent-swarm') {
        const u = grp.userData;
        u.hubMat.color.lerp(this._targetAccentColor, cEase);
        u.hubMat.emissive.lerp(this._targetSecondaryColor, cEase);
        u.hub.rotation.y = t * 1.1;
        const posAttr = u.bGeo.attributes.position;
        let bi = 0;
        u.agents.forEach((ag, idx) => {
          const a = ag.baseAng + t * 0.9;
          const x = Math.cos(a) * 2.35;
          const y = Math.sin(a * 2 + t * 2.2) * 0.35;
          const z = Math.sin(a) * 2.35;
          ag.mesh.position.set(x, y, z);
          ag.mesh.rotation.y = -a;
          posAttr.setXYZ(bi++, x, y, z);
          posAttr.setXYZ(bi++, 0, 0, 0);
        });
        posAttr.needsUpdate = true;
      } else if (id === 'morph-helix') {
        const u = grp.userData;
        u.matA.color.lerp(this._targetAccentColor, cEase);
        u.matA.emissive.lerp(this._targetAccentColor, cEase);
        const posAttr = u.rGeo.attributes.position;
        let ri = 0;
        for (const pr of u.pairs) {
          const y = (pr.i - 7.5) * 0.36;
          const ang = pr.i * 0.52 + t * 1.35;
          const rad = 1.15;
          const ax = Math.cos(ang) * rad, az = Math.sin(ang) * rad;
          const bx = -ax, bz = -az;
          pr.a.position.set(ax, y, az);
          pr.b.position.set(bx, y, bz);
          posAttr.setXYZ(ri++, ax, y, az);
          posAttr.setXYZ(ri++, bx, y, bz);
        }
        posAttr.needsUpdate = true;
      } else if (id === 'mesh-forge') {
        const u = grp.userData;
        u.solidMat.color.lerp(this._targetAccentColor, cEase);
        u.solidMat.emissive.lerp(this._targetSecondaryColor, cEase);
        u.solid.rotation.y = t * 0.62;
        u.solid.rotation.x = t * 0.28;
        u.wire.rotation.copy(u.solid.rotation);
        u.scanRing.position.y = Math.sin(t * 2.2) * 1.45;
      } else if (id === 'constellation') {
        const u = grp.userData;
        u.rings.forEach((r, idx) => {
          r.rotation.z += dt * (idx % 2 === 0 ? 0.22 : -0.18);
          r.rotation.x += dt * 0.08 * (idx + 1);
        });
      }
    }

    // Handle multi-stage Code Morph auto-appending!
    if (layout === 'code-morph' && this._morphStages.length > 1 && !this.codeScreen.isStreaming) {
      if (this._morphStageIdx < this._morphStages.length - 1) {
        this._morphHold += dt;
        if (this._morphHold >= 1.25) {
          this._morphHold = 0;
          this._morphStageIdx++;
          this.codeScreen.appendText('\n\n' + this._morphStages[this._morphStageIdx]);
          this.sound.chime(587.33 + this._morphStageIdx * 110, 0.24, 0.08);
        }
      }
    }

    // Update Auto-Growing Holo Code Screen (visible on spotlight, code-to-sim, code-morph)
    const showCode = (layout === 'feature-spotlight' || layout === 'code-to-sim' || layout === 'code-morph') && !!slide.code;
    if (showCode) {
      let tPos = [3.6, 3.85, -0.3], tRotY = -0.18;
      if (layout === 'code-to-sim') {
        tPos = [-3.85, 3.85, -0.2]; tRotY = 0.15;
      } else if (layout === 'code-morph') {
        tPos = [2.6, 3.85, -0.3]; tRotY = -0.14;
      }
      this.codeScreen.terminalGroup.position.lerp(new this.THREE.Vector3(...tPos), Math.min(1, dt * 5));
      this.codeScreen.terminalGroup.rotation.y = lerp(this.codeScreen.terminalGroup.rotation.y, tRotY, Math.min(1, dt * 5));

      const src = this.animRoot.position;
      const apex = new this.THREE.Vector3(
        lerp(src.x, this.codeScreen.terminalGroup.position.x, 0.45),
        src.y + 2.1,
        lerp(src.z, this.codeScreen.terminalGroup.position.z, 0.5) + 0.2
      );
      this.codeScreen.update(t, 1, {
        dt,
        alpha: 1,
        beamIntensity: this.codeScreen.isStreaming ? 0.92 : 0.22,
        streamIntensity: 1.0,
        sourcePos: [src.x, src.y, src.z],
        apexPos: [apex.x, apex.y, apex.z],
        beamEndPos: [src.x, src.y, src.z],
        beamRadius: 1.35,
      });
    } else {
      this.codeScreen.update(t, 1, { dt, alpha: 0, beamIntensity: 0, streamIntensity: 0 });
    }

    // Open Hybrid Live Sim Screen on `code-to-sim` once code starts streaming
    if (layout === 'code-to-sim' && slide.simUrl && this.codeScreen.streamProgress > 0.25) {
      this.simScreen.setOpen(true);
    }
    this.simScreen.update(dt);

    // Bridge orbs Code Screen -> Live Sim Screen
    const bridgeActive = (layout === 'code-to-sim' && !this.simInteractive) ? this.simScreen.openProgress : 0;
    const srcX = this.codeScreen.terminalGroup.position.x + this.codeScreen.width * 0.46;
    const dstX = this.simScreen.webglGroup.position.x - this.simScreen.width * 0.45;
    for (const o of this.bridgeOrbs) {
      if (bridgeActive < 0.04) { o.sp.visible = false; continue; }
      o.sp.visible = true;
      const u = (t * 0.92 + o.phase) % 1;
      const omt = 1 - u;
      o.sp.position.set(
        omt * omt * srcX + 2 * omt * u * ((srcX + dstX) * 0.5) + u * u * dstX,
        omt * omt * 3.85 + 2 * omt * u * 5.8 + u * u * 3.85 + Math.sin(u * 10 + o.idx) * 0.12,
        omt * omt * -0.15 + 2 * omt * u * 0.45 + u * u * -0.15
      );
      const env = Math.sin(u * Math.PI);
      o.sp.scale.setScalar(0.22 + env * 0.26);
      o.mat.opacity = env * 0.9 * bridgeActive;
    }

    // 3D Camera Framing per Layout (plus smooth shift when Interactive Play or Editor is open!)
    let desiredPos, desiredLook;
    if (this.simInteractive) {
      const f = this.simScreen.getCameraFraming(this.camera, { fillRatio: 0.90 });
      desiredPos = f.position;
      desiredLook = f.lookAt;
    } else if (layout === 'code-to-sim') {
      desiredPos = new THREE.Vector3(0.4 + this.mouse.sx * 1.4, 4.4 - this.mouse.sy * 0.7, 17.6);
      desiredLook = new THREE.Vector3(0.4, 3.85, -0.2);
    } else if (layout === 'feature-spotlight') {
      desiredPos = new THREE.Vector3(0.4 + this.mouse.sx * 1.2, 4.2 - this.mouse.sy * 0.6, 14.8);
      desiredLook = new THREE.Vector3(0.2, 3.8, -0.3);
    } else if (layout === 'code-morph') {
      const f = this.codeScreen.getCameraFraming(this.camera, {
        mode: this.codeScreen.isStreaming ? 'cursor' : 'frame',
        fillRatio: 0.64,
        cursorZoom: 0.85,
        yawOffset: this.mouse.sx * 0.12 - 0.18,
      });
      desiredPos = f.position.clone().add(new THREE.Vector3(-1.4, 0.2, 1.8));
      desiredLook = f.lookAt.clone().add(new THREE.Vector3(-1.8, 0, 0));
    } else if (layout === 'app-grid') {
      desiredPos = new THREE.Vector3(this.mouse.sx * 1.5, 4.2 - this.mouse.sy * 0.8, 16.2);
      desiredLook = new THREE.Vector3(0, 3.8, -2.5);
    } else {
      // hero-title
      desiredPos = new THREE.Vector3(-0.8 + this.mouse.sx * 1.4, 4.2 - this.mouse.sy * 0.7, 14.5);
      desiredLook = new THREE.Vector3(0.4, 3.85, -0.4);
    }

    const camEase = Math.min(1, dt * 4.2);
    this.camPosSmooth.lerp(desiredPos, camEase);
    this.camLookSmooth.lerp(desiredLook, camEase);
    this.camera.position.copy(this.camPosSmooth);
    this.camera.lookAt(this.camLookSmooth);

    // Render BOTH layers cleanly in lockstep!
    this.cssRenderer.render(this.cssScene, this.camera);
    this.webglRenderer.render(this.webglScene, this.camera);

    this._raf = requestAnimationFrame((n) => this._tick(n));
  }
}
