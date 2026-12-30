import { html } from 'htm/preact';
import { useState, useRef, useEffect } from 'preact/hooks';
import { copyText } from '../services/clipboard.js';

// A small "copy this text" button for prompt cards and the like.
//   text       — the string to copy (or a function returning it, read on click)
//   className  — the app's own button class, so it matches its neighbours
//   label      — optional visible label next to the icon
//   title      — tooltip; defaults to "Copy prompt"
// The icon turns into a tick for a moment on success, a cross on failure.
// The click never bubbles, so it is safe inside clickable cards.
export function CopyTextButton({ text, className = 'btn-icon', label = '', title = 'Copy prompt' }) {
  const [state, setState] = useState('idle');
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const onClick = async (e) => {
    e.stopPropagation();
    e.preventDefault();
    const value = typeof text === 'function' ? text() : text;
    const ok = await copyText(value || '');
    setState(ok ? 'copied' : 'failed');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), 1400);
  };

  const icon = state === 'copied' ? 'fa-check' : state === 'failed' ? 'fa-xmark' : 'fa-copy';
  const tip = state === 'copied' ? 'Copied' : state === 'failed' ? 'Could not copy' : title;
  return html`
    <button type="button" class=${`${className} copy-text-btn ${state !== 'idle' ? `is-${state}` : ''}`}
      onClick=${onClick} title=${tip} aria-label=${title}>
      <i class=${`fa-solid ${icon}`}></i>${label ? html` ${state === 'copied' ? 'Copied' : label}` : ''}
    </button>
  `;
}
