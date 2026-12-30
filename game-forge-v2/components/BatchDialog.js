// New batch — pick the executor, the games and the options, then hand the
// batch to the controller. Progress and review live in the Batches view, so
// this dialog closes as soon as the batch starts.

import { html } from 'htm/preact';
import { useState, useEffect, useMemo } from 'preact/hooks';
import { filterPrompts, getAllPrompts } from '../services/library.js';
import {
  AGENTS, getAgentModelEffort, groupAgentModelOptions, listAgentModelOptions, resolveAgentModelSelection,
} from '../services/agentBackend.js';
import { AgentEffortSelect } from '../../shared/components/AgentEffortSelect.js';
import { TurnLimitInput } from '../../shared/forge/components/TurnLimitInput.js';
import { DEFAULT_BATCH_OPTIONS } from '../services/batchPlan.js';
import { normalizeGameOptions } from '../services/buildOptions.js';

const ADD_ONS = [
  { id: 'levelEditor', icon: 'fa-pen-ruler', label: 'Level editor', title: 'Every game also ships a level editor.' },
  { id: 'sound', icon: 'fa-music', label: 'Music & sound', title: 'Every game also gets music and sound effects.' },
  { id: 'gamepad', icon: 'fa-gamepad', label: 'Gamepad', title: 'Web games: the whole game also plays on a gamepad.' },
  { id: 'quest', icon: 'fa-vr-cardboard', label: 'Quest 3', title: 'Web games: also playable in VR on a Quest 3. Skipped for briefs that are already VR games. A bigger job for the model.' },
];

