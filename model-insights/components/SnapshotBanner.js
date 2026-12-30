import { html } from 'htm/preact';

const month = (day) => (day ? new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');
const n = (v) => Number(v || 0).toLocaleString('en-GB');

/** Says what the public snapshot is, and what it is not. */
export function SnapshotBanner({ about = {}, view, playableCount = 0 }) {
  return html`
    <div class="snapshot-banner" role="note">
      <i class="fa-solid fa-circle-info" aria-hidden="true"></i>
      <p>
        ${view === 'play' || view === 'compare'
          ? html`<strong>${n(playableCount)} published pieces to play.</strong> The other results appear in the charts and the Models table only.`
          : html`<strong>${n(about.results)} results from my own runs, ${month(about.from)} to ${month(about.to)}.</strong>
              ${' '}These are my notes, not a benchmark: I rated ${n(about.rated)} of them by hand, and I chose which ones to rate.
              ${about.leftOut?.stoppedEarly ? ` ${n(about.leftOut.stoppedEarly)} runs cut short by usage limits or service errors are left out.` : ''}`}
      </p>
    </div>
  `;
}
