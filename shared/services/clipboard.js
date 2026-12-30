// Copy plain text to the clipboard. Uses the async Clipboard API where the
// page may (secure context, or localhost), and falls back to a hidden
// textarea + execCommand('copy') otherwise — e.g. the hub opened over the
// tailnet by IP. Resolves true when the text was copied.
// No browser globals are touched at module top level, so tests can import it.

export async function copyText(text, env = globalThis) {
  const value = text == null ? '' : String(text);
  const clip = env.navigator?.clipboard;
  if (clip?.writeText) {
    try {
      await clip.writeText(value);
      return true;
    } catch {
      // Permission refused or not a secure context: try the fallback.
    }
  }
  const doc = env.document;
  if (!doc?.createElement || !doc.body) return false;
  const ta = doc.createElement('textarea');
  ta.value = value;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '-1000px';
  ta.style.opacity = '0';
  doc.body.appendChild(ta);
  try {
    ta.select();
    return !!doc.execCommand?.('copy');
  } catch {
    return false;
  } finally {
    ta.remove ? ta.remove() : doc.body.removeChild(ta);
  }
}
