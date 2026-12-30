import { html } from 'htm/preact';
import { Fragment } from 'preact';
import { useState, useEffect, useMemo, useRef, useCallback } from 'preact/hooks';
import { ExecutorModelSelector } from '../../shared/components/ExecutorModelSelector.js';
import { CellEditor } from '../../shared/components/CellEditor.js';
import { AgentTrace } from '../../shared/components/AgentTrace.js';
import { agentLabel } from '../../shared/components/CodingAgentRun.js';
import { agentIdFromProviderId, isCliAgentProviderId } from '../../shared/services/providers-cli-agent.js';
import { PARAM_SPEC, expandSweep, paramsSignature } from '../../shared/services/gen-params.js';
import { HtmlLightbox } from './BatchReview.js';
import { runBatch } from '../services/batchRunner.js';
import { PROMPT_SETS, promptSetOf } from '../services/library.js';
import {
  addBatchModel,
  batchModelKey,
  combineSummaries,
  planBatchLanes,
  runLanes,
  snapshotModel,
} from '../services/batchPlan.js';
import {
  completionTokenCount,
  estimatedTokenCount,
  formatElapsed,
  formatStatsLine,
  formatTokensPerSecond,
  reasoningTokenCount,
  tokensPerSecond,
} from '../services/batchMetrics.js';

// Each parameter field takes a comma-separated list: one value pins it, several
// sweep it, empty sends nothing (server default).
function buildGrid(paramText) {
  const grid = {};
  for (const spec of PARAM_SPEC) {
    const raw = (paramText[spec.key] || '').trim();
    if (!raw) continue;
    const values = raw.split(',').map(s => s.trim()).filter(Boolean).map((token) => {
      if (spec.type === 'bool') return /^(true|1|yes|on)$/i.test(token);
      if (spec.type === 'enum') return token;
      const n = Number(token);
      return Number.isNaN(n) ? null : n;
    }).filter(v => v !== null);
    if (values.length) grid[spec.key] = values;
  }
  return grid;
}

function paramPlaceholder(spec) {
  if (spec.type === 'enum') return spec.values.join(' | ');
  if (spec.type === 'bool') return 'true | false';
  return 'server default';
}

const REASONING_TAIL_LIMIT = 24_000;

function trimReasoningTail(text) {
  const s = String(text || '');
  if (s.length <= REASONING_TAIL_LIMIT) return s;
  return `… (showing last ${REASONING_TAIL_LIMIT.toLocaleString()} of ${s.length.toLocaleString()} chars)\n${s.slice(-REASONING_TAIL_LIMIT)}`;
}

// The multi-model list and lane mode outlive the dialog, so a rerun of the same
// comparison is one click.
const MODELS_KEY = 'prompt-gallery-batch-models';
const LANE_MODE_KEY = 'prompt-gallery-batch-lane-mode';

function readStored(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

function writeStored(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* optional */ }
}

const STATUS_META = {
  queued:     { icon: 'fa-regular fa-circle',        cls: 'queued',  label: 'Queued' },
  planning:   { icon: 'fa-solid fa-list-check',      cls: 'active',  label: 'Planning' },
  generating: { icon: 'fa-solid fa-bolt',            cls: 'active',  label: 'Generating' },
  checking:   { icon: 'fa-solid fa-flask',           cls: 'active',  label: 'Checking' },
  healing:    { icon: 'fa-solid fa-screwdriver-wrench', cls: 'active', label: 'Healing' },
  auditing:   { icon: 'fa-solid fa-magnifying-glass-chart', cls: 'active', label: 'Auditing' },
  repairing:  { icon: 'fa-solid fa-screwdriver-wrench', cls: 'active', label: 'Repairing' },
  verified:   { icon: 'fa-solid fa-circle-check',    cls: 'ok',      label: 'Verified' },
  warned:     { icon: 'fa-solid fa-circle-question', cls: 'warn',    label: 'Needs review' },
  no_progress:{ icon: 'fa-solid fa-equals',          cls: 'warn',    label: 'No progress' },
  saved:      { icon: 'fa-solid fa-circle-check',    cls: 'ok',      label: 'Saved' },
  skipped:    { icon: 'fa-solid fa-forward',         cls: 'skipped', label: 'Skipped' },
  error:      { icon: 'fa-solid fa-triangle-exclamation', cls: 'error', label: 'Failed' },
  stopped:    { icon: 'fa-solid fa-hand',            cls: 'skipped', label: 'Stopped' },
};

