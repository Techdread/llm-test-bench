// Star ratings, out of 10. One rule for every app that saves one.
//
// Ratings used to be out of 5 and hundreds of saved generations still carry
// those values. They are never rewritten on disk: a metadata record without
// `ratingScale: 10` is a legacy 5-star rating and reads as double, so a 4/5
// shows as 8/10. Writing a rating stamps the scale, which is what makes the
// stored number unambiguous from then on.
//
// Always write both fields together (withRating or ratingPatch): a new number
// beside an old scale reads as a different rating.

export const RATING_MAX = 10;

// A good generation — the "Favorites" collection threshold.
export const FAVORITE_RATING = 8;

export function ratingOf(metadata) {
  const raw = Number(metadata?.rating) || 0;
  if (raw <= 0) return 0;
  const value = Number(metadata?.ratingScale) === RATING_MAX ? raw : raw * 2;
  return Math.min(RATING_MAX, Math.round(value));
}

/** The two fields a rating is saved as, for a store that merges a patch (a forge run's forge.json). */
export function ratingPatch(value) {
  const rating = Math.max(0, Math.min(RATING_MAX, Math.round(Number(value) || 0)));
  return { rating, ratingScale: RATING_MAX };
}

export function withRating(metadata, value) {
  return { ...(metadata || {}), ...ratingPatch(value) };
}

// Number keys while reviewing: 1–9 rate that many stars, 0 rates 10.
export function ratingFromKey(key) {
  if (!/^[0-9]$/.test(String(key))) return null;
  return key === '0' ? RATING_MAX : Number(key);
}
