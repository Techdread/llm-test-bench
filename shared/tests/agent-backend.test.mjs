import test from 'node:test';
import assert from 'node:assert/strict';
import {
  budgetsForBridge,
  fallbackAgentEfforts,
  getAgentModelEffort,
  groupAgentModelOptions,
  isAgentRunsPayload,
  resolveAgentModelSelection,
  saveAgentModelEffort,
  supplementClaudeModelOptions,
} from '../services/agent-backend.js';

const preferenceStore = new Map();
globalThis.localStorage = {
  getItem: key => preferenceStore.get(key) ?? null,
  setItem: (key, value) => preferenceStore.set(key, String(value)),
};

test('agent bridge detection rejects a static host HTML fallback', () => {
  assert.equal(isAgentRunsPayload({ runs: [], activeCount: 0 }), true);
  assert.equal(isAgentRunsPayload('<!doctype html>'), false);
  assert.equal(isAgentRunsPayload({}), false);
  assert.equal(isAgentRunsPayload({ runs: [] }), false);
});

const catalogue = [
  { id: 'gemini-3.8-flash-high', label: 'Gemini 3.8 Flash (High)' },
  { id: 'gemini-3.8-flash-medium', label: 'Gemini 3.8 Flash (Medium)' },
  { id: 'gemini-3.8-flash-low', label: 'Gemini 3.8 Flash (Low)' },
  { id: 'gemini-3.7-flash-high', label: 'Gemini 3.7 Flash (High)' },
  { id: 'gemini-3.7-flash-medium', label: 'Gemini 3.7 Flash (Medium)' },
  { id: 'gemini-3.7-flash-low', label: 'Gemini 3.7 Flash (Low)' },
  { id: 'gemini-3.1-pro-high', label: 'Gemini 3.1 Pro (High)' },
  { id: 'gemini-3.1-pro-low', label: 'Gemini 3.1 Pro (Low)' },
  { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6 (Thinking)' },
  { id: 'claude-opus-4-6-thinking', label: 'Claude Opus 4.6 (Thinking)' },
  { id: 'gpt-oss-120b-medium', label: 'GPT-OSS 120B (Medium)' },
];

test('Antigravity catalogue variants collapse into base-model choices', () => {
  const choices = groupAgentModelOptions(catalogue);
  assert.deepEqual(choices.map(choice => [choice.id, choice.label, choice.efforts, choice.fixedEffort]), [
    ['gemini-3.8-flash', 'Gemini 3.8 Flash', ['low', 'medium', 'high'], ''],
    ['gemini-3.7-flash', 'Gemini 3.7 Flash', ['low', 'medium', 'high'], ''],
    ['gemini-3.1-pro', 'Gemini 3.1 Pro', ['low', 'high'], ''],
    ['claude-sonnet-4-6', 'Claude Sonnet 4.6 (Thinking)', [], 'thinking'],
    ['claude-opus-4-6-thinking', 'Claude Opus 4.6 (Thinking)', [], 'thinking'],
    ['gpt-oss-120b', 'GPT-OSS 120B', ['medium'], ''],
  ]);
});

test('saved variant ids migrate to the base slug and matching effort', () => {
  const choices = groupAgentModelOptions(catalogue);
  assert.deepEqual(
    resolveAgentModelSelection('gemini-3.7-flash-high', 'medium', choices),
    { modelId: 'gemini-3.7-flash', effort: 'high', supportedEfforts: ['low', 'medium', 'high'] },
  );
  assert.deepEqual(
    resolveAgentModelSelection('gemini-3.7-flash', 'medium', choices),
    { modelId: 'gemini-3.7-flash', effort: 'medium', supportedEfforts: ['low', 'medium', 'high'] },
  );
});

test('unsupported effort falls back to one the selected model exposes', () => {
  const choices = groupAgentModelOptions(catalogue);
  assert.deepEqual(
    resolveAgentModelSelection('gemini-3.1-pro', 'medium', choices),
    { modelId: 'gemini-3.1-pro', effort: 'low', supportedEfforts: ['low', 'high'] },
  );
});

test('Codex catalogue metadata preserves GPT-5.6 reasoning levels and defaults', () => {
  const choices = groupAgentModelOptions([
    {
      id: 'gpt-5.6-sol',
      label: 'GPT-5.6-Sol',
      defaultEffort: 'low',
      efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
      effortDescriptions: { ultra: 'Maximum reasoning with automatic task delegation' },
    },
    {
      id: 'gpt-5.6-luna',
      label: 'GPT-5.6-Luna',
      defaultEffort: 'medium',
      efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    },
  ]);

  assert.deepEqual(choices[0].efforts, ['low', 'medium', 'high', 'xhigh', 'max', 'ultra']);
  assert.equal(choices[0].defaultEffort, 'low');
  assert.equal(choices[0].effortDescriptions.ultra, 'Maximum reasoning with automatic task delegation');
  assert.deepEqual(
    resolveAgentModelSelection('gpt-5.6-sol', '', choices),
    { modelId: 'gpt-5.6-sol', effort: 'low', supportedEfforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'] },
  );
  assert.deepEqual(
    resolveAgentModelSelection('gpt-5.6-luna', 'ultra', choices),
    { modelId: 'gpt-5.6-luna', effort: 'medium', supportedEfforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  );
});

test('reasoning effort preferences are stored independently per CLI model', () => {
  preferenceStore.clear();
  assert.equal(saveAgentModelEffort('codex', 'gpt-5.6-sol', 'ultra'), true);
  assert.equal(saveAgentModelEffort('codex', 'gpt-5.6-luna', 'max'), true);
  assert.equal(saveAgentModelEffort('claude-code', '', 'max'), true);
  assert.equal(getAgentModelEffort('codex', 'gpt-5.6-sol'), 'ultra');
  assert.equal(getAgentModelEffort('codex', 'gpt-5.6-luna'), 'max');
  assert.equal(getAgentModelEffort('claude-code', ''), 'max');
  assert.equal(saveAgentModelEffort('codex', 'gpt-5.6-sol', 'bogus'), false);
});

test('Claude Code CLI exposes low..max strength options on CLI default, custom models, and legacy bridge responses (except Haiku 4.5)', () => {
  const claudeChoices = groupAgentModelOptions([
    { id: 'opus', label: 'opus', efforts: ['low', 'medium', 'high', 'xhigh', 'max'], defaultEffort: 'high' },
    { id: 'claude-haiku-4-5', label: 'claude-haiku-4-5' },
  ]);

  // CLI default ('') gets Claude's 5 effort levels defaulting to high
  assert.deepEqual(
    resolveAgentModelSelection('', '', claudeChoices, 'claude-code'),
    { modelId: '', effort: 'high', supportedEfforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  );

  // Newer/custom model not yet in serve.py static list (e.g. claude-opus-5-6) gets Claude's 5 levels
  assert.deepEqual(
    resolveAgentModelSelection('claude-opus-5-6', 'xhigh', claudeChoices, 'claude-code'),
    { modelId: 'claude-opus-5-6', effort: 'xhigh', supportedEfforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  );

  // Legacy bridge rows without per-model `efforts` still get Claude's 5 levels
  const legacyChoices = groupAgentModelOptions([{ id: 'sonnet', label: 'sonnet' }]);
  assert.deepEqual(
    resolveAgentModelSelection('sonnet', 'low', legacyChoices, 'claude-code'),
    { modelId: 'sonnet', effort: 'low', supportedEfforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  );

  // Haiku 4.5 has no effort control
  assert.deepEqual(
    resolveAgentModelSelection('claude-haiku-4-5', 'high', claudeChoices, 'claude-code').supportedEfforts,
    [],
  );

  // Agents without effort control stay empty
  assert.deepEqual(fallbackAgentEfforts('grok', 'grok-4.6').efforts, []);
  assert.deepEqual(
    resolveAgentModelSelection('', '', [], 'codex').supportedEfforts,
    ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
  );

  // Older serve.py catalogue (has claude-opus-5-5 without 5.6) is supplemented client-side
  const sup = supplementClaudeModelOptions([
    { id: 'opus', label: 'opus', efforts: ['low', 'medium', 'high', 'xhigh', 'max'], defaultEffort: 'high' },
    { id: 'claude-opus-5-5', label: 'claude-opus-5-5', efforts: ['low', 'medium', 'high', 'xhigh', 'max'], defaultEffort: 'high' },
  ]);
  assert.deepEqual(sup.map(x => x.id), ['opus', 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5-5']);
  assert.deepEqual(sup[1].efforts, ['low', 'medium', 'high', 'xhigh', 'max']);
  // Small mocked lists without claude-opus-5-5 stay untouched
  assert.deepEqual(supplementClaudeModelOptions([{ id: 'opus', label: 'opus' }]).map(x => x.id), ['opus']);
});

// ── Bridge feature negotiation ──

test('an unlimited time budget is never sent to a bridge that would read it as 10 seconds', () => {
  // The exact failure this guards: an older serve.py clamps 0 UP to its 10s
  // floor, so "no timeout" became the tightest limit in the system and the run
  // died with "Agent time budget exceeded" before the agent wrote a file.
  const asked = { maxTurns: 40, maxAgentSeconds: 0, idleTimeoutSeconds: 0, maxFiles: 100 };
  const { budgets, downgraded } = budgetsForBridge(asked, []);

  assert.equal(budgets.maxAgentSeconds, 7200);
  assert.equal(budgets.idleTimeoutSeconds, 1800);
  assert.deepEqual(downgraded, ['maxAgentSeconds', 'idleTimeoutSeconds']);
  assert.equal(budgets.maxFiles, 100, 'non-time budgets pass through untouched');
  assert.equal(asked.maxAgentSeconds, 0, 'the caller\'s own budgets are not mutated');
});

test('a bridge that advertises the feature receives the unlimited budget as asked', () => {
  const asked = { maxAgentSeconds: 0, idleTimeoutSeconds: 0 };
  const { budgets, downgraded } = budgetsForBridge(asked, ['unlimited-time-budgets']);
  assert.equal(budgets.maxAgentSeconds, 0);
  assert.equal(budgets.idleTimeoutSeconds, 0);
  assert.deepEqual(downgraded, []);
});

test('ordinary time budgets are passed through whatever the bridge supports', () => {
  for (const features of [[], ['unlimited-time-budgets']]) {
    const { budgets, downgraded } = budgetsForBridge({ maxAgentSeconds: 900, idleTimeoutSeconds: 180 }, features);
    assert.equal(budgets.maxAgentSeconds, 900);
    assert.equal(budgets.idleTimeoutSeconds, 180);
    assert.deepEqual(downgraded, []);
  }
});
