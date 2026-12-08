/**
 * holo-code-stream.js
 * ============================================================================
 * A floating holographic code screen that "streams" text in like a model
 * generating it, grows to fit what it shows, wraps long lines, auto-scrolls,
 * and is fed by a beam of glowing orbs from a source point (spec 356).
 *
 * Exports:
 *   THEMES              colour sets shared by the deck, the vault and the sim screen
 *   createGlowTexture   radial glow sprite texture (cached)
 *   HoloCodeStream3D    the screen itself
 *
 * Plain text only: the screen is a canvas texture, so nothing it shows is ever
 * parsed as HTML.
 */

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** accent: main glow; accentBright: highlights; border: frame lines. */
export const THEMES = {
  neuroviz: { name: 'neuroviz', accent: '#70a7ff', accentBright: '#bcd5ff', border: '#70a7ff', secondary: '#a886ff' },
  purple:   { name: 'purple',   accent: '#a886ff', accentBright: '#d9c9ff', border: '#a886ff', secondary: '#f17bb6' },
  gold:     { name: 'gold',     accent: '#ffc86b', accentBright: '#ffe4b0', border: '#f5bd52', secondary: '#f59e0b' },
  cyber:    { name: 'cyber',    accent: '#76e0ad', accentBright: '#c3f5dc', border: '#76e0ad', secondary: '#38bdf8' },
  pink:     { name: 'pink',     accent: '#f17bb6', accentBright: '#ffc6e2', border: '#f17bb6', secondary: '#a886ff' },
  claude:   { name: 'claude',   accent: '#f3a183', accentBright: '#ffd3c2', border: '#f3a183', secondary: '#eab96f' },
  gemini:   { name: 'gemini',   accent: '#4285f4', accentBright: '#a8c7fa', border: '#60a5fa', secondary: '#a78bfa' },
};

const glowCache = new Map();

/** A soft radial glow: inner colour at the centre, mid, then outer at the rim. */
export function createGlowTexture(THREE, inner = '#ffffff', mid = '#70a7ff', outer = 'rgba(0,0,0,0)') {
  const key = `${inner}|${mid}|${outer}`;
  if (glowCache.has(key)) return glowCache.get(key);
  const size = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.22, mid);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  glowCache.set(key, tex);
  return tex;
}

// ============================================================================
// Text layout + drawing on one canvas, sized for the screen's largest extent.
// ============================================================================
const MONO = '"SF Mono", "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';

function lineKind(line) {
  const s = line.trimStart();
  if (/^---\s*$/.test(s)) return 'sep';
  if (s.startsWith('✓')) return 'ok';
  if (s.startsWith('+')) return 'add';
  if (s.startsWith('-') && !s.startsWith('--')) return 'del';
  if (s.startsWith('>')) return 'note';
  if (s.startsWith('//') || s.startsWith('#') || s.startsWith('/*') || s.startsWith('*')) return 'comment';
  return 'code';
}

const KIND_COLOR = {
  code: '#dbe5f7', add: '#86efac', del: '#fca5a5', ok: '#6ee7b7', note: '#94a3b8', comment: '#7f8ca3', sep: '#475569',
};

class CodeCanvas {
  constructor({ maxWidth, maxHeight, pixelsPerUnit, fontSize, lineHeight }) {
    this.ppu = pixelsPerUnit;
    this.fontSize = fontSize;
    this.lineHeight = lineHeight;
    this.padX = Math.round(fontSize * 1.1);
    this.headerH = Math.round(lineHeight * 1.25);
    this.padTop = Math.round(lineHeight * 0.45);
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.ceil(maxWidth * pixelsPerUnit);
    this.canvas.height = Math.ceil(maxHeight * pixelsPerUnit);
    this.ctx = this.canvas.getContext('2d');
    this.ctx.font = `500 ${fontSize}px ${MONO}`;
    this.charW = this.ctx.measureText('M').width || fontSize * 0.6;
    this.text = '';
    this.title = '';
    this.lines = [];
    this._wrapCols = 0;
  }

  getTotalChars() { return this.text.length; }

  setText(text, title) {
    this.text = String(text ?? '');
    if (title !== undefined) this.title = String(title ?? '');
    this._wrapCols = 0;
  }

