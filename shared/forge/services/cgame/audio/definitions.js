// definitions — a Forge Audio file as separate definitions, so one sound can
// be listened to, edited, rewritten by a model or put in the Sound Bank on its
// own. Line-based like the format: "sfx NAME: …" and "instrument NAME: …" are
// one line each; "song NAME" runs to its "end". Comment lines directly above a
// definition belong to it. DOM-free.

const HEAD = /^\s*(sfx|instrument)\s+([A-Za-z0-9_-]+)\s*:?/;
const SONG = /^\s*song\s+([A-Za-z0-9_-]+)\s*$/;
const END = /^\s*end\s*(#.*)?$/;
const NOTE = /^[A-Ga-g](#|b|-)?-?\d$/;

/** -> [{ kind: 'sfx'|'instrument'|'song', name, start, end (line indexes, end exclusive), text }] */
export function parseDefinitions(text) {
  const lines = String(text ?? '').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const head = HEAD.exec(lines[i]);
    const song = !head && SONG.exec(lines[i]);
    if (!head && !song) { i++; continue; }
    let start = i;
    while (start > 0 && /^\s*#/.test(lines[start - 1]) && !out.some(d => d.end > start - 1)) start--;
    let end = i + 1;
    if (song) {
      while (end < lines.length && !END.test(lines[end]) && !SONG.test(lines[end]) && !HEAD.exec(lines[end])) end++;
      if (end < lines.length && END.test(lines[end])) end++;
    }
    out.push({ kind: head ? head[1] : 'song', name: head ? head[2] : song[1], start, end, text: lines.slice(start, end).join('\n') });
    i = end;
  }
  return out;
}

/** The text with one definition replaced (or appended when it is new). */
export function replaceDefinition(text, name, replacement) {
  const lines = String(text ?? '').split('\n');
  const found = parseDefinitions(text).find(d => d.name === name);
  const add = String(replacement ?? '').replace(/\s+$/, '').split('\n');
  if (!found) return `${String(text ?? '').replace(/\s*$/, '')}\n\n${add.join('\n')}\n`;
  return [...lines.slice(0, found.start), ...add, ...lines.slice(found.end)].join('\n');
}

/** Every definition across a project's audio files: [{ ...def, path }]. */
export function projectDefinitions(files) {
  const out = [];
  for (const [path, text] of files) for (const d of parseDefinitions(text)) out.push({ ...d, path });
  return out;
}

/** The names a song plays: its channel instruments and the sounds it hits. */
export function songUses(songText) {
  const names = new Set();
  for (const line of String(songText).split('\n')) {
    const m = /^\s*([A-Za-z0-9_-]+)(#\d+)?\s*:(.*)$/.exec(line);
    if (!m) continue;
    names.add(m[1]);
    for (const token of m[3].split(/\s+/)) {
      const t = token.split(':')[0];
      if (t && t !== '-' && t !== '.' && t !== '|' && t !== 'off' && !NOTE.test(t) && !t.startsWith('#')) names.add(t);
    }
  }
  return [...names];
}

/**
 * One definition with everything it needs to play on its own (a song's
 * instruments and hit sounds), as text: what the Sound Bank keeps.
 */
export function standaloneText(definitions, name) {
  const byName = new Map(definitions.map(d => [d.name, d]));
  const target = byName.get(name);
  if (!target) return '';
  if (target.kind !== 'song') return `${target.text}\n`;
  const needed = songUses(target.text).map(n => byName.get(n)).filter(d => d && d.kind !== 'song');
  return `${needed.map(d => d.text).join('\n')}\n\n${target.text}\n`;
}