export function BatchDialog({
  modelName, modelId, providerId,
  initialBackend = 'model', initialAgentId = 'claude-code', initialAgentModel = '',
  initialBuildOptions = {},
  busy = false, onStart, onClose,
}) {
  const [prompts, setPrompts] = useState([]);
  const [selected, setSelected] = useState(() => new Set());
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [skipExisting, setSkipExisting] = useState(DEFAULT_BATCH_OPTIONS.skipExisting);
  const [delayMs, setDelayMs] = useState(DEFAULT_BATCH_OPTIONS.delayMs);
  const [maxTurns, setMaxTurns] = useState(DEFAULT_BATCH_OPTIONS.maxTurns);
  const [breakerFailures, setBreakerFailures] = useState(DEFAULT_BATCH_OPTIONS.breakerFailures);
  const [autoResume, setAutoResume] = useState(DEFAULT_BATCH_OPTIONS.autoResume);
  // Starts as the Build view's own ticks; changing them here is for this batch only.
  const [addOns, setAddOns] = useState(() => {
    const { levelEditor, sound, gamepad, quest } = normalizeGameOptions(initialBuildOptions);
    return { levelEditor, sound, gamepad, quest };
  });
  const [backend, setBackend] = useState(initialBackend === 'agent' ? 'agent' : 'model');
  const [agentId, setAgentId] = useState(initialAgentId || 'claude-code');
  const [agentModel, setAgentModel] = useState(initialAgentModel || '');
  const [availableAgentChoices, setAvailableAgentChoices] = useState([]);
  const [agentEffort, setAgentEffort] = useState(() => getAgentModelEffort(initialAgentId || 'claude-code', initialAgentModel || ''));
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    getAllPrompts().then(ps => { setPrompts(ps); setSelected(new Set(ps.map(p => p.id))); });
  }, []);
  useEffect(() => {
    if (backend !== 'agent') return;
    let live = true;
    listAgentModelOptions(agentId).then(options => {
      if (live) setAvailableAgentChoices(groupAgentModelOptions(options));
    });
    return () => { live = false; };
  }, [backend, agentId]);
  useEffect(() => {
    if (backend !== 'agent') return;
    const trimmed = agentModel.trim();
    const sel = resolveAgentModelSelection(trimmed, getAgentModelEffort(agentId, trimmed), availableAgentChoices, agentId);
    setAgentEffort(sel.supportedEfforts.length ? sel.effort : '');
  }, [backend, agentId, agentModel, availableAgentChoices]);

  const shown = useMemo(() => filterPrompts(prompts, { query }), [prompts, query]);
  const toggle = (id) => setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const shownOn = shown.length > 0 && shown.every(p => selected.has(p.id));
  const toggleShown = () => setSelected(s => {
    const n = new Set(s);
    for (const p of shown) { if (shownOn) n.delete(p.id); else n.add(p.id); }
    return n;
  });

  const selectedAgent = AGENTS.find(agent => agent.id === agentId);
  const executorReady = backend === 'agent' ? !!selectedAgent : !!modelId;

  const start = async () => {
    setStarting(true);
    try {
      await onStart({
        name,
        games: prompts.filter(p => selected.has(p.id)),
        executor: backend === 'agent'
          ? {
            backend: 'agent',
            agentId,
            agentModel: agentModel.trim() || null,
            ...(agentEffort ? { agentEffort } : {}),
          }
          : { backend: 'model', providerId, modelId, modelName: modelName || modelId },
        options: {
          skipExisting, delayMs: +delayMs || 0, maxTurns: +maxTurns || 40,
          breakerFailures: Math.max(0, +breakerFailures || 0), autoResume,
          buildOptions: addOns,
        },
      });
    } finally {
      setStarting(false);
    }
  };

  return html`
    <div class="gf-modal-backdrop">
      <div class="gf-modal gf-batch" onClick=${e => e.stopPropagation()}>
        <div class="gf-batch-head">
          <h2><i class="fas fa-layer-group"></i> New batch</h2>
          <button class="gf-icon-btn" onClick=${onClose}><i class="fas fa-xmark"></i></button>
        </div>
        <div class="gf-batch-model">
          <label>
            AI executor
            <select data-testid="batch-executor"
              value=${backend === 'agent' ? `agent:${agentId}` : 'model'}
              onChange=${event => {
                const value = event.target.value;
                if (value === 'model') setBackend('model');
                else {
                  setBackend('agent');
                  setAgentId(value.slice('agent:'.length));
                  setAgentModel('');
                }
              }}>
              <option value="model">In-app model</option>
              ${AGENTS.map(agent => html`<option value=${`agent:${agent.id}`}>${agent.label} CLI</option>`)}
            </select>
          </label>
          ${backend === 'model'
            ? html`
              <span>Selected model: <b>${modelName || modelId || '— none selected —'}</b></span>
              ${!modelId && html`<span class="gf-bad">Pick a model in the toolbar first.</span>`}
            `
            : html`
              <label>
                CLI model <span class="gf-muted">(optional)</span>
                <input data-testid="batch-agent-model" type="text" list="game-forge-v2-batch-agent-models"
                  value=${agentModel}
                  placeholder="Use CLI default" onInput=${event => setAgentModel(event.target.value)} />
              </label>
              <datalist id="game-forge-v2-batch-agent-models">
                ${availableAgentChoices.map(model => html`<option value=${model.id}></option>`)}
              </datalist>
              ${selectedAgent?.effort && html`
                <div class="gf-batch-effort" style=${{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                  <span>Strength</span>
                  <${AgentEffortSelect}
                    agentId=${agentId}
                    modelId=${agentModel.trim()}
                    choices=${availableAgentChoices}
                    onChange=${setAgentEffort}
                  />
                </div>`}
              <span class="gf-muted">${selectedAgent?.label || agentId} runs through the local serve.py agent bridge.</span>
            `}
          <label>
            Name <span class="gf-muted">(optional)</span>
            <input type="text" value=${name} placeholder="e.g. Overnight arcade set" onInput=${e => setName(e.target.value)} />
          </label>
        </div>

        <div class="gf-batch-options" role="group" aria-label="Add to every game">
          <span>Add to every game:</span>
          ${ADD_ONS.map(option => html`
            <label key=${option.id} title=${`${option.title} The brief text is unchanged; each run records it.`}>
              <input type="checkbox" checked=${addOns[option.id]}
                onChange=${e => setAddOns(current => ({ ...current, [option.id]: e.target.checked }))} />
              <i class=${`fas ${option.icon}`}></i> ${option.label}
            </label>`)}
        </div>
        <div class="gf-batch-options">
          <label><input type="checkbox" checked=${skipExisting} onChange=${e => setSkipExisting(e.target.checked)} /> Skip games already built by this AI executor with these add-ons</label>
          <label>Delay between games (ms) <input type="number" min="0" step="500" value=${delayMs} onInput=${e => setDelayMs(e.target.value)} /></label>
          <label>Max turns <${TurnLimitInput} value=${maxTurns} onChange=${setMaxTurns} /></label>
        </div>
        <div class="gf-batch-options">
          <label title="An out-of-credit, logged-out or rate-limited account usually fails every game instantly without writing anything — this pauses the batch instead of burning through the list. 0 = never.">
            Pause after <input type="number" min="0" step="1" value=${breakerFailures} onInput=${e => setBreakerFailures(e.target.value)} /> empty failures in a row
          </label>
          <label title="When the CLI or provider reports a usage / credit limit the batch always pauses. With this on it also resumes itself at the reset time (or on a 15 → 30 → 60 min backoff if no time was given).">
            <input type="checkbox" checked=${autoResume} onChange=${e => setAutoResume(e.target.checked)} /> Resume automatically when a limit resets
          </label>
        </div>

        <div class="gf-batch-selecthead">
          <input class="gf-batch-search" type="search" placeholder="Filter games…" value=${query} onInput=${e => setQuery(e.target.value)} />
          <button class=${`gf-chip ${shownOn ? 'active' : ''}`} onClick=${toggleShown}>
            ${shownOn ? 'Clear' : 'Select'} ${query ? `${shown.length} shown` : 'all'}
          </button>
          <span class="gf-muted">${selected.size} / ${prompts.length} selected</span>
        </div>

        <div class="gf-batch-list">
          ${shown.map(p => html`
            <label class="gf-batch-row" key=${p.id}>
              <input type="checkbox" checked=${selected.has(p.id)} onChange=${() => toggle(p.id)} />
              <span class="gf-batch-title">${p.title}</span>
              <span class="gf-stack">${p.targetStack}</span>
            </label>`)}
        </div>

        ${busy && html`<div class="gf-muted">A batch is already running. Pause or stop it in Batches to start another.</div>`}
        <div class="gf-modal-actions">
          <button class="gf-btn" onClick=${onClose}>Cancel</button>
          <button class="gf-btn gf-primary" disabled=${busy || starting || !executorReady || selected.size === 0} onClick=${start}>
            <i class="fas fa-play"></i> Build ${selected.size} game${selected.size === 1 ? '' : 's'}
          </button>
        </div>
      </div>
    </div>`;
}
