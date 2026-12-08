// Forge 3D kit — browser devices feeding input.js: keyboard, mouse (with
// pointer lock), wheel and the first standard-mapping gamepad. Losing window
// focus releases every key, so nothing stays "held" after an Alt+Tab.

const TYPING = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
// Keys whose browser default (scrolling, find) gets in the way of play.
const SWALLOW = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Slash', 'Quote']);

export function attachDevices({ input, canvas, isPlaying = () => true, pointerLock = false, dragLook = false, onKey, onBlur, onPointerLockChange } = {}) {
  const off = [];
  const on = (target, type, fn, options) => { target.addEventListener(type, fn, options); off.push(() => target.removeEventListener(type, fn, options)); };
  const locked = () => document.pointerLockElement === canvas;
  let dragging = false;

  on(window, 'keydown', event => {
    if (TYPING.has(event.target?.tagName)) return;
    if (onKey?.(event) === false) return;          // handled (Escape, F3, F8)
    if (isPlaying() && SWALLOW.has(event.code)) event.preventDefault();
    if (!event.repeat) input.keyDown(event.code);
  });
  on(window, 'keyup', event => input.keyUp(event.code));
  on(canvas, 'mousedown', event => {
    input.keyDown(`Mouse${event.button}`);
    dragging = true;
    if (pointerLock && isPlaying() && !locked()) canvas.requestPointerLock?.()?.catch?.(() => {});
  });
  on(window, 'mouseup', event => { input.keyUp(`Mouse${event.button}`); dragging = false; });
  on(window, 'mousemove', event => {
    if (locked() || (dragLook && dragging)) input.mouseMove(event.movementX || 0, event.movementY || 0);
  });
  on(canvas, 'wheel', event => { if (isPlaying()) { event.preventDefault(); input.wheel(Math.sign(event.deltaY)); } }, { passive: false });
  on(canvas, 'contextmenu', event => event.preventDefault());
  on(document, 'pointerlockchange', () => { if (!locked()) input.clear(); onPointerLockChange?.(locked()); });
  const blur = () => { input.clear(); onBlur?.(); };
  on(window, 'blur', blur);
  on(document, 'visibilitychange', () => { if (document.hidden) blur(); });

  return {
    locked,
    lock() { if (!locked()) canvas.requestPointerLock?.()?.catch?.(() => {}); },
    unlock() { if (locked()) document.exitPointerLock?.(); },
    /** Read the gamepad once per display frame. */
    poll() {
      const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
      const pad = pads.find(p => p.connected && p.mapping === 'standard') || pads.find(p => p.connected);
      input.setGamepad(pad ? { buttons: pad.buttons.map(b => b.value), axes: [...pad.axes] } : null);
    },
    detach() { for (const fn of off.splice(0)) fn(); },
  };
}
