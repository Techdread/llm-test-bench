// The simple import format: a plain list of game designs another AI can write
// from GAME-DESIGN-GUIDE.md. Everything is checked here and nothing is dropped
// silently: a design is either accepted or listed with the reason, in words
// that can be pasted back to the AI that wrote it.

import { librarySelectionErrors, normalizeLibraryIds, unknownLibraryIds } from './projectLibraries.js';
import { inferPromptCollections, isKnownGenre, promptPlatform } from './promptCategories.js';
import { PROMPT_GENRES } from './promptGenres.js';

export const GAME_DESIGN_KIND = 'game-forge-game-designs';
const STACKS = ['web', 'c'];
const MIN_PROMPT_WORDS = 60;

const text = value => (typeof value === 'string' ? value.trim() : '');

/** Read a file's text, allowing the ```json fence an AI often leaves around it. */
export function parseDesignFile(raw) {
  const body = String(raw || '').replace(/^\uFEFF/, '').trim()
    .replace(/^```[a-z]*\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(body);
  } catch (error) {
    throw new Error(`this is not valid JSON (${error.message})`);
  }
}

/** Same game on the same target: "Tetris (C)" and "Tetris" are different builds. */
export function designKey(title, targetStack = 'web') {
  const name = String(title || '').replace(/\s*\(C\)\s*$/i, '').normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  return `${String(targetStack || 'web').toLowerCase()}:${name}`;
}

function collectionsFor(design) {
  const collections = new Set(inferPromptCollections(design));
  const year = /^pc\b.*?(\d{2})\s*$/i.exec(design.era);
  if (year && promptPlatform(design) !== 'vr' && Number(year[1]) < 80) {
    collections.delete('pc-classics');
    collections.add(Number(year[1]) < 10 ? 'pc-2000s' : Number(year[1]) < 20 ? 'pc-2010s' : 'pc-2020s');
  }
  if (design.targetStack === 'c') collections.add('c-games');
  if (!collections.size) collections.add('custom');
  return [...collections];
}

/**
 * Check a parsed file against the library.
 * @param {Object} payload the file: { games: [...] }, or the bare list
 * @param {Object[]} existing every prompt already in the library, hidden ones too
 * @returns {{ designs: Object[], problems: { title: string, reason: string }[] }}
 */
export function checkGameDesigns(payload, existing = []) {
  const games = Array.isArray(payload) ? payload : payload?.games;
  if (!Array.isArray(games)) throw new Error('there is no "games" list in this file');
  if (!games.length) throw new Error('the "games" list is empty');
  const author = text(payload?.author);
  const taken = new Set(existing.flatMap(prompt => [prompt.title, ...(prompt.formerTitles || [])]
    .map(title => designKey(title, prompt.targetStack))));
  const designs = [];
  const problems = [];
  games.forEach((game, index) => {
    const title = text(game?.title);
    const errors = [];
    const targetStack = (text(game?.targetStack) || 'web').toLowerCase();
    const category = text(game?.category);
    const subcategory = text(game?.subcategory);
    const prompt = text(game?.prompt);
    const watchFor = text(game?.watchFor);
    if (!title) errors.push('no "title"');
    if (!STACKS.includes(targetStack)) errors.push(`"targetStack" must be ${STACKS.join(' or ')}, not "${targetStack}"`);
    if (category === 'uncategorized' || !isKnownGenre(category)) {
      errors.push(`"category" is ${category ? `"${category}", which is not on the list` : 'missing'}`);
    } else if (!subcategory || !isKnownGenre(category, subcategory)) {
      const allowed = PROMPT_GENRES.find(genre => genre.id === category).subcategories.map(item => item.id);
      errors.push(`"subcategory" for ${category} must be one of ${allowed.join(', ')}`);
    }
    const words = prompt.split(/\s+/).filter(Boolean).length;
    if (words < MIN_PROMPT_WORDS) errors.push(`"prompt" is ${words} words; it needs at least ${MIN_PROMPT_WORDS}`);
    if (!watchFor) errors.push('no "watchFor"');
    const unknown = unknownLibraryIds(game?.libraries);
    const libraries = normalizeLibraryIds(game?.libraries);
    if (unknown.length) errors.push(`unknown "libraries": ${unknown.join(', ')}`);
    else errors.push(...librarySelectionErrors(libraries, { domain: 'game', targetStack }));
    const key = designKey(title, targetStack);
    if (title && taken.has(key)) errors.push('already in the library');
    if (errors.length) {
      problems.push({ title: title || `Game ${index + 1}`, reason: errors.join('; ') });
      return;
    }
    taken.add(key);
    const design = {
      title, prompt, watchFor, targetStack, category, subcategory, libraries,
      era: text(game.era) || 'Custom',
      tags: (Array.isArray(game.tags) ? game.tags : []).map(tag => String(tag).trim().toLowerCase()).filter(Boolean).slice(0, 10),
      authoring: { source: 'ai-import', ...(author ? { modelDisplayLabel: author } : {}), importedAt: new Date().toISOString() },
    };
    designs.push({ ...design, collections: collectionsFor(design) });
  });
  return { designs, problems };
}

/** The guide with today's titles added, so the other AI does not repeat a game. */
export function guideWithTitles(guide, prompts = []) {
  const titles = [...new Set(prompts.map(prompt => prompt.title))].sort((a, b) => a.localeCompare(b));
  return `${guide.trimEnd()}\n\n## Games already in the library\n\nDo not write these again.\n\n${
    titles.map(title => `- ${title}`).join('\n')}\n`;
}
