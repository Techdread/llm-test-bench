/**
 * holo-platonic-vault.js (v2.0.0)
 * ============================================================================
 * 5 Platonic Solids 3D Gen Vault with Face Peel-Off Choreography.
 *
 * Geometry:
 *   - Tetrahedron  (4 equilateral triangular faces)
 *   - Cube         (6 cohesive square faces)
 *   - Octahedron   (8 equilateral triangular faces)
 *   - Dodecahedron (12 cohesive regular pentagonal faces)
 *   - Icosahedron  (20 equilateral triangular faces)
 *
 * Every solid is decomposed by exact coplanar normal clustering into individual
 * detachable crystalline face plates + permanent glowing socket wireframes over
 * a pulsing inner energy core. Clicking any face (or stepping via Auto-Tour)
 * physically peels that facet off the polyhedron along its face normal, flies
 * it along a Bezier arc, and unfolds it into a live playable `HoloSimScreen3D`
 * while keeping the orbiting solid & empty glowing socket live on the left!
 */

import { THEMES, createGlowTexture } from './holo-code-stream.js';
import { HoloSimScreen3D } from './holo-sim-screen.js';
import { DECK_THEMES } from './holo-deck.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

// ============================================================================
// 1. EXACT PLATONIC SOLID FACE EXTRACTION (COHESIVE POLYGONS: 3, 4, OR 5 SIDES)
// ============================================================================
function extractPlatonicFaces(THREE, shape, radius = 2.6) {
  let rawGeo;
  if (shape === 'tetrahedron') {
    rawGeo = new THREE.TetrahedronGeometry(radius * 1.18, 0);
  } else if (shape === 'cube') {
    const s = radius * 1.36;
    rawGeo = new THREE.BoxGeometry(s, s, s);
  } else if (shape === 'octahedron') {
    rawGeo = new THREE.OctahedronGeometry(radius * 1.12, 0);
  } else if (shape === 'dodecahedron') {
    rawGeo = new THREE.DodecahedronGeometry(radius * 1.06, 0);
  } else {
    rawGeo = new THREE.IcosahedronGeometry(radius * 1.08, 0);
  }

  const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
  const pos = geo.attributes.position;

  const groups = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const triCenter = new THREE.Vector3();

  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    const n = new THREE.Vector3().crossVectors(ab, ac).normalize();
    triCenter.copy(a).add(b).add(c).multiplyScalar(1 / 3);
    if (n.dot(triCenter) < 0) n.negate();

    let grp = null;
    for (const g of groups) {
      if (g.normal.dot(n) > 0.992) {
        grp = g;
        break;
      }
    }
    if (!grp) {
      grp = { normal: n.clone(), verts: [] };
      groups.push(grp);
    }
    for (const pt of [a, b, c]) {
      let exists = false;
      for (const v of grp.verts) {
        if (v.distanceToSquared(pt) < 1e-4) {
          exists = true;
          break;
        }
      }
      if (!exists) grp.verts.push(pt.clone());
    }
  }

  rawGeo.dispose();
  if (geo !== rawGeo) geo.dispose();

  const faces = groups.map((g) => {
    const centroid = new THREE.Vector3();
    for (const v of g.verts) centroid.add(v);
    centroid.multiplyScalar(1 / g.verts.length);

    const N = g.normal.clone().normalize();
    const refUp = Math.abs(N.y) < 0.92 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, -Math.sign(N.y || 1));
    const U = new THREE.Vector3().crossVectors(refUp, N).normalize();
    const V = new THREE.Vector3().crossVectors(N, U).normalize();

    const rel = new THREE.Vector3();
    const pts2D = g.verts.map((p) => {
      rel.subVectors(p, centroid);
      const x = rel.dot(U);
      const y = rel.dot(V);
      return { x, y, ang: Math.atan2(y, x) };
    });
    pts2D.sort((p1, p2) => p1.ang - p2.ang);

    let circumRadius = 0;
    for (const p of pts2D) {
      const d = Math.hypot(p.x, p.y);
      if (d > circumRadius) circumRadius = d;
    }

    const basis = new THREE.Matrix4().makeBasis(U, V, N);
    const quat = new THREE.Quaternion().setFromRotationMatrix(basis);

    return {
      centroid,
      normal: N,
      U,
      V,
      quat,
      pts2D,
      nSides: pts2D.length,
      circumRadius,
      inRadius: circumRadius * Math.cos(Math.PI / pts2D.length),
    };
  });

  // Sort deterministically so front-facing / upper facets get index 0, 1, 2...
  faces.sort((f1, f2) => {
    const score1 = f1.normal.z * 2.2 + f1.normal.y * 0.65 - Math.abs(f1.normal.x) * 0.2;
    const score2 = f2.normal.z * 2.2 + f2.normal.y * 0.65 - Math.abs(f2.normal.x) * 0.2;
    return score2 - score1;
  });

  return faces;
}

