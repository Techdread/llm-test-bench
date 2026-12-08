// Forge 3D simulation runtime 1.0.0 — a small live plot (spec 354 phase 3).
// One metric against model time on a canvas: no library, cheap enough to update
// every frame. Keeps the last `max` samples; the y range follows the data.

export function createPlot(canvas, { max = 400, color = '#14b8a6' } = {}) {
  const ts = [];
  const vs = [];
  let dirty = true;
  const draw = () => {
    const w = canvas.clientWidth || 260; const h = canvas.clientHeight || 34;
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    if (vs.length < 2) return;
    let lo = Infinity; let hi = -Infinity;
    for (const v of vs) { if (v < lo) lo = v; if (v > hi) hi = v; }
    if (!(hi > lo)) { hi = lo + 1; lo -= 1; }
    const t0 = ts[0]; const t1 = ts[ts.length - 1] || 1;
    g.strokeStyle = color; g.lineWidth = 1.5;
    g.beginPath();
    for (let i = 0; i < vs.length; i++) {
      const x = ((ts[i] - t0) / Math.max(1e-9, t1 - t0)) * (w - 2) + 1;
      const y = h - 2 - ((vs[i] - lo) / (hi - lo)) * (h - 4);
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.stroke();
    g.fillStyle = '#6b7280'; g.font = '10px system-ui'; g.textAlign = 'right';
    g.fillText(String(+hi.toPrecision(3)), w - 2, 10);
    g.fillText(String(+lo.toPrecision(3)), w - 2, h - 2);
  };
  let raf = 0;
  return {
    push(t, v) {
      if (!Number.isFinite(v)) return;
      ts.push(t); vs.push(v);
      if (ts.length > max) { ts.splice(0, ts.length - max); vs.splice(0, vs.length - max); }
      dirty = true;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (dirty) { dirty = false; draw(); } });
    },
    clear() { ts.length = 0; vs.length = 0; draw(); },
    get length() { return ts.length; },
  };
}
