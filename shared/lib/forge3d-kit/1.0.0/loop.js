// Forge 3D kit — fixed-timestep loop with interpolated rendering.
//
// update(dt) always receives the same dt (default 1/60 s), however fast the
// screen refreshes, so the game behaves identically on every machine and a
// recording replays exactly. render(alpha) runs once per display frame with
// alpha = how far (0..1) real time is between the last two updates.
// Simulation time is frame × step, never a running float sum.

export function createLoop({ step = 1 / 60, maxSteps = 8, update, render } = {}) {
  let accumulator = 0;
  let last = null;
  let paused = false;
  let frame = 0;

  const runStep = () => { update?.(step, frame); frame++; };

  const loop = {
    step,
    timeScale: 1,
    get frame() { return frame; },
    get time() { return frame * step; },
    get paused() { return paused; },

    /** Called once per display frame with a timestamp in ms. Returns updates run. */
    tick(nowMs) {
      if (last == null) { last = nowMs; render?.(0); return 0; }
      const elapsed = Math.min(Math.max(0, (nowMs - last) / 1000), 0.25);
      last = nowMs;
      let steps = 0;
      if (!paused) {
        accumulator += elapsed * loop.timeScale;
        while (accumulator >= step && steps < maxSteps) { runStep(); accumulator -= step; steps++; }
        // Too far behind (a slow machine, a breakpoint): drop the debt rather than spiral.
        if (steps === maxSteps && accumulator >= step) accumulator = 0;
      }
      render?.(paused ? 1 : accumulator / step);
      return steps;
    },
    /** Run n updates now (headless runs, replays, single-stepping while paused). */
    advance(n = 1) { for (let i = 0; i < n; i++) runStep(); },
    pause() { paused = true; },
    resume() { paused = false; last = null; accumulator = 0; },
    /** Jump to a frame (restoring a snapshot). */
    setFrame(value) { frame = Math.max(0, Math.floor(value)); accumulator = 0; },
  };
  return loop;
}
