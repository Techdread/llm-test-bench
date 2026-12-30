// Shared Playtest & Balance contract for Game Forge v2 and Arcade Playtest Lab
// (Spec 360). DOM-free helpers + an injectable iframe bridge script.
//
// A Game Forge v2 game may optionally expose `window.__FORGE_PLAYTEST__`
// (passive, zero-dependency, safe in standalone exports):
//   {
//     version: 1,
//     getState() → { phase, score, lives, hp, maxHp, level, wave, tick, seed,
//                    won, gameOver, bounds, player, hazards, pickups, objectives },
//     reset?(seed),
//     step?(dtMs),
//     getConfig?(),
//     setConfig?(patch),
//   }

export const PLAYTEST_CONTRACT_VERSION = 1;
export const BALANCE_HANDOFF_KEY = 'gf2:balance-handoff';
export const REFERENCE_HANDOFF_KEY = 'gf2:reference-handoff';

export const PLAYTEST_HOOK_WATCH_FOR = 'Expose window.__FORGE_PLAYTEST__ (version 1) with getState(), optional reset(seed), step(dtMs), getConfig() and setConfig(patch) so automated playtest bots can measure balance without touching gameplay.';

export const PLAYTEST_HOOK_REQUIREMENT = `[Playtest & balance hook — window.__FORGE_PLAYTEST__]
Expose a passive, zero-dependency global \`window.__FORGE_PLAYTEST__\` (stays completely self-contained — no external or Hub URLs):
- \`version: 1\`
- \`getState()\`: fast, side-effect-free snapshot returning:
  \`{ phase: 'title'|'playing'|'paused'|'gameover'|'victory', score, lives, hp, maxHp, level, wave, tick, seed, won, gameOver, bounds: { width, height }, player: { x, y, vx, vy, invulnerable }, hazards: [{ x, y, vx, vy, r, kind }], pickups: [{ x, y, kind }], objectives: [{ x, y, kind }] }\` (keep arrays ≤ 64 entries).
- \`reset(seed)\` (optional): restart directly into active gameplay with deterministic PRNG \`seed\`.
- \`step(dtMs)\` (optional): advance simulation deterministically by \`dtMs\` ms.
- \`getConfig()\` / \`setConfig(patch)\` (optional): expose major tuning numbers (enemySpeed, spawnRate, playerHp, etc.) as a plain JSON object and apply partial tuning updates cleanly.`;

const VALID_PHASES = new Set(['title', 'playing', 'paused', 'gameover', 'victory', 'unknown']);

