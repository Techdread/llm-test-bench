// Turn the free-form model labels saved with generations into the public name
// of the model: for the showcase tiles, the automatic updates that fill them
// (tools/site-update.mjs) and the Model Insights snapshot.
//
// A saved label mixes four things: who served it ("LM Studio <machine>", "Codex
// CLI"), the model, its effort level and, for local models, the quantisation.
// Visitors see the model and how it was run, never the name of a machine.
// A label that does not say which model ran returns null, rather than a guess.

const EFFORT = /[\s(_-]+(minimal|low|medium|high|xhigh|max)\)?$/i;
const NOT_A_MODEL = new Set(['', 'unknown', 'codex', 'claude-code', 'antigravity', 'antigrav', 'devin', 'opencode', 'cascade',
  'codex-direct-authoring', 'code-morph-lab-v3', 'free-models-router', 'default', 'opus', 'sonnet', 'haiku', 'swe', 'nvfp4']);
// The same model written another way.
const ALIAS = {
  'gpt-sol-6.2': 'gpt-6.2-sol',
};

const AGENTS = [
  [/claude[\s-]?code/i, 'Claude Code'], [/codex/i, 'Codex'], [/antigrav|\bagy\b/i, 'Antigravity'],
  [/devin/i, 'Devin'], [/opencode/i, 'OpenCode'], [/cursor/i, 'Cursor'], [/^grok$/i, 'Grok CLI'],
];

/** How a result was made, without naming a machine: an agent, OpenRouter, a local GPU or null. */
export function publicSource({ label = '', providerType = '', providerId = '', agentId = '' } = {}) {
  const head = label.includes(' / ') ? label.split(' / ')[0] : label.includes(' · ') ? label.split(' · ')[0] : '';
  const agentText = agentId || (/^cli-agent:/.test(providerId) ? providerId.slice(10) : '') || head;
  if (providerType === 'local' || /lm studio|unsloth|strata|lemonade|openai-compatible|ollama|fast qwen/i.test(head)) return 'Local GPU';
  for (const [test, name] of AGENTS) if (test.test(agentText)) return name;
  if (/openrouter/i.test(`${head} ${providerId}`) || providerType === 'api') return 'Cloud API';
  if (providerType === 'cli-agent') return 'CLI agent';
  return null;
}

function splitQuant(text) {
  const m = text.match(/(?:@|\s+(?=(?:ud\s+)?i?q\d)|\s+(?=\d+\.\d+bpw)|\s+(?=ad\s+\d)|\s+(?=rocmfp|nvfp))(.+)$/i);
  if (!m) return [text, null];
  const raw = m[1].replace(/\bM\d+\b.*$/i, '').replace(/\b0*\d+ of \d+\b.*$/i, '').trim();
  const q = raw.match(/i?q(\d)[\s_]*(k|\d)?[\s_]*(xxs|xs|s|m|l|xl)?/i);
  const quant = q ? `Q${q[1]}${q[2] ? `_${q[2].toUpperCase()}` : ''}${q[3] ? `_${q[3].toUpperCase()}` : ''}` : raw.toUpperCase();
  return [text.slice(0, m.index), quant || null];
}

/** @returns {{ key: string, effort: string|null, quant: string|null } | null} */
export function parseModelLabel(label) {
  let s = String(label || '').replace(/\((?:healed|improved|free)\)/gi, ' ').trim();
  if (s.includes(' / ')) s = s.split(' / ').slice(1).join(' / ');
  else if (s.includes(' · ')) s = s.split(' · ').slice(1).join(' · ');
  s = s.replace(/^(?:codex|claude code|antigravity|devin) cli - /i, '').replace(/\s+CLI$/i, '').replace(/^[A-Za-z][\w.]*: /, '').trim();
  if (/^[0-9a-f]{32,}/i.test(s)) return null; // a bare file hash, not a name
  if (s.includes('/')) s = s.split('/').pop();
  let quant;
  [s, quant] = splitQuant(s);
  s = s.replace(/\b(?:gguf|mtp|qat|ud|fast)\b/gi, ' ').replace(/(?:-contributor)?-free$|:free$/i, '').replace(/\s+/g, ' ').trim();
  let effort = null;
  const e = s.match(EFFORT);
  if (e) { effort = e[1].toLowerCase(); s = s.slice(0, e.index).trim(); }
  let key = s.toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-|-$/g, '')
    .replace(/(^|[a-z]-)(\d)-(\d)(?=$|-)/g, '$1$2.$3')
    .replace(/-it$/, '').replace(/^(opus|sonnet|haiku|fable)-/, 'claude-$1-');
  key = ALIAS[key] || key;
  if (NOT_A_MODEL.has(key) || /(?:^|-)cli-default$/.test(key)) return null;
  return { key, effort, quant };
}

const WORDS = { gpt: 'GPT', glm: 'GLM', swe: 'SWE', deepseek: 'DeepSeek', mimo: 'MiMo', minimax: 'MiniMax', xs: 'XS', oss: 'OSS', vl: 'VL' };
/** "claude-opus-5.5" → "Claude Opus 5.5"; "gpt-6.1-sol" → "GPT-6.1 Sol". */
export function displayModel(key) {
  const text = key.split('-').map(w => WORDS[w]
    || (/^\d+(?:\.\d+)?b$|^a\d+b$|^e\d+b$/.test(w) ? w.toUpperCase() : w[0] ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
  return text.replace(/^(GPT|GLM|SWE) (?=\d)/, '$1-');
}

const VIA = { 'Local GPU': 'local GPU', 'Cloud API': 'cloud API' };

/**
 * What a visitor reads under a piece: "Claude Opus 5.6 · Claude Code", "Qwen4
 * 35B A3B · local GPU". Null when the label names neither a model nor an agent.
 */
export function publicNote(label) {
  let text = String(label || '').trim();
  if (/ · (?:local GPU|cloud API)$/.test(text)) return text;   // already public
  const [model, agent, more] = text.split(' · ');
  // The benches write "agent · model", the forges "model · agent".
  if (agent && !more && publicSource({ label: `${agent} / x` }) && !parseModelLabel(agent)) text = `${agent} / ${model}`;
  const parsed = parseModelLabel(text);
  const via = publicSource({ label: text }) || (parsed ? null : publicSource({ label: `${text} / x` }));
  return [parsed && displayModel(parsed.key), VIA[via] || via].filter(Boolean).join(' · ') || null;
}

/** The same for a stored note, which its author may have typed by hand: only a label an app wrote is changed. */
export function noteLabel(note) {
  const text = String(note || '');
  return (/ \/ | · | CLI\b/.test(text) && publicNote(text)) || text;
}