export function BatchRunDialog({
  prompts,               // filtered library prompts available to run
  model,                 // { providerId, modelId, label }
  allModels,             // for the in-dialog model picker
  modelsLoading,
  backend = '',
  selectedProviderId = '',
  selectedModelId = '',
  agentId = 'claude-code',
  agentModelId = '',
  onExecutorChange,
  onProviderSettingsClick,
  hasDirectory,
  onPickDirectory,
  deps,                  // { generate, runSandbox, heal, save, load, hasExistingForModel, beginRun, abortInFlight }
  scanning = false,      // saved generations still being rescanned ("Skip existing" waits for it)
  runId,
  theme = 'dark',
  onOpenGallery,
  onOpenRuns,
  onClose,
  addToast,
}) {
  // phase: 'config' | 'running' | 'done'
  const [phase, setPhase] = useState('config');

  // Selection — start with everything ticked so "just press Go" runs all.
  const [selectedIds, setSelectedIds] = useState(() => new Set(prompts.map(p => p.id)));

  // One prompt set at a time. Ticks are remembered per prompt, but only the set
  // on screen is counted or run, so Core and Advanced never get lumped together.
  const [promptSet, setPromptSet] = useState('core');
  const availableSets = useMemo(
    () => PROMPT_SETS
      .map(s => ({ ...s, count: prompts.filter(p => promptSetOf(p) === s.id).length }))
      .filter(s => s.id === 'core' || s.count > 0),
    [prompts],
  );
  const setPrompts = useMemo(() => prompts.filter(p => promptSetOf(p) === promptSet), [prompts, promptSet]);
  const activeSetMeta = availableSets.find(s => s.id === promptSet);

  // Options
  const [mode, setMode] = useState('quick');
  const [healAttempts, setHealAttempts] = useState(1);
  const [maxRepairRounds, setMaxRepairRounds] = useState(1);
  const [saveBothOnHeal] = useState(true); // per product decision: always keep original + healed
  const [skipExisting, setSkipExisting] = useState(false);
  const [apiRetries, setApiRetries] = useState(1);
  const [delaySec, setDelaySec] = useState(0);
  const [showLiveOutput, setShowLiveOutput] = useState(true);
  const [paramText, setParamText] = useState({});
  const [showParams, setShowParams] = useState(false);
  // Several models in one launch: empty means "just the model picked above".
  const [batchModels, setBatchModels] = useState(() => {
    const stored = readStored(MODELS_KEY, []);
    return Array.isArray(stored) ? stored.filter(m => m?.providerId && m?.modelId) : [];
  });
  const [laneMode, setLaneMode] = useState(() => (readStored(LANE_MODE_KEY, 'parallel') === 'sequential' ? 'sequential' : 'parallel'));
  useEffect(() => writeStored(MODELS_KEY, batchModels), [batchModels]);
  useEffect(() => writeStored(LANE_MODE_KEY, laneMode), [laneMode]);

  // Run state
  const [items, setItems] = useState([]);       // aligned to the run list
  const [runList, setRunList] = useState([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [inspectedIndex, setInspectedIndex] = useState(-1);
  const [outputs, setOutputs] = useState([]);
  const [reasonings, setReasonings] = useState([]);
  const [outputStats, setOutputStats] = useState([]);
  const [agentEvents, setAgentEvents] = useState([]);
  const [agentLive, setAgentLive] = useState([]);
  const [fullscreenIndex, setFullscreenIndex] = useState(-1);
  const [fullscreenLoading, setFullscreenLoading] = useState(false);
  const [thinkingUserOpen, setThinkingUserOpen] = useState(null); // null = auto (open while thinking)
  const [summary, setSummary] = useState(null);
  const [pauseState, setPauseState] = useState('running'); // running | pausing | paused
  const [pauseContext, setPauseContext] = useState(null);
  const [rateClock, setRateClock] = useState(() => Date.now());
  const stopRef = useRef(false);
  const pauseRequestedRef = useRef(false);
  // One resolver per lane waiting at a pause boundary (lanes can run side by side).
  const pauseResolversRef = useRef([]);
  const runningLanesRef = useRef(0);
  const activeRowRef = useRef(null);
  const thinkingBodyRef = useRef(null);
  const activeIndexRef = useRef(-1);
  const followActiveRef = useRef(true);
  const showLiveOutputRef = useRef(showLiveOutput);
  const fullscreenIndexRef = useRef(-1);
  const streamTimingsRef = useRef([]);
  const thinkingTimingsRef = useRef([]);
  const itemStartRef = useRef([]);
  showLiveOutputRef.current = showLiveOutput;
  fullscreenIndexRef.current = fullscreenIndex;

  const activeBackend = backend || model?.backend || 'model';
  const activeProviderId = selectedProviderId || (activeBackend === 'model' ? model?.providerId : '');
  const activeModelId = selectedModelId || (activeBackend === 'model' ? model?.modelId : '');
  const hasModel = !!(model?.providerId && model?.modelId);
  const runModels = useMemo(() => {
    if (batchModels.length) return batchModels;
    const snap = snapshotModel(model);
    return snap ? [snap] : [];
  }, [batchModels, model]);
  const isMulti = runModels.length > 1;
  const canRun = runModels.length > 0;
  const selectedInList = hasModel && batchModels.some(m => batchModelKey(m) === batchModelKey(model));
  const selectedCount = setPrompts.filter(p => selectedIds.has(p.id)).length;
  const combos = useMemo(() => expandSweep(buildGrid(paramText)), [paramText]);
  const isSweep = combos.length > 1;
  const totalGenerations = selectedCount * combos.length * runModels.length;

  const alreadyRunCount = useMemo(() => {
    let n = 0;
    for (const m of runModels) {
      for (const p of setPrompts) {
        if (!selectedIds.has(p.id)) continue;
        try { if (deps.hasExistingForModel?.(p, m)) n++; } catch (e) { /* ignore */ }
      }
    }
    return n;
  }, [setPrompts, selectedIds, runModels, deps]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && phase !== 'running') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, onClose]);

  const toggleOne = useCallback((id) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  // All / None touch only the set on screen.
  const selectAll = useCallback(() => setSelectedIds(prev => {
    const next = new Set(prev);
    for (const p of setPrompts) next.add(p.id);
    return next;
  }), [setPrompts]);
  const selectNone = useCallback(() => setSelectedIds(prev => {
    const next = new Set(prev);
    for (const p of setPrompts) next.delete(p.id);
    return next;
  }), [setPrompts]);

  const handleEvent = useCallback((event) => {
    if (event.type === 'item') {
      if (event.status === 'start') {
        const now = Date.now();
        activeIndexRef.current = event.index;
        streamTimingsRef.current[event.index] = null;
        thinkingTimingsRef.current[event.index] = null;
        itemStartRef.current[event.index] = now;
        setActiveIndex(event.index);
        setOutputStats(prev => {
          const next = prev.slice();
          next[event.index] = null;
          return next;
        });
        setItems(prev => {
          const next = prev.slice();
          next[event.index] = { ...(next[event.index] || {}), thinkingChars: 0, outputChars: 0, stats: null };
          return next;
        });
        if (showLiveOutputRef.current) {
          setOutputs(prev => {
            const next = prev.slice();
            next[event.index] = '';
            return next;
          });
          setReasonings(prev => {
            const next = prev.slice();
            next[event.index] = '';
            return next;
          });
          setAgentEvents(prev => {
            const next = prev.slice();
            next[event.index] = [];
            return next;
          });
          if (followActiveRef.current) setInspectedIndex(event.index);
        }
        return;
      }
      if (['generating', 'healing', 'repairing'].includes(event.status)) {
        const now = Date.now();
        streamTimingsRef.current[event.index] = null;
        thinkingTimingsRef.current[event.index] = null;
        itemStartRef.current[event.index] = now;
        setOutputStats(prev => {
          const next = prev.slice();
          next[event.index] = null;
          return next;
        });
        if (showLiveOutputRef.current) {
          setReasonings(prev => {
            const next = prev.slice();
            next[event.index] = '';
            return next;
          });
        }
      } else {
        const now = Date.now();
        const timing = streamTimingsRef.current[event.index];
        if (timing?.startedAt && !timing.endedAt) timing.endedAt = now;
        const tTiming = thinkingTimingsRef.current[event.index];
        if (tTiming?.startedAt && !tTiming.endedAt) tTiming.endedAt = now;
      }
      setItems(prev => {
        const next = prev.slice();
        const cur = next[event.index] || {};
        const resetLive = ['generating', 'healing', 'repairing'].includes(event.status);
        next[event.index] = {
          ...cur,
          status: event.status,
          message: event.message || cur.message || '',
          healAttempt: event.healAttempt || cur.healAttempt || 0,
          healed: event.healed ?? cur.healed,
          savedIds: event.savedIds || cur.savedIds || [],
          repairRound: event.repairRound || event.repairRounds || cur.repairRound || 0,
          verificationStatus: event.verificationStatus || cur.verificationStatus || '',
          ...(resetLive ? { thinkingChars: 0, outputChars: 0 } : {}),
          ...(event.stats ? { stats: event.stats } : {}),
        };
        return next;
      });
    } else if (event.type === 'preview' || event.type === 'chunk') {
      const htmlText = event.html || '';
      if (event.type === 'chunk' && htmlText) {
        const now = Date.now();
        const timing = streamTimingsRef.current[event.index];
        if (!timing?.startedAt) streamTimingsRef.current[event.index] = { startedAt: now, endedAt: null };
        const tTiming = thinkingTimingsRef.current[event.index];
        if (tTiming?.startedAt && !tTiming.endedAt) tTiming.endedAt = now;
        setRateClock(now);
      }
      setItems(prev => {
        const cur = prev[event.index];
        if (!cur || cur.outputChars === htmlText.length) return prev;
        const next = prev.slice();
        next[event.index] = { ...cur, outputChars: htmlText.length };
        return next;
      });
      if (!showLiveOutputRef.current && fullscreenIndexRef.current !== event.index) return;
      // Keep every prompt's latest complete/partial output. This lets users
      // inspect earlier generations without detaching the active stream.
      setOutputs(prev => {
        const next = prev.slice();
        next[event.index] = htmlText;
        return next;
      });
    } else if (event.type === 'reasoning') {
      const text = String(event.text || '');
      if (text) {
        const now = Date.now();
        const tTiming = thinkingTimingsRef.current[event.index];
        if (!tTiming?.startedAt) thinkingTimingsRef.current[event.index] = { startedAt: now, endedAt: null };
        setRateClock(now);
      }
      setItems(prev => {
        const cur = prev[event.index];
        if (!cur || cur.thinkingChars === text.length) return prev;
        const next = prev.slice();
        next[event.index] = { ...cur, thinkingChars: text.length };
        return next;
      });
      if (showLiveOutputRef.current) {
        setReasonings(prev => {
          const next = prev.slice();
          next[event.index] = trimReasoningTail(text);
          return next;
        });
      }
    } else if (event.type === 'stats') {
      setOutputStats(prev => {
        const next = prev.slice();
        next[event.index] = event.stats || null;
        return next;
      });
      setItems(prev => {
        const next = prev.slice();
        next[event.index] = { ...(next[event.index] || {}), stats: event.stats || null };
        return next;
      });
    } else if (event.type === 'agent') {
      if (!showLiveOutputRef.current) return;
      setAgentEvents(prev => {
        const next = prev.slice();
        next[event.index] = [...(next[event.index] || []), event.event];
        return next;
      });
    } else if (event.type === 'agentLive') {
      if (!showLiveOutputRef.current) return;
      setAgentLive(prev => {
        const next = prev.slice();
        next[event.index] = event.live || null;
        return next;
      });
    } else if (event.type === 'done') {
      setSummary(event.summary);
    }
  }, []);

  // Scroll the newly active row into view once when advancing prompts,
  // never on every streaming chunk and never when inspecting another row.
  useEffect(() => {
    if (phase === 'running' && activeIndex >= 0 && followActiveRef.current) {
      activeRowRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, phase]);

  const waitAtPauseBoundary = useCallback(async (context) => {
    if (!pauseRequestedRef.current || stopRef.current) return;
    setPauseContext(context || null);
    await new Promise(resolve => {
      pauseResolversRef.current.push(resolve);
      // "Paused" only once no lane still has a model call in flight.
      if (pauseResolversRef.current.length >= runningLanesRef.current) setPauseState('paused');
    });
  }, []);

  const releasePaused = () => {
    const waiting = pauseResolversRef.current;
    pauseResolversRef.current = [];
    for (const resolve of waiting) resolve();
  };

  const start = useCallback(async () => {
    if (!canRun) { addToast('Select a model first', 'error'); return; }
    if (!hasDirectory) { addToast('Connect a directory first — generations are saved there', 'error'); return; }
    if (skipExisting && scanning) { addToast('Still checking saved generations — Go will be ready in a moment', 'info'); return; }
    const list = setPrompts.filter(p => selectedIds.has(p.id));
    if (list.length === 0) { addToast('Select at least one prompt', 'error'); return; }

    const plan = planBatchLanes({ prompts: list, models: runModels, runId, paramCombos: combos });
    setRunList(plan.runList);
    setItems(plan.runList.map(() => ({ status: 'queued' })));
    setOutputs(showLiveOutput ? plan.runList.map(() => '') : []);
    setReasonings(showLiveOutput ? plan.runList.map(() => '') : []);
    setOutputStats(plan.runList.map(() => null));
    setAgentEvents(showLiveOutput ? plan.runList.map(() => []) : []);
    setAgentLive(showLiveOutput ? plan.runList.map(() => null) : []);
    streamTimingsRef.current = [];
    thinkingTimingsRef.current = [];
    itemStartRef.current = [];
    setSummary(null);
    fullscreenIndexRef.current = -1;
    setFullscreenIndex(-1);
    setFullscreenLoading(false);
    setInspectedIndex(-1);
    setActiveIndex(-1);
    activeIndexRef.current = -1;
    followActiveRef.current = true;
    stopRef.current = false;
    deps.beginRun?.();
    pauseRequestedRef.current = false;
    releasePaused();
    setPauseState('running');
    setPauseContext(null);
    setPhase('running');

    // Each lane is one model over the whole list, reporting into its own slice
    // of the run list. Its 'done' is held back: the summary covers every lane.
    const runOne = async (lane) => {
      runningLanesRef.current += 1;
      try {
        return await runBatch({
          prompts: lane.prompts,
          model: lane.model,
          options: {
            mode,
            heal: mode === 'runtime-heal',
            healAttempts,
            maxRepairRounds,
            saveBothOnHeal,
            skipExisting,
            delayMs: Math.max(0, Math.round(delaySec * 1000)),
            apiRetries,
            runId: lane.model.batchRunId,
          },
          deps,
          onEvent: (event) => {
            if (event.type === 'done') return;
            handleEvent(typeof event.index === 'number' ? { ...event, index: event.index + lane.offset } : event);
          },
          shouldStop: () => stopRef.current,
          shouldPause: () => pauseRequestedRef.current,
          waitIfPaused: waitAtPauseBoundary,
        });
      } catch (e) {
        addToast(`Batch run error${plan.multi ? ` (${lane.model.label || lane.model.modelId})` : ''}: ${e.message}`, 'error');
        return null;
      } finally {
        runningLanesRef.current -= 1;
        // A lane that ends while others are parked completes the pause.
        if (pauseRequestedRef.current && pauseResolversRef.current.length >= runningLanesRef.current && runningLanesRef.current > 0) {
          setPauseState('paused');
        }
      }
    };

    try {
      const summaries = await runLanes({ lanes: plan.lanes, mode: laneMode, runOne, shouldStop: () => stopRef.current });
      setSummary(combineSummaries(summaries.filter(Boolean)));
    } catch (e) {
      addToast('Batch run error: ' + e.message, 'error');
    } finally {
      pauseRequestedRef.current = false;
      releasePaused();
      setPauseState('running');
      setPauseContext(null);
      setActiveIndex(-1);
      setPhase('done');
    }
  }, [canRun, hasDirectory, setPrompts, selectedIds, runModels, combos, laneMode, mode, healAttempts, maxRepairRounds, saveBothOnHeal,
      skipExisting, scanning, delaySec, apiRetries, showLiveOutput, runId, deps, handleEvent, waitAtPauseBoundary, addToast]);

  const pause = useCallback(() => {
    if (pauseRequestedRef.current || stopRef.current) return;
    pauseRequestedRef.current = true;
    setPauseState('pausing');
    addToast('Pause requested — waiting for the current model call to finish', 'info');
  }, [addToast]);

  const resume = useCallback(() => {
    if (!pauseRequestedRef.current) return;
    pauseRequestedRef.current = false;
    setPauseState('running');
    setPauseContext(null);
    releasePaused();
    addToast('Batch resumed', 'info');
  }, [addToast]);

  // Stop cancels the calls in flight rather than waiting them out: a CLI agent
  // runs with no time limit, so a hung run would otherwise hold the batch
  // forever. Work already saved stays saved; the interrupted item is 'stopped'.
  const stop = useCallback(() => {
    stopRef.current = true;
    pauseRequestedRef.current = false;
    releasePaused();
    deps.abortInFlight?.();
    addToast('Stopping — cancelling the run in progress…', 'info');
  }, [addToast, deps]);

  const doneCount = items.filter(it => ['saved', 'skipped', 'error', 'stopped', 'verified', 'warned', 'no_progress'].includes(it.status)).length;
  const progressPct = runList.length ? Math.round((doneCount / runList.length) * 100) : 0;
  const activeStatus = items[activeIndex]?.status || '';
  const isStreaming = ['generating', 'healing', 'repairing'].includes(activeStatus);
  const currentIdx = showLiveOutput ? inspectedIndex : activeIndex;
  const currentItem = currentIdx >= 0 ? items[currentIdx] : null;
  const currentStats = currentIdx >= 0 ? (outputStats[currentIdx] || currentItem?.stats || null) : null;
  const displayedHtml = inspectedIndex >= 0 ? (outputs[inspectedIndex] || '') : '';
  const displayedReasoning = inspectedIndex >= 0 ? (reasonings[inspectedIndex] || '') : '';
  const displayedCharacters = showLiveOutput ? displayedHtml.length : (currentItem?.outputChars || 0);
  const reportedTokens = completionTokenCount(currentStats);
  const displayedTokens = reportedTokens ?? (displayedCharacters > 0 ? Math.round(displayedCharacters / 4) : 0);
  const displayedTokenLabel = `${displayedTokens.toLocaleString()} token${displayedTokens === 1 ? '' : 's'} generated`;
  const viewingActive = inspectedIndex >= 0 && inspectedIndex === activeIndex;
  const displayedTokenRate = tokensPerSecond(
    currentStats,
    displayedTokens,
    currentIdx >= 0 ? streamTimingsRef.current[currentIdx] : null,
    rateClock,
  );
  const displayedTokenRateLabel = formatTokensPerSecond(displayedTokenRate);
  const thinkingChars = currentItem?.thinkingChars || displayedReasoning.length || 0;
  const thinkingInfo = reasoningTokenCount(currentStats, thinkingChars > 0 ? 'x'.repeat(thinkingChars) : '');
  const thinkingTokens = thinkingInfo?.count ?? 0;
  const thinkingTiming = currentIdx >= 0 ? thinkingTimingsRef.current[currentIdx] : null;
  const isActivelyThinking = (showLiveOutput ? viewingActive : currentIdx >= 0)
    && isStreaming && displayedCharacters === 0 && thinkingTokens > 0;
  const thinkingRate = tokensPerSecond(null, thinkingTokens, thinkingTiming, rateClock);
  const thinkingElapsedMs = thinkingTiming?.startedAt
    ? Math.max(0, (thinkingTiming.endedAt || rateClock) - thinkingTiming.startedAt)
    : (currentStats?.thinkingMs ?? null);
  const waitingElapsedMs = currentIdx >= 0 && itemStartRef.current[currentIdx] && isStreaming && displayedCharacters === 0
    ? Math.max(0, rateClock - itemStartRef.current[currentIdx])
    : null;
  const inspectedModelProviderId = inspectedIndex >= 0
    ? (runModels[runList[inspectedIndex]?.laneIndex ?? 0]?.providerId || model?.providerId || '')
    : (model?.providerId || '');
  const inspectedIsAgent = isCliAgentProviderId(inspectedModelProviderId);
  const runIsMulti = useMemo(() => new Set(runList.map(p => p.laneIndex ?? 0)).size > 1, [runList]);
  const rowTitle = (p) => (p ? (runIsMulti && p.modelLabel ? `${p.title} · ${p.modelLabel}` : p.title) : '');
  const inspectedTitle = inspectedIndex >= 0 ? rowTitle(runList[inspectedIndex]) : '';
  const fullscreenHtml = fullscreenIndex >= 0 ? (outputs[fullscreenIndex] || '') : '';
  const fullscreenTitle = fullscreenIndex >= 0 ? (rowTitle(runList[fullscreenIndex]) || 'Generation') : '';
  const fullscreenIsActive = phase === 'running' && fullscreenIndex === activeIndex;
  const fullscreenSubtitle = fullscreenIsActive
    ? 'Live generation · the batch continues in the background'
    : phase === 'running'
      ? 'Pinned generation · the batch continues in the background'
      : 'Saved batch generation';

  useEffect(() => {
    if (phase !== 'running' || !isStreaming) return undefined;
    const timer = window.setInterval(() => setRateClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [phase, isStreaming]);

  // Keep the live thinking pane pinned to the newest thought lines while active.
  useEffect(() => {
    if (!viewingActive || !isActivelyThinking) return;
    const el = thinkingBodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [displayedReasoning, viewingActive, isActivelyThinking]);

  const inspectOutput = useCallback((index) => {
    if (index < 0 || (!outputs[index] && !reasonings[index] && index !== activeIndexRef.current)) return;
    followActiveRef.current = index === activeIndexRef.current;
    setThinkingUserOpen(null);
    setInspectedIndex(index);
  }, [outputs, reasonings]);

  const returnToLive = useCallback(() => {
    if (activeIndexRef.current < 0) return;
    followActiveRef.current = true;
    setThinkingUserOpen(null);
    setInspectedIndex(activeIndexRef.current);
  }, []);

  const openFullscreen = useCallback(async (index) => {
    if (index < 0 || !runList[index]) return;
    fullscreenIndexRef.current = index;
    setFullscreenIndex(index);
    setFullscreenLoading(false);
    if (outputs[index]) return;

    const savedId = items[index]?.savedIds?.at(-1);
    if (!savedId || !deps.load) return; // Active streams will populate on their next chunk/preview.
    setFullscreenLoading(true);
    try {
      const generation = await deps.load(savedId);
      if (fullscreenIndexRef.current !== index) return;
      const loadedHtml = generation?.response || '';
      setOutputs(prev => {
        const next = prev.slice();
        next[index] = loadedHtml;
        return next;
      });
      if (!loadedHtml) addToast('The saved generation has no HTML to preview', 'error');
    } catch (error) {
      if (fullscreenIndexRef.current === index) addToast('Failed to open generation: ' + error.message, 'error');
    } finally {
      if (fullscreenIndexRef.current === index) setFullscreenLoading(false);
    }
  }, [runList, outputs, items, deps, addToast]);

  const closeFullscreen = useCallback(() => {
    const index = fullscreenIndexRef.current;
    fullscreenIndexRef.current = -1;
    setFullscreenIndex(-1);
    setFullscreenLoading(false);
    if (!showLiveOutputRef.current && index >= 0) {
      setOutputs(prev => {
        const next = prev.slice();
        next[index] = '';
        return next;
      });
      setOutputStats(prev => {
        const next = prev.slice();
        next[index] = null;
        return next;
      });
    }
  }, []);

  // ── Renderers ──

  const renderConfig = () => html`
    <div class="modal-body batch-config">
      <div class=${`batch-model-row ${hasModel ? '' : 'warn'}`}>
        <div class="batch-model-label">
          <i class=${`fa-solid ${hasModel ? 'fa-microchip' : 'fa-triangle-exclamation'}`}></i>
          ${hasModel
            ? html`<span>Model: <strong>${model.label || model.modelId}</strong></span>`
            : html`<span>No model loaded — pick one to run the batch</span>`}
        </div>
        <${ExecutorModelSelector}
          models=${allModels}
          backend=${activeBackend}
          providerId=${activeProviderId}
          modelId=${activeModelId}
          agentId=${agentId}
          agentModelId=${agentModelId}
          onChange=${onExecutorChange}
          disabled=${allModels.length === 0 && !modelsLoading && activeBackend !== 'agent'}
          loading=${modelsLoading}
          onSettingsClick=${onProviderSettingsClick}
        />
      </div>

      <div class="batch-section batch-models">
        <div class="batch-section-head">
          <span><i class="fa-solid fa-users-gear"></i> Models (${runModels.length})</span>
          <span class="batch-select-actions">
            <button class="btn btn-xs" onClick=${() => setBatchModels(list => addBatchModel(list, model))}
              disabled=${!hasModel || selectedInList}
              title=${selectedInList ? 'Already in the list' : 'Add the model picked above to this batch'}>
              <i class="fa-solid fa-plus"></i> Add selected model
            </button>
            ${batchModels.length > 0 && html`
              <button class="btn btn-xs" onClick=${() => setBatchModels([])} title="Back to running just the model picked above">Clear</button>
            `}
          </span>
        </div>
        ${batchModels.length === 0
          ? html`<div class="batch-models-hint">Runs the model picked above. To compare several, pick a model and press <strong>Add selected model</strong>, then pick the next.</div>`
          : html`
            <div class="batch-model-chips">
              ${batchModels.map((m, i) => html`
                <span class="batch-model-chip" key=${batchModelKey(m)}>
                  <span class="batch-model-lane">${i + 1}</span>
                  <span class="batch-model-name" title=${m.label || m.modelId}>${m.label || m.modelId}</span>
                  <button class="btn-icon" title="Remove from this batch" aria-label=${`Remove ${m.label || m.modelId}`}
                    onClick=${() => setBatchModels(list => list.filter(x => batchModelKey(x) !== batchModelKey(m)))}>
                    <i class="fa-solid fa-xmark"></i>
                  </button>
                </span>
              `)}
            </div>
          `}
        ${isMulti && html`
          <div class="batch-options batch-lane-modes" role="radiogroup" aria-label="How the models run">
            <label class="batch-opt batch-mode-opt">
              <input type="radio" name="batch-lane-mode" value="parallel" checked=${laneMode === 'parallel'} onChange=${() => setLaneMode('parallel')} />
              <span><strong>All at once</strong><small>Every model works through the list at the same time. Fastest for CLI agents and cloud models.</small></span>
            </label>
            <label class="batch-opt batch-mode-opt">
              <input type="radio" name="batch-lane-mode" value="sequential" checked=${laneMode === 'sequential'} onChange=${() => setLaneMode('sequential')} />
              <span><strong>One after another</strong><small>Finish each model before starting the next. Use this when they share one local GPU.</small></span>
            </label>
          </div>
        `}
        ${isMulti && html`<div class="batch-note"><i class="fa-solid fa-layer-group"></i> Each model is saved as its own run, grouped together in Runs for comparison.</div>`}
      </div>

      ${!hasDirectory && html`
        <div class="batch-dir-hint">
          <i class="fa-solid fa-circle-info"></i>
          Connect a directory — generations are saved there.
          <button class="btn btn-sm" onClick=${onPickDirectory}><i class="fa-solid fa-folder-plus"></i> Pick Directory</button>
        </div>
      `}

      <div class="batch-section">
        <div class="batch-section-head">
          <span><i class="fa-solid fa-list-check"></i> Prompts (${selectedCount}/${setPrompts.length})</span>
          <span class="batch-select-actions">
            <button class="btn btn-xs" onClick=${selectAll} title="Tick every prompt in this set">All</button>
            <button class="btn btn-xs" onClick=${selectNone} title="Untick every prompt in this set">None</button>
          </span>
        </div>
        ${availableSets.length > 1 && html`
          <div class="batch-set-switch" role="group" aria-label="Prompt set">
            ${availableSets.map(s => html`
              <button
                key=${s.id}
                type="button"
                class=${`library-cat-chip ${promptSet === s.id ? 'active' : ''}`}
                aria-pressed=${promptSet === s.id}
                title=${s.hint}
                onClick=${() => setPromptSet(s.id)}
              ><i class=${`fa-solid ${s.icon}`}></i>${s.label}<span class="batch-set-count">${s.count}</span></button>
            `)}
            ${activeSetMeta?.hint && html`<span class="batch-set-hint">${activeSetMeta.hint}. Only this set runs.</span>`}
          </div>
        `}
        <div class="batch-prompt-list">
          ${setPrompts.length === 0
            ? html`<div class="batch-empty">No prompts to run in this set.</div>`
            : setPrompts.map(p => html`
              <label class="batch-prompt-row" key=${p.id}>
                <input type="checkbox" checked=${selectedIds.has(p.id)} onChange=${() => toggleOne(p.id)} />
                <span class="batch-prompt-title" title=${p.title}>${p.title}</span>
                ${!isMulti && runModels[0] && (() => { try { return deps.hasExistingForModel?.(p, runModels[0]); } catch (e) { return false; } })()
                  ? html`<span class="batch-prompt-badge" title="Already has a generation for this model">has run</span>`
                  : null}
              </label>
            `)}
        </div>
        ${skipExisting && alreadyRunCount > 0 && html`
          <div class="batch-note"><i class="fa-solid fa-forward"></i> ${alreadyRunCount} selected prompt${alreadyRunCount === 1 ? '' : 's'} will be skipped (already run for ${isMulti ? 'that model' : 'this model'}).</div>
        `}
      </div>

      <div class="batch-section">
        <div class="batch-section-head"><span><i class="fa-solid fa-wand-magic-sparkles"></i> Generation mode</span></div>
        <div class="batch-options">
          <label class="batch-opt batch-mode-opt">
            <input type="radio" name="batch-mode" value="quick" checked=${mode === 'quick'} onChange=${() => setMode('quick')} />
            <span><strong>Quick</strong><small>Generate once using the existing prompt and call flow.</small></span>
          </label>
          <label class="batch-opt batch-mode-opt">
            <input type="radio" name="batch-mode" value="runtime-heal" checked=${mode === 'runtime-heal'} onChange=${() => setMode('runtime-heal')} />
            <span><strong>Runtime Heal</strong><small>Check the sandbox and repair captured runtime errors.</small></span>
          </label>
          <label class="batch-opt batch-mode-opt">
            <input type="radio" name="batch-mode" value="verified"
              checked=${mode === 'verified'} onChange=${() => setMode('verified')} />
            <span><strong>Verified</strong><small>Audit prompt requirements using deterministic sandbox evidence.</small></span>
          </label>
          ${mode === 'runtime-heal' && html`
            <label class="batch-opt batch-opt-indent">
              <span>Max attempts</span>
              <select class="form-input batch-num" value=${healAttempts} onChange=${(e) => setHealAttempts(Number(e.target.value))}>
                ${[1, 2, 3].map(n => html`<option key=${n} value=${n}>${n}</option>`)}
              </select>
              <span class="batch-opt-hint">saves both the original and healed versions</span>
            </label>
          `}
          ${mode === 'verified' && html`
            <label class="batch-opt batch-opt-indent">
              <span>Verified repair rounds</span>
              <select class="form-input batch-num" value=${maxRepairRounds} onChange=${(e) => setMaxRepairRounds(Number(e.target.value))}>
                ${[0, 1, 2].map(n => html`<option key=${n} value=${n}>${n}</option>`)}
              </select>
            </label>
            <div class="batch-verified-cost"><i class="fa-solid fa-coins"></i> Uses an audit call and up to two repair/re-audit calls per prompt. Every candidate is saved.</div>
          `}
        </div>
      </div>

      <div class="batch-section">
        <div class="batch-section-head"><span><i class="fa-solid fa-sliders"></i> Run options</span></div>
        <div class="batch-options">
          <label class="batch-opt">
            <input type="checkbox" checked=${skipExisting} onChange=${(e) => setSkipExisting(e.target.checked)} />
            <span>Skip prompts already run for this model</span>
          </label>
          <label class="batch-opt batch-live-output-option">
            <input type="checkbox" checked=${showLiveOutput} onChange=${(e) => setShowLiveOutput(e.target.checked)} />
            <span>Show live generation in this dialog</span>
            <span class="batch-opt-hint">Turn off to reduce browser memory use during large batches.</span>
          </label>
          <label class="batch-opt">
            <span>Retry on API failure</span>
            <select class="form-input batch-num" value=${apiRetries} onChange=${(e) => setApiRetries(Number(e.target.value))}>
              ${[0, 1, 2, 3].map(n => html`<option key=${n} value=${n}>${n}</option>`)}
            </select>
          </label>
          <label class="batch-opt">
            <span>Delay between prompts</span>
            <input class="form-input batch-num" type="number" min="0" max="120" step="1"
              value=${delaySec} onChange=${(e) => setDelaySec(Math.max(0, Number(e.target.value) || 0))} />
            <span class="batch-opt-hint">seconds</span>
          </label>
        </div>
      </div>

      <div class="batch-section">
        <div class="batch-section-head">
          <span><i class="fa-solid fa-sliders-up"></i> Parameters</span>
          <button class="btn btn-xs" type="button" onClick=${() => setShowParams(v => !v)}>
            <i class=${`fa-solid ${showParams ? 'fa-chevron-up' : 'fa-chevron-down'}`}></i>
            ${showParams ? 'Hide' : (isSweep ? `Sweep · ${combos.length} sets` : (Object.keys(combos[0] || {}).length ? paramsSignature(combos[0]) : 'Server defaults'))}
          </button>
        </div>

        ${showParams && html`
          <div class="batch-params">
            <div class="batch-note">
              <i class="fa-solid fa-circle-info"></i>
              Leave blank to use the model's settings in LM Studio / your local server. One value pins it;
              a comma-separated list sweeps it — e.g. <code>0, 0.7, 1.2</code>.
            </div>
            <div class="batch-param-grid">
              ${PARAM_SPEC.map(spec => html`
                <label class="batch-param" key=${spec.key} title=${spec.hint || ''}>
                  <span class="batch-param-label">${spec.label}</span>
                  <input
                    class="form-input"
                    type="text"
                    placeholder=${paramPlaceholder(spec)}
                    value=${paramText[spec.key] || ''}
                    onInput=${(e) => setParamText(prev => ({ ...prev, [spec.key]: e.target.value }))}
                  />
                </label>
              `)}
            </div>
            ${paramText.max_tokens && html`
              <div class="batch-note batch-warn">
                <i class="fa-solid fa-triangle-exclamation"></i>
                A thinking model can spend the whole Max Tokens budget reasoning and return nothing —
                leave it blank unless you mean it.
              </div>
            `}
            <div class="batch-note">
              <i class="fa-solid fa-layer-group"></i>
              ${combos.length === 1
                ? html`One parameter set: <strong>${paramsSignature(combos[0])}</strong>`
                : html`<strong>${combos.length}</strong> parameter sets × ${selectedCount} prompt${selectedCount === 1 ? '' : 's'}${isMulti ? ` × ${runModels.length} models` : ''} = <strong>${totalGenerations}</strong> generations`}
            </div>
          </div>
        `}
      </div>
    </div>

    <div class="modal-footer">
      <button class="btn" onClick=${onClose}>Cancel</button>
      ${scanning && html`
        <span class="batch-opt-hint batch-scan-note" title="Reading your saved generations so Skip existing knows what has already run">
          <i class="fa-solid fa-spinner fa-spin"></i> Checking saved generations…
        </span>`}
      <button class="btn btn-primary btn-generate" onClick=${start}
        disabled=${!canRun || !hasDirectory || selectedCount === 0 || (skipExisting && scanning)}
        title=${skipExisting && scanning ? 'Waiting for the saved-generations check, so Skip existing is accurate' : ''}>
        <i class="fa-solid fa-play"></i> Go — run ${selectedCount} prompt${selectedCount === 1 ? '' : 's'}${isSweep ? ` × ${combos.length} sets` : ''}${isMulti ? ` × ${runModels.length} models` : ''}
      </button>
    </div>
  `;

  const renderRunning = () => html`
    <div class="modal-body batch-running">
      <div class="batch-progress">
        <div class="batch-progress-bar"><div class="batch-progress-fill" style=${{ width: progressPct + '%' }}></div></div>
        <div class="batch-progress-meta">
          <div class="batch-progress-text">${doneCount} / ${runList.length} done${pauseState === 'paused'
            ? ` · paused${pauseContext?.prompt?.title ? ` before "${pauseContext.prompt.title}"` : ''}`
            : phase === 'running' && activeIndex >= 0 ? ` · running "${runList[activeIndex]?.title || ''}"` : ''}</div>
        </div>
      </div>

      ${pauseState !== 'running' && html`
        <div class=${`batch-pause-state ${pauseState}`} role="status" aria-live="polite">
          <i class=${`fa-solid ${pauseState === 'paused' ? 'fa-circle-pause' : 'fa-spinner fa-spin'}`}></i>
          <div>
            <strong>${pauseState === 'paused' ? 'Paused' : 'Pausing…'}</strong>
            <span>${pauseState === 'paused'
              ? `No model calls are running${pauseContext?.prompt?.title ? ` · next: ${pauseContext.prompt.title}` : ''}.`
              : 'Finishing the in-flight model call; no new call will start.'}</span>
          </div>
        </div>
      `}

      <div class="batch-run-body">
        <div class="batch-run-list">
          ${runList.map((p, idx) => {
            const it = items[idx] || { status: 'queued' };
            const m = STATUS_META[it.status] || STATUS_META.queued;
            const isActive = idx === activeIndex;
            const isInspected = idx === inspectedIndex;
            const canInspect = showLiveOutput && (!!outputs[idx] || !!reasonings[idx] || isActive);
            const canOpenFullscreen = isActive || !!outputs[idx] || !!it.savedIds?.length;
            const rowStats = it.stats ? formatStatsLine(it.stats, { compact: true }) : null;
            const rowThinkingTok = !rowStats && it.thinkingChars > 0 ? Math.max(1, estimatedTokenCount('x'.repeat(it.thinkingChars))) : 0;
            const rowOutputTok = !rowStats && it.outputChars > 0 ? Math.max(1, estimatedTokenCount('x'.repeat(it.outputChars))) : 0;
            return html`
              <div
                ref=${isActive ? activeRowRef : null}
                class=${`batch-run-item ${m.cls} ${isActive ? 'is-active' : ''} ${isInspected ? 'is-inspected' : ''} ${canInspect ? 'is-inspectable' : ''}`}
                key=${p.runKey || p.id}
                role=${canInspect ? 'button' : undefined}
                tabIndex=${canInspect ? 0 : undefined}
                aria-current=${isInspected ? 'true' : undefined}
                title=${canInspect ? (isActive ? 'View the live generation' : 'Inspect this generation while the batch continues') : ''}
                onClick=${canInspect ? () => inspectOutput(idx) : undefined}
                onKeyDown=${canInspect ? (event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    inspectOutput(idx);
                  }
                } : undefined}
              >
                <i class=${`batch-run-icon fa ${m.icon} ${m.cls === 'active' ? 'fa-fade' : ''}`}></i>
                <span class="batch-run-title" title=${rowTitle(p)}>${p.title}${runIsMulti && p.modelLabel ? html`<span class="batch-run-model">${p.modelLabel}</span>` : null}</span>
                <span class="batch-run-status">
                  ${it.status === 'healing' && it.healAttempt ? `heal ${it.healAttempt}`
                    : it.status === 'repairing' && it.repairRound ? `Repairing · round ${it.repairRound}`
                    : (!rowStats && ['generating', 'healing', 'repairing'].includes(it.status) && rowThinkingTok > 0 && rowOutputTok === 0)
                      ? html`<span class="batch-thinking-chip"><i class="fa-solid fa-brain"></i> ~${rowThinkingTok.toLocaleString()} tok</span>`
                      : m.label}
                  ${!rowStats && ['generating', 'healing', 'repairing'].includes(it.status) && rowOutputTok > 0
                    ? html`<span class="batch-row-stats">~${rowOutputTok.toLocaleString()} tok</span>` : null}
                  ${rowStats ? html`<span class="batch-row-stats" title=${formatStatsLine(it.stats) || rowStats}>${rowStats}</span>` : null}
                  ${it.healed && it.status === 'saved' ? html` <span class="batch-healed-chip">healed</span>` : null}
                  ${canOpenFullscreen ? html`
                    <button class="batch-fullscreen-button" title="Open interactive full-screen generation"
                      onClick=${(event) => { event.stopPropagation(); openFullscreen(idx); }}>
                      <i class="fa-solid fa-expand"></i>
                    </button>` : null}
                </span>
              </div>
            `;
          })}
        </div>
        ${showLiveOutput
          ? html`
            <div class="batch-preview">
              <div class="batch-preview-head">
                <span title=${inspectedTitle}><i class="fa-solid fa-display"></i> ${inspectedTitle || 'Preview'}</span>
                <span class="batch-preview-actions">
                  ${displayedHtml ? html`
                    <button class="batch-fullscreen-button" title="Open interactive full-screen generation"
                      onClick=${() => openFullscreen(inspectedIndex)}>
                      <i class="fa-solid fa-expand"></i> Full screen
                    </button>` : null}
                  ${!viewingActive && activeIndex >= 0
                    ? html`<button class="batch-return-live" onClick=${returnToLive}><i class="fa-solid fa-tower-broadcast"></i> Return to live</button>`
                    : pauseState === 'paused'
                      ? html`<span class="batch-live-chip is-paused"><i class="fa-solid fa-circle-pause"></i> Paused</span>`
                      : html`<span class="batch-live-chip"><i class="fa-solid fa-circle"></i> Live</span>`}
                </span>
              </div>
              ${displayedHtml
                ? html`<iframe class="batch-preview-frame" sandbox="allow-scripts" srcdoc=${displayedHtml} title=${`Preview: ${inspectedTitle || 'current generation'}`}></iframe>`
                : html`<div class="batch-preview-empty">
                  <i class=${`fa-solid ${isActivelyThinking ? 'fa-brain fa-fade' : 'fa-hourglass-half'}`}></i>
                  <span>${isActivelyThinking
                    ? `Thinking (${thinkingInfo?.estimated ? '~' : ''}${thinkingTokens.toLocaleString()} tokens)… HTML preview appears once the model starts writing`
                    : 'Live preview appears here'}</span>
                </div>`}
              ${inspectedIsAgent && inspectedIndex >= 0 && html`
                <div class="batch-agent-trace">
                  <${AgentTrace}
                    events=${agentEvents[inspectedIndex] || []}
                    running=${viewingActive && isStreaming}
                    agentLabel=${agentLabel(agentIdFromProviderId(inspectedModelProviderId))}
                    live=${agentLive[inspectedIndex] || null}
                    emptyText="Starting the agent…"
                  />
                </div>`}
            </div>`
          : html`
            <div class="batch-preview batch-preview-disabled" role="status">
              <div class="batch-preview-empty">
                <i class="fa-solid fa-eye-slash"></i>
                <strong>Live generation hidden</strong>
                <span>Preview and code rendering are off for this run.</span>
                ${activeIndex >= 0 ? html`
                  <button class="btn btn-sm batch-open-active-fullscreen" onClick=${() => openFullscreen(activeIndex)}>
                    <i class="fa-solid fa-expand"></i> Open current generation full screen
                  </button>` : null}
              </div>
            </div>`}
      </div>

      ${showLiveOutput && (displayedReasoning || isActivelyThinking) && html`
        <details
          class="batch-thinking-stream"
          open=${thinkingUserOpen ?? isActivelyThinking}
          aria-label="Model thinking stream"
        >
          <summary
            class="batch-thinking-head"
            onClick=${(e) => {
              e.preventDefault();
              setThinkingUserOpen(prev => !(prev ?? isActivelyThinking));
            }}
          >
            <span>
              <i class=${`fa-solid fa-brain ${isActivelyThinking ? 'fa-fade' : ''}`}></i>
              ${isActivelyThinking ? 'Live thinking' : 'Model thinking'}${inspectedTitle ? ` · ${inspectedTitle}` : ''}
            </span>
            <span>
              ${thinkingTokens > 0 ? `${thinkingInfo?.estimated ? '~' : ''}${thinkingTokens.toLocaleString()} tokens` : ''}
              ${thinkingRate != null ? ` · ${formatTokensPerSecond(thinkingRate)}` : ''}
              ${thinkingElapsedMs != null && thinkingElapsedMs >= 1000 ? ` · ${formatElapsed(thinkingElapsedMs)}` : ''}
            </span>
          </summary>
          <pre class="batch-thinking-body" ref=${thinkingBodyRef}>${displayedReasoning || 'Model is thinking…'}</pre>
        </details>
      `}

      ${showLiveOutput && html`
        <section class="batch-code-stream" aria-label="Streaming HTML output">
          <div class="batch-code-stream-head">
            <span><i class="fa-solid fa-code"></i> ${viewingActive && pauseState === 'running' ? 'Live HTML stream' : 'Generated HTML'}${inspectedTitle ? ` · ${inspectedTitle}` : ''}</span>
            <span>${displayedCharacters.toLocaleString()} chars · ${displayedTokens.toLocaleString()} tokens · ${displayedTokenRateLabel}</span>
          </div>
          <${CellEditor}
            className="batch-stream-editor"
            value=${displayedHtml}
            kind="html"
            theme=${theme}
            readOnly=${true}
            minLines=${(displayedReasoning || isActivelyThinking) && (thinkingUserOpen ?? isActivelyThinking) ? 6 : 8}
            maxLines=${(displayedReasoning || isActivelyThinking) && (thinkingUserOpen ?? isActivelyThinking) ? 6 : 8}
            fontSize=${12}
            followOutput=${viewingActive}
          />
        </section>
      `}
    </div>

    <div class="modal-footer batch-running-footer">
      <div class=${`batch-stream-count ${isActivelyThinking ? 'is-thinking' : isStreaming ? 'is-streaming' : ''}`} aria-live="polite">
        ${!showLiveOutput
          ? html`
            <i class=${`fa-solid ${isActivelyThinking ? 'fa-brain fa-fade' : 'fa-eye-slash'}`}></i>
            <span>Live generation hidden${isActivelyThinking
              ? ` · Thinking ${thinkingInfo?.estimated ? '~' : ''}${thinkingTokens.toLocaleString()} tokens · ${formatTokensPerSecond(thinkingRate)}${thinkingElapsedMs >= 1000 ? ` · ${formatElapsed(thinkingElapsedMs)}` : ''}`
              : displayedCharacters > 0
                ? ` · ${displayedTokenLabel} · ${displayedTokenRateLabel}${thinkingTokens > 0 ? ` · thought ${thinkingInfo?.estimated ? '~' : ''}${thinkingTokens.toLocaleString()} tok` : ''}`
                : waitingElapsedMs >= 2000
                  ? ` · Waiting ${formatElapsed(waitingElapsedMs)}`
                  : ''}</span>
          `
          : !viewingActive && inspectedIndex >= 0
          ? html`
            <i class="fa-solid fa-eye"></i>
            <span>Viewing saved output · ${displayedCharacters.toLocaleString()} chars · ${displayedTokenLabel} · ${displayedTokenRateLabel}${thinkingTokens > 0 ? ` · thought ${thinkingInfo?.estimated ? '~' : ''}${thinkingTokens.toLocaleString()} tok` : ''}</span>
          `
          : isActivelyThinking
            ? html`
              <i class="fa-solid fa-brain fa-fade"></i>
              <span>Thinking · ${thinkingInfo?.estimated ? '~' : ''}${thinkingTokens.toLocaleString()} token${thinkingTokens === 1 ? '' : 's'} · ${formatTokensPerSecond(thinkingRate)}${thinkingElapsedMs >= 1000 ? ` · ${formatElapsed(thinkingElapsedMs)}` : ''}</span>
            `
            : html`
              <i class=${`fa-solid ${isStreaming ? 'fa-spinner fa-spin' : displayedCharacters ? 'fa-code' : 'fa-hourglass-half'}`}></i>
              <span>${displayedCharacters
                ? `${displayedCharacters.toLocaleString()} character${displayedCharacters === 1 ? '' : 's'} streamed · ${displayedTokenLabel} · ${displayedTokenRateLabel}${thinkingTokens > 0 ? ` · thought ${thinkingInfo?.estimated ? '~' : ''}${thinkingTokens.toLocaleString()} tok` : ''}`
                : `Waiting for the first code chunk…${waitingElapsedMs >= 2000 ? ` · ${formatElapsed(waitingElapsedMs)}` : ''}`}</span>
            `}
      </div>
      <div class="batch-footer-actions">
        ${pauseState === 'paused'
          ? html`<button class="btn btn-primary batch-resume-button" onClick=${resume}>
              <i class="fa-solid fa-play"></i> Resume
            </button>`
          : html`<button class="btn batch-pause-button" onClick=${pause} disabled=${pauseState === 'pausing' || stopRef.current}
              title="Finish the current model call, then pause before another starts">
              <i class=${`fa-solid ${pauseState === 'pausing' ? 'fa-spinner fa-spin' : 'fa-pause'}`}></i>
              ${pauseState === 'pausing' ? 'Pausing…' : 'Pause'}
            </button>`}
        <button class="btn btn-danger" onClick=${stop} disabled=${stopRef.current}>
          <i class="fa-solid fa-stop"></i> ${stopRef.current ? 'Stopping…' : 'Stop'}
        </button>
      </div>
    </div>
  `;

  const renderDone = () => html`
    <div class="modal-body batch-done">
      <div class="batch-summary">
        <div class="batch-summary-icon"><i class="fa-solid fa-flag-checkered"></i></div>
        <div class="batch-summary-grid">
          ${runIsMulti ? html`<div class="batch-stat"><strong>${summary?.lanes || 0}</strong><span>models</span></div>` : null}
          <div class="batch-stat"><strong>${summary?.generated || 0}</strong><span>generated</span></div>
          <div class="batch-stat"><strong>${summary?.healed || 0}</strong><span>healed</span></div>
          <div class="batch-stat"><strong>${summary?.saved || 0}</strong><span>saved</span></div>
          <div class="batch-stat"><strong>${summary?.skipped || 0}</strong><span>skipped</span></div>
          <div class=${`batch-stat ${summary?.failed ? 'is-bad' : ''}`}><strong>${summary?.failed || 0}</strong><span>failed</span></div>
        </div>
        ${(summary?.verifiedPassed || summary?.verifiedWarned || summary?.verifiedFailed || summary?.roleCalls) ? html`
          <div class="batch-verified-summary">
            <span><strong>${summary?.verifiedPassed || 0}</strong> passed</span>
            <span><strong>${summary?.verifiedWarned || 0}</strong> needs review</span>
            <span><strong>${summary?.verifiedFailed || 0}</strong> verification failed</span>
            <span><strong>${summary?.roleCalls || 0}</strong> role calls</span>
            <span><strong>${summary?.repairRounds || 0}</strong> repair rounds</span>
          </div>
        ` : null}
        ${(summary?.promptTokens != null || summary?.responseTokens != null || summary?.reasoningTokens != null || summary?.thoughtCount > 0) ? html`
          <div class="batch-token-summary">
            ${summary?.promptTokens != null ? html`<span><strong>${summary.promptTokens.toLocaleString()}</strong> prompt tokens</span>` : null}
            ${summary?.responseTokens != null ? html`<span><strong>${summary.responseTokens.toLocaleString()}</strong> output tokens</span>` : null}
            ${summary?.reasoningTokens != null ? html`<span><strong>${summary.reasoningTokens.toLocaleString()}</strong> reasoning tokens</span>` : null}
            ${summary?.thoughtCount > 0 ? html`<span><strong>${summary.thoughtCount}</strong> thought</span>` : null}
            ${(() => {
              const rates = items.map(it => Number(it?.stats?.tokensPerSecond)).filter(v => Number.isFinite(v) && v > 0);
              if (!rates.length) return null;
              const avg = rates.reduce((a, b) => a + b, 0) / rates.length;
              return html`<span>avg <strong>${avg.toLocaleString(undefined, { maximumFractionDigits: 1 })}</strong> tok/s</span>`;
            })()}
          </div>
        ` : null}
        ${summary?.stopped ? html`<div class="batch-note"><i class="fa-solid fa-hand"></i> Run stopped early.</div>` : null}
      </div>

      <div class="batch-run-list batch-run-list-done">
        ${runList.map((p, idx) => {
          const it = items[idx] || { status: 'queued' };
          const m = STATUS_META[it.status] || STATUS_META.queued;
          const rowStatsFull = formatStatsLine(it.stats);
          const rowStatsCompact = formatStatsLine(it.stats, { compact: true });
          return html`
            <div class=${`batch-run-item ${m.cls}`} key=${p.runKey || p.id}>
              <i class=${`batch-run-icon fa ${m.icon}`}></i>
              <span class="batch-run-title" title=${rowTitle(p)}>${p.title}${runIsMulti && p.modelLabel ? html`<span class="batch-run-model">${p.modelLabel}</span>` : null}</span>
              <span class="batch-run-status">
                ${m.label}${it.healed ? html` <span class="batch-healed-chip">healed</span>` : null}
                ${it.repairRound ? html` <span class="batch-healed-chip">${it.repairRound} repair${it.repairRound === 1 ? '' : 's'}</span>` : null}
                ${p.paramsLabel ? html`<span class="batch-params-chip"><i class="fa-solid fa-sliders"></i> ${p.paramsLabel}</span>` : null}
                ${rowStatsCompact ? html`<span class="batch-row-stats" title=${rowStatsFull || rowStatsCompact}>${rowStatsCompact}</span>` : null}
                ${it.status === 'error' && it.message ? html`<span class="batch-run-err" title=${it.message}> — ${it.message}</span>` : null}
                ${it.savedIds?.length ? html`
                  <button class="batch-fullscreen-button" title="Open interactive full-screen generation"
                    onClick=${() => openFullscreen(idx)}><i class="fa-solid fa-expand"></i></button>` : null}
              </span>
            </div>
          `;
        })}
      </div>
    </div>

    <div class="modal-footer">
      <button class="btn" onClick=${() => setPhase('config')}><i class="fa-solid fa-rotate-left"></i> New Run</button>
      <button class="btn" onClick=${() => { onOpenGallery?.(); onClose(); }}>
        <i class="fa-solid fa-images"></i> View in Gallery
      </button>
      ${onOpenRuns && html`
        <button class="btn btn-primary" onClick=${() => { onOpenRuns(runIsMulti ? '' : runId); onClose(); }}
          title=${runIsMulti ? "Open the Runs tab, where each model's run sits in this batch's group" : "Open this run's generations in the Runs tab"}>
          <i class="fa-solid fa-layer-group"></i> ${runIsMulti ? 'Review These Runs' : 'Review This Run'}
        </button>
      `}
    </div>
  `;

  return html`
    <${Fragment}>
      <div class="modal-overlay">
        <div class=${`modal batch-dialog ${phase === 'running' ? 'is-running' : ''}`} onClick=${(e) => e.stopPropagation()}>
          <div class="modal-header">
            <h2><i class="fa-solid fa-layer-group"></i> Batch Run</h2>
            ${phase !== 'running' && html`
              <button class="btn-icon" onClick=${onClose}><i class="fa-solid fa-xmark"></i></button>
            `}
          </div>
          ${phase === 'config' ? renderConfig() : phase === 'running' ? renderRunning() : renderDone()}
        </div>
      </div>
      ${fullscreenIndex >= 0 && html`
        <${HtmlLightbox}
          html=${fullscreenHtml}
          title=${fullscreenTitle}
          subtitle=${fullscreenSubtitle}
          emptyMessage=${fullscreenLoading ? 'Loading the saved generation…' : 'Waiting for the next output chunk…'}
          onClose=${closeFullscreen}
        />
      `}
    <//>
  `;
}
