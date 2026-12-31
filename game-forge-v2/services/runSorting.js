// Sorting, filtering and date labels for the Runs tab. DOM-free so the orders
// are pinned by node tests; the view only picks an id and renders the result.
import { runStartedAt } from '../../shared/forge/services/runNaming.js';
import { ratingOf } from '../../shared/services/rating.js';
import { evaluationAverage } from './projectWorkbench.js';

export { runStartedAt };

// A finished, checked run beats one that stopped or never ran its checks.
const STATUS_RANK = { passed: 0, warned: 1, stopped: 2, failed: 3, validating: 4, generating: 4 };
const statusRank = run => STATUS_RANK[run.meta?.status] ?? 5;
const rating = run => ratingOf(run.meta);
const rubric = run => evaluationAverage(run.meta?.evaluation) ?? -1;
const elapsed = run => run.meta?.telemetry?.elapsedMs;
const files = run => run.meta?.telemetry?.filesWritten ?? run.meta?.telemetry?.files;
const newest = (a, b) => runStartedAt(b) - runStartedAt(a) || String(b.runId).localeCompare(String(a.runId));
const text = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), undefined, { sensitivity: 'base', numeric: true });
/** Missing numbers sort last whichever way the column runs. */
const numeric = (pick, dir) => (a, b) => {
  const x = pick(a); const y = pick(b);
  const xm = !Number.isFinite(x); const ym = !Number.isFinite(y);
  if (xm || ym) return xm === ym ? 0 : xm ? 1 : -1;
  return dir * (x - y);
};
const chain = (...comparers) => (a, b) => {
  for (const compare of comparers) {
    const result = compare(a, b);
    if (result) return result;
  }
  return 0;
};

/** Run orders. `labelOf` names the model/agent and `titleOf` the game. */
export function runSorts({ labelOf = run => run.runId, titleOf = run => run.gameSlug } = {}) {
  return [
    { id: 'newest', label: 'Newest first', compare: newest },
    { id: 'oldest', label: 'Oldest first', compare: (a, b) => -newest(a, b) },
    { id: 'best', label: 'Best (stars, rubric, status)',
      compare: chain((a, b) => rating(b) - rating(a), (a, b) => rubric(b) - rubric(a), (a, b) => statusRank(a) - statusRank(b), newest) },
    { id: 'rubric', label: 'Rubric score', compare: chain((a, b) => rubric(b) - rubric(a), (a, b) => rating(b) - rating(a), newest) },
    { id: 'status', label: 'Status (passed first)', compare: chain((a, b) => statusRank(a) - statusRank(b), newest) },
    { id: 'model', label: 'Model / agent A–Z', compare: chain((a, b) => text(labelOf(a), labelOf(b)), newest) },
    { id: 'game', label: 'Game A–Z', compare: chain((a, b) => text(titleOf(a), titleOf(b)), newest) },
    { id: 'fastest', label: 'Fastest build', compare: chain(numeric(elapsed, 1), newest) },
    { id: 'files', label: 'Most files', compare: chain(numeric(files, -1), newest) },
  ];
}

export function sortRuns(runs, sortId, options) {
  const sorts = runSorts(options);
  const sort = sorts.find(item => item.id === sortId) || sorts[0];
  return [...runs].sort(sort.compare);
}

/** Case-insensitive match on every word, against game, model, status and run id. */
export function filterRuns(runs, query, { labelOf = () => '', titleOf = () => '' } = {}) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return runs;
  return runs.filter(run => {
    const hay = [run.runId, run.gameSlug, run.meta?.status, run.meta?.iterationKind, labelOf(run), titleOf(run)]
      .filter(Boolean).join(' ').toLowerCase();
    return words.every(word => hay.includes(word));
  });
}

/**
 * Fold every run's forge.json into its game row: a nicer title, the best stars
 * and rubric, and how many runs passed. `games` come from listGames (dates from
 * folder names); `allRuns` is optional and fills in the forge.json-only facts.
 */
export function summarizeGames(games, allRuns = null) {
  if (!allRuns) return games.map(game => ({ ...game }));
  const bySlug = new Map();
  for (const run of allRuns) {
    const slug = run.gameSlug || run.artifactSlug;
    if (!bySlug.has(slug)) bySlug.set(slug, []);
    bySlug.get(slug).push(run);
  }
  return games.map(game => {
    const runs = bySlug.get(game.slug) || [];
    const latest = [...runs].sort(newest)[0];
    const rubrics = runs.map(run => evaluationAverage(run.meta?.evaluation)).filter(value => value != null);
    return {
      ...game,
      title: latest?.meta?.taskTitle || latest?.meta?.gameTitle || game.title || null,
      bestRating: runs.reduce((best, run) => Math.max(best, rating(run)), 0),
      bestRubric: rubrics.length ? Math.max(...rubrics) : null,
      passed: runs.filter(run => run.meta?.status === 'passed').length,
    };
  });
}

const gameName = game => game.title || game.slug;
const gameNewest = (a, b) => (b.latestAt ?? -Infinity) - (a.latestAt ?? -Infinity) || text(gameName(a), gameName(b));

/** Game orders. `needsDetails` marks the ones that read every run's forge.json. */
export const GAME_SORTS = [
  { id: 'latest', label: 'Latest run', compare: gameNewest },
  { id: 'stale', label: 'Longest untouched', compare: (a, b) => (a.latestAt ?? Infinity) - (b.latestAt ?? Infinity) || text(gameName(a), gameName(b)) },
  { id: 'name', label: 'Name A–Z', compare: (a, b) => text(gameName(a), gameName(b)) },
  { id: 'name-desc', label: 'Name Z–A', compare: (a, b) => text(gameName(b), gameName(a)) },
  { id: 'runs', label: 'Most runs', compare: chain((a, b) => b.runs - a.runs, gameNewest) },
  { id: 'rating', label: 'Best rated', needsDetails: true,
    compare: chain((a, b) => (b.bestRating || 0) - (a.bestRating || 0), (a, b) => (b.bestRubric ?? -1) - (a.bestRubric ?? -1), gameNewest) },
  { id: 'passed', label: 'Most passed runs', needsDetails: true, compare: chain((a, b) => (b.passed || 0) - (a.passed || 0), gameNewest) },
];

export function sortGames(games, sortId) {
  const sort = GAME_SORTS.find(item => item.id === sortId) || GAME_SORTS[0];
  return [...games].sort(sort.compare);
}

export function filterGames(games, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return games;
  return games.filter(game => {
    const hay = `${game.slug} ${game.title || ''}`.toLowerCase();
    return words.every(word => hay.includes(word));
  });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = value => String(value).padStart(2, '0');
const dayKey = date => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

/** "Today 14:02", "Yesterday 09:10", "3 Nov 14:02", or "3 Nov 2025 14:02" in another year. Local time. */
export function formatRunDate(ms, now = Date.now()) {
  if (!ms) return 'date unknown';
  const date = new Date(ms);
  const today = new Date(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (dayKey(date) === dayKey(today)) return `Today ${time}`;
  if (dayKey(date) === dayKey(yesterday)) return `Yesterday ${time}`;
  const year = date.getFullYear() === today.getFullYear() ? '' : ` ${date.getFullYear()}`;
  return `${date.getDate()} ${MONTHS[date.getMonth()]}${year} ${time}`;
}

/** Full local timestamp for a tooltip: "2026-11-09 14:02:33". */
export function fullRunDate(ms) {
  if (!ms) return '';
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
