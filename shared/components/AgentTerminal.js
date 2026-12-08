// AgentTerminal — one live terminal attached to a serve.py /__term session
// (spec 349). It is used by the Agent Terminal app, and later embedded by other
// apps (Game Forge's "Open in terminal").
//
// What it does:
//   * output arrives over SSE as numbered byte ranges, so a reconnect resumes
//     exactly where it stopped, with nothing repeated or lost;
//   * keys are batched (~8 ms) and POSTed;
//   * the terminal is fitted to its box and the size sent on every change.
//
// Two devices can watch one session. Only the one that last typed holds the
// keyboard; the others see a "typing on another device" bar with Take over.
//
// The key bar supplies the keys a headset keyboard lacks: Esc, Tab, Shift+Tab,
// arrows, sticky Ctrl/Alt, ^C, and a paste box.
//
// Pages that use it must load shared/lib/xterm/6.0.0/xterm.css.

import { html } from 'htm/preact';
import { useEffect, useRef, useState } from 'preact/hooks';

import { Terminal } from '../lib/xterm/6.0.0/xterm.mjs';
import { FitAddon } from '../lib/xterm-addon-fit/0.11.0/addon-fit.mjs';
import { WebLinksAddon } from '../lib/xterm-addon-web-links/0.12.0/addon-web-links.mjs';
import { KEY_BAR, sessionAction, streamUrl, withModifiers } from '../services/agentTerminalClient.js';

function cssTheme() {
  const css = getComputedStyle(document.documentElement);
  const v = (name, fallback) => (css.getPropertyValue(name) || '').trim() || fallback;
  const dark = (document.documentElement.getAttribute('data-theme') || 'dark') !== 'light';
  return {
    background: v('--bg-secondary', dark ? '#16181d' : '#f6f7f9'),
    foreground: v('--text-primary', dark ? '#e6e6e6' : '#1d1f24'),
    cursor: v('--accent', '#6aa8ff'),
    cursorAccent: v('--bg-secondary', '#16181d'),
    selectionBackground: dark ? 'rgba(106,168,255,0.35)' : 'rgba(40,100,220,0.25)',
  };
}

