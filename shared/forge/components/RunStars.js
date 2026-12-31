import { html } from 'htm/preact';
import { RATING_MAX } from '../../services/rating.js';

const STARS = Array.from({ length: RATING_MAX }, (_, i) => i + 1);

// Your quick rating of a build, out of 10 like every other app's. `rating` is
// on that scale: pass ratingOf(meta), never the raw field, and save what
// onRate gives you with ratingPatch(). Clicking the current star clears it.
export function RunStars({ rating = 0, onRate }) {
  return html`
    <div class="gf-stars run-stars" role="group" aria-label=${`Rate 1 to ${RATING_MAX}`} onClick=${event => event.stopPropagation()}>
      ${STARS.map(value => html`
        <button type="button" key=${value} aria-pressed=${value === rating}
          aria-label=${value === rating ? `Clear rating (${value}/${RATING_MAX})` : `${value}/${RATING_MAX}`}
          title=${value === rating ? 'Clear rating' : `${value}/${RATING_MAX}`}
          onClick=${() => onRate(value === rating ? 0 : value)}>
          <i class=${`fa-star ${value <= rating ? 'fas on' : 'far'}`}></i>
        </button>`)}
      <span class="run-stars-value">${rating ? `${rating}/${RATING_MAX}` : ''}</span>
    </div>`;
}