function finiteNum(v, fallback = null) {
  if (v == null || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeEntity(item, fallbackKind = 'entity') {
  if (!item || typeof item !== 'object') return null;
  const x = finiteNum(item.x);
  const y = finiteNum(item.y);
  if (x == null || y == null) return null;
  return {
    x,
    y,
    vx: finiteNum(item.vx, 0),
    vy: finiteNum(item.vy, 0),
    r: finiteNum(item.r ?? item.radius, 8),
    kind: String(item.kind || item.type || fallbackKind),
  };
}

/** Normalize any raw `window.__FORGE_PLAYTEST__.getState()` output into a canonical shape. */
export function normalizePlaytestState(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const phaseRaw = String(raw.phase || (raw.won ? 'victory' : raw.gameOver ? 'gameover' : 'playing')).toLowerCase();
  const phase = VALID_PHASES.has(phaseRaw) ? phaseRaw : 'unknown';
  const bounds = raw.bounds && typeof raw.bounds === 'object'
    ? { width: finiteNum(raw.bounds.width, 800), height: finiteNum(raw.bounds.height, 600) }
    : { width: 800, height: 600 };
  const player = raw.player && typeof raw.player === 'object'
    ? {
      x: finiteNum(raw.player.x, null),
      y: finiteNum(raw.player.y, null),
      vx: finiteNum(raw.player.vx, 0),
      vy: finiteNum(raw.player.vy, 0),
      invulnerable: Boolean(raw.player.invulnerable),
      onGround: raw.player.onGround != null
        ? Boolean(raw.player.onGround)
        : (raw.player.grounded != null ? Boolean(raw.player.grounded) : null),
    }
    : null;
  return {
    phase,
    score: finiteNum(raw.score, null),
    lives: finiteNum(raw.lives, null),
    hp: finiteNum(raw.hp, null),
    maxHp: finiteNum(raw.maxHp, null),
    level: finiteNum(raw.level, null),
    wave: finiteNum(raw.wave, null),
    tick: finiteNum(raw.tick, null),
    seed: finiteNum(raw.seed, null),
    won: Boolean(raw.won || phase === 'victory'),
    gameOver: Boolean(raw.gameOver || phase === 'gameover'),
    bounds,
    player,
    hazards: Array.isArray(raw.hazards) ? raw.hazards.slice(0, 64).map(h => normalizeEntity(h, 'hazard')).filter(Boolean) : [],
    pickups: Array.isArray(raw.pickups) ? raw.pickups.slice(0, 64).map(p => normalizeEntity(p, 'pickup')).filter(Boolean) : [],
    objectives: Array.isArray(raw.objectives) ? raw.objectives.slice(0, 64).map(o => normalizeEntity(o, 'goal')).filter(Boolean) : [],
  };
}

/** Validate a proposed tuning config patch against an existing config object (numeric keys clamped). */
export function sanitizeConfigPatch(currentConfig, rawPatch, { maxRatio = 4 } = {}) {
  if (!currentConfig || typeof currentConfig !== 'object' || !rawPatch || typeof rawPatch !== 'object') {
    return { patch: {}, rejected: [] };
  }
  const patch = {};
  const rejected = [];
  for (const [key, value] of Object.entries(rawPatch)) {
    if (!(key in currentConfig)) {
      rejected.push({ key, reason: 'unknown key' });
      continue;
    }
    const base = currentConfig[key];
    if (typeof base === 'number') {
      const n = Number(value);
      if (!Number.isFinite(n)) {
        rejected.push({ key, reason: 'non-numeric value' });
        continue;
      }
      if (base > 0) {
        const lo = base / maxRatio;
        const hi = base * maxRatio;
        patch[key] = Number(Math.min(hi, Math.max(lo, n)).toFixed(4));
      } else {
        patch[key] = Number(n.toFixed(4));
      }
    } else if (typeof base === 'boolean') {
      patch[key] = Boolean(value);
    } else if (typeof base === 'string' && typeof value === 'string') {
      patch[key] = value.slice(0, 120);
    } else {
      rejected.push({ key, reason: 'type mismatch' });
    }
  }
  return { patch, rejected };
}

/**
 * Lightweight bridge script injected ONLY into Arcade Playtest Lab's preview
 * iframe (never written to the saved game project). Handles:
 *  - Console/uncaught error collection
 *  - Synthetic KeyboardEvent + PointerEvent dispatch for black-box play
 *  - Optional virtual-clock acceleration (1×–8×) for web games
 *  - White-box RPC into `window.__FORGE_PLAYTEST__` when the game defines it
 *  - Canvas PNG / RGBA pixel capture
 */
export function buildPlaytestBridgeScript(channelId = 'apl') {
  const safeChannel = JSON.stringify(String(channelId));
  return `<script data-apl-bridge="1">(function(){
  var CHANNEL = ${safeChannel};
  var errors = [];
  var speed = 1;
  var paused = false;
  try {
    var origGetCtx = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, attrs) {
      if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') {
        return origGetCtx.call(this, type, Object.assign({}, attrs || {}, { preserveDrawingBuffer: true }));
      }
      return origGetCtx.call(this, type, attrs);
    };
  } catch(e) {}
  var realNow = performance.now.bind(performance);
  var realDateNow = Date.now.bind(Date);
  var baseReal = realNow();
  var baseVirt = baseReal;
  var baseDateReal = realDateNow();
  var baseDateVirt = baseDateReal;
  function virtNow() {
    if (paused) return baseVirt;
    return baseVirt + (realNow() - baseReal) * speed;
  }
  function setSpeed(s) {
    var next = Math.max(1, Math.min(16, Number(s) || 1));
    if (!paused) {
      baseVirt = virtNow();
      baseReal = realNow();
      baseDateVirt = baseDateVirt + (realDateNow() - baseDateReal) * speed;
      baseDateReal = realDateNow();
    }
    speed = next;
  }
  function setPaused(p) {
    var next = !!p;
    if (next === paused) return;
    if (next) {
      baseVirt = virtNow();
      baseReal = realNow();
      baseDateVirt = baseDateVirt + (realDateNow() - baseDateReal) * speed;
      baseDateReal = realDateNow();
      paused = true;
    } else {
      baseReal = realNow();
      baseDateReal = realDateNow();
      paused = false;
    }
  }
  try {
    performance.now = virtNow;
  } catch(e) {}

  var realRaf = window.requestAnimationFrame ? window.requestAnimationFrame.bind(window) : null;
  var realCancelRaf = window.cancelAnimationFrame ? window.cancelAnimationFrame.bind(window) : null;
  var nextSynthRaf = 1;
  var rafHandles = {};
  if (realRaf) {
    window.requestAnimationFrame = function(cb) {
      var synthId = nextSynthRaf++;
      var runFrame = function() {
        if (!rafHandles[synthId]) return;
        if (paused) {
          rafHandles[synthId] = realRaf(runFrame);
          return;
        }
        delete rafHandles[synthId];
        try {
          cb(virtNow());
          if (speed > 1.5 && !(window.__FORGE_PLAYTEST__ && typeof window.__FORGE_PLAYTEST__.step === 'function')) {
            var extras = Math.min(7, Math.floor(speed) - 1);
            for (var i = 0; i < extras; i++) {
              baseVirt += 16.6667;
              cb(virtNow());
            }
          }
        } catch(err) {
          errors.push(String(err && err.message || err));
          throw err;
        }
      };
      rafHandles[synthId] = realRaf(runFrame);
      return synthId;
    };
    if (realCancelRaf) {
      window.cancelAnimationFrame = function(id) {
        var realId = rafHandles[id];
        delete rafHandles[id];
        if (realId) realCancelRaf(realId);
      };
    }
  }

  window.addEventListener('error', function(e) {
    errors.push(String(e.message || e.error || 'Script error'));
  });
  window.addEventListener('unhandledrejection', function(e) {
    errors.push('Unhandled rejection: ' + String(e.reason && e.reason.message || e.reason || 'unknown'));
  });
  var origErr = console.error;
  console.error = function() {
    try { errors.push(Array.prototype.slice.call(arguments).map(String).join(' ')); } catch(e) {}
    return origErr.apply(console, arguments);
  };

  var KEY_DEFS = {
    UP:    { key: 'ArrowUp',    code: 'ArrowUp',    keyCode: 38 },
    DOWN:  { key: 'ArrowDown',  code: 'ArrowDown',  keyCode: 40 },
    LEFT:  { key: 'ArrowLeft',  code: 'ArrowLeft',  keyCode: 37 },
    RIGHT: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
    A:     { key: ' ',          code: 'Space',      keyCode: 32 },
    SPACE: { key: ' ',          code: 'Space',      keyCode: 32 },
    B:     { key: 'z',          code: 'KeyZ',       keyCode: 90 },
    X:     { key: 'x',          code: 'KeyX',       keyCode: 88 },
    Y:     { key: 'c',          code: 'KeyC',       keyCode: 67 },
    START: { key: 'Enter',      code: 'Enter',      keyCode: 13 },
    ENTER: { key: 'Enter',      code: 'Enter',      keyCode: 13 },
    COIN:  { key: 'Shift',      code: 'ShiftRight', keyCode: 16 },
    W:     { key: 'w',          code: 'KeyW',       keyCode: 87 },
    S:     { key: 's',          code: 'KeyS',       keyCode: 83 },
    D:     { key: 'd',          code: 'KeyD',       keyCode: 68 },
  };
  var heldKeys = {};
  function dispatchKey(type, name) {
    var def = KEY_DEFS[String(name || '').toUpperCase()] || { key: String(name || ''), code: 'Key' + String(name || '').toUpperCase(), keyCode: String(name || '').toUpperCase().charCodeAt(0) || 0 };
    var ev = new KeyboardEvent(type, { key: def.key, code: def.code, keyCode: def.keyCode, which: def.keyCode, bubbles: true, cancelable: true });
    var target = document.querySelector('canvas') || document.activeElement || document.body;
    if (target && target !== window && document.contains(target)) {
      try { target.dispatchEvent(ev); } catch(e) {}
    } else {
      try { window.dispatchEvent(ev); } catch(e) {}
    }
  }
  function applyInput(input) {
    var nextSet = {};
    var buttons = (input && Array.isArray(input.buttons)) ? input.buttons : [];
    var keys = (input && Array.isArray(input.keys)) ? input.keys : [];
    buttons.concat(keys).forEach(function(k) { nextSet[String(k).toUpperCase()] = true; });
    Object.keys(heldKeys).forEach(function(k) {
      if (!nextSet[k]) { delete heldKeys[k]; dispatchKey('keyup', k); }
    });
    Object.keys(nextSet).forEach(function(k) {
      if (!heldKeys[k]) { heldKeys[k] = true; dispatchKey('keydown', k); }
    });
    if (input && input.pointer) {
      var canvas = document.querySelector('canvas') || document.body;
      var rect = canvas.getBoundingClientRect();
      var cx = rect.left + (input.pointer.x || 0.5) * rect.width;
      var cy = rect.top + (input.pointer.y || 0.5) * rect.height;
      canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: cx, clientY: cy, bubbles: true }));
      if (input.pointer.down) {
        canvas.dispatchEvent(new PointerEvent('pointerdown', { clientX: cx, clientY: cy, button: 0, bubbles: true }));
        canvas.dispatchEvent(new MouseEvent('mousedown', { clientX: cx, clientY: cy, button: 0, bubbles: true }));
      } else if (input.pointer.up) {
        canvas.dispatchEvent(new PointerEvent('pointerup', { clientX: cx, clientY: cy, button: 0, bubbles: true }));
        canvas.dispatchEvent(new MouseEvent('mouseup', { clientX: cx, clientY: cy, button: 0, bubbles: true }));
        canvas.dispatchEvent(new MouseEvent('click', { clientX: cx, clientY: cy, button: 0, bubbles: true }));
      }
    }
  }
  function findPrimaryCanvas() {
    var list = Array.prototype.slice.call(document.querySelectorAll('canvas'));
    if (!list.length) return null;
    list.sort(function(a, b) { return (b.width * b.height) - (a.width * a.height); });
    return list[0];
  }
  function captureFrame(maxDim) {
    var c = findPrimaryCanvas();
    if (!c || !c.width || !c.height) return { ok: false, error: 'No canvas found' };
    try {
      var dataUrl = c.toDataURL('image/png');
      var smW = maxDim || 84, smH = maxDim || 84;
      var tmp = document.createElement('canvas');
      tmp.width = smW; tmp.height = smH;
      var tctx = tmp.getContext('2d', { willReadFrequently: true });
      tctx.drawImage(c, 0, 0, smW, smH);
      var img = tctx.getImageData(0, 0, smW, smH);
      return { ok: true, width: c.width, height: c.height, dataUrl: dataUrl, thumbW: smW, thumbH: smH, thumbRgba: Array.from(img.data) };
    } catch (err) {
      return { ok: false, error: String(err && err.message || err) };
    }
  }
  window.addEventListener('message', function(ev) {
    var msg = ev.data;
    if (!msg || msg.channel !== CHANNEL || !msg.reqId) return;
    var reply = { channel: CHANNEL, reqId: msg.reqId, ok: true };
    try {
      var hook = window.__FORGE_PLAYTEST__ || null;
      if (msg.cmd === 'probe') {
        reply.data = {
          whitebox: !!(hook && typeof hook.getState === 'function'),
          canReset: !!(hook && typeof hook.reset === 'function'),
          canStep: !!(hook && typeof hook.step === 'function'),
          canConfig: !!(hook && typeof hook.getConfig === 'function' && typeof hook.setConfig === 'function'),
          hasCanvas: !!findPrimaryCanvas(),
        };
      } else if (msg.cmd === 'input') {
        applyInput(msg.input || {});
      } else if (msg.cmd === 'release') {
        applyInput({ buttons: [] });
      } else if (msg.cmd === 'setSpeed') {
        setSpeed(msg.speed);
      } else if (msg.cmd === 'setPaused') {
        setPaused(msg.paused);
      } else if (msg.cmd === 'state') {
        reply.data = (hook && typeof hook.getState === 'function') ? hook.getState() : null;
      } else if (msg.cmd === 'configGet') {
        reply.data = (hook && typeof hook.getConfig === 'function') ? hook.getConfig() : null;
      } else if (msg.cmd === 'configSet') {
        if (hook && typeof hook.setConfig === 'function') hook.setConfig(msg.patch || {});
        reply.data = (hook && typeof hook.getConfig === 'function') ? hook.getConfig() : null;
      } else if (msg.cmd === 'reset') {
        errors = [];
        applyInput({ buttons: [] });
        if (hook && typeof hook.reset === 'function') { hook.reset(msg.seed); reply.data = { usedHook: true }; }
        else reply.data = { usedHook: false };
      } else if (msg.cmd === 'step') {
        var count = Math.max(1, Number(msg.frames) || 1);
        var dt = Number(msg.dtMs) || 16.6667;
        if (hook && typeof hook.step === 'function') {
          for (var i = 0; i < count; i++) hook.step(dt);
          reply.data = { stepped: count, usedHook: true };
        } else {
          reply.data = { stepped: 0, usedHook: false };
        }
      } else if (msg.cmd === 'capture') {
        reply.data = captureFrame(msg.thumbSize || 84);
      } else if (msg.cmd === 'errors') {
        reply.data = errors.slice();
      }
    } catch (err) {
      reply.ok = false;
      reply.error = String(err && err.message || err);
    }
    try { window.parent.postMessage(reply, '*'); } catch(e) {}
  });
  try { window.parent.postMessage({ channel: CHANNEL, event: 'ready' }, '*'); } catch(e) {}
})();</script>`;
}

/** Inject the playtest bridge snippet cleanly at the top of `<head>` (or document start). */
export function injectPlaytestBridge(htmlText, channelId = 'apl') {
  const snippet = buildPlaytestBridgeScript(channelId);
  const src = String(htmlText || '');
  if (/<head[^>]*>/i.test(src)) {
    return src.replace(/<head([^>]*)>/i, `<head$1>${snippet}`);
  }
  if (/<html[^>]*>/i.test(src)) {
    return src.replace(/<html([^>]*)>/i, `<html$1><head>${snippet}</head>`);
  }
  return `${snippet}${src}`;
}

/** Write a balance-report improvement handoff for Game Forge v2 to pick up on open. */
export function writeBalanceHandoff({ gameSlug, runId, title, requestedChange, summary = null }) {
  const payload = {
    version: 1,
    source: 'arcade-playtest-lab',
    createdAt: new Date().toISOString(),
    gameSlug,
    runId,
    title: title || gameSlug,
    requestedChange: String(requestedChange || '').trim(),
    summary,
  };
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(BALANCE_HANDOFF_KEY, JSON.stringify(payload));
  }
  return payload;
}

/** Read and consume any pending balance handoff (returns null if none or expired > 2h). */
export function consumeBalanceHandoff() {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(BALANCE_HANDOFF_KEY);
    if (!raw) return null;
    localStorage.removeItem(BALANCE_HANDOFF_KEY);
    const parsed = JSON.parse(raw);
    if (!parsed?.gameSlug || !parsed?.runId || !parsed?.requestedChange) return null;
    const age = Date.now() - Date.parse(parsed.createdAt || '');
    if (Number.isFinite(age) && age > 2 * 60 * 60 * 1000) return null;
    return parsed;
  } catch {
    return null;
  }
}
