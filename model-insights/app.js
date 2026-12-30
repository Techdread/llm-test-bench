import { html, render } from 'htm/preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { getRoot, connectRoot, pickDataFolder } from '../shared/services/data-root-manager.js';
import { HelpDialog } from '../shared/components/HelpDialog.js';
import { AICoachPanel } from '../shared/components/AICoachPanel.js';
import { Toolbar } from './components/Toolbar.js';
import { FilterBar } from './components/FilterBar.js';
import { OverviewView } from './components/OverviewView.js';
import { PlayView } from './components/PlayView.js';
import { CompareView } from './components/CompareView.js';
import { ModelsView } from './components/ModelsView.js';
import { ExportDialog } from './components/ExportDialog.js';
import {
  scanAllApps,
  loadArtefactPayload,
  loadArtefactThinking,
  saveArtefactRating,
} from './services/scanner.js';
import { facetOptions, filterRecords, isStopped } from './services/analytics.js';
import { insightsApps } from './services/apps.js';
import { SNAPSHOT_MIN_SAMPLE, loadSnapshot, showcaseFrameSrc } from './services/snapshot.js';
import { isPublicDistribution } from '../shared/services/distribution.js';
import { listShowcaseItems } from '../shared/services/showcase.js';
import { SnapshotBanner } from './components/SnapshotBanner.js';
import { computeQuality } from './services/normalize.js';
import { buildNotebookCells } from './services/exportNotebook.js';
import { COACH_SYSTEM_PROMPT, buildCoachContext } from './services/coachContext.js';

const APP_ID = 'model-insights';
// The public site opens on a bundled snapshot of real results, because a visitor
// has no data folder; "Your results" switches to their own.
const WEB_EDITION = isPublicDistribution();
const APPS = insightsApps({ web: WEB_EDITION });
const THEME_KEY = 'model-insights-theme';

const DEFAULT_FILTERS = Object.freeze({
  appId: 'all',
  model: 'all',
  providerType: 'all',
  machine: 'all',
  days: 0,
  promptSet: 'all',
  ratedOnly: false,
  thoughtOnly: false,
  issuesOnly: false,
  showStopped: false,
  search: '',
});

function parseHash() {
  const raw = (window.location.hash || '#/overview').replace(/^#\/?/, '');
  const [name, ...rest] = raw.split('/');
  const valid = ['overview', 'play', 'compare', 'models'];
  return {
    view: valid.includes(name) ? name : 'overview',
    param: rest.length ? decodeURIComponent(rest.join('/')) : '',
  };
}

function getInitialTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY) || localStorage.getItem('devtools-hub-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* ignore */ }
  return 'dark';
}