  /** Visual lines for a wrap width in columns; cached until the text changes. */
  layout(cols) {
    cols = Math.max(12, Math.floor(cols));
    if (cols === this._wrapCols) return this.lines;
    this._wrapCols = cols;
    const out = [];
    let offset = 0;
    for (const raw of this.text.split('\n')) {
      const kind = lineKind(raw);
      if (raw.length <= cols) {
        out.push({ text: raw, start: offset, kind });
      } else {
        // Wrap at a space where possible; continuation lines get a small indent.
        let pos = 0;
        let first = true;
        while (pos < raw.length) {
          const width = first ? cols : cols - 2;
          let end = Math.min(raw.length, pos + width);
          if (end < raw.length) {
            const space = raw.lastIndexOf(' ', end);
            if (space > pos + width * 0.5) end = space + 1;
          }
          out.push({ text: (first ? '' : '  ') + raw.slice(pos, end), start: offset + pos, kind, cont: !first });
          pos = end;
          first = false;
        }
      }
      offset += raw.length + 1;
    }
    this.lines = out;
    return out;
  }

  /** Index of the visual line holding character `chars`, and the column inside it. */
  cursorAt(chars) {
    const lines = this.lines;
    for (let i = lines.length - 1; i >= 0; i--) {
      if (chars >= lines[i].start) {
        const col = Math.min(chars - lines[i].start, lines[i].text.length - (lines[i].cont ? 2 : 0));
        return { line: i, col: col + (lines[i].cont ? 2 : 0) };
      }
    }
    return { line: 0, col: 0 };
  }

  /** Pixel size the revealed text needs. */
  needed(chars) {
    const { line } = this.cursorAt(chars);
    let widest = 0;
    for (let i = 0; i <= line && i < this.lines.length; i++) {
      const l = this.lines[i];
      const visible = i === line ? Math.min(l.text.length, chars - l.start + (l.cont ? 2 : 0)) : l.text.length;
      if (visible > widest) widest = visible;
    }
    return {
      w: widest * this.charW + this.padX * 2,
      h: this.headerH + this.padTop * 2 + (line + 1) * this.lineHeight,
      line,
    };
  }

  draw(chars, wPx, hPx, theme, scrollPx, cursorOn) {
    const ctx = this.ctx;
    const W = Math.max(40, Math.min(this.canvas.width, Math.round(wPx)));
    const H = Math.max(40, Math.min(this.canvas.height, Math.round(hPx)));
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // Glass panel
    const r = 16;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(1, 1, W - 2, H - 2, r);
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, 'rgba(14, 20, 36, 0.93)');
    bg.addColorStop(1, 'rgba(6, 10, 20, 0.95)');
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = `${theme.border}aa`;
    ctx.stroke();
    ctx.clip();

    // Header bar
    ctx.fillStyle = `${theme.accent}22`;
    ctx.fillRect(0, 0, W, this.headerH);
    ctx.fillStyle = `${theme.accent}55`;
    ctx.fillRect(0, this.headerH - 1, W, 1);
    const dotY = this.headerH / 2;
    ['#f87171', '#fbbf24', '#4ade80'].forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(this.padX + i * 18, dotY, 5, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.font = `600 ${Math.round(this.fontSize * 0.82)}px ${MONO}`;
    ctx.fillStyle = theme.accentBright;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const titleX = this.padX + 3 * 18 + 8;
    const maxTitle = Math.max(0, Math.floor((W - titleX - this.padX) / (this.charW * 0.82)));
    const title = this.title.length > maxTitle ? `${this.title.slice(0, Math.max(0, maxTitle - 1))}…` : this.title;
    ctx.fillText(title, titleX, dotY + 1);

    // Code lines
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, this.headerH, W, H - this.headerH);
    ctx.clip();
    ctx.font = `500 ${this.fontSize}px ${MONO}`;
    ctx.textBaseline = 'alphabetic';
    const top = this.headerH + this.padTop - scrollPx;
    const cursor = this.cursorAt(chars);
    const first = Math.max(0, Math.floor(scrollPx / this.lineHeight) - 1);
    const last = Math.min(this.lines.length - 1, cursor.line);
    for (let i = first; i <= last; i++) {
      const l = this.lines[i];
      const y = top + (i + 1) * this.lineHeight - this.lineHeight * 0.28;
      const visible = i === cursor.line ? l.text.slice(0, cursor.col) : l.text;
      if (l.kind === 'add' || l.kind === 'del') {
        ctx.fillStyle = l.kind === 'add' ? 'rgba(74, 222, 128, 0.08)' : 'rgba(248, 113, 113, 0.08)';
        ctx.fillRect(0, y - this.lineHeight * 0.74, W, this.lineHeight);
      }
      ctx.fillStyle = l.kind === 'code' ? KIND_COLOR.code : KIND_COLOR[l.kind];
      ctx.fillText(visible, this.padX, y);
    }
    // Block cursor
    if (cursorOn) {
      const y = top + cursor.line * this.lineHeight + this.lineHeight * 0.16;
      ctx.fillStyle = theme.accentBright;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(this.padX + cursor.col * this.charW, y, Math.max(2, this.charW * 0.62), this.lineHeight * 0.74);
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    // Scanline sheen
    ctx.fillStyle = 'rgba(255,255,255,0.018)';
    for (let y = this.headerH; y < H; y += 4) ctx.fillRect(0, y, W, 1);
    ctx.restore();
    return this.cursorAt(chars);
  }
}

