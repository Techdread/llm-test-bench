// Forge 3D animation runtime — the page's player (spec 353): the picture
// letterboxed to the animation's aspect, and a slim bar below it with play/pause
// (Space), a scrub bar, the time, a sound toggle and a button per marker.
//
// Playback calls renderAt(t) every animation frame. With sound on, t comes from the
// AudioContext clock, so picture and sound stay together; otherwise from
// performance.now(). Sound starts only from a click, as browsers require.

const CSS = `
html,body{margin:0;height:100%;overflow:hidden;background:#000;color:#ddd;font:13px system-ui,sans-serif}
.fa-stage{position:absolute;left:0;right:0;top:0;bottom:40px;display:flex;align-items:center;justify-content:center;overflow:hidden}
.fa-stage canvas{display:block}
.fa-bar{position:absolute;left:0;right:0;bottom:0;height:40px;display:flex;align-items:center;gap:8px;padding:0 10px;background:#111;box-sizing:border-box}
.fa-bar button{background:#222;color:#ddd;border:1px solid #333;border-radius:4px;padding:3px 8px;cursor:pointer;font:inherit}
.fa-bar button.on{background:#ec4899;border-color:#ec4899;color:#fff}
.fa-scrub{flex:1;min-width:80px;accent-color:#ec4899}
.fa-time{font-family:ui-monospace,monospace;min-width:96px;text-align:right}
.fa-markers{display:flex;gap:4px;overflow:hidden;max-width:40%}
.fa-markers button{font-size:11px;padding:2px 6px;white-space:nowrap}`;

const fmt = t => { const m = Math.floor(t / 60); return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0')}`; };

export function createPlayer(animation, { container = document.body, canvas } = {}) {
  if (!document.getElementById('fa-player-style')) {
    const style = document.createElement('style');
    style.id = 'fa-player-style';
    style.textContent = CSS;
    document.head.append(style);
  }
  const stage = Object.assign(document.createElement('div'), { className: 'fa-stage' });
  stage.append(canvas);
  const bar = Object.assign(document.createElement('div'), { className: 'fa-bar' });
  const play = Object.assign(document.createElement('button'), { type: 'button', title: 'Play / pause (Space)' });
  const scrub = Object.assign(document.createElement('input'), { type: 'range', className: 'fa-scrub', min: 0, step: 0.001 });
  scrub.setAttribute('aria-label', 'Scrub');
  const time = Object.assign(document.createElement('span'), { className: 'fa-time' });
  const sound = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Sound', title: 'Sound on / off' });
  const markers = Object.assign(document.createElement('div'), { className: 'fa-markers' });
  bar.append(play, scrub, time, markers, sound);
  container.append(stage, bar);

  let playing = true;
  let t = 0;
  let wallStart = performance.now();
  let audioCtx = null;
  let buffer = null;
  let source = null;
  let audioStart = 0;           // audioCtx time at which t was 0
  let soundOn = false;
  const length = () => (animation.duration === Infinity ? animation.loopLength : animation.duration);

  const stopSource = () => { try { source?.stop(); } catch { /* not started */ } source = null; };
  const startSource = () => {
    stopSource();
    if (!soundOn || !buffer || !playing) return;
    source = audioCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(audioCtx.destination);
    const offset = Math.min(t, Math.max(0, buffer.duration - 0.001));
    source.start(0, offset);
    audioStart = audioCtx.currentTime - t;
  };
  const restartClock = () => { wallStart = performance.now() - t * 1000; startSource(); };
  const seek = value => { t = Math.max(0, Math.min(length(), value)); restartClock(); animation.renderAt(t); show(); };
  const show = () => {
    play.textContent = playing ? '❚❚' : '▶';
    play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    scrub.max = String(length());
    scrub.value = String(t);
    time.textContent = `${fmt(t)} / ${fmt(length())}`;
    sound.classList.toggle('on', soundOn);
  };
  const refresh = () => {
    markers.replaceChildren(...(animation.markers || []).map(m => {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: m.label || fmt(m.t), title: `Jump to ${fmt(m.t)}` });
      b.onclick = () => seek(m.t);
      return b;
    }));
    if (t > length()) t = length();
    show();
  };

  play.onclick = () => { playing = !playing; if (playing && t >= length() - 1e-3 && animation.duration !== Infinity) t = 0; restartClock(); if (!playing) stopSource(); show(); };
  scrub.oninput = () => seek(Number(scrub.value));
  sound.onclick = async () => {
    soundOn = !soundOn;
    show();
    if (!soundOn) { stopSource(); return; }
    if (!animation.audio) { sound.textContent = 'No sound'; return; }
    try {
      audioCtx ||= new AudioContext();
      await audioCtx.resume();
      buffer ||= await animation.audio.render(audioCtx.sampleRate);
      startSource();
    } catch (error) { console.error('The soundtrack could not be played', error); soundOn = false; show(); }
  };
  addEventListener('keydown', event => {
    if (event.code !== 'Space' || event.target?.closest?.('input[type=text], textarea')) return;
    event.preventDefault();
    play.click();
  });

  const fit = () => {
    const w = stage.clientWidth || innerWidth;
    const h = stage.clientHeight || innerHeight - 40;
    animation.setSize(w, h, Math.min(globalThis.devicePixelRatio || 1, 2));
    animation.renderAt(t);
  };
  addEventListener('resize', fit);
  fit();
  refresh();

  const tick = () => {
    if (playing) {
      const len = length();
      let next = soundOn && source ? audioCtx.currentTime - audioStart : (performance.now() - wallStart) / 1000;
      if (next >= len) {
        if (animation.duration === Infinity) { next %= len; t = next; restartClock(); }
        else { next = len; playing = false; stopSource(); }
      }
      t = next;
      animation.renderAt(t);
      scrub.value = String(t);
      time.textContent = `${fmt(t)} / ${fmt(len)}`;
      if (!playing) show();
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return { refresh, seek, get time() { return t; }, get playing() { return playing; } };
}
