import { html } from 'htm/preact';
import { useState, useEffect, useMemo } from 'preact/hooks';
import {
  listGames, listRuns, getProjectHandle, readValidation, updateMeta, writeRunArtifact,
} from '../services/runStore.js';
import { GamePreview } from './GamePreview.js';
import { AGENTS } from '../services/agentBackend.js';
import { evaluationAverage } from '../services/projectWorkbench.js';
import { ProjectBrowserDialog } from './ProjectBrowserDialog.js';
import { ProjectDiffDialog } from './ProjectDiffDialog.js';
import { EvaluationDialog } from './EvaluationDialog.js';
import { IterationDialog } from './IterationDialog.js';
import { PortDialog } from './PortDialog.js';
import { DesktopExportDialog } from './DesktopExportDialog.js';
import { SoundPanel } from './SoundPanel.js';
import { QuestEvidence } from './QuestEvidence.js';
import { questCheckMode, runQuestCheck } from '../services/questCheck.js';
import { readProjectManifest } from '../services/previewAdapters.js';
import { HtmlDownloadDialog, describeZip, downloadRunsZip } from './HtmlDownloadDialog.js';
import { PromoteToStudioButton } from '../../shared/game-refinement/components/PromoteToStudioButton.js';
import { canPromoteRun } from '../../shared/game-refinement/contracts/promotion.js';
import { promoteRunToStudio } from '../services/promotion.js';
import { loadAllRuns } from '../services/variantMatrix.js';
import {
  GAME_SORTS, runSorts, sortRuns, filterRuns, summarizeGames, sortGames, filterGames,
  runStartedAt, formatRunDate, fullRunDate,
} from '../services/runSorting.js';

// The chosen orders survive a reload; they are view preferences, not run data.
const PREF_KEYS = {
  gameSort: 'game-forge-v2-runs-game-sort',
  runSort: 'game-forge-v2-runs-run-sort',
  scope: 'game-forge-v2-runs-scope',
};
function usePref(key, fallback) {
  const [value, setValue] = useState(() => {
    try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
  });
  const set = next => {
    setValue(next);
    try { localStorage.setItem(key, next); } catch { /* private mode */ }
  };
  return [value, set];
}

export function runLabel(meta = {}) {
  if (meta.backend === 'agent' || meta.agent) {
    const id = meta.agent || meta.telemetry?.agent;
    const label = AGENTS.find(agent => agent.id === id)?.label || id || 'agent';
    const model = meta.agentModel || meta.telemetry?.model;
    return model ? `${label} · ${model}` : label;
  }
  return meta.modelName || meta.modelId || 'unknown model';
}