// ============================================================================
// 2. HIGH-DPI PROCEDURAL FACE BADGE TEXTURE (SAFE INSIDE INSCRIBED CIRCLE)
// ============================================================================
function wrapLines(ctx, text, maxW, maxLines = 3) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const cand = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(cand).width <= maxW || !cur) {
      cur = cand;
    } else {
      lines.push(cur);
      cur = w;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

function drawFaceBadge(ctx, size, item, index, solidAccent, nSides, poster) {
  const cx = size / 2;
  const cy = size / 2;
  const accent = item?.accent || solidAccent || '#70a7ff';
  const isLive = !!(item && item.url);
  ctx.clearRect(0, 0, size, size);

  // Deep obsidian crystalline fill
  const bg = ctx.createRadialGradient(cx, cy - 28, 12, cx, cy, size * 0.56);
  bg.addColorStop(0, '#16213c');
  bg.addColorStop(0.6, '#0c1326');
  bg.addColorStop(1, '#060913');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Safe inscribed radius inside regular n-gon (keeps typography unclipped on 3, 4, and 5-gons!)
  const safeRatio = Math.cos(Math.PI / Math.max(3, nSides));
  const safeR = (size * 0.5) * safeRatio * 0.88;

  if (!item) {
    // Empty facet: a dark plate with a faint grid, no label, not clickable.
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.lineWidth = 1;
    for (let p = 32; p < size; p += 32) {
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
    }
    return;
  }

  if (poster) {
    // The generation's own poster, cropped to cover the facet, darkened for the label.
    const scale = Math.max(size / poster.width, size / poster.height);
    const w = poster.width * scale;
    const h = poster.height * scale;
    ctx.drawImage(poster, cx - w / 2, cy - h / 2, w, h);
    const shade = ctx.createLinearGradient(0, cy - safeR * 0.2, 0, cy + safeR);
    shade.addColorStop(0, 'rgba(4,7,16,0)');
    shade.addColorStop(1, 'rgba(4,7,16,0.88)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, size, size);
  } else {
    // Subtle accent wash
    const glow = ctx.createRadialGradient(cx, cy, 8, cx, cy, size * 0.44);
    glow.addColorStop(0, `${accent}44`);
    glow.addColorStop(0.55, `${accent}16`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);

    // Precision micro-grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 1;
    for (let p = 32; p < size; p += 32) {
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
    }

    // Decorative inner ring around safe zone
    ctx.save();
    ctx.strokeStyle = `${accent}66`;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.arc(cx, cy, safeR * 0.96, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  // Scale typography gracefully for triangles vs squares/pentagons
  const scale = clamp(safeR / 155, 0.64, 1.15);

  // Top index + live dot pill
  const idxText = String(index + 1).padStart(2, '0');
  const pillW = Math.round(92 * scale);
  const pillH = Math.round(30 * scale);
  const pillY = cy - safeR * 0.56;
  ctx.fillStyle = 'rgba(6, 10, 22, 0.86)';
  ctx.strokeStyle = isLive ? '#76e0ad' : `${accent}bb`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(cx - pillW / 2, pillY - pillH / 2, pillW, pillH, pillH / 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isLive ? '#76e0ad' : accent;
  ctx.beginPath();
  ctx.arc(cx - pillW * 0.25, pillY, 4.5 * scale, 0, TAU);
  ctx.fill();

  ctx.fillStyle = '#f2f5fb';
  ctx.font = `700 ${Math.round(16 * scale)}px "SF Mono", Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(idxText, cx + pillW * 0.14, pillY + 0.5);

  // Main facet title (lower on a poster, so the picture shows)
  const titleText = item.shortTitle || item.title || `Facet ${idxText}`;
  const titleFontPx = Math.round((nSides === 3 ? 30 : 34) * scale);
  ctx.font = `700 ${titleFontPx}px Inter, -apple-system, "Segoe UI", sans-serif`;
  ctx.fillStyle = '#f8fafc';
  ctx.shadowColor = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur = poster ? 8 : 0;
  const lines = wrapLines(ctx, titleText, safeR * 1.52, 2);
  const lineH = titleFontPx * 1.16;
  const midY = poster ? cy + safeR * 0.18 : cy;
  const startY = midY - ((lines.length - 1) * lineH) * 0.5 + 4 * scale;
  lines.forEach((ln, li) => {
    ctx.fillText(ln, cx, startY + li * lineH);
  });

  // Bottom model / bench label
  const subText = (item.model || item.source || 'LIVE').slice(0, 22);
  ctx.font = `600 ${Math.round(14 * scale)}px "SF Mono", Consolas, monospace`;
  ctx.fillStyle = isLive ? '#76e0ad' : accent;
  ctx.fillText(subText.toUpperCase(), cx, cy + safeR * 0.56);
  ctx.shadowBlur = 0;
}

function createFaceCanvasTexture(THREE, item, index, solidAccent, nSides) {
  const size = 512;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d');
  drawFaceBadge(ctx, size, item, index, solidAccent, nSides, null);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  // Poster on the face when the image host allows it (CORS). If it does not,
  // the canvas would be tainted, so the load fails and the badge stays.
  if (item?.posterUrl) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      if (tex.userData.disposed) return;
      drawFaceBadge(ctx, size, item, index, solidAccent, nSides, img);
      tex.needsUpdate = true;
    };
    img.src = item.posterUrl;
  }
  return tex;
}

// ============================================================================
// 4. PLATONIC VAULT 3D ENGINE
// ============================================================================
export class HoloPlatonicVaultEngine {
  /**
   * @param {object} deps { THREE, CSS3DRenderer, CSS3DObject }
   * @param {object} opts
   */
  constructor(deps, opts = {}) {
    const { THREE, CSS3DRenderer, CSS3DObject } = deps;
    this.THREE = THREE;
    this.CSS3DObject = CSS3DObject;
    this.webglCanvas = opts.webglCanvas;
    this.css3dContainer = opts.css3dContainer;
    this.sound = opts.sound || null;

    this.onSolidChange = opts.onSolidChange || (() => {});
    this.onFaceHover = opts.onFaceHover || (() => {});
    this.onFacePeelChange = opts.onFacePeelChange || (() => {});
    this.onInteractiveChange = opts.onInteractiveChange || (() => {});

    this.solidsData = opts.solids || [];
    this.activeSolidIdx = 0;
    this.active = false;
    this.simInteractive = false;
    this.autoTour = false;
    this._tourTimer = 0;

    // Peel state
    this.peeledFaceIdx = -1;       // Currently active/selected face (-1 = none)
    this._visualPeelIdx = -1;      // Face currently animating out or back in
    this._peelProgress = 0;        // 0 = seated on solid, 1 = unfolded into HoloSimScreen3D
    this._targetPeel = 0;
    this._pendingPeelIdx = -1;     // Queued face to peel after current folds back
    this._loadedItemId = null;

    // Solid orbit & drag state
    this.solidRot = { x: 0.22, y: 0.35, vx: 0, vy: 0.24 };
    this._dragging = false;
    this._dragMoved = false;
    this._dragStart = { x: 0, y: 0 };
    this._lastPtr = { x: 0, y: 0 };
    this.mouse = { nx: 0, ny: 0, sx: 0, sy: 0 };
    this.hoveredFaceIdx = -1;

    // 1. Renderers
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
    this.webglRenderer.toneMappingExposure = 1.18;

    this.cssRenderer = new CSS3DRenderer();
    this.cssRenderer.setSize(window.innerWidth, window.innerHeight);
    this.cssRenderer.domElement.style.position = 'absolute';
    this.cssRenderer.domElement.style.top = '0';
    this.cssRenderer.domElement.style.left = '0';
    this.css3dContainer.appendChild(this.cssRenderer.domElement);

    this.webglScene = new THREE.Scene();
    this.cssScene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 180);
    this.camera.position.set(0, 4.1, 14.8);
    this.camPosSmooth = this.camera.position.clone();
    this.camLookSmooth = new THREE.Vector3(0, 3.7, 0);

    // 2. Dynamic Theme Lights
    this.webglScene.add(new THREE.HemisphereLight('#b8d4ff', '#090d1b', 0.85));
    this.keyLight = new THREE.DirectionalLight('#ffffff', 1.45);
    this.keyLight.position.set(8, 13, 12);
    this.webglScene.add(this.keyLight);

    this.accentLight = new THREE.PointLight('#ffc86b', 3.6, 36);
    this.accentLight.position.set(-5, 6, 5);
    this.webglScene.add(this.accentLight);

    this.secondaryLight = new THREE.PointLight('#a886ff', 2.6, 32);
    this.secondaryLight.position.set(6, 5, -3);
    this.webglScene.add(this.secondaryLight);

    this._targetAccent = new THREE.Color('#ffc86b');
    this._targetSecondary = new THREE.Color('#f97316');

    // 3. Architectural Floor & Sacred Geometry Rings
    this.grid = new THREE.GridHelper(72, 38, '#335599', '#11182c');
    this.grid.position.y = -0.35;
    this.grid.material.transparent = true;
    this.grid.material.opacity = 0.3;
    this.webglScene.add(this.grid);

    this.floorRings = [1, 2, 3].map((r) => {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(r * 4.8 - 0.032, r * 4.8 + 0.032, 72),
        new THREE.MeshBasicMaterial({
          color: '#ffc86b', side: THREE.DoubleSide, transparent: true,
          opacity: 0.24 - r * 0.05, blending: THREE.AdditiveBlending,
        })
      );
      m.rotation.x = -Math.PI * 0.5;
      m.position.y = -0.33;
      this.webglScene.add(m);
      return m;
    });

    // Ambient starfield motes
    const MOTE_N = 110;
    const mPos = new Float32Array(MOTE_N * 3);
    for (let i = 0; i < MOTE_N; i++) {
      mPos[i * 3] = (Math.random() - 0.5) * 42;
      mPos[i * 3 + 1] = 0.4 + Math.random() * 14;
      mPos[i * 3 + 2] = (Math.random() - 0.5) * 32;
    }
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
    this.motes = new THREE.Points(mGeo, new THREE.PointsMaterial({
      map: createGlowTexture(THREE, '#ffffff', '#70a7ff', 'rgba(0,0,0,0)'),
      size: 0.24, transparent: true, opacity: 0.52,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.webglScene.add(this.motes);

    // 4. Centerpiece Platonic Solid Container + Detached Plates World Layer
    this.solidAnchor = new THREE.Group();
    this.solidAnchor.position.set(0, 3.85, 0);
    this.webglScene.add(this.solidAnchor);

    this.solidRotGroup = new THREE.Group();
    this.solidAnchor.add(this.solidRotGroup);

    this.platesWorldGroup = new THREE.Group();
    this.webglScene.add(this.platesWorldGroup);

    // Background orbiting satellite mini-solids (the other 4 Platonic shapes!)
    this.satellitesGroup = new THREE.Group();
    this.webglScene.add(this.satellitesGroup);
    this._satellites = [];
    this._buildSatellites();

    // 5. Energy Tether Orbs connecting Empty Socket -> Unfolded HoloSimScreen3D
    const tTex = createGlowTexture(THREE, '#ffffff', '#ffc86b', 'rgba(0,0,0,0)');
    this.tetherOrbs = Array.from({ length: 18 }, (_, i) => {
      const mat = new THREE.SpriteMaterial({
        map: tTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      this.webglScene.add(sp);
      return { sp, mat, phase: i / 18, idx: i };
    });

    // Subtle energy curve line from empty socket to unfolded portal
    const curveGeo = new THREE.BufferGeometry();
    curveGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(24 * 3), 3));
    this.tetherLineMat = new THREE.LineBasicMaterial({
      color: '#ffc86b', transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
    });
    this.tetherLine = new THREE.Line(curveGeo, this.tetherLineMat);
    this.webglScene.add(this.tetherLine);

    // 6. Unfolded Live Playable Simulation Screen (`HoloSimScreen3D`)
    this.simScreen = new HoloSimScreen3D(THREE, CSS3DObject, {
      url: '',
      title: 'platonic-vault :: live',
      theme: THEMES.gold,
      width: 9.2,
      height: 5.4,
      pixelWidth: 1180,
      position: [2.25, 4.35, 0.35],
      rotY: -0.09,
      startOpen: false,
      onRequestInteract: () => this.setSimInteractive(true),
    });
    this.webglScene.add(this.simScreen.webglGroup);
    this.cssScene.add(this.simScreen.cssObject);

    // Active solid face tracking
    this.faceEntries = [];
    this._raycastTargets = [];
    this._coreMeshes = null;
    this._assembleProgress = 1;

    this._raycaster = new THREE.Raycaster();
    this._bindEvents();

    if (this.solidsData.length > 0) {
      this.selectSolid(0, { silent: true });
    }

    this._lastNow = performance.now();
    this._elapsed = 0;
    this._raf = requestAnimationFrame((now) => this._tick(now));
  }

  // ==========================================================================
  // SATELLITE MINI-SOLIDS IN BACKGROUND COSMOS
  // ==========================================================================
  _buildSatellites() {
    const THREE = this.THREE;
    const defs = [
      { shape: 'tetrahedron', geo: new THREE.TetrahedronGeometry(0.62, 0), pos: [-8.6, 6.2, -7.2], col: '#ffc86b' },
      { shape: 'cube',        geo: new THREE.BoxGeometry(0.86, 0.86, 0.86), pos: [-7.4, 1.5, -8.5], col: '#70a7ff' },
      { shape: 'octahedron',  geo: new THREE.OctahedronGeometry(0.66, 0), pos: [8.4, 6.4, -7.4], col: '#76e0ad' },
      { shape: 'dodecahedron',geo: new THREE.DodecahedronGeometry(0.65, 0), pos: [8.8, 1.8, -8.2], col: '#f17bb6' },
      { shape: 'icosahedron', geo: new THREE.IcosahedronGeometry(0.66, 0), pos: [0.0, 7.6, -10.5], col: '#a886ff' },
    ];
    defs.forEach((d, idx) => {
      const grp = new THREE.Group();
      grp.position.set(...d.pos);
      const wire = new THREE.LineSegments(
        new THREE.EdgesGeometry(d.geo),
        new THREE.LineBasicMaterial({ color: d.col, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending })
      );
      const inner = new THREE.Mesh(
        d.geo,
        new THREE.MeshBasicMaterial({ color: d.col, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending })
      );
      grp.add(wire, inner);
      grp.userData = { shape: d.shape, basePos: new THREE.Vector3(...d.pos), phase: idx * 1.25 };
      this.satellitesGroup.add(grp);
      this._satellites.push(grp);
    });
  }

  // ==========================================================================
  // BUILD / REBUILD ACTIVE PLATONIC SOLID FROM MANIFEST
  // ==========================================================================
  get activeSolid() {
    return this.solidsData[this.activeSolidIdx] || null;
  }

  setActive(isActive) {
    this.active = !!isActive;
    if (!this.active) {
      this.setSimInteractive(false);
    }
  }

  setSolids(solids, keepSelection = true) {
    this.solidsData = solids || [];
    const idx = keepSelection ? clamp(this.activeSolidIdx, 0, Math.max(0, this.solidsData.length - 1)) : 0;
    this.selectSolid(idx, { silent: true, forceRebuild: true });
  }

  selectSolid(idx, { silent = false, forceRebuild = false } = {}) {
    if (!this.solidsData.length) return;
    const nextIdx = ((idx % this.solidsData.length) + this.solidsData.length) % this.solidsData.length;
    if (!forceRebuild && nextIdx === this.activeSolidIdx && this.faceEntries.length > 0) return;

    this.activeSolidIdx = nextIdx;
    this.setSimInteractive(false);
    this.peeledFaceIdx = -1;
    this._visualPeelIdx = -1;
    this._pendingPeelIdx = -1;
    this._peelProgress = 0;
    this._targetPeel = 0;
    this.hoveredFaceIdx = -1;
    this._loadedItemId = null;
    this.simScreen.setOpen(false);
    this.onFacePeelChange(null, -1, this.activeSolid);

    const solid = this.activeSolid;
    const themeInfo = DECK_THEMES[solid.theme] || DECK_THEMES.neuroviz;
    this._targetAccent.set(solid.accent || themeInfo.accent);
    this._targetSecondary.set(solid.secondary || themeInfo.secondary);
    this.simScreen.setTheme(themeInfo.holo);

    this._rebuildSolidMeshes(solid);
    this._assembleProgress = 0;
    this.solidRot.x = 0.22;
    this.solidRot.y = 0.28;
    this.solidRot.vx = 0;
    this.solidRot.vy = 0.35;

    if (!silent && this.sound) this.sound.slideTransition(nextIdx + 2);
    this.onSolidChange(solid, nextIdx, this.solidsData.length);
  }

  _clearSolidMeshes() {
    const disposeObj = (obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => {
          if (m.map) { m.map.userData.disposed = true; m.map.dispose(); }
          m.dispose();
        });
      }
    };
    while (this.solidRotGroup.children.length > 0) {
      const ch = this.solidRotGroup.children[0];
      ch.traverse(disposeObj);
      this.solidRotGroup.remove(ch);
    }
    while (this.platesWorldGroup.children.length > 0) {
      const ch = this.platesWorldGroup.children[0];
      ch.traverse(disposeObj);
      this.platesWorldGroup.remove(ch);
    }
    this.faceEntries = [];
    this._raycastTargets = [];
    this._coreMeshes = null;
  }

  _rebuildSolidMeshes(solid) {
    const THREE = this.THREE;
    this._clearSolidMeshes();

    const accentHex = solid.accent || '#70a7ff';
    const secHex = solid.secondary || '#a886ff';

    // Inner glowing sacred-geometry core (visible through seams & empty peeled sockets!)
    const coreGroup = new THREE.Group();
    const coreRadius = solid.shape === 'tetrahedron' ? 0.72 : (solid.shape === 'cube' ? 1.05 : 1.25);
    const coreMat = new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: secHex,
      emissiveIntensity: 1.35,
      roughness: 0.15,
      metalness: 0.7,
    });
    const coreMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(coreRadius, 0), coreMat);
    const coreWire = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(coreRadius * 1.28, 0)),
      new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending })
    );
    const coreHalo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: createGlowTexture(THREE, '#ffffff', accentHex, 'rgba(0,0,0,0)'),
      transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    coreHalo.scale.setScalar(coreRadius * 4.4);
    coreGroup.add(coreMesh, coreWire, coreHalo);
    this.solidRotGroup.add(coreGroup);

    // Outer orbital telemetry ring around solid
    const orbitRing = new THREE.Mesh(
      new THREE.TorusGeometry(3.45, 0.022, 10, 72),
      new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending })
    );
    orbitRing.rotation.x = Math.PI * 0.42;
    this.solidRotGroup.add(orbitRing);
    this._coreMeshes = { coreGroup, coreMesh, coreWire, orbitRing };

    // Extract exact cohesive polygonal faces
    const geomRadius = solid.shape === 'tetrahedron' ? 2.55
      : solid.shape === 'cube' ? 2.45
      : solid.shape === 'octahedron' ? 2.65
      : solid.shape === 'dodecahedron' ? 2.65
      : 2.7;

    const faces = extractPlatonicFaces(THREE, solid.shape, geomRadius);
    const items = solid.items || [];

    faces.forEach((face, idx) => {
      const item = items[idx] || null;   // null: an empty facet (no published item)

      const faceAccent = item?.accent || accentHex;
      const gapScale = solid.shape === 'icosahedron' ? 0.94 : 0.955;

      // 1) Permanent Glowing Socket Wireframe mounted directly on `solidRotGroup`
      const socketGroup = new THREE.Group();
      socketGroup.position.copy(face.centroid);
      socketGroup.quaternion.copy(face.quat);

      const rimPts = face.pts2D.map((p) => new THREE.Vector3(p.x * 0.985, p.y * 0.985, 0.005));
      const socketLineGeo = new THREE.BufferGeometry().setFromPoints(rimPts);
      const socketLineMat = new THREE.LineBasicMaterial({
        color: faceAccent, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending,
      });
      const socketLine = new THREE.LineLoop(socketLineGeo, socketLineMat);

      const socketShape = new THREE.Shape();
      face.pts2D.forEach((p, pi) => {
        const px = p.x * 0.92, py = p.y * 0.92;
        if (pi === 0) socketShape.moveTo(px, py);
        else socketShape.lineTo(px, py);
      });
      socketShape.closePath();
      const socketFillMat = new THREE.MeshBasicMaterial({
        color: faceAccent, transparent: true, opacity: 0.0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      });
      const socketFill = new THREE.Mesh(new THREE.ShapeGeometry(socketShape), socketFillMat);
      socketFill.position.z = -0.01;
      socketGroup.add(socketLine, socketFill);
      this.solidRotGroup.add(socketGroup);

      // 2) Detachable Crystalline Facet Plate in `platesWorldGroup`
      const plateGroup = new THREE.Group();

      const plateShape = new THREE.Shape();
      face.pts2D.forEach((p, pi) => {
        const px = p.x * gapScale, py = p.y * gapScale;
        if (pi === 0) plateShape.moveTo(px, py);
        else plateShape.lineTo(px, py);
      });
      plateShape.closePath();

      // Solid extruded obsidian bevel slab (gives real 3D thickness during peel-off!)
      const slabGeo = new THREE.ExtrudeGeometry(plateShape, {
        depth: 0.08,
        bevelEnabled: true,
        bevelThickness: 0.018,
        bevelSize: 0.018,
        bevelSegments: 2,
      });
      slabGeo.translate(0, 0, -0.095);
      const slabMat = new THREE.MeshStandardMaterial({
        color: '#0a1020',
        emissive: faceAccent,
        emissiveIntensity: 0.08,
        roughness: 0.32,
        metalness: 0.78,
      });
      const slabMesh = new THREE.Mesh(slabGeo, slabMat);
      slabMesh.userData.faceIndex = idx;

      // Front textured holographic polygon face (normalized 0..1 UVs centered on circumRadius!)
      const frontGeo = new THREE.ShapeGeometry(plateShape);
      const uvAttr = frontGeo.attributes.uv;
      const posAttr = frontGeo.attributes.position;
      const invSpan = 1 / (face.circumRadius * gapScale * 2);
      for (let vi = 0; vi < posAttr.count; vi++) {
        const px = posAttr.getX(vi);
        const py = posAttr.getY(vi);
        uvAttr.setXY(vi, 0.5 + px * invSpan, 0.5 + py * invSpan);
      }
      uvAttr.needsUpdate = true;

      const faceTex = createFaceCanvasTexture(THREE, item, idx, accentHex, face.nSides);
      const frontMat = new THREE.MeshStandardMaterial({
        map: faceTex,
        emissive: faceAccent,
        emissiveMap: faceTex,
        emissiveIntensity: 0.42,
        roughness: 0.22,
        metalness: 0.3,
        transparent: true,
        opacity: 0.98,
      });
      const frontMesh = new THREE.Mesh(frontGeo, frontMat);
      frontMesh.position.z = 0.008;
      frontMesh.userData.faceIndex = idx;

      // Glowing neon perimeter edge on the plate
      const edgePts = face.pts2D.map((p) => new THREE.Vector3(p.x * gapScale, p.y * gapScale, 0.014));
      const edgeLineMat = new THREE.LineBasicMaterial({
        color: faceAccent, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending,
      });
      const edgeLine = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(edgePts), edgeLineMat);

      plateGroup.add(slabMesh, frontMesh, edgeLine);
      this.platesWorldGroup.add(plateGroup);
      if (item) this._raycastTargets.push(frontMesh, slabMesh);

      this.faceEntries.push({
        index: idx,
        item,
        face,
        socketGroup,
        socketLineMat,
        socketFillMat,
        plateGroup,
        frontMat,
        slabMat,
        edgeLineMat,
        hoverLift: 0,
      });
    });
  }

  // ==========================================================================
  // FACE PEEL-OFF, SWAP, & LIVE SIM MOUNTING
  // ==========================================================================
  peelFace(faceIdx, { silent = false } = {}) {
    if (faceIdx < 0 || faceIdx >= this.faceEntries.length) return;
    if (!this.faceEntries[faceIdx].item) return;   // empty facet
    if (this.peeledFaceIdx === faceIdx && this._targetPeel === 1) return;

    this.setSimInteractive(false);

    // If another face is already peeled out, fold it back swiftly and queue the new one!
    if (this._visualPeelIdx >= 0 && this._visualPeelIdx !== faceIdx && this._peelProgress > 0.15) {
      this._pendingPeelIdx = faceIdx;
      this._targetPeel = 0;
      this.simScreen.setOpen(false);
      return;
    }

    this._startPeelFace(faceIdx, { silent });
  }

  peelByItemId(itemId) {
    const idx = this.faceEntries.findIndex((f) => f.item?.id === itemId);
    if (idx >= 0) this.peelFace(idx);
  }

  _startPeelFace(faceIdx, { silent = false } = {}) {
    const entry = this.faceEntries[faceIdx];
    if (!entry) return;

    this.peeledFaceIdx = faceIdx;
    this._visualPeelIdx = faceIdx;
    this._pendingPeelIdx = -1;
    this._targetPeel = 1;
    this._tourTimer = 0;

    // Gently nudge solid rotation so this face starts near the front
    const n = entry.face.normal;
    const targetYaw = Math.atan2(-n.x, n.z);
    this.solidRot.vy = clamp(Math.sin(targetYaw - this.solidRot.y) * 1.4, -1.2, 1.2);

    // Mount the item's sandboxed showcase player on the HoloSimScreen3D.
    const item = entry.item;
    const solid = this.activeSolid;
    const titleStr = `${solid.name.toLowerCase()} :: ${item.shortTitle || item.title}`;
    if (this._loadedItemId !== item.id) {
      this._loadedItemId = item.id;
      this.simScreen.loadUrl(item.frameUrl || item.url, titleStr);
    }

    // Sync tether color to facet accent
    this.tetherLineMat.color.set(item.accent || solid.accent || '#70a7ff');
    if (!silent && this.sound) {
      this.sound.chime(440 + (faceIdx % 8) * 55, 0.34, 0.11);
      setTimeout(() => this.sound?.chime(660 + (faceIdx % 8) * 55, 0.42, 0.08), 70);
    }
    this.onFacePeelChange(item, faceIdx, solid);
  }

  returnFace({ silent = false } = {}) {
    this.setSimInteractive(false);
    this._pendingPeelIdx = -1;
    this.peeledFaceIdx = -1;
    this._targetPeel = 0;
    this.simScreen.setOpen(false);
    if (!silent && this.sound) this.sound.chime(392, 0.28, 0.08);
    this.onFacePeelChange(null, -1, this.activeSolid);
  }

  /** Indices of facets that carry an item, in face order. */
  get filledFaces() {
    return this.faceEntries.filter((f) => f.item).map((f) => f.index);
  }

  nextFace() {
    const filled = this.filledFaces;
    if (!filled.length) return;
    const next = filled.find((i) => i > this.peeledFaceIdx) ?? filled[0];
    this.peelFace(next);
  }

  prevFace() {
    const filled = this.filledFaces;
    if (!filled.length) return;
    const before = filled.filter((i) => i < (this.peeledFaceIdx < 0 ? Infinity : this.peeledFaceIdx));
    this.peelFace(before.length ? before[before.length - 1] : filled[filled.length - 1]);
  }

  setAutoTour(on) {
    this.autoTour = !!on;
    this._tourTimer = 0;
  }

  setSimInteractive(enabled) {
    const allow = !!(enabled && this.active && this.peeledFaceIdx >= 0);
    this.simInteractive = allow;
    if (allow) this.simScreen.setOpen(true);
    this.simScreen.setInteractive(allow);
    this.onInteractiveChange(allow);
  }

  // ==========================================================================
  // POINTER INTERACTION (DRAG TO ORBIT SOLID, HOVER LIFT, CLICK TO PEEL!)
  // ==========================================================================
  _raycastFace(clientX, clientY) {
    const ndc = new this.THREE.Vector2(
      (clientX / window.innerWidth) * 2 - 1,
      -(clientY / window.innerHeight) * 2 + 1
    );
    this._raycaster.setFromCamera(ndc, this.camera);
    const hits = this._raycaster.intersectObjects(this._raycastTargets, false);
    for (const h of hits) {
      const idx = h.object.userData.faceIndex;
      if (idx !== undefined && idx !== this._visualPeelIdx) return idx;
    }
    return -1;
  }

  _bindEvents() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.webglRenderer.setSize(window.innerWidth, window.innerHeight);
      this.cssRenderer.setSize(window.innerWidth, window.innerHeight);
    });

    this.webglCanvas.addEventListener('pointerdown', (e) => {
      if (!this.active || this.simInteractive) return;
      this._dragging = true;
      this._dragMoved = false;
      this._dragStart.x = e.clientX;
      this._dragStart.y = e.clientY;
      this._lastPtr.x = e.clientX;
      this._lastPtr.y = e.clientY;
    });

    window.addEventListener('pointermove', (e) => {
      this.mouse.nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      this.mouse.ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      if (!this.active || this.simInteractive) return;

      if (this._dragging) {
        const dx = e.clientX - this._lastPtr.x;
        const dy = e.clientY - this._lastPtr.y;
        if (Math.hypot(e.clientX - this._dragStart.x, e.clientY - this._dragStart.y) > 5) {
          this._dragMoved = true;
        }
        this.solidRot.y += dx * 0.0085;
        this.solidRot.x = clamp(this.solidRot.x + dy * 0.0075, -1.25, 1.25);
        this.solidRot.vy = dx * 0.09;
        this.solidRot.vx = dy * 0.06;
        this._lastPtr.x = e.clientX;
        this._lastPtr.y = e.clientY;
        return;
      }

      const hitIdx = this._raycastFace(e.clientX, e.clientY);
      if (hitIdx !== this.hoveredFaceIdx) {
        this.hoveredFaceIdx = hitIdx;
        this.webglCanvas.style.cursor = hitIdx >= 0 ? 'pointer' : 'grab';
        const entry = hitIdx >= 0 ? this.faceEntries[hitIdx] : null;
        this.onFaceHover(entry ? entry.item : null, hitIdx, e.clientX, e.clientY);
      } else if (hitIdx >= 0) {
        this.onFaceHover(this.faceEntries[hitIdx].item, hitIdx, e.clientX, e.clientY);
      }
    });

    window.addEventListener('pointerup', () => {
      this._dragging = false;
    });

    this.webglCanvas.addEventListener('click', (e) => {
      if (!this.active || this.simInteractive || this._dragMoved) return;

      // 1) Click directly on the unfolded HoloSimScreen3D -> enter Play Live Mode!
      if (this.peeledFaceIdx >= 0 && this.simScreen.openProgress > 0.65) {
        const ndc = new this.THREE.Vector2(
          (e.clientX / window.innerWidth) * 2 - 1,
          -(e.clientY / window.innerHeight) * 2 + 1
        );
        this._raycaster.setFromCamera(ndc, this.camera);
        if (this._raycaster.intersectObject(this.simScreen.cutoutMesh).length > 0) {
          this.setSimInteractive(true);
          return;
        }
      }

      // 2) Click on any face of the Platonic Solid -> PEEL IT OFF!
      const hitIdx = this._raycastFace(e.clientX, e.clientY);
      if (hitIdx >= 0) {
        this.peelFace(hitIdx);
      }
    });
  }

  // ==========================================================================
  // 60FPS ANIMATION, PEEL-OFF BEZIER CHOREOGRAPHY & RENDER LOOP
  // ==========================================================================
  _tick(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - this._lastNow) / 1000));
    this._lastNow = now;
    this._elapsed += dt;
    const t = this._elapsed;

    if (!this.active) {
      this._raf = requestAnimationFrame((n) => this._tick(n));
      return;
    }

    const THREE = this.THREE;
    this.mouse.sx += (this.mouse.nx - this.mouse.sx) * Math.min(1, dt * 5.5);
    this.mouse.sy += (this.mouse.ny - this.mouse.sy) * Math.min(1, dt * 5.5);

    // Optional Auto-Tour cycling through faces
    if (this.autoTour && !this.simInteractive) {
      this._tourTimer += dt;
      if (this.peeledFaceIdx < 0 && this._tourTimer > 2.2) {
        this._tourTimer = 0;
        this.nextFace();
      } else if (this.peeledFaceIdx >= 0 && this._tourTimer > 9.5) {
        this._tourTimer = 0;
        this.nextFace();
      }
    }

    // Theme lighting lerp
    const cEase = Math.min(1, dt * 4.5);
    this.accentLight.color.lerp(this._targetAccent, cEase);
    this.secondaryLight.color.lerp(this._targetSecondary, cEase);
    this.floorRings.forEach((r) => r.material.color.lerp(this._targetAccent, cEase));
    this.motes.rotation.y = t * 0.024;

    // Satellite mini-solids floating gently in background
    const activeShape = this.activeSolid?.shape;
    this._satellites.forEach((s) => {
      s.visible = s.userData.shape !== activeShape;
      if (!s.visible) return;
      s.rotation.y = t * 0.35 + s.userData.phase;
      s.rotation.x = Math.sin(t * 0.4 + s.userData.phase) * 0.35;
      s.position.y = s.userData.basePos.y + Math.sin(t * 0.8 + s.userData.phase) * 0.32;
    });

    // Advance solid assembly & peel-off progress
    this._assembleProgress = Math.min(1, this._assembleProgress + dt * 1.9);
    const assembleEase = smoothstep(0, 1, this._assembleProgress);

    const peelSpeed = this._targetPeel > this._peelProgress ? 1.45 : 2.15;
    if (this._peelProgress < this._targetPeel) {
      this._peelProgress = Math.min(this._targetPeel, this._peelProgress + dt * peelSpeed);
    } else if (this._peelProgress > this._targetPeel) {
      this._peelProgress = Math.max(this._targetPeel, this._peelProgress - dt * peelSpeed);
    }

    // When fold-back completes, either clear visual peel or launch queued face!
    if (this._targetPeel === 0 && this._peelProgress <= 0.005) {
      this._peelProgress = 0;
      if (this._pendingPeelIdx >= 0) {
        const nextFace = this._pendingPeelIdx;
        this._pendingPeelIdx = -1;
        this._startPeelFace(nextFace);
      } else {
        this._visualPeelIdx = -1;
      }
    }

    // Smoothly glide the Platonic Solid to the LEFT when a face peels off!
    const hasPeel = this._visualPeelIdx >= 0 && this._peelProgress > 0.01;
    const shiftT = smoothstep(0.08, 0.72, this._peelProgress);
    const solidTargetX = lerp(0.0, -5.05, shiftT);
    const solidTargetY = 3.85 + Math.sin(t * 1.15) * 0.14;
    const solidTargetZ = lerp(0.25, -0.55, shiftT);
    const solidTargetScale = lerp(1.04, 0.78, shiftT);

    this.solidAnchor.position.x = lerp(this.solidAnchor.position.x, solidTargetX, Math.min(1, dt * 6));
    this.solidAnchor.position.y = solidTargetY;
    this.solidAnchor.position.z = lerp(this.solidAnchor.position.z, solidTargetZ, Math.min(1, dt * 6));
    const curScale = lerp(this.solidAnchor.scale.x, solidTargetScale, Math.min(1, dt * 6));
    this.solidAnchor.scale.setScalar(curScale);

    // Solid idle orbit + drag inertia
    if (!this._dragging) {
      const idleSpin = this.hoveredFaceIdx >= 0 ? 0.06 : (hasPeel ? 0.16 : 0.28);
      this.solidRot.vy = lerp(this.solidRot.vy, idleSpin, Math.min(1, dt * 2.5));
      this.solidRot.vx = lerp(this.solidRot.vx, 0, Math.min(1, dt * 3.5));
      this.solidRot.y += this.solidRot.vy * dt;
      this.solidRot.x = clamp(this.solidRot.x + this.solidRot.vx * dt, -1.25, 1.25);
    }
    this.solidRotGroup.rotation.set(this.solidRot.x, this.solidRot.y, 0);

    // Animate inner glowing energy core
    if (this._coreMeshes) {
      this._coreMeshes.coreMesh.rotation.y = -t * 0.9;
      this._coreMeshes.coreMesh.rotation.x = t * 0.55;
      this._coreMeshes.coreWire.rotation.y = t * 0.6;
      this._coreMeshes.orbitRing.rotation.z = t * 0.32;
    }

    this.solidAnchor.updateMatrixWorld(true);

    // Target world transform of unfolded HoloSimScreen3D
    const screenPos = this.simScreen.webglGroup.position;
    const screenQuat = this.simScreen.webglGroup.quaternion;

    const homePos = new THREE.Vector3();
    const homeQuat = new THREE.Quaternion();
    const homeScale = new THREE.Vector3();
    const homeNormal = new THREE.Vector3();
    const peelSocketPos = new THREE.Vector3();
    const liftPos = new THREE.Vector3();
    const midArcPos = new THREE.Vector3();
    const hingeQuat = new THREE.Quaternion();
    const xAxis = new THREE.Vector3(1, 0, 0);

    // Update EVERY facet plate & its permanent glowing socket!
    for (const entry of this.faceEntries) {
      entry.socketGroup.matrixWorld.decompose(homePos, homeQuat, homeScale);
      homeNormal.set(0, 0, 1).applyQuaternion(homeQuat).normalize();

      const isPeeled = entry.index === this._visualPeelIdx && this._peelProgress > 0.001;
      const isHovered = entry.index === this.hoveredFaceIdx && !isPeeled;

      // Hover lift along normal ("ready to peel!")
      const targetHover = isHovered ? 0.22 : 0;
      entry.hoverLift = lerp(entry.hoverLift, targetHover, Math.min(1, dt * 11));

      if (isPeeled) {
        peelSocketPos.copy(homePos);

        // Glowing empty socket pulses dramatically while face is peeled off!
        entry.socketLineMat.opacity = 0.72 + Math.sin(t * 7.5) * 0.28;
        entry.socketFillMat.opacity = 0.22 + Math.sin(t * 5.0) * 0.1;

        const p = this._peelProgress;
        // Phase 1: Lift cleanly off the solid along face normal + hinge-peel tilt
        const liftT = smoothstep(0.0, 0.34, p);
        const flyT = smoothstep(0.18, 0.84, p);
        const unfoldFade = smoothstep(0.54, 0.82, p);

        liftPos.copy(homePos).addScaledVector(homeNormal, 1.15 * liftT);
        midArcPos.lerpVectors(liftPos, screenPos, 0.5);
        midArcPos.y += 1.05;
        midArcPos.z += 0.65;

        // Quadratic Bezier flight from lifted detachment point -> HoloSimScreen3D
        const omt = 1 - flyT;
        entry.plateGroup.position.set(
          omt * omt * liftPos.x + 2 * omt * flyT * midArcPos.x + flyT * flyT * screenPos.x,
          omt * omt * liftPos.y + 2 * omt * flyT * midArcPos.y + flyT * flyT * screenPos.y,
          omt * omt * liftPos.z + 2 * omt * flyT * midArcPos.z + flyT * flyT * screenPos.z
        );

        // Hinge tilt during peel-off, then slerp flat to face camera!
        hingeQuat.setFromAxisAngle(xAxis, -0.32 * Math.sin(liftT * Math.PI));
        const liftedQuat = homeQuat.clone().multiply(hingeQuat);
        entry.plateGroup.quaternion.slerpQuaternions(liftedQuat, screenQuat, flyT);

        // Scale smoothly as it dissolves into the widescreen portal
        const expandScale = curScale * (1 + flyT * 0.48);
        entry.plateGroup.scale.setScalar(expandScale);

        const plateOpacity = 1 - unfoldFade;
        entry.plateGroup.visible = plateOpacity > 0.02;
        entry.frontMat.opacity = plateOpacity;
        entry.edgeLineMat.opacity = clamp(plateOpacity * 1.35, 0, 1);
        entry.slabMat.emissiveIntensity = 0.2 + flyT * 0.75;
      } else {
        // Seated on the Platonic Solid (with subtle entrance assembly burst!)
        const assembleOffset = (1 - assembleEase) * 3.8;
        entry.plateGroup.visible = true;
        entry.plateGroup.position.copy(homePos).addScaledVector(homeNormal, entry.hoverLift + assembleOffset);
        entry.plateGroup.quaternion.copy(homeQuat);
        entry.plateGroup.scale.setScalar(curScale * (0.4 + 0.6 * assembleEase));

        entry.frontMat.opacity = 0.98;
        entry.frontMat.emissiveIntensity = isHovered ? 0.82 : 0.42;
        entry.slabMat.emissiveIntensity = isHovered ? 0.35 : 0.08;
        entry.edgeLineMat.opacity = isHovered ? 1.0 : 0.72;
        entry.socketLineMat.opacity = isHovered ? 0.85 : 0.26;
        entry.socketFillMat.opacity = isHovered ? 0.14 : 0.0;
      }
    }

    // Open the live HoloSimScreen3D right as the peeled polygon arrives and unfolds!
    if (this._targetPeel === 1 && this._peelProgress > 0.50) {
      this.simScreen.setOpen(true);
    } else if (this._targetPeel === 0) {
      this.simScreen.setOpen(false);
    }
    this.simScreen.update(dt);

    // Energy tether particles + glowing Bezier curve connecting empty socket -> live portal!
    const tetherAlpha = (this._visualPeelIdx >= 0 && !this.simInteractive)
      ? smoothstep(0.32, 0.85, this._peelProgress)
      : 0;
    const dstAnchor = new THREE.Vector3(
      screenPos.x - this.simScreen.width * 0.48,
      screenPos.y,
      screenPos.z + 0.05
    );
    const ctrlPt = new THREE.Vector3(
      (peelSocketPos.x + dstAnchor.x) * 0.5,
      Math.max(peelSocketPos.y, dstAnchor.y) + 1.55,
      Math.max(peelSocketPos.z, dstAnchor.z) + 1.15
    );

    if (tetherAlpha > 0.02) {
      this.tetherLine.visible = true;
      this.tetherLineMat.opacity = tetherAlpha * 0.42;
      const lp = this.tetherLine.geometry.attributes.position;
      for (let i = 0; i < 24; i++) {
        const u = i / 23;
        const omt = 1 - u;
        lp.setXYZ(
          i,
          omt * omt * peelSocketPos.x + 2 * omt * u * ctrlPt.x + u * u * dstAnchor.x,
          omt * omt * peelSocketPos.y + 2 * omt * u * ctrlPt.y + u * u * dstAnchor.y,
          omt * omt * peelSocketPos.z + 2 * omt * u * ctrlPt.z + u * u * dstAnchor.z
        );
      }
      lp.needsUpdate = true;
    } else {
      this.tetherLine.visible = false;
    }

    for (const o of this.tetherOrbs) {
      if (tetherAlpha < 0.03) {
        o.sp.visible = false;
        continue;
      }
      o.sp.visible = true;
      const u = (t * 0.85 + o.phase) % 1;
      const omt = 1 - u;
      o.sp.position.set(
        omt * omt * peelSocketPos.x + 2 * omt * u * ctrlPt.x + u * u * dstAnchor.x,
        omt * omt * peelSocketPos.y + 2 * omt * u * ctrlPt.y + u * u * dstAnchor.y + Math.sin(u * 9 + o.idx) * 0.1,
        omt * omt * peelSocketPos.z + 2 * omt * u * ctrlPt.z + u * u * dstAnchor.z
      );
      const env = Math.sin(u * Math.PI);
      o.sp.scale.setScalar(0.18 + env * 0.22);
      o.mat.opacity = env * 0.92 * tetherAlpha;
    }

    // Camera Framing (zooms flush into HoloSimScreen3D in Play Live Mode!)
    let desiredPos, desiredLook;
    if (this.simInteractive) {
      const f = this.simScreen.getCameraFraming(this.camera, { fillRatio: 0.91 });
      desiredPos = f.position;
      desiredLook = f.lookAt;
    } else if (hasPeel) {
      desiredPos = new THREE.Vector3(0.35 + this.mouse.sx * 0.85, 4.1 - this.mouse.sy * 0.45, 16.4);
      desiredLook = new THREE.Vector3(0.35, 3.82, 0.0);
    } else {
      desiredPos = new THREE.Vector3(this.mouse.sx * 1.4, 4.25 - this.mouse.sy * 0.65, 13.6);
      desiredLook = new THREE.Vector3(0.0, 3.85, 0.0);
    }

    const camEase = Math.min(1, dt * 4.6);
    this.camPosSmooth.lerp(desiredPos, camEase);
    this.camLookSmooth.lerp(desiredLook, camEase);
    this.camera.position.copy(this.camPosSmooth);
    this.camera.lookAt(this.camLookSmooth);

    this.cssRenderer.render(this.cssScene, this.camera);
    this.webglRenderer.render(this.webglScene, this.camera);

    this._raf = requestAnimationFrame((n) => this._tick(n));
  }
}
