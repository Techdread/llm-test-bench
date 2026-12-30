import { PROMPT_COLLECTIONS, PROMPT_GENRES } from './promptGenres.js';

export const FALLBACK_PROMPT_CATEGORIES = PROMPT_GENRES;
export const FALLBACK_PROMPT_COLLECTIONS = PROMPT_COLLECTIONS;

/** What a game is played on. VR is a platform here, not a genre: a VR racer is a racer. */
export const PROMPT_PLATFORMS = Object.freeze([
  { id: 'screen', title: 'Normal screen' },
  { id: 'vr', title: 'VR headset (Quest 3)' },
]);
const VR_TAGS = ['vr', 'webxr', 'quest-3'];

// Tag -> genre, for prompts that name no genre from the list. The first rule
// with a matching tag wins, so specific tags come before broad ones.
const GENRE_RULES = [
  ['racing', 'combat', ['kart', 'kart-racing', 'combat-racing']],
  ['racing', 'futuristic', ['anti-gravity', 'futuristic-racing']],
  ['racing', 'top-down', ['top-down-racing', 'marble']],
  ['racing', 'circuit', ['circuit', 'touring-car']],
  ['racing', 'arcade', ['racing', 'pseudo-3d']],
  ['fighting', 'beat-em-up', ['beat-em-up']],
  ['fighting', 'boxing', ['boxing']],
  ['fighting', 'versus', ['fighting', 'platform-fighter']],
  ['rhythm', 'rhythm-action', ['rhythm-action']],
  ['rhythm', 'play-along', ['rhythm']],
  ['horror', 'survival-horror', ['survival-horror', 'horror']],
  ['horror', 'stealth', ['stealth']],
  ['platformer', 'metroidvania', ['metroidvania']],
  ['platformer', 'run-and-gun', ['run-and-gun']],
  ['platformer', 'cinematic', ['cinematic-platformer', 'cinematic']],
  ['platformer', 'precision', ['precision-platformer', 'precision']],
  ['platformer', '3d', ['3d-platformer']],
  ['platformer', 'classic', ['platformer']],
  ['strategy', 'tower-defence', ['tower-defence', 'tower-defense']],
  ['strategy', 'cards', ['deckbuilder', 'deck-builder', 'cards', 'card-game']],
  ['strategy', 'moba', ['moba']],
  ['strategy', '4x', ['4x', 'empire']],
  ['strategy', 'rts', ['rts', 'real-time-strategy', 'unit-ai']],
  ['rpg', 'jrpg', ['jrpg']],
  ['rpg', 'mmo', ['mmo', 'mmorpg']],
  ['rpg', 'dungeon-crawler', ['dungeon-crawler']],
  ['rpg', 'action-rpg', ['arpg', 'action-rpg', 'soulslike']],
  ['rpg', 'open-world', ['open-world-rpg']],
  ['rpg', 'party', ['rpg', 'crpg']],
  ['strategy', 'tactics', ['tactics', 'tactical', 'turn-based', 'strategy']],
  ['shmup', 'rail', ['light-gun', 'rail-shooter']],
  ['shmup', 'fixed', ['fixed-shooter']],
  ['shmup', 'arena', ['twin-stick', 'bullet-heaven', 'top-down-shooter', 'arena-shooter']],
  ['shmup', 'scrolling', ['shmup', 'bullet-hell', 'shoot-em-up']],
  ['fps', 'immersive-sim', ['immersive-sim']],
  ['fps', 'multiplayer', ['tactical-shooter', 'team-shooter', 'battle-royale']],
  ['fps', 'classic', ['fps', 'first-person-shooter']],
  ['action', 'third-person-shooter', ['third-person-shooter']],
  ['shmup', 'arena', ['shooter']],
  ['vehicle', 'lander', ['lander', 'lunar-lander']],
  ['vehicle', 'flight', ['flight', 'flight-sim', 'flight-simulator']],
  ['vehicle', 'space', ['space-sim', 'space-trading']],
  ['vehicle', 'combat', ['tanks', 'mech', 'submarine']],
  ['vehicle', 'road', ['driving', 'bus', 'truck']],
  ['management', 'colony', ['colony', 'factory', 'automation']],
  ['management', 'city', ['city-builder', 'city']],
  ['management', 'control-room', ['control-room', 'air-traffic-control']],
  ['management', 'policy', ['economy', 'policy']],
  ['management', 'tycoon', ['management', 'tycoon', 'business']],
  ['sandbox', 'life', ['life-sim', 'farming']],
  ['sandbox', 'survival', ['survival', 'survival-crafting']],
  ['sandbox', 'nature', ['evolution', 'ecosystem', 'nature']],
  ['sandbox', 'building', ['sandbox', 'voxel', 'crafting']],
  ['puzzle', 'falling', ['falling-blocks', 'match-three', 'match-3', 'matching']],
  ['puzzle', 'first-person', ['first-person-puzzle']],
  ['puzzle', 'logic', ['puzzle', 'logic']],
  ['sports', 'extreme', ['skateboarding', 'snowboarding', 'skating']],
  ['sports', 'precision', ['golf', 'tennis']],
  ['sports', 'athletics', ['athletics', 'olympics', 'multi-event']],
  ['sports', 'team', ['sports', 'football', 'soccer', 'basketball', 'hockey']],
  ['adventure', 'point-and-click', ['point-and-click', 'graphic-adventure']],
  ['adventure', 'interactive-movie', ['interactive-movie', 'fmv']],
  ['adventure', 'narrative', ['narrative', 'visual-novel', 'mystery']],
  ['arcade', 'pinball', ['pinball']],
  ['arcade', 'bat-and-ball', ['breakout', 'brick-breaker', 'bat-and-ball']],
  ['arcade', 'maze', ['maze']],
  ['arcade', 'dodge', ['grid', 'dodge', 'collect']],
  ['action', 'roguelike', ['roguelike', 'roguelite']],
  ['action', 'open-world', ['open-world']],
  ['action', 'adventure', ['action-adventure', 'adventure', 'exploration', 'action']],
  ['management', 'tycoon', ['simulation']],
];

