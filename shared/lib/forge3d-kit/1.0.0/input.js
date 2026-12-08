// Forge 3D kit — named actions over keyboard, mouse and gamepad.
//
// DOM-free: devices.js feeds raw events in; each fixed step the game calls
// sample() to get a compact input frame and apply(frame) to make it current.
// Recordings store those frames, and a replay applies them instead of live
// devices, so recorded and live play go through exactly the same code.
//
// Binding codes:
//   keyboard  KeyboardEvent.code      'KeyW', 'Space', 'ShiftLeft', 'ArrowUp'
//   mouse     'Mouse0' (left), 'Mouse1' (middle), 'Mouse2' (right)
//   gamepad   'Pad0'…'Pad16'          standard-mapping buttons (Pad0 = A / Cross)
//             'PadAxis0+', 'PadAxis1-'  stick directions (axis 0/1 left, 2/3 right)

const DEADZONE = 0.25;
const round = (value, places = 4) => (Math.round(value * 10 ** places) / 10 ** places) || 0;   // || 0: no -0 in recordings

export const DEFAULT_BINDINGS = Object.freeze({
  moveForward: ['KeyW', 'ArrowUp', 'PadAxis1-'],
  moveBack: ['KeyS', 'ArrowDown', 'PadAxis1+'],
  moveLeft: ['KeyA', 'ArrowLeft', 'PadAxis0-'],
  moveRight: ['KeyD', 'ArrowRight', 'PadAxis0+'],
  jump: ['Space', 'Pad0'],
  sprint: ['ShiftLeft', 'Pad10'],
  crouch: ['ControlLeft', 'KeyC', 'Pad1'],
  interact: ['KeyE', 'Pad2'],
  fire: ['Mouse0', 'Pad7'],
  aim: ['Mouse2', 'Pad6'],
  reload: ['KeyR', 'Pad3'],
});

