// rewrite — ask a model to remake one sound or song in the Forge Audio format,
// and check its answer with the real engine before anyone hears it. DOM-free
// (the caller passes the chat function).

import { AUDIO_FORMAT_GUIDE } from './api.js';
import { FaeEngine, loadFaeWasm } from './engine.js';
import { parseDefinitions } from './definitions.js';

/** Chat messages for "remake NAME so that …". */
export function rewriteMessages({ name, kind, current, context = '', instruction = '', gameTitle = '' }) {
  return [
    {
      role: 'system',
      content: `You design sound effects and chiptune music for games, written in the Forge Audio text format below. Answer with ONLY the new definition in one \`\`\`text block: ${kind === 'song' ? 'the whole song (song NAME … end), and any new instrument lines it needs above it' : `a single "${kind} ${name}: …" line`}. Keep the name "${name}". Make it sound good: shape the envelope, use pitch movement, vary rhythm and melody${kind === 'song' ? ', several patterns, bass + lead + drums, 20–60 s before it loops' : ''}.\n\n${AUDIO_FORMAT_GUIDE}`,
    },
    {
      role: 'user',
      content: [
        gameTitle && `Game: ${gameTitle}`,
        `Remake the ${kind} "${name}".`,
        instruction ? `What to change: ${instruction}` : 'Make it clearly better: more character, better fit for the game.',
        `Current definition:\n\`\`\`text\n${current}\n\`\`\``,
        context && `Other sounds in the game (for reference; instruments here can be used by name):\n\`\`\`text\n${context}\n\`\`\``,
      ].filter(Boolean).join('\n\n'),
    },
  ];
}

/** The definition text out of a model's answer (the last fenced block, or the bare text). */
export function extractDefinition(answer) {
  const blocks = [...String(answer ?? '').matchAll(/```[a-z]*\n([\s\S]*?)```/g)].map(m => m[1]);
  return (blocks.length ? blocks[blocks.length - 1] : String(answer ?? '')).trim();
}

/**
 * Check a candidate against the rest of the game's sounds.
 * -> { ok, messages, definitions: [names in the candidate], report (the named item's stats) }
 */
export async function checkCandidate({ candidate, name, otherTexts = [], wasm = null }) {
  const engine = new FaeEngine(wasm || await loadFaeWasm(), 48000);
  for (const [source, text] of otherTexts) engine.load(text, source);
  const before = engine.messages().length;
  engine.load(candidate, 'candidate');
  // Replacing the old definition is the point: that warning says nothing.
  const messages = engine.messages().slice(before).split('\n')
    .filter(line => line && !/ is defined again; the new definition replaces /.test(line)).join('\n');
  const names = parseDefinitions(candidate).map(d => d.name);
  const report = engine.report();
  const item = [...report.sounds, ...report.songs].find(s => s.name === name) || null;
  const ok = names.includes(name) && !/: error: /.test(messages) && !!engine.kind(name);
  return { ok, messages, definitions: names, report: item };
}