// Genre ids from before the 2026 reorganisation that no longer exist or now
// mean something narrower. A saved prompt carrying one is sorted again from
// its tags when it is read; the stored value is left as it was written.
const RETIRED_CATEGORIES = new Set(['vr', 'shooter', 'simulation', 'action', 'adventure']);
const RETIRED_DEFAULTS = {
  shooter: ['shmup', 'arena'],
  simulation: ['management', 'tycoon'],
  action: ['action', 'adventure'],
  adventure: ['adventure', 'narrative'],
};

let taxonomyCache = null;

function cleanId(value) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function uniqueIds(values) {
  return [...new Set((Array.isArray(values) ? values : []).map(cleanId).filter(Boolean))];
}

const GENRE_BY_ID = new Map(PROMPT_GENRES.map(genre => [genre.id, genre]));

/** Whether this category (and, when given, its subcategory) is on the list. */
export function isKnownGenre(category, subcategory = '') {
  const genre = GENRE_BY_ID.get(category);
  if (!genre) return false;
  return !subcategory || genre.subcategories.some(item => item.id === subcategory);
}

function inferGenre(prompt = {}, within = null) {
  const tags = new Set((prompt.tags || []).map(cleanId));
  const rules = within ? GENRE_RULES.filter(([genre]) => genre === within) : GENRE_RULES;
  for (const [genre, subcategory, needles] of rules) {
    if (needles.some(needle => tags.has(needle))) return [genre, subcategory];
  }
  return null;
}

export function inferPromptCategory(prompt = {}) {
  const inferred = inferGenre(prompt);
  if (inferred) return inferred[0];
  const text = `${prompt.title || ''} ${prompt.prompt || ''}`.toLowerCase();
  if (/first-person shooter/.test(text)) return 'fps';
  if (/shoot|\bgun|bullet|space invader/.test(text)) return 'shmup';
  if (/platform|jump/.test(text)) return 'platformer';
  return 'uncategorized';
}

/** The subgenre the tags point to, always one from the genre's own list or ''. */
export function inferPromptSubcategory(prompt = {}, category = inferPromptCategory(prompt)) {
  return inferGenre(prompt, category)?.[1] || '';
}

export function promptPlatform(prompt = {}) {
  if (cleanId(prompt.category) === 'vr' || uniqueIds(prompt.collections).includes('quest-vr')) return 'vr';
  return (prompt.tags || []).map(cleanId).some(tag => VR_TAGS.includes(tag)) ? 'vr' : 'screen';
}

export function inferPromptCollections(prompt = {}) {
  if (promptPlatform(prompt) === 'vr') return ['quest-vr'];
  const era = String(prompt.era || '').toLowerCase();
  if (era.startsWith('arcade')) return ['arcade-classics'];
  if (era.startsWith('home')) return ['home-computer'];
  if (era.startsWith('console')) return ['console-classics'];
  if (era.startsWith('pc')) return ['pc-classics'];
  if (era.includes('modern') || era.includes('indie')) return ['modern-indie'];
  if (era === 'custom') return ['custom'];
  return [];
}

/**
 * The genre, subgenre and collections a prompt is shown and saved with.
 *
 * A genre and subgenre from the list are kept exactly. Anything else (an old
 * saved prompt, or a drafting model's own wording) is placed on the list from
 * its tags, so the Library never grows one-off genres again. `builtIn` is the
 * built-in game this prompt is an edit or variant of; its genre is the best
 * answer when the prompt's own is out of date.
 */
