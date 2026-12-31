import { parseRunProjectPath } from '../shared/forge/services/runNaming.js';
import { html, render } from 'htm/preact';
import { useState, useEffect, useCallback, useRef } from 'preact/hooks';
import { Toolbar } from './components/Toolbar.js';
import { LibraryView } from './components/LibraryView.js';
import { BuildView } from './components/BuildView.js';
import { IterationDialog } from './components/IterationDialog.js';
import { revisionBrief } from './services/improvements.js';
import { normalizeGameOptions, runBuildOptions, toolbarOptions } from './services/buildOptions.js';
import { questCheckMode } from './services/questCheck.js';
import { RunsView } from './components/RunsView.js';
import { TerminalDialog } from './components/TerminalDialog.js';
import { getSessionRecord, getTranscript as getTerminalTranscript } from '../shared/services/agentTerminalClient.js';
import { MatrixView } from './components/MatrixView.js';
import { BatchDialog } from './components/BatchDialog.js';
import { BatchesView } from './components/BatchesView.js';
import { useBatchController } from './components/useBatchController.js';
import { summarizeBatch } from './services/batchPlan.js';
import { ApiKeyDialog } from './components/ApiKeyDialog.js';
import { HelpDialog } from '../shared/components/HelpDialog.js';
import { useExecutorSelection } from '../shared/forge/components/useExecutorSelection.js';
import { ProviderSettingsDialog } from '../shared/components/ProviderSettingsDialog.js';
import * as modelProviders from '../shared/services/model-providers.js';
import { ratingPatch } from '../shared/services/rating.js';
import { getApiKey, hasApiKey, saveApiKey } from '../shared/services/providers-openrouter.js';
import { subscribeSuite } from '../shared/services/suite-prefs.js';
import { ensureAppNamespace, getRoot } from '../shared/services/data-root-manager.js';
import {
  agentPauseSupported, attachAgentRun, getAgentModelEffort, listAgentRuns,
  runAgent, setAgentRunPaused,
} from './services/agentBackend.js';
import { readProjectTree } from './services/previewer.js';
import {
  createRun, writeMeta, patchMeta, writeTrace, readTrace, createTraceAppender,
  getRunHandles, readMeta, updateMeta, writeValidation, writeRunArtifact,
} from './services/runStore.js';
import { loadBudgets, normalizeBudgets, saveBudgets } from './services/budgets.js';
import {
  copyProject, iterationTask, projectManifest, writeProjectFile,
} from './services/projectWorkbench.js';
import {
  provisionProjectLibraries, withProjectLibraryBudget,
} from './services/projectLibraries.js';
import { createForgeKernel } from './services/forgeKernel.js';
import { runAgentVisualCheckPass, mergeAgentDoneUsage } from '../shared/forge/services/agentVisualCheck.js';
import { getDomainAdapter } from './adapters/registry.js';
import { addUserPrompt, getAllPrompts, promptGameSlug, updateUserPrompt } from './services/library.js';
import {
  bindRunSetters, createRunCoordinator,
} from '../shared/forge/services/runConcurrency.js';
import { mountGenerationStatus } from '../shared/components/GenerationStatus.js';
import { mountShowcasePlayer } from '../shared/forge/components/ShowcasePlayer.js';
import { ForgeDemoStrip } from '../shared/forge/components/ForgeDemoStrip.js';
import { consumeBalanceHandoff } from '../shared/forge/services/playtestContract.js';
import {
  addGameReference, consumeReferenceHandoff, prepareReferencePayloads, referenceSlugForGame,
} from './services/referenceCatalogue.js';
import { modelModalities } from '../shared/services/model-vision.js';

const DOMAIN_ADAPTER = getDomainAdapter('game');
const FORGE = createForgeKernel(DOMAIN_ADAPTER);
const APP_ID = 'game-forge-v2';

