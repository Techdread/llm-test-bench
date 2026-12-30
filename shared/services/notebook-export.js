// Shared notebook-export service.
//
// Standing capability landed by spec 240; consumed by every Phase 2/3/4 lab
// that produces durable artefacts. Locked policy (AGENTS.md § Export to
// Notebook Lab, 2026-05-24):
//
//   - Writes a new <root>/notebook-lab/notebooks/<id>.json every export
//     (never overwrites; preserves user data per the data-freak preference).
//   - First cell is a provenance header (source lab, artefact id, ISO ts).
//   - After save, opens ../notebook-lab/?notebook=<id> in a new tab.
//   - When the same sourceArtefactId has been exported before, the new
//     title is suffixed with "(re-export N)".
//
// Per-lab payload composers live at `<lab>/services/exportNotebook.js` and
// are thin — they know the lab's state shape and call exportToNotebookLab().

import { saveFile, readFile, listFiles } from './fs.js';
import { ensureAppNamespace, getRoot, connectRoot } from './data-root-manager.js';

const NOTEBOOK_LAB_ID = 'notebook-lab';
const NOTEBOOKS_FOLDER = 'notebooks';

// Cell kinds notebook-lab can render/execute. Anything else is rejected at
// compose time so the exported notebook always opens cleanly.
const SUPPORTED_KINDS = new Set(['md', 'js', 'py', 'c', 'cpp', 'rust', 'lua', 'java', 'go', 'scala', 'clojure', 'html', 'chart', 'ui']);

function newNotebookId() {
  return `nb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function cellId() {
  return 'c-' + Math.random().toString(36).slice(2, 10);
}

function nowIso() {
  return new Date().toISOString();
}

/**
 * Build the mandatory provenance header markdown.
 * @param {{ sourceLab: string, sourceArtefactId?: string, hubCommit?: string }} info
 */
export function provenanceHeader({ sourceLab, sourceArtefactId, hubCommit }) {
  const lines = [
    `> Exported from **${sourceLab}** on ${nowIso()}`,
  ];
  if (sourceArtefactId) lines.push(`> Source: \`${sourceArtefactId}\``);
  lines.push(`> Hub commit: ${hubCommit || 'unknown'}`);
  return lines.join('\n');
}

async function ensureNotebookLabHandle() {
  // Try non-interactive first; if no root, give the caller a single user-
  // gesture chance to connect one (matches notebookStore pattern).
  if (await getRoot()) return ensureAppNamespace(NOTEBOOK_LAB_ID);
  const connected = await connectRoot();
  if (!connected) throw new Error('No data root configured — open Settings → Data Root.');
  return ensureAppNamespace(NOTEBOOK_LAB_ID);
}

async function countPriorReExports(appHandle, sourceArtefactId) {
  if (!sourceArtefactId) return 0;
  let names;
  try {
    names = await listFiles(appHandle, NOTEBOOKS_FOLDER, '.json');
  } catch {
    return 0;
  }
  let count = 0;
  for (const name of names) {
    try {
      const text = await readFile(appHandle, NOTEBOOKS_FOLDER, name);
      const nb = JSON.parse(text);
      if (nb?.provenance?.sourceArtefactId === sourceArtefactId) count += 1;
    } catch { /* skip unreadable */ }
  }
  return count;
}

function normaliseCells(rawCells, header) {
  if (!Array.isArray(rawCells)) throw new Error('cells must be an array');
  const out = [{ id: cellId(), kind: 'md', source: header }];
  for (const c of rawCells) {
    if (!c || typeof c !== 'object') continue;
    const kind = c.kind || 'md';
    if (!SUPPORTED_KINDS.has(kind)) {
      throw new Error(`Unsupported cell kind: ${kind}`);
    }
    out.push({
      id: c.id || cellId(),
      kind,
      source: typeof c.source === 'string' ? c.source : '',
    });
  }
  return out;
}

/**
 * Compose a notebook payload from a lab's current state and persist it as
 * a new notebook under <data-root>/notebook-lab/notebooks/<id>.json.
 *
 * @param {Object} opts
 * @param {string} opts.title              Human-readable notebook title.
 * @param {string} opts.sourceLab          App id of the exporting lab (e.g. 'linear-algebra-lab').
 * @param {string} [opts.sourceArtefactId] Lab-local artefact id (snapshot/run/lesson). Drives re-export suffixing.
 * @param {string} [opts.hubCommit]        Git sha if known; falls back to 'unknown' in the header.
 * @param {Array<{kind:string, source:string}>} opts.cells  Cells *after* the provenance header — the service prepends the header automatically.
 * @param {boolean} [opts.openInNewTab=true] Set false from tests / smoke pages.
 * @returns {Promise<{ id:string, path:string }>}
 */
export async function exportToNotebookLab({
  title,
  sourceLab,
  sourceArtefactId,
  hubCommit,
  cells,
  openInNewTab = true,
}) {
  if (!title) throw new Error('title is required');
  if (!sourceLab) throw new Error('sourceLab is required');

  const appHandle = await ensureNotebookLabHandle();
  const priorCount = await countPriorReExports(appHandle, sourceArtefactId);
  const finalTitle = priorCount > 0 ? `${title} (re-export ${priorCount})` : title;

  const header = provenanceHeader({ sourceLab, sourceArtefactId, hubCommit });
  const composedCells = normaliseCells(cells, header);

  const id = newNotebookId();
  const ts = nowIso();
  const notebook = {
    id,
    title: finalTitle,
    state: {},
    cells: composedCells,
    provenance: {
      sourceLab,
      sourceArtefactId: sourceArtefactId || null,
      hubCommit: hubCommit || null,
      exportedAt: ts,
    },
    createdAt: ts,
    updatedAt: ts,
  };

  await saveFile(appHandle, NOTEBOOKS_FOLDER, `${id}.json`, JSON.stringify(notebook, null, 2));

  if (openInNewTab && typeof window !== 'undefined') {
    // notebook-lab is a sibling to every lab folder, so '../notebook-lab/?notebook=<id>'
    // resolves correctly regardless of which lab is exporting.
    window.open(`../notebook-lab/?notebook=${encodeURIComponent(id)}`, '_blank', 'noopener');
  }

  return { id, path: `${NOTEBOOK_LAB_ID}/${NOTEBOOKS_FOLDER}/${id}.json` };
}