// ============================================================================
// The screen
// ============================================================================
export class HoloCodeStream3D {
  constructor(THREE, opts = {}) {
    this.THREE = THREE;
    this.theme = opts.theme || THEMES.neuroviz;
    this.minWidth = opts.minWidth ?? 3.6;
    this.maxWidth = opts.maxWidth ?? 8.2;
    this.minHeight = opts.minHeight ?? 1.5;
    this.maxHeight = opts.maxHeight ?? 5.5;
    this.growLerp = opts.growLerp ?? 6;
    this.autoGrow = opts.autoGrow !== false;
    this.charsPerSec = opts.charsPerSec ?? 60;
    this.streamJitter = opts.streamJitter ?? 0.35;
    this.ppu = opts.pixelsPerUnit ?? 96;

    this.codeCanvas = new CodeCanvas({
      maxWidth: this.maxWidth, maxHeight: this.maxHeight, pixelsPerUnit: this.ppu,
      fontSize: opts.fontSize ?? 18, lineHeight: opts.lineHeight ?? 31,
    });
    this.codeCanvas.setText(opts.text || '', opts.title || '');

    this.width = this.minWidth;
    this.height = this.minHeight;
    this._targetW = this.width;
    this._targetH = this.height;
    this._manualW = opts.width ?? 7.6;
    this._manualH = opts.height ?? 4.8;
    this.revealedChars = opts.mode === 'instant' ? this.codeCanvas.getTotalChars() : 0;
    this._scroll = 0;
    this._burst = { mult: 1, left: 0 };
    this._alpha = 0;
    this._dirty = true;
    this._lastDraw = { chars: -1, w: 0, h: 0, cursor: null, scroll: -1 };
    this._cursorLocal = new THREE.Vector3();

    // Root (world space) + the screen's own group (moved by the deck).
    this.group = new THREE.Group();
    this.terminalGroup = new THREE.Group();
    this.terminalGroup.position.set(...(opts.terminalPos || [0, 3.8, 0]));
    this.terminalGroup.rotation.y = opts.terminalRotY ?? 0;
    this.group.add(this.terminalGroup);

    this.texture = new THREE.CanvasTexture(this.codeCanvas.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.panelMat = new THREE.MeshBasicMaterial({
      map: this.texture, transparent: true, side: THREE.DoubleSide, toneMapped: false, depthWrite: false,
    });
    this.panel = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.panelMat);
    this.terminalGroup.add(this.panel);

    // Soft glow behind the panel
    this.backGlowMat = new THREE.MeshBasicMaterial({
      map: createGlowTexture(THREE, `${this.theme.accent}`, `${this.theme.accent}55`, 'rgba(0,0,0,0)'),
      transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    this.backGlow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.backGlowMat);
    this.backGlow.position.z = -0.06;
    this.terminalGroup.add(this.backGlow);

    // Corner brackets (rebuilt per frame from width/height)
    this.frameGeo = new THREE.BufferGeometry();
    this.frameGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(16 * 3), 3));
    this.frameMat = new THREE.LineBasicMaterial({ color: this.theme.border, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending });
    this.frame = new THREE.LineSegments(this.frameGeo, this.frameMat);
    this.terminalGroup.add(this.frame);