export function RunsView({ domainAdapter, onIterate, suggestionOptions, focusGameSlug = null, onFocusHandled }) {
  const [games, setGames] = useState([]);
  const [game, setGame] = useState(null);
  const [runs, setRuns] = useState([]);
  const [selected, setSelected] = useState([]);
  const [browser, setBrowser] = useState(null);
  const [showDiff, setShowDiff] = useState(false);
  const [evaluate, setEvaluate] = useState(null);
  const [iteration, setIteration] = useState(null);
  const [portRun, setPortRun] = useState(null);
  const [htmlRun, setHtmlRun] = useState(null);
  const [desktopRun, setDesktopRun] = useState(null);
  const [soundRun, setSoundRun] = useState(null);
  // The last on-demand Quest 3 check: { runId, busy, quest?, error? }.
  const [questRun, setQuestRun] = useState(null);
  const [zipState, setZipState] = useState(null); // { busy, text }
  const [gameSort, setGameSort] = usePref(PREF_KEYS.gameSort, 'latest');
  const [runSort, setRunSort] = usePref(PREF_KEYS.runSort, 'newest');
  const [scope, setScope] = usePref(PREF_KEYS.scope, 'games');
  const [gameQuery, setGameQuery] = useState('');
  const [runQuery, setRunQuery] = useState('');
  // Every run's forge.json, read only when a view needs it (All runs, or a
  // game order that depends on stars / status). ~1k runs take a moment.
  const [allRuns, setAllRuns] = useState(null);
  const [loadingAll, setLoadingAll] = useState(false);

  useEffect(() => { listGames().then(setGames); }, []);

  const needsAll = !game && (scope === 'all' || GAME_SORTS.find(item => item.id === gameSort)?.needsDetails);
  useEffect(() => {
    if (!needsAll || allRuns || loadingAll) return;
    setLoadingAll(true);
    loadAllRuns().then(setAllRuns).catch(() => setAllRuns([])).finally(() => setLoadingAll(false));
  }, [needsAll]);

  const titles = useMemo(() => {
    const map = new Map();
    for (const run of allRuns || []) {
      const title = run.meta?.taskTitle || run.meta?.gameTitle;
      if (title && !map.has(run.gameSlug)) map.set(run.gameSlug, title);
    }
    return map;
  }, [allRuns]);
  const sortOptions = {
    labelOf: run => runLabel(run.meta || {}),
    titleOf: run => titles.get(run.gameSlug) || run.meta?.taskTitle || run.gameSlug,
  };

  const openGame = async (slug, focusRunId = null) => {
    setGame(slug); setSelected([]); setRunQuery('');
    const list = (await listRuns(slug)).map(run => ({ ...run, gameSlug: slug }));
    setRuns(list);
    const focus = focusRunId && list.find(run => run.runId === focusRunId);
    if (focus) {
      const { projectHandle, runDir } = await getProjectHandle(slug, focus.runId);
      setSelected([{ runId: focus.runId, projectHandle, runDir, meta: focus.meta, gameSlug: slug }]);
    }
  };

  // Arriving from a Library run-count badge: open that game straight away, then
  // release the focus so a later manual "← Games" is not yanked back here.
  // A Batches row passes { slug, runId } to open that exact run.
  useEffect(() => {
    if (!focusGameSlug) return;
    const focus = typeof focusGameSlug === 'string' ? { slug: focusGameSlug } : focusGameSlug;
    openGame(focus.slug, focus.runId || null).finally(() => onFocusHandled?.());
  }, [focusGameSlug]);

  const toggleRun = async run => {
    if (selected.find(item => item.runId === run.runId)) {
      setSelected(selected.filter(item => item.runId !== run.runId));
      return;
    }
    const { projectHandle, runDir } = await getProjectHandle(game, run.runId);
    const next = [...selected, {
      runId: run.runId, projectHandle, runDir, meta: run.meta, gameSlug: game,
    }].slice(-2);
    setSelected(next);
  };

  const rate = async (runId, rating, slug = game) => {
    await updateMeta(slug, runId, { rating });
    patchRun(runId, { rating });
  };

  const saveEvaluation = async value => {
    await updateMeta(game, evaluate.runId, { evaluation: value });
    patchRun(evaluate.runId, { evaluation: value });
    setEvaluate(null);
  };

  const patchRun = (runId, patch) => {
    setRuns(current => current.map(run => run.runId === runId
      ? { ...run, meta: { ...run.meta, ...patch } } : run));
    setAllRuns(current => current && current.map(run => run.runId === runId
      ? { ...run, meta: { ...run.meta, ...patch } } : run));
    setSelected(current => current.map(run => run.runId === runId
      ? { ...run, meta: { ...run.meta, ...patch } } : run));
  };

  const openIteration = async kind => {
    const sources = kind === 'merge' ? selected.slice(0, 2) : selected.slice(0, 1);
    if (!sources.length || (kind === 'merge' && sources.length !== 2)) return;
    const validation = ['repair', 'improve', 'sound'].includes(kind) ? await readValidation(sources[0].runDir) : null;
    // Problems a Quest 3 check just found go along with a fix, and the fixed
    // copy is then asked for (and checked for) Quest 3 play.
    const found = ['repair', 'improve'].includes(kind) && questRun?.runId === sources[0].runId ? questRun.quest?.issues || [] : [];
    if (!found.length) { setIteration({ kind, sources, validation }); return; }
    const earlier = (validation?.issues || []).filter(item => !/^(xr|quest)_/.test(item.code || ''));
    setIteration({
      kind, sources, controls: { quest: true },
      validation: { ...validation, issues: [...earlier, ...found] },
    });
  };

  // Play a saved run on the simulated Quest 3. The run's own files and
  // validation are left alone; each check is saved beside them under its time.
  const checkQuest = async run => {
    setQuestRun({ runId: run.runId, busy: true });
    try {
      const { manifest } = await readProjectManifest(run.projectHandle, { stack: 'web' });
      const quest = await runQuestCheck(run.projectHandle, { mode: questCheckMode(run.meta) || 'option', manifest });
      if (run.runDir) {
        await writeRunArtifact(run.runDir, `quest-check-${quest.checkedAt.replace(/[:.]/g, '-')}.json`, JSON.stringify(quest, null, 2));
      }
      setQuestRun(current => (current?.runId === run.runId ? { runId: run.runId, quest } : current));
    } catch (error) {
      setQuestRun(current => (current?.runId === run.runId ? { runId: run.runId, error: error.message } : current));
    }
  };

  const prepareIteration = instruction => {
    const request = {
      kind: iteration.kind,
      gameSlug: game,
      sources: iteration.sources.map(source => ({
        gameSlug: game, runId: source.runId, meta: source.meta,
      })),
      validation: iteration.validation,
      ...(iteration.controls ? { controls: iteration.controls } : {}),
      requestedChange: instruction,
      forceBackend: iteration.kind === 'agent' ? 'agent' : null,
    };
    setIteration(null);
    onIterate?.(request);
  };

  // Every run in view (the filter applies) as named HTML files in one ZIP.
  const zipRuns = async (list, zipName) => {
    if (!list.length || zipState?.busy) return;
    setZipState({ busy: true, text: 'Choose where to save the ZIP…' });
    try {
      const result = await downloadRunsZip(list.map(run => ({ gameSlug: run.gameSlug || game, runId: run.runId, meta: run.meta })), {
        zipName, labelOf: runLabel, source: { gameSlug: game, runs: list.length },
        onProgress: (n, total) => setZipState({ busy: true, text: `Packing run ${n} of ${total}…` }),
      });
      setZipState(result ? { busy: false, text: describeZip(result) } : null);
    } catch (error) {
      setZipState({ busy: false, text: `ZIP failed: ${error.message}` });
    }
  };

  if (!game) {
    const totalRuns = games.reduce((sum, item) => sum + item.runs, 0);
    const gameRows = scope === 'games'
      ? sortGames(filterGames(summarizeGames(games, allRuns), gameQuery), gameSort)
      : [];
    const flatRuns = scope === 'all' && allRuns
      ? sortRuns(filterRuns(allRuns, gameQuery, sortOptions), runSort, sortOptions)
      : [];
    const gameSortNeedsAll = GAME_SORTS.find(item => item.id === gameSort)?.needsDetails;
    return html`
      <div class="gf-runs">
        <div class="gf-runs-head">
          <h2>Past builds</h2>
          <span class="gf-hint">${games.length} game${games.length === 1 ? '' : 's'} · ${totalRuns} run${totalRuns === 1 ? '' : 's'}</span>
        </div>
        ${games.length === 0 && html`<div class="gf-empty">No builds yet. Build a game from the Library.</div>`}
        ${games.length > 0 && html`
          <div class="gf-run-sortbar">
            <div class="gf-run-scope" role="group" aria-label="List by">
              <button class=${`gf-chip ${scope === 'games' ? 'active' : ''}`} onClick=${() => setScope('games')}><i class="fas fa-gamepad"></i> By game</button>
              <button class=${`gf-chip ${scope === 'all' ? 'active' : ''}`} onClick=${() => setScope('all')}><i class="fas fa-list"></i> All runs</button>
            </div>
            <input class="gf-search" type="search" placeholder=${scope === 'all' ? 'Filter by game, model, status…' : 'Filter games…'}
              value=${gameQuery} onInput=${event => setGameQuery(event.target.value)} />
            <label class="gf-run-sort">Sort
              ${scope === 'games'
                ? html`<select value=${gameSort} onChange=${event => setGameSort(event.target.value)}>
                    ${GAME_SORTS.map(item => html`<option value=${item.id}>${item.label}</option>`)}
                  </select>`
                : html`<select value=${runSort} onChange=${event => setRunSort(event.target.value)}>
                    ${runSorts().map(item => html`<option value=${item.id}>${item.label}</option>`)}
                  </select>`}
            </label>
          </div>`}
        ${loadingAll && html`<div class="gf-hint gf-run-loading"><i class="fas fa-spinner fa-spin"></i> Reading ${totalRuns} runs for stars and status…</div>`}
        ${scope === 'games' && html`
          <div class="gf-runlist">
            ${gameRows.map(item => html`
              <button class="gf-runrow" key=${item.slug} onClick=${() => openGame(item.slug)}>
                <span class="gf-run-title">${item.title || item.slug}</span>
                <span class="gf-run-meta">${item.runs} run${item.runs === 1 ? '' : 's'}</span>
                ${item.passed > 0 && html`<span class="gf-run-meta status-passed-text">${item.passed} passed</span>`}
                ${item.bestRating > 0 && html`<span class="gf-run-meta gf-run-best"><i class="fas fa-star"></i> ${item.bestRating}</span>`}
                <span class="gf-run-date" title=${item.latestAt ? `Latest run ${fullRunDate(item.latestAt)}` : ''}>
                  ${item.latestAt ? `latest ${formatRunDate(item.latestAt)}` : 'no date'}
                </span>
                <i class="fas fa-chevron-right"></i>
              </button>`)}
            ${gameRows.length === 0 && games.length > 0 && html`<div class="gf-empty">No games match “${gameQuery}”.</div>`}
            ${gameSortNeedsAll && !allRuns && !loadingAll && html`<div class="gf-hint">Run details unavailable.</div>`}
          </div>`}
        ${scope === 'all' && allRuns && html`
          <div class="gf-runlist">
            ${flatRuns.map(run => {
              const meta = run.meta || {};
              const rubric = evaluationAverage(meta.evaluation);
              const at = runStartedAt(run);
              return html`
                <div class="gf-runrow gf-runrow-flat" key=${`${run.gameSlug}/${run.runId}`} onClick=${() => openGame(run.gameSlug, run.runId)}>
                  <span class="gf-run-date" title=${fullRunDate(at)}>${formatRunDate(at)}</span>
                  <span class="gf-run-title">${sortOptions.titleOf(run)}</span>
                  <span class="gf-run-meta">${runLabel(meta)}</span>
                  <span class=${`gf-run-status status-${meta.status || 'legacy'}`}>${meta.status || 'legacy'}</span>
                  ${rubric != null && html`<span class="gf-run-meta"><i class="fas fa-clipboard-check"></i> ${rubric.toFixed(1)}/5</span>`}
                  <${Stars} rating=${meta.rating || 0} onRate=${value => rate(run.runId, value, run.gameSlug)} />
                </div>`;
            })}
            ${flatRuns.length === 0 && html`<div class="gf-empty">No runs match “${gameQuery}”.</div>`}
          </div>`}
      </div>`;
  }

  // "Game A–Z" only means something across games; inside one it reads as Newest.
  const inGameSort = runSort === 'game' ? 'newest' : runSort;
  const shownRuns = sortRuns(filterRuns(runs, runQuery, sortOptions), inGameSort, sortOptions);

  const one = selected.length === 1;
  const two = selected.length === 2;
  return html`
    <div class="gf-runs">
      <div class="gf-runs-head">
        <button class="gf-btn" onClick=${() => { setGame(null); setSelected([]); }}><i class="fas fa-arrow-left"></i> Games</button>
        <h2>${game}</h2>
        <span class="gf-hint">Select up to 2 runs to inspect, compare, or iterate</span>
        <span class="gf-run-action-spacer"></span>
        <button class="gf-btn" disabled=${!shownRuns.length || zipState?.busy}
          onClick=${() => zipRuns(shownRuns, `${game}-html`)}
          title="Every run listed here as its own named HTML file, in one ZIP (the filter applies)">
          <i class=${`fas ${zipState?.busy ? 'fa-spinner fa-spin' : 'fa-file-zipper'}`}></i> Download ${shownRuns.length === runs.length ? 'all' : shownRuns.length} as HTML ZIP
        </button>
      </div>
      ${zipState && html`<div class="gf-hint gf-zip-status" role="status">${zipState.text}
        ${!zipState.busy && html`<button class="gf-icon-btn" title="Dismiss" onClick=${() => setZipState(null)}><i class="fas fa-xmark"></i></button>`}</div>`}
      <div class="gf-run-sortbar">
        <input class="gf-search" type="search" placeholder="Filter runs by model, status…"
          value=${runQuery} onInput=${event => setRunQuery(event.target.value)} />
        <label class="gf-run-sort">Sort
          <select value=${inGameSort} onChange=${event => setRunSort(event.target.value)}>
            ${runSorts().filter(item => item.id !== 'game').map(item => html`<option value=${item.id}>${item.label}</option>`)}
          </select>
        </label>
        <span class="gf-hint">${shownRuns.length} of ${runs.length}</span>
      </div>
      <div class="gf-run-actions">
        <button class="gf-btn" disabled=${!one} onClick=${() => openIteration('fork')}><i class="fas fa-code-branch"></i> Fork</button>
        <button class="gf-btn" disabled=${!one} onClick=${() => openIteration('improve')}><i class="fas fa-wand-magic-sparkles"></i> Improve</button>
        <button class="gf-btn" disabled=${!one} onClick=${() => openIteration('repair')}><i class="fas fa-screwdriver-wrench"></i> Fix preview</button>
        <button class="gf-btn" disabled=${!one} onClick=${() => openIteration('continue')}><i class="fas fa-forward"></i> Continue</button>
        <button class="gf-btn" disabled=${!one} onClick=${() => openIteration('sound')}
          title="A new run with music and sound effects added or improved; the gameplay is left alone"><i class="fas fa-music"></i> Sound pass</button>
        <button class="gf-btn" disabled=${!two} onClick=${() => openIteration('merge')}><i class="fas fa-code-merge"></i> Merge ideas</button>
        ${one && String(selected[0].meta?.targetStack || 'web').toLowerCase() === 'web' && html`
          <button class="gf-btn" disabled=${!!questRun?.busy} onClick=${() => checkQuest(selected[0])}
            title="Play this run on a simulated Quest 3: does it enter VR, draw a picture for each eye and leave again? Takes a few seconds; the run is not changed.">
            <i class=${`fas ${questRun?.busy ? 'fa-spinner fa-spin' : 'fa-vr-cardboard'}`}></i> Quest 3 check</button>`}
        <span class="gf-run-action-spacer"></span>
        <button class="gf-btn" disabled=${!one} onClick=${() => setPortRun(selected[0])}><i class="fas fa-box-open"></i> Bundle / Port</button>
        <${PromoteToStudioButton}
          run=${one ? selected[0] : null}
          disabled=${!one || !canPromoteRun(selected[0]?.meta).allowed}
          onPromote=${({ run, title }) => promoteRunToStudio({ gameSlug: game, run, title })}
        />
        <button class="gf-btn" disabled=${!one} onClick=${() => setHtmlRun(selected[0])}
          title="This run as one HTML file, under a name you choose"><i class="fas fa-file-code"></i> Download HTML</button>
        <button class="gf-btn" disabled=${!one} onClick=${() => setBrowser(selected[0])}><i class="fas fa-folder-tree"></i> Files / ZIP</button>
        ${one && String(selected[0].meta?.targetStack || '').toLowerCase() === 'c' && html`
          <button class="gf-btn" onClick=${() => setSoundRun(selected[0])}
            title="Listen to this game's songs and effects, remake one with the model, put them in the Sound Bank"><i class="fas fa-headphones"></i> Sounds</button>`}
        ${one && String(selected[0].meta?.targetStack || '').toLowerCase() === 'c' && html`
          <button class="gf-btn" onClick=${() => setDesktopRun(selected[0])}
            title="Build this C game as a Windows .exe or a Linux program (needs serve.py)"><i class="fas fa-desktop"></i> Windows / Linux</button>`}
        <button class="gf-btn" disabled=${!two} onClick=${() => setShowDiff(true)}><i class="fas fa-code-compare"></i> Diff</button>
        <button class="gf-btn" disabled=${!one} onClick=${() => setEvaluate(selected[0])}><i class="fas fa-clipboard-check"></i> Evaluate</button>
        <button class="gf-btn" disabled=${!one} onClick=${() => openIteration('agent')}><i class="fas fa-robot"></i> Open in agent</button>
        <button class="gf-btn" disabled=${!one}
          title="Work on a copy of this run in a real terminal: Claude Code, Codex, Antigravity or a shell (Agent Terminal). The run itself is never changed; the copy is checked when the session ends."
          onClick=${() => onIterate?.({
            kind: 'fork', gameSlug: game, openTerminal: true, requestedChange: 'Edited in Agent Terminal',
            sources: [{ gameSlug: game, runId: selected[0].runId, meta: selected[0].meta }], validation: null, forceBackend: null,
          })}><i class="fas fa-terminal"></i> Terminal</button>
      </div>
      ${one && questRun?.runId === selected[0].runId && (questRun.quest || questRun.error) && html`
        ${questRun.error
          ? html`<div class="gf-warn"><i class="fas fa-triangle-exclamation"></i> The Quest 3 check failed to run: ${questRun.error}</div>`
          : html`<${QuestEvidence} quest=${questRun.quest} showIssues=${true} />`}
        ${questRun.quest?.issues?.length > 0 && html`<div class="gf-hint">Fix preview or Improve will pass these on to the model.</div>`}`}
      <div class="gf-compare-layout">
        <div class="gf-runlist gf-runlist-narrow">
          ${shownRuns.map(run => {
            const on = !!selected.find(item => item.runId === run.runId);
            const meta = run.meta || {};
            const rubric = evaluationAverage(meta.evaluation);
            const at = runStartedAt(run);
            return html`
              <div class=${`gf-runrow ${on ? 'active' : ''}`} key=${run.runId} onClick=${() => toggleRun(run)}>
                <div class="gf-run-date" title=${fullRunDate(at)}><i class="far fa-clock"></i> ${formatRunDate(at)}</div>
                <div class="gf-run-title">${runLabel(meta)}</div>
                <span class=${`gf-run-status status-${meta.status || 'legacy'}`}>${meta.status || 'legacy'}</span>
                <div class="gf-run-meta">
                  ${meta.telemetry
                    ? html`${meta.telemetry.filesWritten ?? meta.telemetry.files ?? 0} files · ${Math.round((meta.telemetry.elapsedMs || 0) / 1000)}s${meta.telemetry.turns != null ? ` · ${meta.telemetry.turns} turns` : ''}`
                    : run.runId}
                </div>
                ${meta.parentRunId && html`<div class="gf-lineage"><i class="fas fa-code-branch"></i> ${meta.iterationKind || 'fork'} from ${meta.parentRunId}</div>`}
                ${meta.referenceImages?.length > 0 && html`
                  <div class="gf-run-refs" title=${meta.referenceImages.map(r => r.label || r.originalName || r.filename).join(', ')}>
                    <i class="fas fa-images"></i> ${meta.referenceImages.length} visual guide${meta.referenceImages.length === 1 ? '' : 's'}
                  </div>`}
                ${rubric != null && html`<div class="gf-rubric-average"><i class="fas fa-clipboard-check"></i> ${rubric.toFixed(1)}/5 rubric</div>`}
                <${Stars} rating=${meta.rating || 0} onRate=${value => rate(run.runId, value)} />
              </div>`;
          })}
        </div>
        <div class=${`gf-compare-panes ${selected.length === 2 ? 'two' : ''}`}>
          ${selected.map(item => html`
            <div class="gf-compare-pane" key=${item.runId}>
              <div class="gf-pane-label">${item.meta ? runLabel(item.meta) : item.runId}</div>
              <${GamePreview} projectHandle=${item.projectHandle} nonce=${item.runId} stack=${item.meta?.targetStack} domainAdapter=${domainAdapter} />
            </div>`)}
          ${selected.length === 0 && html`<div class="gf-preview-msg">Pick a run on the left to preview it.</div>`}
        </div>
      </div>
      ${browser && html`<${ProjectBrowserDialog} projectHandle=${browser.projectHandle}
        title=${browser.meta?.gameTitle || game} runId=${browser.runId} onClose=${() => setBrowser(null)} />`}
      ${showDiff && two && html`<${ProjectDiffDialog} left=${selected[0]} right=${selected[1]} onClose=${() => setShowDiff(false)} />`}
      ${evaluate && html`<${EvaluationDialog} value=${evaluate.meta?.evaluation}
        title=${evaluate.runId} criteria=${domainAdapter?.evaluationRubric}
        onSave=${saveEvaluation} onClose=${() => setEvaluate(null)} />`}
      ${iteration && html`<${IterationDialog} kind=${iteration.kind} sources=${iteration.sources}
        suggestionOptions=${suggestionOptions}
        validation=${iteration.validation} onSubmit=${prepareIteration} onClose=${() => setIteration(null)} />`}
      ${htmlRun && html`<${HtmlDownloadDialog} run=${htmlRun}
        title=${htmlRun.meta?.taskTitle || htmlRun.meta?.gameTitle || game} label=${runLabel(htmlRun.meta || {})}
        onOpenFiles=${() => { setBrowser(htmlRun); setHtmlRun(null); }}
        onClose=${() => setHtmlRun(null)} />`}
      ${portRun && html`<${PortDialog} gameSlug=${game} run=${portRun} onClose=${() => setPortRun(null)} />`}
      ${soundRun && html`<${SoundPanel} run=${{ ...soundRun, gameSlug: soundRun.gameSlug || game }}
        title=${soundRun.meta?.taskTitle || soundRun.meta?.gameTitle || game} suggestionOptions=${suggestionOptions}
        onClose=${() => setSoundRun(null)}
        onSaveAsRun=${({ overrides, note }) => {
          const source = soundRun;
          setSoundRun(null);
          onIterate?.({
            kind: 'fork', gameSlug: game, overrides, requestedChange: note,
            sources: [{ gameSlug: game, runId: source.runId, meta: source.meta }], validation: null, forceBackend: null,
          });
        }} />`}
      ${desktopRun && html`<${DesktopExportDialog} run=${{ ...desktopRun, gameSlug: desktopRun.gameSlug || game }}
        title=${desktopRun.meta?.taskTitle || desktopRun.meta?.gameTitle || game} onClose=${() => setDesktopRun(null)} />`}
    </div>`;
}

function Stars({ rating, onRate }) {
  return html`<div class="gf-stars" onClick=${event => event.stopPropagation()}>
    ${[1, 2, 3, 4, 5].map(value => html`
      <i class=${`fa-star ${value <= rating ? 'fas on' : 'far'}`} onClick=${() => onRate(value)}></i>`)}
  </div>`;
}