export function App({ initialRoot = null, initialRecords = null, customLoaders = null } = {}) {
  const [theme, setTheme] = useState(getInitialTheme);
  const [route, setRoute] = useState(parseHash);
  const [rootHandle, setRootHandle] = useState(initialRoot);
  const [records, setRecords] = useState(initialRecords || []);
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(null);
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [selectedUid, setSelectedUid] = useState('');
  const [compareKey, setCompareKey] = useState('');
  const [coachOpen, setCoachOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [exportTarget, setExportTarget] = useState(null); // { record, payload }
  const [toasts, setToasts] = useState([]);
  const scanGenRef = useRef(0);
  const [source, setSource] = useState(WEB_EDITION && !initialRecords ? 'snapshot' : 'own');
  const snapshotRef = useRef(null);
  const [snapshot, setSnapshot] = useState(null); // { records, about, generatedAt }
  const showingSnapshot = source === 'snapshot';

  const addToast = useCallback((message, type = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts(prev => [...prev.slice(-3), { id, message, type }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 3200);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* ignore */ }
  }, [theme]);

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const navigate = useCallback((view, param = '') => {
    const next = param ? `#/${view}/${encodeURIComponent(param)}` : `#/${view}`;
    setRoute({ view, param });
    if (window.location.hash !== next) window.location.hash = next;
  }, []);

  const runScan = useCallback(async (handle) => {
    if (!handle) return;
    const gen = ++scanGenRef.current;
    setScanning(true);
    setScanProgress({ doneApps: 0, totalApps: APPS.length });
    try {
      const result = await scanAllApps(handle, {
        apps: APPS,
        includeTelemetryJoin: !WEB_EDITION,
        onProgress: (prog) => {
          if (scanGenRef.current !== gen) return;
          setScanProgress({ doneApps: prog.doneApps, totalApps: prog.totalApps });
          setRecords(prog.records);
        },
      });
      if (scanGenRef.current !== gen) return;
      setRecords(result.records);
      if (result.telemetryJoined > 0) {
        addToast(`Scanned ${result.records.length.toLocaleString()} artefacts (${result.telemetryJoined} enriched via Observatory)`, 'success');
      }
    } catch (err) {
      if (scanGenRef.current === gen) addToast(`Scan failed: ${err.message}`, 'error');
    } finally {
      if (scanGenRef.current === gen) setScanning(false);
    }
  }, [addToast]);

  // Connect existing data root on startup (unless injected by a test harness).
  useEffect(() => {
    if (initialRecords || initialRoot || WEB_EDITION) return;
    (async () => {
      try {
        const root = await getRoot();
        if (root) {
          setRootHandle(root);
          runScan(root);
        }
      } catch { /* no connected root yet */ }
    })();
  }, [initialRecords, initialRoot, runScan]);

  const showSnapshot = useCallback(async () => {
    scanGenRef.current++; // a scan still running must not write over this
    setScanning(false);
    setSource('snapshot');
    setFilters(DEFAULT_FILTERS);
    setSelectedUid('');
    try {
      snapshotRef.current ||= loadSnapshot();
      const loaded = await snapshotRef.current;
      setSnapshot(loaded);
      setRecords(loaded.records);
    } catch (err) {
      snapshotRef.current = null;
      addToast(err.message, 'error');
    }
  }, [addToast]);

  const showOwn = useCallback(async () => {
    setSource('own');
    setFilters(DEFAULT_FILTERS);
    setSelectedUid('');
    setRecords([]);
    const root = rootHandle || await getRoot().catch(() => null);
    if (root) { setRootHandle(root); runScan(root); }
  }, [rootHandle, runScan]);

  useEffect(() => {
    if (WEB_EDITION && !initialRecords && !initialRoot) showSnapshot();
  }, []);

  const handleChangeSource = useCallback((next) => {
    if (next === source) return;
    if (route.param) navigate(route.view);
    if (next === 'snapshot') showSnapshot(); else showOwn();
  }, [source, route, navigate, showSnapshot, showOwn]);

  const handlePickDirectory = useCallback(async () => {
    try {
      const handle = await (pickDataFolder ? pickDataFolder() : connectRoot());
      if (handle) {
        setSource('own');
        setRootHandle(handle);
        addToast(`Connected: ${handle.name}`, 'success');
        runScan(handle);
      }
    } catch (err) {
      if (err?.name !== 'AbortError') addToast(`Could not connect folder: ${err.message}`, 'error');
    }
  }, [addToast, runScan]);

  // Runs cut short from outside stay in `records` but are hidden until asked for.
  const listed = useMemo(() => (filters.showStopped ? records : records.filter(r => !isStopped(r))), [records, filters.showStopped]);
  const facets = useMemo(() => facetOptions(listed), [listed]);
  // How many the switch would add under the other filters in force.
  const stoppedCount = useMemo(
    () => filterRecords(records.filter(isStopped), { ...filters, showStopped: true, issuesOnly: false }).length,
    [records, filters],
  );
  const filtered = useMemo(() => filterRecords(records, filters), [records, filters]);

  const activeSelectedUid = route.view === 'play' && route.param ? route.param : selectedUid;
  const selectedRecord = useMemo(
    () => filtered.find(r => r.uid === activeSelectedUid) || filtered[0] || null,
    [filtered, activeSelectedUid],
  );

  const publishedRef = useRef(null);
  const loadPayload = useCallback(async (rec) => {
    if (customLoaders?.loadPayload) return customLoaders.loadPayload(rec);
    if (!rec.showcaseId) return loadArtefactPayload(rootHandle, rec);
    publishedRef.current ||= listShowcaseItems();
    const published = await publishedRef.current;
    if (published.length && !published.some(i => i.id === rec.showcaseId)) throw new Error('This piece is no longer in the showcase.');
    return { kind: 'showcase', src: showcaseFrameSrc(rec) };
  }, [rootHandle, customLoaders]);
  const loadThinking = useCallback(
    (rec) => (customLoaders?.loadThinking ? customLoaders.loadThinking(rec) : loadArtefactThinking(rootHandle, rec)),
    [rootHandle, customLoaders],
  );

  const handleRate = useCallback(async (rec, rating) => {
    try {
      if (customLoaders?.saveRating) await customLoaders.saveRating(rec, rating);
      else if (rootHandle) await saveArtefactRating(rootHandle, rec, rating);
      setRecords(prev => prev.map(item => {
        if (item.uid !== rec.uid) return item;
        const updated = { ...item, rating };
        const q = computeQuality(updated);
        return { ...updated, qualityScore: q.score, qualityBreakdown: q.breakdown };
      }));
      addToast(rating > 0 ? `Rated "${rec.title}" ${rating}/10` : `Cleared rating for "${rec.title}"`, 'info');
    } catch (err) {
      addToast(`Could not save rating: ${err.message}`, 'error');
    }
  }, [rootHandle, customLoaders, addToast]);

  const handleCopyPrompt = useCallback(async (promptText) => {
    try {
      await navigator.clipboard.writeText(promptText);
      addToast('Prompt copied', 'success');
    } catch {
      addToast('Clipboard copy unavailable', 'error');
    }
  }, [addToast]);

  // Only pieces published in the showcase can be played from the snapshot.
  const playable = useMemo(() => (showingSnapshot ? filtered.filter(r => r.showcaseId) : filtered), [filtered, showingSnapshot]);

  const handleInspectArtefact = useCallback((uid) => {
    if (showingSnapshot && !playable.some(r => r.uid === uid)) {
      addToast('Only pieces published in the showcase can be played here', 'info');
      return;
    }
    setSelectedUid(uid);
    navigate('play', uid);
  }, [navigate, showingSnapshot, playable, addToast]);

  const handleFilterModel = useCallback((model, machine = 'all') => {
    setFilters(prev => ({ ...prev, model, ...(machine !== 'all' ? { machine } : {}) }));
    navigate(showingSnapshot ? 'overview' : 'play');
  }, [navigate, showingSnapshot]);

  const handleFilterMachine = useCallback((machine) => {
    setFilters(prev => ({ ...prev, machine }));
    navigate(showingSnapshot ? 'overview' : 'play');
  }, [navigate, showingSnapshot]);

  const handleComparePrompt = useCallback((rec) => {
    setCompareKey(`${rec.appId}::${rec.subjectSlug}`);
    navigate('compare');
  }, [navigate]);

  const handleOpenExport = useCallback((record, payload = null) => {
    if (!record) return;
    setExportTarget({ record, payload });
  }, []);

  const composeNotebookCells = useCallback(
    () => buildNotebookCells({ records: filtered, filters }),
    [filtered, filters],
  );

  const renderMain = () => {
    if (showingSnapshot && !snapshot) {
      return html`<div class="empty-view"><i class="fa-solid fa-spinner fa-spin"></i><strong>Loading results…</strong></div>`;
    }
    if (WEB_EDITION && !showingSnapshot && !scanning && records.length === 0) {
      return html`
        <div class="empty-view">
          <i class="fa-solid fa-chart-line"></i>
          <strong>No results of your own yet</strong>
          <span>Generate something in Prompt Gallery, SVG Benchmark or Game Forge on this site, or connect the data folder you save into. It is only read, unless you rate something.</span>
          <button type="button" class="btn btn-primary" onClick=${handlePickDirectory}>
            <i class="fa-solid fa-folder-plus"></i> Connect a folder
          </button>
        </div>
      `;
    }
    if (!showingSnapshot && !rootHandle && !initialRecords && records.length === 0) {
      return html`
        <div class="empty-view">
          <i class="fa-solid fa-folder-open"></i>
          <strong>Connect your DevTools Hub data folder</strong>
          <span>Model Insights reads saved outputs from Prompt Gallery, Game Forge v2, SVG Benchmark, Animation Forge 3D, Simulation Forge 3D, and LLM Mesh Studio — read-only and non-destructive.</span>
          <button type="button" class="btn btn-primary" onClick=${handlePickDirectory}>
            <i class="fa-solid fa-folder-plus"></i> Connect Data Folder
          </button>
        </div>
      `;
    }

    switch (route.view) {
      case 'play':
        return html`<${PlayView}
          records=${playable}
          selectedUid=${activeSelectedUid}
          onSelectUid=${uid => { setSelectedUid(uid); navigate('play', uid); }}
          loadPayload=${loadPayload}
          loadThinking=${loadThinking}
          onRate=${showingSnapshot ? null : handleRate}
          onComparePrompt=${handleComparePrompt}
          onCopyPrompt=${handleCopyPrompt}
          onExport=${showingSnapshot ? null : handleOpenExport}
          machineLabel=${showingSnapshot ? 'Run with' : 'Machine'}
        />`;

      case 'compare':
        return html`<${CompareView}
          records=${playable}
          initialPromptKey=${compareKey}
          loadPayload=${loadPayload}
          onOpenInPlay=${handleInspectArtefact}
          onExport=${showingSnapshot ? null : handleOpenExport}
        />`;

      case 'models':
        return html`<${ModelsView}
          records=${filtered}
          onSelectModel=${handleFilterModel}
          ...${showingSnapshot ? { minSample: SNAPSHOT_MIN_SAMPLE, machineLabel: 'Run with', rowHint: 'Click to chart only this model' } : {}}
        />`;

      case 'overview':
      default:
        return html`<${OverviewView}
          key=${source}
          snapshot=${showingSnapshot}
          minSample=${showingSnapshot ? SNAPSHOT_MIN_SAMPLE : 1}
          mixedApps=${showingSnapshot && filters.appId === 'all'}
          records=${filtered}
          theme=${theme}
          onInspectArtefact=${handleInspectArtefact}
          onFilterModel=${handleFilterModel}
          onFilterMachine=${handleFilterMachine}
        />`;
    }
  };

  return html`
    <div class="insights-shell">
      <${Toolbar}
        view=${route.view}
        onNavigate=${v => navigate(v)}
        theme=${theme}
        onToggleTheme=${() => setTheme(t => (t === 'dark' ? 'light' : 'dark'))}
        hasDirectory=${!!rootHandle || !!initialRecords}
        directoryName=${rootHandle?.name || (initialRecords ? 'Fixture' : '')}
        onPickDirectory=${handlePickDirectory}
        scanning=${scanning}
        scanProgress=${scanProgress}
        totalCount=${records.length}
        onRefresh=${() => runScan(rootHandle)}
        composeNotebookCells=${composeNotebookCells}
        onNotebookExported=${({ id }) => addToast(`Exported to Notebook Lab (${id})`, 'success')}
        onNotebookError=${err => addToast(`Export failed: ${err.message}`, 'error')}
        coachOpen=${coachOpen}
        onToggleCoach=${() => setCoachOpen(v => !v)}
        onOpenHelp=${() => setHelpOpen(true)}
        source=${WEB_EDITION ? source : null}
        onChangeSource=${handleChangeSource}
      />

      <${FilterBar}
        filters=${filters}
        facets=${facets}
        stoppedCount=${stoppedCount}
        totalCount=${listed.length}
        filteredCount=${filtered.length}
        onChange=${setFilters}
        onReset=${() => setFilters(DEFAULT_FILTERS)}
        apps=${APPS}
        machinesLabel=${showingSnapshot ? 'Run with: any' : 'All machines'}
      />

      ${showingSnapshot && snapshot && html`<${SnapshotBanner} about=${snapshot.about} view=${route.view} playableCount=${playable.length} />`}

      <div class="insights-workspace">
        <main class="insights-main">${renderMain()}</main>
        ${coachOpen && html`
          <aside class="insights-coach-rail" aria-label="AI Coach">
            <div class="coach-rail-head">
              <strong><i class="fa-solid fa-comments"></i> AI Coach</strong>
              <button type="button" class="btn-icon" onClick=${() => setCoachOpen(false)} title="Close Coach">
                <i class="fa-solid fa-xmark"></i>
              </button>
            </div>
            <div class="coach-rail-body">
              <${AICoachPanel}
                dbName=${APP_ID}
                appTitle="Model Insights"
                systemPrompt=${COACH_SYSTEM_PROMPT}
                lessonId=${route.view}
                getContext=${() => buildCoachContext({ records: filtered, hiddenStopped: filters.showStopped ? 0 : stoppedCount, filters, view: route.view, selected: selectedRecord })}
                explainTarget=${selectedRecord ? `${selectedRecord.title} (${selectedRecord.model} on ${selectedRecord.machine})` : null}
                onOpenSettings=${() => { window.open(WEB_EDITION ? '../settings.html' : '../', '_blank', 'noopener'); }}
              />
            </div>
          </aside>
        `}
      </div>

      ${exportTarget && html`
        <${ExportDialog}
          record=${exportTarget.record}
          initialPayload=${exportTarget.payload}
          rootHandle=${rootHandle}
          loadPayload=${loadPayload}
          loadThinking=${loadThinking}
          onNotify=${addToast}
          onClose=${() => setExportTarget(null)}
        />
      `}

      ${helpOpen && html`
        <${HelpDialog}
          src=${WEB_EDITION ? './HELP.web.md' : './HELP.md'}
          deckSrc=${WEB_EDITION ? null : './help/deck.json'}
          title="Model Insights — Help"
          onClose=${() => setHelpOpen(false)}
        />
      `}

      ${toasts.length > 0 && html`
        <div class="insights-toasts" aria-live="polite">
          ${toasts.map(t => html`<div key=${t.id} class=${`insights-toast toast-${t.type}`}>${t.message}</div>`)}
        </div>
      `}
    </div>
  `;
}

if (typeof document !== 'undefined') {
  const mount = document.getElementById('app');
  if (mount) render(html`<${App} />`, mount);
}