function b64bytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function AgentTerminal({
  sessionId, clientId, fontSize = 14, showKeyBar = true, active = true,
  onState, onExit, controlRef,
}) {
  const boxRef = useRef(null);
  const live = useRef({});           // term, fit, es, offset, holder, exited, queue …
  const [holder, setHolder] = useState(null);
  const [connected, setConnected] = useState(false);
  const [sticky, setSticky] = useState({ ctrl: false, alt: false });
  const stickyRef = useRef(sticky);
  const [pasting, setPasting] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [blocked, setBlocked] = useState(false);
  const cb = useRef({ onState, onExit });
  cb.current = { onState, onExit };
  stickyRef.current = sticky;

  const locked = !!holder && holder !== clientId;

  useEffect(() => {
    const L = live.current = { offset: 0, holder: null, exited: false, queue: '', timer: null, chain: Promise.resolve(), retry: null, closed: false, userAt: 0 };
    const term = new Terminal({
      fontSize, cursorBlink: true, scrollback: 10000, allowProposedApi: false,
      fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim()
        || 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      theme: cssTheme(),
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.loadAddon(new WebLinksAddon((event, uri) => window.open(uri, '_blank', 'noopener')));
    term.open(boxRef.current);
    L.term = term;
    L.fit = fit;

    const send = (body) => { L.chain = L.chain.then(() => sessionAction(sessionId, 'input', body)).catch(() => {}); };
    const flush = () => {
      L.timer = null;
      if (!L.queue) return;
      const data = L.queue;
      L.queue = '';
      send({ data, client: clientId });
    };
    L.type = (data) => {
      if (L.exited) return;
      if (L.holder && L.holder !== clientId) {     // another device has the keyboard
        setBlocked(true);
        setTimeout(() => setBlocked(false), 1200);
        return;
      }
      L.queue += data;
      if (!L.timer) L.timer = setTimeout(flush, 8);
    };
    // xterm reports both typing and its own replies to the program's queries
    // (cursor position, device attributes …) through onData. Data that doesn't
    // follow a key, paste or click within a moment is such a reply: it is sent as
    // `auto`, so only the keyboard holder's reaches the program and it never takes
    // the keyboard.
    const markUser = () => { L.userAt = performance.now(); };
    const box = boxRef.current;
    for (const type of ['keydown', 'paste', 'compositionend', 'pointerdown', 'wheel']) box.addEventListener(type, markUser, true);
    const isUser = () => performance.now() - L.userAt < 250;
    term.onData((data) => {
      if (!isUser()) {
        if (!L.exited && (!L.holder || L.holder === clientId)) send({ data, client: clientId, auto: true });
        return;
      }
      const s = stickyRef.current;
      if (s.ctrl || s.alt) {
        data = withModifiers(data, s);
        setSticky({ ctrl: false, alt: false });
      }
      L.type(data);
    });
    term.onBinary((data) => {
      if (L.exited || (L.holder && L.holder !== clientId)) return;
      send({ b64: btoa(data), client: clientId, auto: !isUser() });
    });

    let sizeTimer = null;
    L.sendSize = () => {
      if (!L.fit || L.exited) return;
      try { L.fit.fit(); } catch { return; }
      clearTimeout(sizeTimer);
      sizeTimer = setTimeout(() => {
        if (L.holder && L.holder !== clientId) return;
        sessionAction(sessionId, 'resize', { cols: term.cols, rows: term.rows, client: clientId }).catch(() => {});
      }, 80);
    };
    const ro = new ResizeObserver(() => { if (boxRef.current?.offsetWidth) L.sendSize(); });
    ro.observe(boxRef.current);

    const themeWatch = new MutationObserver(() => { term.options.theme = cssTheme(); });
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-theme-pack', 'style', 'class'] });

    const connect = () => {
      if (L.closed || L.exited) return;
      const es = new EventSource(streamUrl(sessionId, { from: L.offset, client: clientId }));
      L.es = es;
      let first = true;
      es.addEventListener('open', () => setConnected(true));
      es.addEventListener('out', (e) => {
        const { at, d } = JSON.parse(e.data);
        const full = b64bytes(d);
        if (at + full.length <= L.offset) return;      // already shown (a reconnect overlap)
        term.write(at < L.offset ? full.subarray(L.offset - at) : full);
        L.offset = at + full.length;
      });
      es.addEventListener('gap', () => {
        term.write('\x1b[2m[earlier output is no longer kept: the terminal keeps the last 2 MB]\x1b[0m\r\n');
      });
      es.addEventListener('state', (e) => {
        const st = JSON.parse(e.data);
        L.holder = st.holder;
        setHolder(st.holder);
        cb.current.onState?.(st);
        if (first) {
          first = false;
          // Make the program redraw at this page's size (unless another device holds the keys).
          if (!st.holder || st.holder === clientId) L.sendSize();
        }
      });
      es.addEventListener('exit', (e) => {
        const info = JSON.parse(e.data);
        L.exited = true;
        es.close();
        setConnected(false);
        term.write(`\r\n\x1b[2m[session ended${info.exitCode != null ? `, status ${info.exitCode}` : ''}${info.signal ? `, ${info.signal}` : ''}]\x1b[0m\r\n`);
        cb.current.onExit?.(info);
      });
      es.onerror = () => {
        es.close();
        setConnected(false);
        if (!L.closed && !L.exited) L.retry = setTimeout(connect, 1500);
      };
    };
    connect();

    if (controlRef) {
      controlRef.current = {
        focus: () => term.focus(),
        keys: (seq) => L.type(seq),
        paste: (text) => { if (!L.holder || L.holder === clientId) { markUser(); term.paste(text); } },
        claim: async () => {
          await sessionAction(sessionId, 'claim', { client: clientId });
          L.holder = clientId;
          setHolder(clientId);
          L.sendSize();
          term.focus();
        },
        fit: () => L.sendSize(),
      };
    }

    return () => {
      L.closed = true;
      clearTimeout(L.retry);
      clearTimeout(L.timer);
      clearTimeout(sizeTimer);
      flush();
      L.es?.close();
      ro.disconnect();
      themeWatch.disconnect();
      for (const type of ['keydown', 'paste', 'compositionend', 'pointerdown', 'wheel']) box.removeEventListener(type, markUser, true);
      term.dispose();
      if (controlRef) controlRef.current = null;
    };
  }, [sessionId, clientId]);

  useEffect(() => {
    const L = live.current;
    if (!L.term) return;
    L.term.options.fontSize = fontSize;
    L.sendSize?.();
  }, [fontSize]);

  useEffect(() => {
    const L = live.current;
    if (active && L.term) requestAnimationFrame(() => { L.sendSize?.(); L.term?.focus(); });
  }, [active]);

  const press = (key) => {
    const L = live.current;
    if (key.sticky) {
      setSticky(s => ({ ...s, [key.sticky]: !s[key.sticky] }));
      return;
    }
    const s = stickyRef.current;
    L.type?.(s.ctrl || s.alt ? withModifiers(key.seq, s) : key.seq);
    if (s.ctrl || s.alt) setSticky({ ctrl: false, alt: false });
  };
  const claim = () => controlRef?.current?.claim?.() ?? sessionAction(sessionId, 'claim', { client: clientId });
  const sendPaste = () => {
    const L = live.current;
    if (pasteText && L.term && !locked) { L.userAt = performance.now(); L.term.paste(pasteText); }
    setPasteText('');
    setPasting(false);
    L.term?.focus();
  };
  // Keep focus where it is: a key-bar press must not pop a headset keyboard away.
  const keep = (e) => e.preventDefault();

  return html`
    <div class="agent-term">
      ${locked && html`
        <div class=${`agent-term-lock ${blocked ? 'flash' : ''}`}>
          <i class="fa-solid fa-keyboard"></i> Typing on another device
          <button class="btn btn-sm" onClick=${claim}>Take over</button>
        </div>`}
      ${!connected && !live.current.exited && html`<div class="agent-term-status"><i class="fa-solid fa-plug-circle-xmark"></i> Reconnecting…</div>`}
      <div class="agent-term-box" ref=${boxRef}></div>
      ${showKeyBar && html`
        <div class="agent-term-keys" onPointerDown=${keep}>
          ${KEY_BAR.map(key => html`
            <button key=${key.id} type="button" title=${key.title}
              class=${`agent-term-key ${key.sticky && sticky[key.sticky] ? 'on' : ''}`}
              onClick=${() => press(key)}>${key.label}</button>`)}
          <button type="button" class=${`agent-term-key ${pasting ? 'on' : ''}`} title="Paste text into the terminal"
            onClick=${() => setPasting(p => !p)}><i class="fa-solid fa-paste"></i></button>
        </div>`}
      ${pasting && html`
        <div class="agent-term-paste">
          <textarea rows="3" placeholder="Paste or type text, then Send (it goes in as one paste)"
            value=${pasteText} onInput=${e => setPasteText(e.target.value)}></textarea>
          <button class="btn btn-sm btn-primary" onClick=${sendPaste}>Send</button>
        </div>`}
    </div>`;
}