export function normalizePromptTaxonomy(prompt = {}, builtIn = null) {
  const category = cleanId(prompt.category);
  const subcategory = cleanId(prompt.subcategory);
  const collections = uniqueIds(prompt.collections?.length ? prompt.collections : inferPromptCollections(prompt));
  // The old VR genre lives on as the platform, which reads this collection.
  if (category === 'vr' && !collections.includes('quest-vr')) collections.push('quest-vr');
  if (subcategory && isKnownGenre(category, subcategory)) return { category, subcategory, collections };
  const hinted = { ...prompt, tags: [subcategory, ...(prompt.tags || [])] };
  // A listed genre with no subgenre is a choice someone made, so it stays and
  // only the subgenre is worked out. A subgenre that is NOT on the list marks
  // a prompt saved before the list existed, when some genre names meant more.
  const chosen = category !== 'uncategorized' && isKnownGenre(category);
  if (chosen && !subcategory) {
    return { category, subcategory: inferPromptSubcategory(hinted, category), collections };
  }
  if (builtIn && isKnownGenre(builtIn.category, builtIn.subcategory)) {
    return { category: builtIn.category, subcategory: builtIn.subcategory, collections };
  }
  if (chosen && !RETIRED_CATEGORIES.has(category)) {
    return { category, subcategory: inferPromptSubcategory(hinted, category), collections };
  }
  const inferred = inferGenre(hinted) || inferGenre({ tags: [category] }) || RETIRED_DEFAULTS[category];
  if (inferred) return { category: inferred[0], subcategory: inferred[1], collections };
  return {
    category: category === 'uncategorized' ? category : inferPromptCategory(hinted),
    subcategory: '', collections,
  };
}

/** What a stored version says, kept as written; only a missing genre is filled in. */
export function storedPromptTaxonomy(version = {}) {
  const category = cleanId(version.category);
  if (!category) return normalizePromptTaxonomy(version);
  return {
    category,
    subcategory: cleanId(version.subcategory),
    collections: uniqueIds(version.collections?.length ? version.collections : inferPromptCollections(version)),
  };
}

/** The genre list as plain lines, for a drafting model to choose from. */
export function genreListText() {
  return PROMPT_GENRES.filter(genre => genre.subcategories.length)
    .map(genre => `- ${genre.id}: ${genre.subcategories.map(item => item.id).join(', ')}`)
    .join('\n');
}

function normalizeRegistryItems(items, fallback) {
  const valid = (Array.isArray(items) ? items : []).flatMap((item, index) => {
    const id = cleanId(item?.id);
    if (!id) return [];
    return [{
      id,
      title: String(item.title || id),
      icon: item.icon ? cleanId(item.icon) : null,
      order: Number.isFinite(Number(item.order)) ? Number(item.order) : index * 10,
      subcategories: (Array.isArray(item.subcategories) ? item.subcategories : [])
        .filter(sub => cleanId(sub?.id))
        .map(sub => ({ id: cleanId(sub.id), title: String(sub.title || sub.id) })),
    }];
  });
  return (valid.length ? valid : fallback).slice().sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

export function normalizePromptTaxonomyRegistry(value = {}) {
  return {
    schemaVersion: Number(value.schemaVersion) || 1,
    categories: normalizeRegistryItems(value.categories, FALLBACK_PROMPT_CATEGORIES),
    collections: normalizeRegistryItems(value.collections, FALLBACK_PROMPT_COLLECTIONS),
  };
}

export async function loadPromptTaxonomyRegistry() {
  if (taxonomyCache) return taxonomyCache;
  try {
    // Module-relative, so the Batch API's headless page (/batch-api/host.html) finds it too.
    const response = await fetch(new URL('../data/categories.json', import.meta.url));
    if (!response.ok) throw new Error(`taxonomy load failed (${response.status})`);
    taxonomyCache = normalizePromptTaxonomyRegistry(await response.json());
  } catch {
    taxonomyCache = normalizePromptTaxonomyRegistry();
  }
  return taxonomyCache;
}

export function promptFacetValues(prompts = []) {
  const collect = key => [...new Set(prompts.flatMap(prompt => Array.isArray(prompt[key])
    ? prompt[key]
    : [prompt[key]]).map(cleanId).filter(Boolean))].sort();
  return {
    categories: collect('category'),
    subcategories: collect('subcategory'),
    platforms: PROMPT_PLATFORMS.map(item => item.id)
      .filter(id => prompts.some(prompt => promptPlatform(prompt) === id)),
    collections: collect('collections'),
    stacks: [...new Set(prompts.map(prompt => String(prompt.targetStack || 'web').toLowerCase()))].sort(),
    tags: [...new Set(prompts.flatMap(prompt => prompt.tags || []).map(cleanId).filter(Boolean))].sort(),
    // Which provisioned libraries actually appear, so the filter never offers a
    // library no prompt in the library uses.
    libraries: [...new Set(prompts.flatMap(prompt => prompt.libraries || []).map(cleanId).filter(Boolean))].sort(),
  };
}