    // Stream beam: source -> apex -> cursor, as a curve and a train of orbs.
    this.sourcePos = new THREE.Vector3(...(opts.sourcePos || [-4, 3.8, 0]));
    this.apexPos = new THREE.Vector3(...(opts.apexPos || [-1, 5.6, 0]));
    const beamGeo = new THREE.BufferGeometry();
    beamGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(32 * 3), 3));
    this.beamMat = new THREE.LineBasicMaterial({ color: this.theme.accent, transparent: true, opacity: 0, blending: THREE.AdditiveBlending });
    this.beam = new THREE.Line(beamGeo, this.beamMat);
    this.beam.frustumCulled = false;
    this.group.add(this.beam);

    this.orbTex = createGlowTexture(THREE, '#ffffff', this.theme.accent, 'rgba(0,0,0,0)');
    this.orbs = Array.from({ length: opts.orbCount ?? 20 }, (_, i) => {
      const mat = new THREE.SpriteMaterial({ map: this.orbTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const sp = new THREE.Sprite(mat);
      this.group.add(sp);
      return { sp, mat, phase: i / (opts.orbCount ?? 20) };
    });
    this.sourceRingMat = new THREE.SpriteMaterial({
      map: createGlowTexture(THREE, `${this.theme.accentBright}`, `${this.theme.accent}66`, 'rgba(0,0,0,0)'),
      transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.sourceRing = new THREE.Sprite(this.sourceRingMat);
    this.group.add(this.sourceRing);

    this._applySize();
  }

  // ── content ──────────────────────────────────────────────────────────────
  get isStreaming() { return this.revealedChars < this.codeCanvas.getTotalChars(); }
  get streamProgress() {
    const total = this.codeCanvas.getTotalChars();
    return total ? clamp(this.revealedChars / total, 0, 1) : 1;
  }

  setText(text, title, { resetCursor = true, instant = false } = {}) {
    this.codeCanvas.setText(text, title);
    const total = this.codeCanvas.getTotalChars();
    if (instant) this.revealedChars = total;
    else if (resetCursor) { this.revealedChars = 0; this._scroll = 0; }
    else this.revealedChars = Math.min(this.revealedChars, total);
    this._dirty = true;
  }

  appendText(chunk) {
    this.codeCanvas.setText(this.codeCanvas.text + String(chunk ?? ''));
    this._dirty = true;
  }

  clear(title = '') {
    this.codeCanvas.setText('', title);
    this.revealedChars = 0;
    this._scroll = 0;
    this._dirty = true;
  }

  setTheme(theme) {
    if (!theme || theme === this.theme) return;
    this.theme = theme;
    const THREE = this.THREE;
    this.frameMat.color.set(theme.border);
    this.beamMat.color.set(theme.accent);
    this.orbTex = createGlowTexture(THREE, '#ffffff', theme.accent, 'rgba(0,0,0,0)');
    for (const o of this.orbs) { o.mat.map = this.orbTex; o.mat.needsUpdate = true; }
    this.backGlowMat.map = createGlowTexture(THREE, theme.accent, `${theme.accent}55`, 'rgba(0,0,0,0)');
    this.backGlowMat.needsUpdate = true;
    this.sourceRingMat.map = createGlowTexture(THREE, theme.accentBright, `${theme.accent}66`, 'rgba(0,0,0,0)');
    this.sourceRingMat.needsUpdate = true;
    this._dirty = true;
  }

  /** Fixed size (used when autoGrow is off). */
  resize(w, h) {
    this._manualW = clamp(w, 0.5, this.maxWidth);
    this._manualH = clamp(h, 0.5, this.maxHeight);
    this._dirty = true;
  }

  // ── geometry ─────────────────────────────────────────────────────────────
  _applySize() {
    const w = this.width;
    const h = this.height;
    this.panel.scale.set(w, h, 1);
    this.backGlow.scale.set(w * 1.45, h * 1.6, 1);
    this.texture.repeat.set(w / this.maxWidth, h / this.maxHeight);
    this.texture.offset.set(0, 1 - h / this.maxHeight);
    const x = w / 2 + 0.05;
    const y = h / 2 + 0.05;
    const c = Math.min(w, h) * 0.12;
    const z = 0.01;
    const p = this.frameGeo.attributes.position;
    const segs = [
      [-x, y, -x + c, y], [-x, y, -x, y - c],
      [x, y, x - c, y], [x, y, x, y - c],
      [-x, -y, -x + c, -y], [-x, -y, -x, -y + c],
      [x, -y, x - c, -y], [x, -y, x, -y + c],
    ];
    segs.forEach(([x1, y1, x2, y2], i) => {
      p.setXYZ(i * 2, x1, y1, z);
      p.setXYZ(i * 2 + 1, x2, y2, z);
    });
    p.needsUpdate = true;
  }

  _advance(dt) {
    const total = this.codeCanvas.getTotalChars();
    if (this.revealedChars >= total) return;
    let mult = 1;
    if (this.streamJitter > 0) {
      this._burst.left -= dt;
      if (this._burst.left <= 0) {
        const pause = Math.random() < this.streamJitter * 0.3;
        this._burst.mult = pause ? 0 : 0.45 + Math.random() * (1 + this.streamJitter * 2);
        this._burst.left = pause ? 0.06 + Math.random() * 0.25 : 0.05 + Math.random() * 0.22;
      }
      mult = this._burst.mult;
    }
    this.revealedChars = Math.min(total, this.revealedChars + this.charsPerSec * mult * dt);
    // Runs of indentation appear at once, as a model's tokens would.
    const text = this.codeCanvas.text;
    let i = Math.floor(this.revealedChars);
    while (i < total && text[i] === ' ' && text[i - 1] === ' ') i++;
    if (i > this.revealedChars) this.revealedChars = i;
  }

  /**
   * @param {number} t  seconds since start
   * @param {number} visibility  0..1 multiplier
   * @param {{ dt?, alpha?, beamIntensity?, streamIntensity?, sourcePos?, apexPos?, beamEndPos?, beamRadius? }} o
   */
  update(t, visibility = 1, o = {}) {
    const dt = o.dt ?? 1 / 60;
    const targetAlpha = clamp((o.alpha ?? 1) * visibility, 0, 1);
    this._alpha += (targetAlpha - this._alpha) * Math.min(1, dt * 6);
    const alpha = this._alpha;
    this.group.visible = alpha > 0.01;
    if (!this.group.visible) return;
    if (o.sourcePos) this.sourcePos.set(...o.sourcePos);
    if (o.apexPos) this.apexPos.set(...o.apexPos);

    this._advance(dt * (o.streamIntensity ?? 1));

    const cc = this.codeCanvas;
    const chars = Math.floor(this.revealedChars);
    // Wrap at the largest width when growing, else at the fixed width.
    const wrapW = (this.autoGrow ? this.maxWidth : this._manualW) * this.ppu - cc.padX * 2;
    cc.layout(wrapW / cc.charW);
    const need = cc.needed(chars);
    if (this.autoGrow) {
      this._targetW = clamp(need.w / this.ppu + 0.1, this.minWidth, this.maxWidth);
      this._targetH = clamp(need.h / this.ppu, this.minHeight, this.maxHeight);
    } else {
      this._targetW = this._manualW;
      this._targetH = this._manualH;
    }
    const g = Math.min(1, dt * this.growLerp);
    this.width += (this._targetW - this.width) * g;
    this.height += (this._targetH - this.height) * g;
    this._applySize();

    // Keep the cursor line in view once the text is taller than the screen.
    const hPx = this.height * this.ppu;
    const overflow = Math.max(0, need.h - hPx + cc.lineHeight * 0.3);
    this._scroll += (overflow - this._scroll) * Math.min(1, dt * 8);

    const cursorOn = this.isStreaming || Math.floor(t * 2.2) % 2 === 0;
    const wPx = this.width * this.ppu;
    const last = this._lastDraw;
    if (this._dirty || chars !== last.chars || Math.abs(wPx - last.w) > 0.5 || Math.abs(hPx - last.h) > 0.5
      || cursorOn !== last.cursor || Math.abs(this._scroll - last.scroll) > 0.5) {
      const cur = cc.draw(chars, wPx, hPx, this.theme, this._scroll, cursorOn);
      this.texture.needsUpdate = true;
      this._dirty = false;
      Object.assign(last, { chars, w: wPx, h: hPx, cursor: cursorOn, scroll: this._scroll });
      this._cursorLocal.set(
        -this.width / 2 + (cc.padX + cur.col * cc.charW) / this.ppu,
        this.height / 2 - (cc.headerH + cc.padTop + (cur.line + 0.5) * cc.lineHeight - this._scroll) / this.ppu,
        0.02,
      );
    }

    this.panelMat.opacity = alpha;
    this.frameMat.opacity = alpha * (0.65 + 0.25 * Math.sin(t * 2.4));
    this.backGlowMat.opacity = alpha * (this.isStreaming ? 0.34 : 0.2);

    // Beam + orbs: source -> apex -> cursor.
    const beam = clamp((o.beamIntensity ?? 0.5) * alpha, 0, 1);
    this.terminalGroup.updateMatrixWorld(true);
    const end = this.terminalGroup.localToWorld(this._cursorLocal.clone());
    const s = this.sourcePos;
    const a = this.apexPos;
    const bp = this.beam.geometry.attributes.position;
    for (let i = 0; i < 32; i++) {
      const u = i / 31;
      const m = 1 - u;
      bp.setXYZ(i, m * m * s.x + 2 * m * u * a.x + u * u * end.x, m * m * s.y + 2 * m * u * a.y + u * u * end.y, m * m * s.z + 2 * m * u * a.z + u * u * end.z);
    }
    bp.needsUpdate = true;
    this.beamMat.opacity = beam * 0.38;
    for (const orb of this.orbs) {
      if (beam < 0.02) { orb.sp.visible = false; continue; }
      orb.sp.visible = true;
      const u = (t * (this.isStreaming ? 0.95 : 0.4) + orb.phase) % 1;
      const m = 1 - u;
      orb.sp.position.set(
        m * m * s.x + 2 * m * u * a.x + u * u * end.x,
        m * m * s.y + 2 * m * u * a.y + u * u * end.y + Math.sin(u * 12 + orb.phase * 30) * 0.05,
        m * m * s.z + 2 * m * u * a.z + u * u * end.z,
      );
      const env = Math.sin(u * Math.PI);
      orb.sp.scale.setScalar(0.12 + env * 0.2);
      orb.mat.opacity = env * beam;
    }
    this.sourceRing.position.copy(s);
    this.sourceRing.scale.setScalar((o.beamRadius ?? 1.2) * (1 + 0.08 * Math.sin(t * 5)));
    this.sourceRingMat.opacity = beam * 0.35;
  }

  /**
   * Where a camera should sit to frame the screen.
   * mode: 'frame' (whole screen), 'cursor' (lean towards the cursor), 'wide'.
   */
  getCameraFraming(camera, { mode = 'frame', fillRatio = 0.7, cursorZoom = 0.6, yawOffset = 0 } = {}) {
    const THREE = this.THREE;
    this.terminalGroup.updateMatrixWorld(true);
    const center = new THREE.Vector3().setFromMatrixPosition(this.terminalGroup.matrixWorld);
    const q = new THREE.Quaternion();
    this.terminalGroup.getWorldQuaternion(q);
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    normal.applyAxisAngle(new THREE.Vector3(0, 1, 0), yawOffset).normalize();
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const fill = clamp(fillRatio, 0.1, 1);
    const distH = (this.height / 2) / (tanV * fill);
    const distW = (this.width / 2) / (tanV * camera.aspect * fill);
    let dist = Math.max(distH, distW, 2.5);
    let lookAt = center.clone();
    if (mode === 'cursor') {
      const cur = this.terminalGroup.localToWorld(this._cursorLocal.clone());
      lookAt = center.clone().lerp(cur, clamp(cursorZoom, 0, 1));
      dist *= 1 - clamp(cursorZoom, 0, 1) * 0.42;
    } else if (mode === 'wide') {
      dist *= 1.9;
      lookAt.y -= 0.4;
    }
    const position = lookAt.clone().addScaledVector(normal, dist);
    if (mode === 'wide') position.y += 1.6;
    return { position, lookAt };
  }
}