export function createInput({ actions = DEFAULT_BINDINGS, lookScale = 1, invertY = false, padLookSpeed = 12 } = {}) {
  const defaults = Object.entries(actions).map(([name, codes]) => [name, [...codes]]);
  const bindings = new Map(defaults.map(([name, codes]) => [name, [...codes]]));
  const held = new Set();
  let pending = { dx: 0, dy: 0, wheel: 0 };
  let pad = null;                 // { buttons: number[], axes: number[] }
  let current = { a: [], l: [0, 0], w: 0, v: {} };
  let previous = { a: [], l: [0, 0], w: 0, v: {} };
  let currentSet = new Set();
  let previousSet = new Set();

  // How strongly a code is held right now (0..1).
  const strength = code => {
    if (held.has(code)) return 1;
    if (!pad) return 0;
    const button = /^Pad(\d+)$/.exec(code);
    if (button) return pad.buttons[+button[1]] > 0.5 ? 1 : 0;
    const axis = /^PadAxis(\d+)([+-])$/.exec(code);
    if (axis) {
      const value = (pad.axes[+axis[1]] || 0) * (axis[2] === '-' ? -1 : 1);
      return value > DEADZONE ? Math.min(1, (value - DEADZONE) / (1 - DEADZONE)) : 0;
    }
    return 0;
  };

  const input = {
    lookScale,
    invertY,

    // ── device side (devices.js) ──
    keyDown(code) { held.add(code); },
    keyUp(code) { held.delete(code); },
    mouseMove(dx, dy) { pending.dx += dx; pending.dy += dy; },
    wheel(dy) { pending.wheel += dy; },
    setGamepad(state) { pad = state ? { buttons: [...(state.buttons || [])], axes: [...(state.axes || [])] } : null; },
    /** Release everything (window lost focus, pointer lock lost). */
    clear() { held.clear(); pending = { dx: 0, dy: 0, wheel: 0 }; pad = null; },

    // ── per fixed step ──
    /** The current device state as a frame, consuming mouse movement since the last sample. */
    sample() {
      const active = [];
      const values = {};
      for (const [name, codes] of bindings) {
        let value = 0;
        for (const code of codes) value = Math.max(value, strength(code));
        if (value > 0) {
          active.push(name);
          if (value < 1) values[name] = round(value, 3);
        }
      }
      let dx = pending.dx * input.lookScale;
      let dy = pending.dy * input.lookScale * (input.invertY ? -1 : 1);
      if (pad) {                     // right stick looks, in "pixels per step"
        const rx = Math.abs(pad.axes[2] || 0) > DEADZONE ? pad.axes[2] : 0;
        const ry = Math.abs(pad.axes[3] || 0) > DEADZONE ? pad.axes[3] : 0;
        dx += rx * padLookSpeed * input.lookScale;
        dy += ry * padLookSpeed * input.lookScale * (input.invertY ? -1 : 1);
      }
      const frame = { a: active.sort(), l: [round(dx), round(dy)], w: round(pending.wheel, 2), v: values };
      pending = { dx: 0, dy: 0, wheel: 0 };
      return frame;
    },
    /** Make a frame current (live or replayed). */
    apply(frame) {
      previous = current;
      previousSet = currentSet;
      current = { a: frame?.a || [], l: frame?.l || [0, 0], w: frame?.w || 0, v: frame?.v || {} };
      currentSet = new Set(current.a);
    },

    // ── game side ──
    down: name => currentSet.has(name),
    pressed: name => currentSet.has(name) && !previousSet.has(name),
    released: name => !currentSet.has(name) && previousSet.has(name),
    /** 0..1 — analog for sticks and triggers, 1 for keys. */
    value: name => (currentSet.has(name) ? (current.v[name] ?? 1) : 0),
    /** -1..1 from two actions, e.g. axis('moveLeft', 'moveRight'). */
    axis: (negative, positive) => input.value(positive) - input.value(negative),
    /** Look movement this step: [dx, dy] after sensitivity and invert-Y. */
    look: () => current.l,
    wheelDelta: () => current.w,
    frame: () => current,

    // ── bindings ──
    actions: () => [...bindings.keys()],
    bindingsFor: name => [...(bindings.get(name) || [])],
    allBindings: () => Object.fromEntries([...bindings].map(([name, codes]) => [name, [...codes]])),
    bind(name, codes) { bindings.set(name, [...codes]); },
    /** The game's own bindings again (before overlaying the player's). */
    resetBindings() { bindings.clear(); for (const [name, codes] of defaults) bindings.set(name, [...codes]); },
    /** Overlay saved bindings (settings.bindings) on the defaults; unknown actions are ignored. */
    loadBindings(saved = {}) {
      for (const [name, codes] of Object.entries(saved)) if (bindings.has(name) && Array.isArray(codes)) bindings.set(name, [...codes]);
    },
    /** Which actions already use this code (to warn about duplicates when rebinding). */
    actionsUsing: code => [...bindings].filter(([, codes]) => codes.includes(code)).map(([name]) => name),
  };
  return input;
}

/** Readable name for a binding code, for menus. */
export function codeLabel(code) {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  const mouse = { Mouse0: 'Left click', Mouse1: 'Middle click', Mouse2: 'Right click' }[code];
  if (mouse) return mouse;
  const axis = /^PadAxis(\d)([+-])$/.exec(code);
  if (axis) return `${+axis[1] < 2 ? 'Left' : 'Right'} stick ${{ '0+': 'right', '0-': 'left', '1+': 'down', '1-': 'up', '2+': 'right', '2-': 'left', '3+': 'down', '3-': 'up' }[axis[1] + axis[2]]}`;
  const button = /^Pad(\d+)$/.exec(code);
  if (button) return ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'Home'][+button[1]] || `Pad ${button[1]}`;
  const arrows = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
  if (arrows[code]) return arrows[code];
  const sided = /^(Shift|Control|Alt|Meta)(Left|Right)$/.exec(code);
  if (sided) return `${sided[2]} ${sided[1] === 'Control' ? 'Ctrl' : sided[1]}`;
  return code;
}
