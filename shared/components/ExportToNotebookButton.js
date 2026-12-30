// Toolbar drop-in for the standing Export-to-Notebook capability.
//
// Usage from a lab toolbar:
//
//   <${ExportToNotebookButton}
//     sourceLab="linear-algebra-lab"
//     sourceArtefactId=${snapshot.id}
//     title=${`Linear Algebra Lab — ${snapshot.title}`}
//     composeCells=${() => buildCells(state)}       // sync OR async, returns Array
//     onExported=${({ id }) => setToast(`Exported as ${id}`)}
//     onError=${(err) => setToast(err.message)}
//   />
//
// The component owns the button + busy/error UI; the lab supplies the title
// and a composeCells() callback that produces the body of the notebook (the
// shared service prepends the provenance header). composeCells runs at click
// time so it sees current state, not stale render-time state.

import { html } from 'htm/preact';
import { useState, useCallback } from 'preact/hooks';

import { exportToNotebookLab } from '../services/notebook-export.js';

export function ExportToNotebookButton({
  sourceLab,
  sourceArtefactId,
  title,
  composeCells,
  hubCommit,
  openInNewTab = true,
  label = 'Export to Notebook',
  icon = 'fa-book',
  className = 'btn',
  disabled = false,
  onExported,
  onError,
}) {
  const [busy, setBusy] = useState(false);

  const handleClick = useCallback(async () => {
    if (busy || disabled) return;
    setBusy(true);
    try {
      const cells = await composeCells();
      const result = await exportToNotebookLab({
        title: typeof title === 'function' ? title() : title,
        sourceLab,
        sourceArtefactId,
        hubCommit,
        cells,
        openInNewTab,
      });
      onExported?.(result);
    } catch (err) {
      console.error('[ExportToNotebookButton] export failed:', err);
      onError?.(err);
    } finally {
      setBusy(false);
    }
  }, [busy, disabled, composeCells, title, sourceLab, sourceArtefactId, hubCommit, openInNewTab, onExported, onError]);

  return html`
    <button
      class=${className}
      onClick=${handleClick}
      disabled=${busy || disabled}
      title=${`Export current state to notebook-lab (${sourceLab})`}
    >
      <i class=${`fa-solid ${busy ? 'fa-spinner fa-spin' : icon}`} style=${{ marginRight: '6px' }}></i>
      ${busy ? 'Exporting…' : label}
    </button>
  `;
}