function App() {
  // Theme
  const [theme, setTheme] = useState(() => localStorage.getItem('game-forge-v2-theme') || 'dark');
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('game-forge-v2-theme', theme);
  }, [theme]);

  const [showHelp, setShowHelp] = useState(false);
  const [showProviderSettings, setShowProviderSettings] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [apiKeySet, setApiKeySet] = useState(() => hasApiKey());
  const [view, setView] = useState('library');

  // The api-keys suite-prefs hydrate is async, so the initial read can miss a
  // key that is already on disk. Subscribe so the icon flips green once it lands.
  useEffect(() => {
    const sync = () => setApiKeySet(hasApiKey());
    sync();
    return subscribeSuite('api-keys', sync);
  }, []);

  // Provider/model
  const sel = modelProviders.getEffectiveSelection('game-forge-v2-provider', 'game-forge-v2-model');
  const [allModels, setAllModels] = useState([]);
  const [providerId, setProviderId] = useState(sel.provider);
  const [modelId, setModelId] = useState(sel.model);
  const [modelsLoading, setModelsLoading] = useState(false);

  const loadModelsRunRef = useRef(0);
  const loadModels = useCallback(async () => {
    const run = ++loadModelsRunRef.current;
    setModelsLoading(true);
    try {
      const models = await modelProviders.fetchEnabledModels({
        freeOnly: false,
        onPartial: (partial) => { if (loadModelsRunRef.current === run) setAllModels(partial); },
      });
      if (loadModelsRunRef.current === run) setAllModels(models);
    } catch (e) { console.warn('load models failed', e); }
    if (loadModelsRunRef.current === run) setModelsLoading(false);
  }, []);
  useEffect(() => { loadModels(); }, [loadModels, apiKeySet]);
  useEffect(() => subscribeSuite('providers', () => { loadModels(); }), [loadModels]);
  useEffect(() => {
    if (providerId) localStorage.setItem('game-forge-v2-provider', providerId);
    if (modelId) localStorage.setItem('game-forge-v2-model', modelId);
  }, [providerId, modelId]);

  // Data root
  const [hasRoot, setHasRoot] = useState(false);
  const [rootName, setRootName] = useState('');
  const [appHandle, setAppHandle] = useState(null);
  useEffect(() => { (async () => {
    try {
      const r = await getRoot();
      if (r) {
        setHasRoot(true);
        setRootName(r.name);
        setAppHandle(await ensureAppNamespace(APP_ID));
      }
    } catch { /* none */ }
  })(); }, []);
  const pickDirectory = useCallback(async () => {
    try {
      const root = await (await import('../shared/services/data-root-manager.js')).connectRoot();
      if (root) {
        setHasRoot(true);
        setRootName(root.name);
        setAppHandle(await ensureAppNamespace(APP_ID));
      }
    } catch (e) { console.warn('connect root failed', e); }
  }, []);

  // Build/run state
  const [game, setGame] = useState(null);
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState([]);
  const [telemetry, setTelemetry] = useState(null);
  const [doneSummary, setDoneSummary] = useState(null);
  const [buildError, setBuildError] = useState(null);
  const [budgets, setBudgets] = useState(() => loadBudgets());
  const [maxTurns, setMaxTurns] = useState(() => loadBudgets().maxTurns);
  const [budgetState, setBudgetState] = useState(null);
  const [lifecycleStatus, setLifecycleStatus] = useState('created');
  const [stopReason, setStopReason] = useState(null);
  const [validation, setValidation] = useState(null);
  const [projectHandle, setProjectHandle] = useState(null);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [rating, setRating] = useState(0);
  const [backend, setBackend] = useState(() => localStorage.getItem('game-forge-v2-backend') || 'model'); // 'model' | 'agent'
  const [agentId, setAgentId] = useState(() => localStorage.getItem('game-forge-v2-agent') || 'claude-code');
  // Per-agent model choice ({ [agentId]: modelId }); '' = let the CLI decide.
  const [agentModels, setAgentModels] = useState(() => {
    try { return JSON.parse(localStorage.getItem('game-forge-v2-agent-models') || '{}'); } catch { return {}; }
  });
  const [imageAssets, setImageAssets] = useState(() => localStorage.getItem('game-forge-v2-image-assets') === 'true');
  const [visualInspection, setVisualInspection] = useState(() => localStorage.getItem('game-forge-v2-visual-inspection') === 'true');
  const [playtestHook, setPlaytestHook] = useState(() => localStorage.getItem('game-forge-v2-playtest-hook') !== 'false');
  // Level editor, music & sound, (web games) gamepad and Quest 3, (C games)
  // graphics API and UI library. Applied to every new run; a revision keeps its
  // source run's graphics/UI and controls (see runBuildOptions).
  const [buildOptions, setBuildOptionsState] = useState(() => {
    try { return toolbarOptions(JSON.parse(localStorage.getItem('game-forge-v2-build-options') || '{}')); } catch { return toolbarOptions(); }
  });
  const setBuildOptions = useCallback(next => setBuildOptionsState(normalizeGameOptions(next)), []);
  const [agentEvents, setAgentEvents] = useState([]);
  // The tokens of the block the agent is composing right now. Deliberately not
  // part of agentEvents: it is provisional, is superseded by the event that
  // carries the finished block, and never reaches the persisted trace.
  const [agentLive, setAgentLive] = useState(null);
  const [iterationRequest, setIterationRequest] = useState(null);
  // A copy opened in Agent Terminal: { runDir, runId, gameSlug, projectHandle, projectDir, stack, budgets, libraries, title }.
  const [terminalRun, setTerminalRun] = useState(null);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [improvement, setImprovement] = useState(null);
  const [activeRunCount, setActiveRunCount] = useState(0);
  // Pause belongs to the run on screen: 'running' | 'pausing' | 'paused', plus
  // what the build was about to do when it parked (for the banner).
  const [pauseState, setPauseState] = useState('running');
  const [pauseContext, setPauseContext] = useState(null);
  // Whether the run currently on screen can be paused at all. The in-app model
  // loop always can; an external agent can only once its bridge run exists and
  // that bridge advertises pause/resume.
  const [canPause, setCanPause] = useState(false);
  const agentModel = agentModels[agentId] || '';
  const currentRunRef = useRef(null); // { gameSlug, runId }
  const runCoordinatorRef = useRef(null);
  // Visual-guide screenshots chosen for the current game's Build / Improve run
  // (never used by Batch mode, never bundled into the game project).
  const [selectedRefIds, setSelectedRefIds] = useState([]);
  const [refVersion, setRefVersion] = useState(0);
  const selectedRefOverrideRef = useRef(null);
  const lastRefSlugRef = useRef('');
  if (!runCoordinatorRef.current) {
    runCoordinatorRef.current = createRunCoordinator(({ activeCount, currentPauseState, currentPauseContext }) => {
      setActiveRunCount(activeCount);
      setPauseState(currentPauseState);
      setPauseContext(currentPauseContext);
    });
  }
  const runUiSettersRef = useRef(null);
  if (!runUiSettersRef.current) {
    runUiSettersRef.current = {
      setRunning, setSteps, setTelemetry, setDoneSummary, setBuildError,
      setBudgetState, setLifecycleStatus, setStopReason, setValidation,
      setProjectHandle, setPreviewNonce, setRating, setAgentEvents, setAgentLive,
      setIterationRequest, setGame, setBackend, setAgentId, setAgentModels,
      setView, setCanPause,
    };
  }
  // A one-click Heal has to hand its iteration to handleRun immediately. Going
  // through state would make handleRun read the value from before the click,
  // so the request travels in a ref and the state copy only drives the banner.
  const iterationOverrideRef = useRef(null);
  const recoveryAttemptedRef = useRef(false);
  useEffect(() => { localStorage.setItem('game-forge-v2-backend', backend); }, [backend]);
  useEffect(() => { localStorage.setItem('game-forge-v2-agent', agentId); }, [agentId]);
  useEffect(() => { localStorage.setItem('game-forge-v2-agent-models', JSON.stringify(agentModels)); }, [agentModels]);
  useEffect(() => { localStorage.setItem('game-forge-v2-image-assets', String(imageAssets)); }, [imageAssets]);
  useEffect(() => { localStorage.setItem('game-forge-v2-visual-inspection', String(visualInspection)); }, [visualInspection]);
  useEffect(() => { localStorage.setItem('game-forge-v2-playtest-hook', String(playtestHook)); }, [playtestHook]);
  useEffect(() => { localStorage.setItem('game-forge-v2-build-options', JSON.stringify(buildOptions)); }, [buildOptions]);

  // Recover a run whose agent outlived a reload. The bridge stream resumes after
  // the JSONL event count already on disk, so activity is neither lost nor
  // duplicated, and the recovered run still receives its validation pass.
  useEffect(() => {
    if (!hasRoot || recoveryAttemptedRef.current) return;
    recoveryAttemptedRef.current = true;
    let disposed = false;
    let recoveryLease = null;
    (async () => {
      const listing = await listAgentRuns();
      if (!listing.reachable) return;
      const candidates = [...(listing.runs || [])]
        .filter(item => parseRunProjectPath('game-forge-v2', item.projectDir || ''))
        .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
      let recovered = null;
      for (const bridge of candidates) {
        const match = parseRunProjectPath('game-forge-v2', bridge.projectDir);
        if (!match) continue;
        try {
          const handles = await getRunHandles(match.gameSlug, match.runId);
          const meta = await readMeta(handles.runDir);
          // A batch's run belongs to its batch: Resume in Batches re-attaches it.
          if (meta?.batch) continue;
          // An active bridge process is authoritative. This also repairs runs
          // incorrectly marked failed by the pre-fix V2 stream regression while
          // their agent was still writing in the background.
          const emptyPrematureFailure = meta?.status === 'failed'
            && (meta?.telemetry?.files ?? meta?.telemetry?.filesWritten ?? 0) === 0
            && (bridge.events || 0) > 0;
          if (!bridge.done || meta?.status === 'created' || meta?.status === 'generating' || emptyPrematureFailure) {
            recovered = { bridge, gameSlug: match.gameSlug, runId: match.runId, meta, ...handles };
            break;
          }
        } catch { /* stale bridge entry */ }
      }
      if (!recovered || disposed) return;

      const lease = runCoordinatorRef.current.begin();
      recoveryLease = lease;
      const {
        setRunning, setTelemetry, setDoneSummary, setBuildError,
        setLifecycleStatus, setStopReason, setValidation, setProjectHandle,
        setPreviewNonce, setAgentEvents, setAgentLive, setGame, setBackend,
        setAgentId, setAgentModels, setView, setCanPause,
      } = bindRunSetters(lease, runUiSettersRef.current);
      const { bridge, gameSlug, runId, meta, runDir, projectHandle: recoveredProject } = recovered;
      const journal = await readTrace(runDir);
      const persistedEvents = journal.map(record => record?.event || record).filter(Boolean);
      const traceAppender = createTraceAppender(runDir);
      const recoveredBudgets = normalizeBudgets(meta.budgets || budgets);
      let recoveredStopReason = bridge.budgetStop ? 'budget' : 'done';
      const events = [...persistedEvents];

      setGame({
        id: meta.gameId || gameSlug, title: meta.gameTitle || gameSlug,
        era: meta.era || 'Recovered', targetStack: meta.targetStack || 'web',
        prompt: meta.prompt || 'Recovered external-agent build',
        originalPrompt: meta.originalPrompt,
        specAdditions: meta.specAdditions,
        watchFor: meta.watchFor || '',
        libraries: meta.libraries || meta.promptSnapshot?.libraries || [],
        authoring: meta.promptSnapshot?.authoring || { source: 'human' },
      });
      setBackend('agent');
      setAgentId(meta.agent || bridge.agent || 'claude-code');
      if (meta.agentModel || bridge.model) {
        const recoveredModel = meta.agentModel || bridge.model;
        setAgentModels(current => ({ ...current, [meta.agent || bridge.agent || 'claude-code']: recoveredModel }));
      }
      setAgentEvents(events);
      setProjectHandle(recoveredProject);
      setLifecycleStatus('generating');
      setStopReason(null);
      setValidation(null);
      setRunning(true);
      setView('build');
      lease.guard(() => {
        currentRunRef.current = { gameSlug, runId, runDir, projectDir: bridge.projectDir };
      });
      // A run recovered after a reload is still a live bridge process, so it can
      // be parked exactly like one this page started.
      agentPauseSupported().then((supported) => {
        if (!supported) return;
        lease.setPauseHook(paused => setAgentRunPaused(bridge.runId, paused));
        setCanPause(true);
      }).catch(() => { /* old bridge: no pause button */ });

      const result = await attachAgentRun({
        runId: bridge.runId,
        fromIndex: persistedEvents.length,
        signal: lease.controller.signal,
        onEvent: event => {
          events.push(event);
          traceAppender.append({ backend: 'agent', bridgeRunId: bridge.runId, index: events.length - 1, event, timestamp: new Date().toISOString() });
          if (event.budgetCode) recoveredStopReason = 'budget';
          if (event.type === 'error') setBuildError(event.message);
          if (event.type === 'done' && event.summary) setDoneSummary(event.summary);
          setAgentEvents(current => [...current, event]);
          setAgentLive(null);
          if (event.type === 'file') setPreviewNonce(value => value + 1);
        },
        onLive: setAgentLive,
      });
      if (disposed) { lease.finish(); return; }
      if (!result.doneEvent && recoveredStopReason !== 'budget') recoveredStopReason = 'bridge_finished_without_done';
      else if ((result.doneEvent?.exitCode ?? 0) !== 0 && recoveredStopReason !== 'budget') recoveredStopReason = 'agent_error';

      await traceAppender.flush();
      await writeTrace(runDir, events);
      setCanPause(false); // generation is over; validation is not pausable
      const tree = await readProjectTree(recoveredProject).catch(() => new Map());
      let totalBytes = 0;
      for (const file of tree.values()) totalBytes += file.size || 0;
      const telemetry = {
        agent: meta.agent || bridge.agent, model: meta.agentModel || bridge.model || null,
        files: tree.size, bytesWritten: totalBytes,
        elapsedMs: bridge.elapsedMs || 0,
        costUsd: result.doneEvent?.costUsd ?? null,
        turns: result.doneEvent?.numTurns ?? null,
      };
      setTelemetry(telemetry);
      setStopReason(recoveredStopReason);
      setLifecycleStatus('stopped');
      await patchMeta(runDir, {
        status: 'stopped', stopReason: recoveredStopReason,
        bridgeRunId: bridge.runId, telemetry,
        doneSummary: result.doneEvent?.summary || null,
        generationStoppedAt: new Date().toISOString(),
      });

      setLifecycleStatus('validating');
      await patchMeta(runDir, { status: 'validating', validationStartedAt: new Date().toISOString() });
      const report = await FORGE.validate({
        projectHandle: recoveredProject, projectDir: bridge.projectDir,
        stack: meta.targetStack || 'web', budgets: recoveredBudgets,
        libraries: meta.libraries || meta.promptSnapshot?.libraries || [],
        stopReason: recoveredStopReason, questMode: questCheckMode(meta),
      }).catch(error => ({
        schemaVersion: 1, kind: 'validator', checkedAt: new Date().toISOString(),
        status: 'failed', issues: [{ severity: 'error', code: 'validator_crash', message: error.message }],
        screenshot: null,
      }));
      await writeValidation(runDir, report);
      if (report.screenshot) await writeRunArtifact(runDir, 'preview.png', report.screenshot);
      setValidation({ ...report, screenshot: undefined, screenshotCaptured: !!report.screenshot });
      setLifecycleStatus(report.status);
      await patchMeta(runDir, {
        status: report.status,
        validation: {
          status: report.status, checkedAt: report.checkedAt,
          issueCount: report.issues.length,
          errorCount: report.issues.filter(issue => issue.severity === 'error').length,
          warningCount: report.issues.filter(issue => issue.severity === 'warning').length,
          screenshot: !!report.screenshot,
        },
        validationFinishedAt: new Date().toISOString(),
      });
      setRunning(false);
      setPreviewNonce(value => value + 1);
      lease.finish();
    })().catch(error => {
      console.warn('agent recovery failed', error);
      if (!disposed && recoveryLease?.isCurrent()) setRunning(false);
      recoveryLease?.finish();
    });
    return () => { disposed = true; };
  }, [hasRoot]);

  // Batch state — saved batches + the one live runner (survives view changes).
  const [runsFocus, setRunsFocus] = useState(null);
  const [showBatch, setShowBatch] = useState(false);
  const [batchFocus, setBatchFocus] = useState(null);
  const batchController = useBatchController({ hasRoot });

  const handleBuildFromLibrary = useCallback((prompt) => {
    runCoordinatorRef.current.detachCurrent();
    currentRunRef.current = null;
    setCanPause(false);
    const nextRefSlug = referenceSlugForGame(prompt);
    if (nextRefSlug !== lastRefSlugRef.current) {
      lastRefSlugRef.current = nextRefSlug;
      setSelectedRefIds([]);
    }
    setGame(prompt);
    setIterationRequest(null);
    setRunning(false); setSteps([]); setAgentEvents([]); setAgentLive(null); setTelemetry(null); setDoneSummary(null);
    setProjectHandle(null); setRating(0);
    setBudgetState(null); setLifecycleStatus('created'); setStopReason(null); setValidation(null); setBuildError(null);
    setView('build');
  }, []);

  const handlePrepareIteration = useCallback((request) => {
    const source = request.sources?.[0];
    if (!source) return;
    runCoordinatorRef.current.detachCurrent();
    currentRunRef.current = null;
    setCanPause(false);
    const meta = source.meta || {};
    const nextGame = {
      id: meta.gameId || request.gameSlug,
      title: meta.gameTitle || request.gameSlug,
      era: meta.era || 'Saved run',
      targetStack: meta.targetStack || 'web',
      prompt: meta.prompt || 'Continue the saved project.',
      watchFor: meta.watchFor || '',
      promptVersion: meta.sourcePromptVersion || meta.promptVersion || 1,
      libraries: meta.libraries || meta.promptSnapshot?.libraries || [],
      tags: meta.promptSnapshot?.tags || [],
      authoring: meta.promptSnapshot?.authoring || { source: 'human' },
      originalPrompt: meta.originalPrompt,
      specAdditions: meta.specAdditions,
      ...(meta.variantOf ? { variantOf: meta.variantOf } : {}),
      ...(meta.basedOn ? { basedOn: meta.basedOn } : {}),
    };
    const nextRefSlug = referenceSlugForGame(nextGame);
    if (nextRefSlug !== lastRefSlugRef.current) {
      lastRefSlugRef.current = nextRefSlug;
      setSelectedRefIds([]);
    }
    setGame(nextGame);
    const nextBackend = request.forceBackend || meta.backend || backend;
    setBackend(nextBackend);
    if (nextBackend === 'agent' && meta.agent) {
      setAgentId(meta.agent);
      setAgentModels(current => ({ ...current, [meta.agent]: meta.agentModel || '' }));
    }
    if (nextBackend === 'model') {
      if (meta.providerId) setProviderId(meta.providerId);
      if (meta.modelId) setModelId(meta.modelId);
    }
    setIterationRequest(request);
    setRunning(false); setSteps([]); setAgentEvents([]); setAgentLive(null); setTelemetry(null); setDoneSummary(null);
    setProjectHandle(null); setRating(0); setBudgetState(null);
    setLifecycleStatus('created'); setStopReason(null); setValidation(null); setBuildError(null);
    setView('build');
  }, [backend]);

  // When the copy's terminal session ends (watched here, so closing the dialog
  // doesn't lose it), check the copy and record which session changed it.
  const checkTerminalCopy = useCallback(async (t, rec) => {
    // The transcript is read from the agent's own log on demand (it may not be saved yet).
    const tr = await getTerminalTranscript(rec.id, { summary: true }).catch(() => null);
    if (tr?.found) rec = { ...rec, transcript: { summary: tr.summary } };
    const meta = { sessionId: rec.id, agent: rec.agent, model: rec.model || null, exitCode: rec.exitCode ?? null,
      endedAt: rec.endedAt || new Date().toISOString(),
      transcript: rec.transcript?.summary ? {
        tokens: rec.transcript.summary.tokens, toolCalls: rec.transcript.summary.toolCalls,
        files: (rec.transcript.summary.files || []).map(f => f.path), models: rec.transcript.summary.models,
      } : null };
    await writeRunArtifact(t.runDir, 'agent-terminal.json', JSON.stringify(meta, null, 2));
    await patchMeta(t.runDir, { terminal: meta, status: 'validating', validationStartedAt: new Date().toISOString() });
    const report = await FORGE.validate({
      projectHandle: t.projectHandle, projectDir: t.projectDir, stack: t.stack, budgets: t.budgets,
      libraries: t.libraries, stopReason: 'done', questMode: t.questMode,
    }).catch(error => ({
      schemaVersion: 1, kind: 'validator', checkedAt: new Date().toISOString(),
      status: 'failed', issues: [{ severity: 'error', code: 'validator_crash', message: error.message }], screenshot: null,
    }));
    await writeValidation(t.runDir, report);
    if (report.screenshot) await writeRunArtifact(t.runDir, 'preview.png', report.screenshot);
    await patchMeta(t.runDir, {
      status: report.status,
      validation: {
        status: report.status, checkedAt: report.checkedAt, issueCount: report.issues.length,
        errorCount: report.issues.filter(issue => issue.severity === 'error').length,
        warningCount: report.issues.filter(issue => issue.severity === 'warning').length,
        screenshot: !!report.screenshot,
      },
      validationFinishedAt: new Date().toISOString(),
    });
    if (currentRunRef.current?.runId === t.runId || !currentRunRef.current) {
      setProjectHandle(t.projectHandle);
      setValidation({ ...report, screenshot: undefined, screenshotCaptured: !!report.screenshot });
      setLifecycleStatus(report.status);
      setPreviewNonce(value => value + 1);
    }
  }, []);

  useEffect(() => {
    if (!terminalRun?.sessionId) return undefined;
    let gone = false, timer;
    const poll = async () => {
      try {
        const rec = await getSessionRecord(terminalRun.sessionId);
        if (gone) return;
        if (!rec.live && rec.state !== 'starting') {
          const t = terminalRun;
          setTerminalRun(null);
          await checkTerminalCopy(t, rec);
          return;
        }
      } catch { /* the hub may be restarting: keep watching */ }
      if (!gone) timer = setTimeout(poll, 4000);
    };
    poll();
    return () => { gone = true; clearTimeout(timer); };
  }, [terminalRun?.sessionId, checkTerminalCopy]);

  const handleRun = useCallback(async () => {
    if (!game) return;
    const iteration = iterationOverrideRef.current || iterationRequest;
    iterationOverrideRef.current = null;
    if (iteration?.kind !== 'fork' && backend === 'model' && !modelId) return;
    const lease = runCoordinatorRef.current.begin();
    const {
      setRunning, setSteps, setTelemetry, setDoneSummary, setBuildError,
      setBudgetState, setLifecycleStatus, setStopReason, setValidation,
      setProjectHandle, setPreviewNonce, setRating, setAgentEvents, setAgentLive,
      setIterationRequest, setCanPause,
    } = bindRunSetters(lease, runUiSettersRef.current);
    const runGame = {
      ...revisionBrief(game, iteration),
      buildOptions: runBuildOptions(buildOptions, iteration),
      playtestHook: !!playtestHook,
    };
    const gameSlug = promptGameSlug(runGame);
    const refSlug = referenceSlugForGame(runGame);
    const chosenRefIds = selectedRefOverrideRef.current ?? selectedRefIds;
    selectedRefOverrideRef.current = null;
    let preparedRefs = { attachments: [], taskImages: [], records: [], skipped: [] };
    if (iteration?.kind !== 'fork' && chosenRefIds.length > 0 && refSlug) {
      try {
        preparedRefs = await prepareReferencePayloads(refSlug, chosenRefIds);
        if (preparedRefs.records.length) {
          runGame.referenceGuides = preparedRefs.records;
        }
      } catch (refError) {
        console.warn('[game-forge-v2] could not load visual guide references:', refError);
      }
    }
    const runBudgets = withProjectLibraryBudget(
      normalizeBudgets({ ...budgets, maxTurns }),
      runGame.libraries,
    );
    setRunning(true); setSteps([]); setAgentEvents([]); setAgentLive(null);
    setTelemetry(null); setDoneSummary(null);
    setBuildError(null); setProjectHandle(null); setRating(0); setValidation(null);
    setLifecycleStatus('created'); setStopReason(null); setBudgetState({
      limits: runBudgets, usage: {}, decision: { allowed: true },
      remaining: {
        turns: runBudgets.maxTurns, files: runBudgets.maxFiles,
        bytes: runBudgets.maxTotalBytes, images: runBudgets.maxImages,
        imagePixels: runBudgets.maxImagePixels, tokens: runBudgets.maxTokens,
        costUsd: runBudgets.maxCostUsd,
      },
    });

    const ac = lease.controller;

    let run;
    try {
      run = await createRun(gameSlug, { backend, modelId, agentId, agentModel });
    } catch (e) {
      console.error('createRun failed', e);
      setRunning(false);
      lease.finish();
      return;
    }
    const projectDir = `game-forge-v2/projects/${gameSlug}/${run.runId}/project`;
    const traceAppender = createTraceAppender(run.runDir);
    lease.guard(() => {
      currentRunRef.current = { gameSlug, runId: run.runId, runDir: run.runDir, projectDir };
      setGame(runGame);
    });
    const createdAt = new Date().toISOString();
    let revisionTask = '';
    let lineage = {};
    let copied = null;
    if (iteration?.sources?.length) {
      try {
        const sourceIds = iteration.sources.map(source => source.runId);
        const parent = iteration.sources[0];
        const parentHandles = await getRunHandles(parent.gameSlug || gameSlug, parent.runId);
        copied = await copyProject(parentHandles.projectHandle, run.projectHandle);
        // Edits made outside a model (the Sound panel) land in the copy, never in the parent run.
        for (const [path, text] of iteration.overrides || []) await writeProjectFile(run.projectHandle, path, text);
        let referenceContext = '';
        if (iteration.kind === 'merge' && iteration.sources[1]) {
          const other = iteration.sources[1];
          const otherHandles = await getRunHandles(other.gameSlug || gameSlug, other.runId);
          const otherManifest = await projectManifest(otherHandles.projectHandle, {
            includeText: true, sourceLimit: 24 * 1024,
          });
          referenceContext = `\n\nSecondary run ${other.runId} project manifest:\n${JSON.stringify({
            files: otherManifest.files.map(file => ({
              path: file.path, size: file.size,
              excerpt: file.text == null ? null : file.text.slice(0, 2400),
            })),
            totalBytes: otherManifest.totalBytes,
          }, null, 2).slice(0, 24000)}`;
        }
        if (iteration.kind === 'continue') {
          const priorTrace = await readTrace(parentHandles.runDir);
          referenceContext += `\n\nRecent durable trace from ${parent.runId}:\n${JSON.stringify(priorTrace.slice(-5), null, 2).slice(0, 12000)}`;
        }
        revisionTask = iterationTask({
          kind: iteration.kind,
          requestedChange: iteration.requestedChange,
          validation: iteration.validation,
          sourceRunIds: sourceIds,
        }) + '\n\nAll requested changes are additions to the original spec. Preserve earlier requirements and spec additions unless the user explicitly changes them. Verify the additions and existing working features.' + referenceContext;
        lineage = FORGE.iterationMetadata({
          kind: iteration.kind,
          parentRunId: parent.runId,
          sourceRunIds: sourceIds,
          requestedChange: iteration.requestedChange,
          promptVersion: runGame.promptVersion || parent.meta?.sourcePromptVersion || parent.meta?.promptVersion || 1,
        });
      } catch (copyError) {
        const failedAt = new Date().toISOString();
        await writeMeta(run.runDir, {
          ...FORGE.baseRunMetadata({
            task: runGame, runId: run.runId, artifactSlug: gameSlug, backend,
            budgets: runBudgets, createdAt,
          }),
          status: 'failed', stopReason: 'copy_error', error: copyError.message,
          updatedAt: failedAt,
        });
        setLifecycleStatus('failed');
        setStopReason('copy_error');
        setBuildError(`could not copy the saved parent: ${copyError.message}`);
        setRunning(false);
        lease.finish();
        return;
      }
    }
    const baseMeta = {
      ...FORGE.baseRunMetadata({
        task: runGame, runId: run.runId, artifactSlug: gameSlug, backend,
        budgets: runBudgets, createdAt,
      }),
      agent: backend === 'agent' ? agentId : null,
      providerId: backend === 'model' ? providerId : null,
      modelId: backend === 'model' ? modelId : null,
      agentModel: backend === 'agent' ? agentModel || null : null,
      capabilityPolicy: backend === 'model'
        ? {
          allowed: FORGE.capabilities(runGame, { imageAssets, revision: !!iteration }),
          policies: DOMAIN_ADAPTER.capabilityPolicies,
        }
        : { allowed: ['external-agent.project-shell'], enforcedBy: 'serve.py bridge' },
      ...lineage,
      ...(copied?.skipped?.length ? { copySkipped: copied.skipped } : {}),
    };
    await writeMeta(run.runDir, baseMeta);
    await writeRunArtifact(run.runDir, 'spec.json', JSON.stringify({
      schemaVersion: 1, originalPrompt: runGame.originalPrompt,
      specAdditions: runGame.specAdditions, prompt: runGame.prompt,
      watchFor: runGame.watchFor || '',
      ...(preparedRefs.records.length ? { referenceImages: preparedRefs.records } : {}),
    }, null, 2));
    if (preparedRefs.skipped.length) {
      await traceAppender.append({
        type: 'reference_warning',
        skipped: preparedRefs.skipped,
        timestamp: new Date().toISOString(),
      });
    }

    try {
      const provisioned = await provisionProjectLibraries(
        run.projectHandle,
        runGame.libraries,
        { targetStack: runGame.targetStack || 'web' },
      );
      if (provisioned.length) {
        await patchMeta(run.runDir, { provisionedLibraries: provisioned });
        await traceAppender.append({
          type: 'provision',
          libraries: provisioned,
          timestamp: new Date().toISOString(),
        });
      }
    } catch (provisionError) {
      const failedAt = new Date().toISOString();
      const records = provisionError.records || [{
        id: 'unknown', label: 'Project library', version: null,
        files: [], bytes: 0, status: 'failed', error: provisionError.message,
      }];
      await traceAppender.append({
        type: 'provision',
        libraries: records,
        error: provisionError.message,
        timestamp: failedAt,
      });
      await traceAppender.flush();
      await patchMeta(run.runDir, {
        status: 'failed',
        stopReason: 'library_provision_error',
        error: provisionError.message,
        provisionedLibraries: records,
        generationStoppedAt: failedAt,
      });
      setLifecycleStatus('failed');
      setStopReason('library_provision_error');
      setBuildError(provisionError.message);
      setRunning(false);
      lease.finish();
      return;
    }

    // A fork is a complete append-only attempt by itself: copy, validate, and
    // preserve lineage without spending a model/agent call.
    if (iteration?.kind === 'fork') {
      setProjectHandle(run.projectHandle);
      setPreviewNonce(value => value + 1);
      const forkTelemetry = {
        files: copied?.files || 0, filesWritten: copied?.files || 0,
        bytesWritten: copied?.bytes || 0,
        elapsedMs: Date.now() - Date.parse(createdAt), turns: 0,
      };
      await writeTrace(run.runDir, [{
        type: 'fork',
        parentRunId: lineage.parentRunId,
        sourceRunIds: lineage.sourceRunIds,
        filesCopied: copied?.files || 0,
        bytesCopied: copied?.bytes || 0,
        timestamp: new Date().toISOString(),
      }]);
      await writeRunArtifact(run.runDir, 'capability-audit.json', JSON.stringify({
        schemaVersion: 1,
        backend: 'kernel',
        adapterId: DOMAIN_ADAPTER.id,
        allowedCapabilities: ['project.copy', 'project.validate'],
        records: [{
          timestamp: new Date().toISOString(),
          capability: 'project.copy',
          permission: 'project-read-write',
          outcome: 'allowed',
          arguments: { parentRunId: lineage.parentRunId },
          result: { files: copied?.files || 0, bytes: copied?.bytes || 0 },
        }],
      }, null, 2));
      setTelemetry(forkTelemetry);
      setStopReason('forked');
      setLifecycleStatus('stopped');
      await patchMeta(run.runDir, {
        status: 'stopped', stopReason: 'forked', telemetry: forkTelemetry,
        generationStoppedAt: new Date().toISOString(),
      });
      if (iteration.openTerminal) {
        // Checked when the terminal session ends, so the copy's only validation
        // describes what was actually changed in it.
        await patchMeta(run.runDir, { terminal: { requestedAt: new Date().toISOString() } });
        setTerminalRun({
          runDir: run.runDir, runId: run.runId, gameSlug, projectHandle: run.projectHandle, projectDir,
          stack: runGame.targetStack || 'web', budgets: runBudgets, libraries: runGame.libraries,
          questMode: questCheckMode(runGame),
          title: runGame.title || gameSlug, sessionId: null,
        });
        setTerminalOpen(true);
        setRunning(false);
        setIterationRequest(null);
        lease.finish();
        return;
      }
      setLifecycleStatus('validating');
      await patchMeta(run.runDir, { status: 'validating', validationStartedAt: new Date().toISOString() });
      const report = await FORGE.validate({
        projectHandle: run.projectHandle, projectDir,
        stack: runGame.targetStack || 'web', budgets: runBudgets,
        libraries: runGame.libraries, stopReason: 'done', questMode: questCheckMode(runGame),
      }).catch(error => ({
        schemaVersion: 1, kind: 'validator', checkedAt: new Date().toISOString(),
        status: 'failed', issues: [{ severity: 'error', code: 'validator_crash', message: error.message }],
        screenshot: null,
      }));
      await writeValidation(run.runDir, report);
      if (report.screenshot) await writeRunArtifact(run.runDir, 'preview.png', report.screenshot);
      const uiReport = { ...report, screenshot: undefined, screenshotCaptured: !!report.screenshot };
      setValidation(uiReport);
      setLifecycleStatus(report.status);
      await patchMeta(run.runDir, {
        status: report.status,
        validation: {
          status: report.status, checkedAt: report.checkedAt,
          issueCount: report.issues.length,
          errorCount: report.issues.filter(issue => issue.severity === 'error').length,
          warningCount: report.issues.filter(issue => issue.severity === 'warning').length,
          screenshot: !!report.screenshot,
        },
        validationFinishedAt: new Date().toISOString(),
      });
      setRunning(false);
      setIterationRequest(null);
      lease.finish();
      return;
    }

    await patchMeta(run.runDir, { status: 'generating', generationStartedAt: new Date().toISOString() });
    setLifecycleStatus('generating');

    // Attach the (empty) project dir to the preview now so it streams to life as
    // files land — the svg-benchmark / prompt-gallery live-preview behaviour.
    setProjectHandle(run.projectHandle);
    setPreviewNonce(n => n + 1);

    let generationStopReason = 'done', error = null, meta = {};
    if (backend === 'agent') {
      // ── External coding agent (spec 304) via the serve.py bridge ──
      const t0 = Date.now();
      let files = 0; let doneEvent = null; let bridgeRunId = null;
      const eventLog = [];
      // Poll the dir so the preview boots as the agent writes files (no onStep here).
      const previewPoll = setInterval(() => setPreviewNonce(n => n + 1), 1500);
      // Read at run time: the toolbar picker writes the effort straight to
      // localStorage, so a render-time copy could be one change behind.
      const agentEffort = getAgentModelEffort(agentId, agentModel);
      try {
        const r = await runAgent({
          agent: agentId,
          // A bridge too old to understand an unlimited time budget would read 0
          // as its 10-second floor. runAgent sends that bridge its maximum
          // instead and tells us here, so the downgrade is visible rather than
          // arriving later disguised as "Agent time budget exceeded".
          onNotice: (notice) => setBuildError(notice.message),
          prompt: FORGE.externalAgentTask(runGame, { revisionTask }),
          projectDir,
          ...(preparedRefs.attachments.length ? { attachments: preparedRefs.attachments } : {}),
          // Effort is stored beside the model by the toolbar picker, not folded
          // into the model id, so it has to be read back at run time.
          options: {
            ...(agentModel ? { model: agentModel } : {}),
            ...(agentEffort ? { effort: agentEffort } : {}),
          },
          budgets: runBudgets,
          signal: ac.signal,
          onStart: (id) => {
            bridgeRunId = id;
            patchMeta(run.runDir, { bridgeRunId: id }).catch(e => console.warn('bridge id metadata failed', e));
            // An external agent is a process, not a loop we can gate: pausing it
            // suspends the process tree through the bridge. Only offered once the
            // run exists AND this bridge advertises pause/resume.
            agentPauseSupported().then((supported) => {
              if (!supported) return;
              lease.setPauseHook(paused => setAgentRunPaused(id, paused));
              setCanPause(true);
            }).catch(() => { /* old bridge: no pause button */ });
          },
          onLive: setAgentLive,
          onEvent: (ev) => {
            eventLog.push(ev);
            traceAppender.append({ backend: 'agent', bridgeRunId, index: eventLog.length - 1, event: ev, timestamp: new Date().toISOString() });
            setAgentEvents(prev => [...prev, ev]);
            setAgentLive(null);
            if (ev.type === 'file') { files++; setPreviewNonce(n => n + 1); }
            if (ev.type === 'done' && ev.summary) setDoneSummary(ev.summary);
            if (ev.type === 'error') {
              error = ev.message;
              setBuildError(ev.message);
              if (ev.budgetCode) {
                generationStopReason = 'budget';
                setBudgetState(current => current ? {
                  ...current, decision: { allowed: false, code: ev.budgetCode, reason: ev.message, at: new Date().toISOString() },
                } : current);
              } else generationStopReason = 'agent_error';
            }
          },
        });
        doneEvent = r.doneEvent;
        bridgeRunId = r.runId || bridgeRunId;
        if (ac.signal.aborted) generationStopReason = 'cancelled';
        else if (!doneEvent && generationStopReason !== 'budget') generationStopReason = 'bridge_finished_without_done';
        else if (generationStopReason !== 'budget' && (doneEvent?.exitCode ?? 0) !== 0) generationStopReason = 'agent_error';
        if (visualInspection && generationStopReason === 'done' && !ac.signal.aborted) {
          const check = await runAgentVisualCheckPass({
            adapter: DOMAIN_ADAPTER,
            projectHandle: run.projectHandle,
            projectDir,
            runDir: run.runDir,
            task: runGame,
            agentId,
            agentOptions: {
              ...(agentModel ? { model: agentModel } : {}),
              ...(agentEffort ? { effort: agentEffort } : {}),
            },
            budgets: runBudgets,
            signal: ac.signal,
            runAgentFn: runAgent,
            onStart: (id) => {
              bridgeRunId = id;
              agentPauseSupported().then((supported) => {
                if (!supported) return;
                lease.setPauseHook(paused => setAgentRunPaused(id, paused));
              }).catch(() => {});
            },
            onLive: setAgentLive,
            onFilesChanged: () => { files++; setPreviewNonce(n => n + 1); },
            onEvent: (ev) => {
              eventLog.push(ev);
              traceAppender.append({ backend: 'agent', bridgeRunId, index: eventLog.length - 1, event: ev, timestamp: new Date().toISOString() });
              setAgentEvents(prev => [...prev, ev]);
              setAgentLive(null);
              if (ev.type === 'done' && ev.summary) setDoneSummary(ev.summary);
            },
          });
          if (check?.doneEvent) doneEvent = mergeAgentDoneUsage(doneEvent, check.doneEvent);
          if (check?.bridgeRunId) bridgeRunId = check.bridgeRunId;
          setPreviewNonce(n => n + 1);
        }
      } catch (e) {
        generationStopReason = ac.signal.aborted ? 'cancelled' : 'bridge_error';
        error = e.message; setBuildError(e.message); console.error('agent build failed', e);
      } finally {
        clearInterval(previewPoll);
        setAgentLive(null);
      }
      // Agents that report no file events (prose-only CLIs) would otherwise
      // record 0 files however much they wrote, so count what actually landed.
      if (!files && run.projectHandle) {
        try { files = (await readProjectTree(run.projectHandle)).size; } catch { /* dir gone */ }
      }
      let actualBytes = 0;
      let actualImages = 0;
      let actualImagePixels = 0;
      try {
        const tree = await readProjectTree(run.projectHandle);
        files = tree.size;
        for (const file of tree.values()) actualBytes += file.size || 0;
      } catch { /* validation reports inaccessible output */ }
      try {
        const bridgeState = (await listAgentRuns()).runs?.find(item => item.runId === bridgeRunId);
        const usage = bridgeState?.projectUsage;
        if (usage) {
          files = usage.files ?? files;
          actualBytes = usage.totalBytes ?? actualBytes;
          actualImages = usage.images || 0;
          actualImagePixels = usage.imagePixels || 0;
        }
        if (bridgeState?.budgetStop) {
          generationStopReason = 'budget';
          error = bridgeState.budgetStop.reason;
        }
      } catch { /* event stream still contains the authoritative decision */ }
      const tel = {
        agent: agentId, model: agentModel || null, files, bytesWritten: actualBytes,
        elapsedMs: Date.now() - t0, costUsd: doneEvent?.costUsd ?? null,
        turns: doneEvent?.numTurns ?? null,
        promptTokens: doneEvent?.usage?.inputTokens ?? null,
        completionTokens: doneEvent?.usage?.outputTokens ?? null,
      };
      const actualTokens = (tel.promptTokens || 0) + (tel.completionTokens || 0);
      const agentBudget = {
        limits: runBudgets,
        usage: {
          files, totalBytes: actualBytes, images: actualImages,
          imagePixels: actualImagePixels, tokens: actualTokens,
          costUsd: tel.costUsd, turns: tel.turns,
        },
        decision: generationStopReason === 'budget'
          ? { allowed: false, code: 'agent_budget', reason: error || 'Agent budget exceeded' }
          : { allowed: true, reason: null },
        remaining: {
          turns: Math.max(0, runBudgets.maxTurns - (tel.turns || 0)),
          files: Math.max(0, runBudgets.maxFiles - files),
          bytes: Math.max(0, runBudgets.maxTotalBytes - actualBytes),
          images: Math.max(0, runBudgets.maxImages - actualImages),
          imagePixels: Math.max(0, runBudgets.maxImagePixels - actualImagePixels),
          tokens: Math.max(0, runBudgets.maxTokens - actualTokens),
          costUsd: runBudgets.maxCostUsd === null || tel.costUsd == null ? null : Math.max(0, runBudgets.maxCostUsd - tel.costUsd),
        },
      };
      setBudgetState(agentBudget);
      setTelemetry(tel);
      meta = {
        backend: 'agent', agent: agentId, agentModel: agentModel || null,
        bridgeRunId, telemetry: tel, doneSummary: doneEvent?.summary || null,
        budget: agentBudget,
        capabilityPolicy: {
          allowed: ['external-agent.project-shell'],
          enforcedBy: 'serve.py bridge',
          auditedBy: 'trace.jsonl',
        },
      };
      await writeRunArtifact(run.runDir, 'capability-audit.json', JSON.stringify({
        schemaVersion: 1,
        backend: 'agent',
        capabilities: meta.capabilityPolicy,
        bridgeRunId,
        traceArtifact: 'trace.jsonl',
      }, null, 2));
      await writeTrace(run.runDir, eventLog);
    } else {
      // ── In-app tool-calling loop ──
      setCanPause(true);
      const modelObj = allModels.find(m => m.providerId === providerId && m.modelId === modelId);
      const modelName = modelObj?.name || modelId;
      const traceSteps = []; // local mirror so we can persist the trace even on error
      let result;
      try {
        result = await FORGE.runModelBuild({
          task: runGame,
          revisionTask,
          providerId, modelId,
          directoryHandle: run.projectHandle,
          maxTurns,
          imageAssets,
          visualInspection,
          runDir: run.runDir,
          ...(preparedRefs.taskImages.length ? { taskImages: preparedRefs.taskImages } : {}),
          budgets: runBudgets,
          abortSignal: ac.signal,
          // Pause is cooperative here: the loop finishes the model call or tool
          // it is in and parks at the next boundary, so nothing is lost.
          shouldPause: () => lease.isPauseRequested(),
          waitIfPaused: context => lease.waitIfPaused(context),
          onBudget: setBudgetState,
          onStep: (step) => {
            traceAppender.append({ backend: 'model', event: 'step', step, timestamp: new Date().toISOString() });
            const j = traceSteps.findIndex(s => s.turn === step.turn);
            if (j >= 0) traceSteps[j] = step; else traceSteps.push(step);
            setSteps(prev => {
              const next = [...prev];
              const i = next.findIndex(s => s.turn === step.turn);
              if (i >= 0) next[i] = step; else next.push(step);
              return next;
            });
            if (step.toolCalls?.some(tc => tc.name === 'write_file' || tc.name === 'edit_file')) {
              setPreviewNonce(n => n + 1);
            }
          },
        });
        setTelemetry(result.telemetry);
        setBudgetState(result.budget);
        setDoneSummary(result.doneSummary);
        if (result.stopReason === 'stuck') {
          setBuildError('the model got stuck repeating the same writes with no new progress, so the build was stopped early');
        } else if (result.stopReason === 'max_turns') {
          setBuildError(`hit the ${maxTurns}-turn safety cap before the model reported done`);
        } else if (result.stopReason === 'budget') {
          setBuildError(result.budget?.decision?.reason || 'a build budget was exceeded');
        } else if (result.stopReason === 'no_tool_calls') {
          setBuildError('the model repeatedly answered with prose instead of the required file tool call, so the partial project was preserved');
        }
        generationStopReason = result.stopReason;
      } catch (e) {
        if (ac.signal.aborted || e.message === 'Run cancelled') generationStopReason = 'cancelled';
        else if (e.name === 'TimeoutError' || /timed out|no model output/i.test(e.message)) generationStopReason = 'idle_timeout';
        else generationStopReason = 'model_error';
        error = e.message;
        if (generationStopReason !== 'cancelled') setBuildError(e.message);
        console.error('build failed', e);
      }
      meta = {
        backend: 'model', providerId, modelId, modelName,
        telemetry: result?.telemetry || null, doneSummary: result?.doneSummary || null,
        budget: result?.budget || null,
        capabilityPolicy: {
          allowed: result?.capabilities || FORGE.capabilities(runGame, { imageAssets, revision: !!iteration }),
          policies: result?.capabilityPolicies || {},
          auditCount: result?.capabilityAudit?.length || 0,
          auditArtifact: 'capability-audit.json',
        },
      };
      await writeRunArtifact(run.runDir, 'capability-audit.json', JSON.stringify({
        schemaVersion: 1,
        backend: 'model',
        adapterId: DOMAIN_ADAPTER.id,
        allowedCapabilities: meta.capabilityPolicy.allowed,
        policies: meta.capabilityPolicy.policies,
        records: result?.capabilityAudit || [],
      }, null, 2));
      await writeTrace(run.runDir, result?.steps || traceSteps);
    }

    await traceAppender.flush();
    setCanPause(false);
    setStopReason(generationStopReason);
    setLifecycleStatus('stopped');
    await patchMeta(run.runDir, {
      status: 'stopped', stopReason: generationStopReason, error,
      generationStoppedAt: new Date().toISOString(), ...meta,
    });

    // Model/agent completion is only a stop signal. Trust comes from this pass.
    setLifecycleStatus('validating');
    await patchMeta(run.runDir, { status: 'validating', validationStartedAt: new Date().toISOString() });
    let report;
    try {
      report = await FORGE.validate({
        projectHandle: run.projectHandle, projectDir,
        stack: runGame.targetStack || 'web', budgets: runBudgets,
        libraries: runGame.libraries,
        stopReason: generationStopReason, questMode: questCheckMode(runGame),
      });
    } catch (validationError) {
      report = {
        schemaVersion: 1, kind: 'validator', checkedAt: new Date().toISOString(),
        status: 'failed', issues: [{
          severity: 'error', code: 'validator_crash',
          message: validationError.message,
        }], screenshot: null,
      };
    }
    await writeValidation(run.runDir, report);
    if (report.screenshot) await writeRunArtifact(run.runDir, 'preview.png', report.screenshot);
    setValidation({ ...report, screenshot: undefined, screenshotCaptured: !!report.screenshot });
    setLifecycleStatus(report.status);
    await patchMeta(run.runDir, {
      status: report.status,
      validation: {
        status: report.status, checkedAt: report.checkedAt,
        issueCount: report.issues.length,
        errorCount: report.issues.filter(issue => issue.severity === 'error').length,
        warningCount: report.issues.filter(issue => issue.severity === 'warning').length,
        screenshot: !!report.screenshot,
      },
      validationFinishedAt: new Date().toISOString(),
    });

    setProjectHandle(run.projectHandle);
    setPreviewNonce(n => n + 1);
    setRunning(false);
    setIterationRequest(null);
    lease.finish();
  }, [game, backend, agentId, agentModel, modelId, providerId, allModels, maxTurns, imageAssets, visualInspection, playtestHook, buildOptions, budgets, iterationRequest, selectedRefIds]);

  /**
   * Heal the run on screen: copy its project into a fresh run and hand the
   * backend the failures the validator recorded.
   *
   * The copy is the point — the failed run keeps its files, trace and evidence
   * exactly as they were, so a heal that makes things worse costs nothing. It
   * is the Runs view's "Fix preview" without the trip through Runs, and without
   * the dialog, because at this moment the issues are already on screen.
   */
  const handleHeal = useCallback(async () => {
    const current = currentRunRef.current;
    if (!current || running) return;
    const meta = await readMeta(current.runDir).catch(() => null);
    const request = {
      kind: 'repair',
      gameSlug: current.gameSlug,
      sources: [{ gameSlug: current.gameSlug, runId: current.runId, meta: meta || {} }],
      // The on-screen report is the same object the run wrote, minus its
      // screenshot; `iterationTask` only reads `issues`.
      validation,
      requestedChange: '',
    };
    iterationOverrideRef.current = request;
    setIterationRequest(request);
    await handleRun();
  }, [running, validation, handleRun]);

  const handleImprove = useCallback(async () => {
    const current = currentRunRef.current;
    if (!current || running || !projectHandle) return;
    try {
      const meta = await readMeta(current.runDir);
      if (!meta) throw new Error('The saved run metadata is unavailable.');
      if (currentRunRef.current !== current) return;
      setImprovement({
        kind: 'improve', gameSlug: current.gameSlug, validation,
        sources: [{ ...current, meta, projectHandle }],
      });
    } catch (error) { setBuildError(`could not open improvements — ${error.message}`); }
  }, [running, projectHandle, validation]);

  const handlePause = useCallback(async () => {
    try {
      await runCoordinatorRef.current.pauseCurrent();
    } catch (e) {
      setBuildError(`could not pause this run — ${e.message}`);
    }
  }, []);
  const handleResume = useCallback(async () => {
    try {
      await runCoordinatorRef.current.resumeCurrent();
    } catch (e) {
      setBuildError(`could not resume this run — ${e.message}. Use Hard stop if it stays parked.`);
    }
  }, []);

  const handleCancel = useCallback(() => runCoordinatorRef.current.cancelCurrent(), []);
  const handleCancelAll = useCallback(() => runCoordinatorRef.current.cancelAll(), []);

  const handleRate = useCallback(async (n) => {
    setRating(n);
    const r = currentRunRef.current;
    if (r) { try { await updateMeta(r.gameSlug, r.runId, ratingPatch(n)); } catch (e) { console.warn(e); } }
  }, []);

  const handleStartBatch = useCallback(async (config) => {
    const batchId = await batchController.start({
      ...config,
      budgets: normalizeBudgets({ ...budgets, maxTurns: config.options.maxTurns }),
    });
    setShowBatch(false);
    setBatchFocus(batchId);
    setView('batches');
  }, [batchController.start, budgets]);

  const openBatch = useCallback(() => setShowBatch(true), []);

  // The tab title carries a running / paused batch, so a long batch can be
  // checked at a glance from another tab.
  useEffect(() => {
    const base = 'Game Forge V2';
    const live = batchController.running
      || batchController.batches.find(item => item.status === 'paused' && ['limit', 'breaker'].includes(item.pause?.reason));
    if (!live) { document.title = base; return; }
    const s = summarizeBatch(live);
    document.title = live.status === 'running'
      ? `▶ ${s.finished}/${s.total} · ${base}`
      : `⏸ limit · ${s.finished}/${s.total} · ${base}`;
  }, [batchController.running, batchController.batches]);

  const coachPolicy = { providerId, modelId };

  // One toolbar picker drives both executors: a CLI-agent row switches the
  // backend and records that agent's model, a provider row switches back.
  // One picker for in-app models and CLI agents; also repairs a CLI agent left
  // stored as the in-app provider, which the tool-calling build loop cannot drive.
  const handleExecutorChange = useExecutorSelection({
    backend, providerId, modelId, providerModels: allModels,
    setBackend, setAgentId, setAgentModels, setProviderId, setModelId,
  });

  const handleApiKeySave = useCallback((key) => {
    saveApiKey(key);
    setApiKeySet(hasApiKey());
    setShowApiKey(false);
    // A new key changes which OpenRouter models are reachable.
    loadModels();
  }, [loadModels]);

  // Consume a pending screenshot reference sent from Arcade Playtest Lab,
  // saving it straight into the matched game's visual reference catalogue.
  useEffect(() => {
    if (!hasRoot) return;
    const handoff = consumeReferenceHandoff();
    if (!handoff?.imageDataUrl) return;
    (async () => {
      try {
        const prompts = await getAllPrompts();
        const rawSlug = referenceSlugForGame(handoff.target?.itemId || handoff.title || '');
        const titleLower = String(handoff.title || '').toLowerCase();
        const matched = prompts.find(p => referenceSlugForGame(p) === rawSlug)
          || prompts.find(p => titleLower && titleLower.includes(String(p.title || '').toLowerCase()))
          || null;
        const targetGame = matched || game;
        const targetSlug = referenceSlugForGame(targetGame || handoff.target?.itemId || handoff.title || 'reference');
        if (!targetSlug) return;
        const saved = await addGameReference(targetSlug, {
          dataUrl: handoff.imageDataUrl,
          originalName: `${targetSlug}-capture.png`,
          label: handoff.title || 'Captured screenshot reference',
          role: 'gameplay',
          source: 'arcade-playtest-lab',
          gameTitle: targetGame?.title || handoff.title || targetSlug,
        });
        setRefVersion(v => v + 1);
        if (matched) {
          lastRefSlugRef.current = targetSlug;
          setGame(matched);
          setSelectedRefIds([saved.id]);
          setView('build');
        } else if (game && referenceSlugForGame(game) === targetSlug) {
          setSelectedRefIds(prev => (prev.includes(saved.id) ? prev : [...prev, saved.id]));
        }
      } catch (err) {
        console.warn('[game-forge-v2] reference handoff could not be imported:', err);
      }
    })();
  }, [hasRoot]);

  const activeModelObj = allModels.find(m => m.providerId === providerId && m.modelId === modelId);
  const activeModelSupportsImage = backend === 'agent'
    ? true
    : (activeModelObj ? modelModalities(activeModelObj).image !== false : true);

  // Consume a pending balance handoff sent from Arcade Playtest Lab so the user
  // lands directly in Build with an Improve iteration pre-populated.
  useEffect(() => {
    if (!hasRoot) return;
    const handoff = consumeBalanceHandoff();
    if (!handoff) return;
    (async () => {
      try {
        const { runDir, projectHandle: ph } = await getRunHandles(handoff.gameSlug, handoff.runId);
        const meta = (await readMeta(runDir)) || { gameTitle: handoff.title || handoff.gameSlug };
        handlePrepareIteration({
          kind: 'improve',
          gameSlug: handoff.gameSlug,
          requestedChange: handoff.requestedChange,
          sources: [{ gameSlug: handoff.gameSlug, runId: handoff.runId, meta, projectHandle: ph, runDir }],
        });
      } catch (err) {
        console.warn('[game-forge-v2] balance handoff could not open run:', err);
      }
    })();
  }, [hasRoot, handlePrepareIteration]);

  return html`
    <${Toolbar}
      theme=${theme} onToggleTheme=${() => setTheme(t => t === 'dark' ? 'light' : 'dark')}
      onHelp=${() => setShowHelp(true)}
      models=${allModels} providerId=${providerId} modelId=${modelId}
      backend=${backend} agentId=${agentId} agentModelId=${agentModel}
      onExecutorChange=${handleExecutorChange}
      hasApiKey=${apiKeySet} onApiKeyClick=${() => setShowApiKey(true)}
      modelsLoading=${modelsLoading}
      onProviderSettings=${() => setShowProviderSettings(true)}
      view=${view} onViewChange=${setView}
      directoryName=${rootName} onPickDirectory=${pickDirectory}
      onBatch=${openBatch}
      batchBadge=${batchController.running
        ? { kind: 'running', text: `${summarizeBatch(batchController.running).finished}/${batchController.running.items.length}` }
        : batchController.batches.some(item => item.status === 'paused' && ['limit', 'breaker'].includes(item.pause?.reason))
          ? { kind: 'limit', text: 'limit' } : null}
      recordingProps=${{
        appId: APP_ID,
        appTitle: 'Game Forge V2',
        appHandle,
        className: 'gf-btn btn-record-video',
        sourceArtefactId: () => currentRunRef.current?.runId || game?.id || null,
        metadata: () => ({
          route: view,
          view,
          gameId: game?.id || null,
          gameTitle: game?.title || null,
          runId: currentRunRef.current?.runId || null,
          lifecycleStatus,
          backend,
          providerId: providerId || null,
          modelId: modelId || null,
        }),
        onNeedDirectory: pickDirectory,
        onError: error => console.error('[game-forge-v2 recording]', error),
      }}
    />
    <div class="gf-body">
      ${view === 'library' && html`<${ForgeDemoStrip} appId=${APP_ID} noun="game" />`}
      ${view === 'library' && html`
        <${LibraryView}
          onBuild=${handleBuildFromLibrary}
          models=${allModels}
          providerId=${providerId}
          modelId=${modelId}
          modelsLoading=${modelsLoading}
          onProviderSettings=${() => setShowProviderSettings(true)}
          hasRoot=${hasRoot}
          onConnectRoot=${pickDirectory}
          onOpenRuns=${slug => { setRunsFocus(slug); setView('runs'); }}
          refVersion=${refVersion}
          onRefsChanged=${() => setRefVersion(v => v + 1)}
        />`}
      ${view === 'build' && html`
        <${BuildView}
          game=${game} running=${running} steps=${steps} telemetry=${telemetry} doneSummary=${doneSummary} buildError=${buildError}
          backend=${backend} agentId=${agentId} agentEvents=${agentEvents} agentLive=${agentLive}
          agentModel=${agentModel}
          onRun=${handleRun} onCancel=${handleCancel} onHeal=${handleHeal} onImprove=${handleImprove} maxTurns=${maxTurns} onMaxTurns=${setMaxTurns}
          activeRunCount=${activeRunCount} onCancelAll=${handleCancelAll}
          pauseState=${pauseState} pauseContext=${pauseContext} canPause=${canPause}
          onPause=${handlePause} onResume=${handleResume}
          imageAssets=${imageAssets} onImageAssets=${setImageAssets}
          visualInspection=${visualInspection} onVisualInspection=${setVisualInspection}
          playtestHook=${playtestHook} onPlaytestHook=${setPlaytestHook}
          selectedRefIds=${selectedRefIds} onSelectedRefIds=${setSelectedRefIds}
          refVersion=${refVersion} onRefsChanged=${() => setRefVersion(v => v + 1)}
          modelSupportsImage=${activeModelSupportsImage}
          runDir=${currentRunRef.current?.runDir || null}
          buildOptions=${buildOptions} onBuildOptions=${setBuildOptions}
          onRevisionControls=${controls => setIterationRequest(current => (current ? { ...current, controls } : current))}
          projectHandle=${projectHandle} previewNonce=${previewNonce}
          rating=${rating} onRate=${handleRate}
          coachPolicy=${coachPolicy} onOpenSettings=${() => setShowProviderSettings(true)} hasRoot=${hasRoot}
          lifecycleStatus=${lifecycleStatus} stopReason=${stopReason} validation=${validation}
          budgets=${budgets} budgetState=${budgetState}
          iterationRequest=${iterationRequest}
          domainAdapter=${DOMAIN_ADAPTER}
          briefProviderId=${providerId} briefModelId=${modelId}
          briefModelDisplayLabel=${allModels.find(model => model.providerId === providerId && model.modelId === modelId)?.displayLabel}
          onBriefChange=${setGame}
          onSaveBriefVariant=${addUserPrompt}
          onSaveBriefVersion=${value => updateUserPrompt(game.id, value)}
          onBudgets=${next => {
            const saved = saveBudgets(next);
            setBudgets(saved);
            setMaxTurns(saved.maxTurns);
          }} />`}
      ${terminalRun && terminalOpen && html`<${TerminalDialog} projectDir=${terminalRun.projectDir} title=${terminalRun.title}
        onStarted=${(session) => setTerminalRun(t => (t ? { ...t, sessionId: session.id } : t))}
        onClose=${() => setTerminalOpen(false)} />`}
      ${terminalRun && !terminalOpen && html`
        <button class="gf-btn gf-terminal-reopen" onClick=${() => setTerminalOpen(true)} title="The copy's terminal (its session may still be running)">
          <i class="fas fa-terminal"></i> Terminal: ${terminalRun.title}</button>`}
      ${view === 'runs' && html`<${RunsView} domainAdapter=${DOMAIN_ADAPTER} onIterate=${handlePrepareIteration}
        suggestionOptions=${{ backend, agentId, agentModel, providerId, modelId }}
        focusGameSlug=${runsFocus} onFocusHandled=${() => setRunsFocus(null)} />`}
      ${view === 'matrix' && html`<${MatrixView} domainAdapter=${DOMAIN_ADAPTER} onBuild=${handleBuildFromLibrary} />`}
      ${view === 'batches' && html`<${BatchesView}
        controller=${batchController}
        focusBatchId=${batchFocus}
        onNewBatch=${openBatch}
        onOpenRun=${(slug, runId) => { setRunsFocus({ slug, runId }); setView('runs'); }} />`}
    </div>
    ${improvement && html`<${IterationDialog}
      kind="improve" sources=${improvement.sources} validation=${improvement.validation}
      game=${game}
      hasRoot=${hasRoot}
      selectedRefIds=${selectedRefIds}
      onSelectedRefIds=${setSelectedRefIds}
      refVersion=${refVersion}
      onRefsChanged=${() => setRefVersion(v => v + 1)}
      modelSupportsImage=${activeModelSupportsImage}
      suggestionOptions=${{ backend, agentId, agentModel, providerId, modelId }}
      submitLabel="Fork & improve"
      onClose=${() => setImprovement(null)}
      onSubmit=${(requestedChange, nextRefIds) => {
        const request = { ...improvement, requestedChange };
        iterationOverrideRef.current = request;
        if (Array.isArray(nextRefIds)) {
          selectedRefOverrideRef.current = nextRefIds;
          setSelectedRefIds(nextRefIds);
        }
        setImprovement(null);
        setIterationRequest(request);
        handleRun();
      }} />`}
    ${showBatch && html`
      <${BatchDialog}
        modelName=${allModels.find(m => m.providerId === providerId && m.modelId === modelId)?.name}
        modelId=${modelId}
        providerId=${providerId}
        initialBackend=${backend}
        initialAgentId=${agentId}
        initialAgentModel=${agentModel}
        initialBuildOptions=${buildOptions}
        busy=${!!batchController.runningId}
        onStart=${handleStartBatch}
        onClose=${() => setShowBatch(false)} />`}
    ${showApiKey && html`
      <${ApiKeyDialog}
        currentKey=${getApiKey()}
        onSave=${handleApiKeySave}
        onClose=${() => setShowApiKey(false)} />`}
    ${showHelp && html`<${HelpDialog} src="./HELP.md" title="Game Forge V2 — Help" onClose=${() => setShowHelp(false)} />`}
    ${showProviderSettings && html`<${ProviderSettingsDialog} onClose=${() => { setShowProviderSettings(false); loadModels(); }} />`}
  `;
}

render(html`<${App} />`, document.getElementById('app'));
// Spec 340: live phase chip (Starting / Thinking / Writing) for any model call in flight.
mountGenerationStatus();
// Showcase: #/showcase/<id> plays a published run over the app (public site).
mountShowcasePlayer({ appTitle: 'Game Forge' });
