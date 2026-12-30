// The built-in copy of the genre list in data/categories.json, for code that
// needs it before (or without) fetching that file: sorting an old prompt into
// a genre, telling a drafting model which genres exist, and the offline
// fallback. A test fails if the two lists differ, so change both together.

export const PROMPT_GENRES = Object.freeze([
  {
    id: 'shmup', title: 'Shoot \'em Up', icon: 'fa-rocket', order: 10,
    subcategories: [
      { id: 'fixed', title: 'Fixed shooter' },
      { id: 'scrolling', title: 'Scrolling shooter' },
      { id: 'arena', title: 'Arena & twin-stick' },
      { id: 'rail', title: 'Rail & light gun' },
    ],
  },
  {
    id: 'fps', title: 'First-Person Shooter', icon: 'fa-crosshairs', order: 20,
    subcategories: [
      { id: 'classic', title: 'Classic FPS' },
      { id: 'story', title: 'Story FPS' },
      { id: 'immersive-sim', title: 'Immersive sim' },
      { id: 'multiplayer', title: 'Multiplayer & tactical' },
    ],
  },
  {
    id: 'action', title: 'Action-Adventure', icon: 'fa-person-running', order: 30,
    subcategories: [
      { id: 'third-person-shooter', title: 'Third-person shooter' },
      { id: 'adventure', title: 'Action-adventure' },
      { id: 'open-world', title: 'Open-world crime' },
      { id: 'roguelike', title: 'Action roguelike' },
      { id: 'vr', title: 'Physical & hands-on' },
    ],
  },
  {
    id: 'platformer', title: 'Platformer', icon: 'fa-stairs', order: 40,
    subcategories: [
      { id: 'classic', title: 'Classic platformer' },
      { id: 'run-and-gun', title: 'Run and gun' },
      { id: 'precision', title: 'Precision & speedrun' },
      { id: 'cinematic', title: 'Cinematic' },
      { id: 'metroidvania', title: 'Metroidvania' },
      { id: '3d', title: '3D platformer' },
    ],
  },
  {
    id: 'arcade', title: 'Maze & Arcade', icon: 'fa-ghost', order: 50,
    subcategories: [
      { id: 'maze', title: 'Maze' },
      { id: 'dodge', title: 'Dodge & collect' },
      { id: 'bat-and-ball', title: 'Bat and ball' },
      { id: 'pinball', title: 'Pinball' },
    ],
  },
  {
    id: 'fighting', title: 'Fighting', icon: 'fa-hand-fist', order: 60,
    subcategories: [
      { id: 'versus', title: 'One-on-one' },
      { id: 'beat-em-up', title: 'Beat \'em up' },
      { id: 'boxing', title: 'Boxing' },
    ],
  },
  {
    id: 'rpg', title: 'RPG', icon: 'fa-hat-wizard', order: 70,
    subcategories: [
      { id: 'party', title: 'Party & turn-based' },
      { id: 'action-rpg', title: 'Action RPG' },
      { id: 'open-world', title: 'Open-world RPG' },
      { id: 'jrpg', title: 'JRPG' },
      { id: 'dungeon-crawler', title: 'Dungeon crawler' },
      { id: 'mmo', title: 'MMO' },
    ],
  },
  {
    id: 'strategy', title: 'Strategy', icon: 'fa-chess-knight', order: 80,
    subcategories: [
      { id: 'rts', title: 'Real-time strategy' },
      { id: '4x', title: '4X & empire' },
      { id: 'tactics', title: 'Tactics' },
      { id: 'tower-defence', title: 'Tower defence' },
      { id: 'cards', title: 'Cards & deckbuilders' },
      { id: 'moba', title: 'MOBA' },
    ],
  },
  {
    id: 'management', title: 'City & Management', icon: 'fa-city', order: 90,
    subcategories: [
      { id: 'city', title: 'City builder' },
      { id: 'tycoon', title: 'Business & tycoon' },
      { id: 'control-room', title: 'Control room' },
      { id: 'policy', title: 'Economy & policy' },
      { id: 'colony', title: 'Colony & factory' },
    ],
  },
  {
    id: 'vehicle', title: 'Flight, Space & Vehicle Sim', icon: 'fa-plane-up', order: 100,
    subcategories: [
      { id: 'flight', title: 'Flight' },
      { id: 'space', title: 'Space' },
      { id: 'lander', title: 'Lander' },
      { id: 'combat', title: 'Tanks, mechs & subs' },
      { id: 'road', title: 'Road vehicles' },
    ],
  },
  {
    id: 'sandbox', title: 'Sandbox & Survival', icon: 'fa-cubes', order: 110,
    subcategories: [
      { id: 'building', title: 'Building sandbox' },
      { id: 'survival', title: 'Survival' },
      { id: 'life', title: 'Life sim' },
      { id: 'nature', title: 'Nature & evolution' },
    ],
  },
  {
    id: 'puzzle', title: 'Puzzle', icon: 'fa-puzzle-piece', order: 120,
    subcategories: [
      { id: 'falling', title: 'Falling & matching' },
      { id: 'logic', title: 'Logic & grid' },
      { id: 'guide', title: 'Guide the creatures' },
      { id: 'first-person', title: 'First-person puzzle' },
    ],
  },
  {
    id: 'racing', title: 'Racing', icon: 'fa-flag-checkered', order: 130,
    subcategories: [
      { id: 'arcade', title: 'Arcade racer' },
      { id: 'combat', title: 'Combat & kart' },
      { id: 'futuristic', title: 'Futuristic' },
      { id: 'circuit', title: 'Circuit & open road' },
      { id: 'top-down', title: 'Top-down & marble' },
    ],
  },
  {
    id: 'sports', title: 'Sports', icon: 'fa-futbol', order: 140,
    subcategories: [
      { id: 'team', title: 'Team sports' },
      { id: 'athletics', title: 'Athletics & multi-event' },
      { id: 'extreme', title: 'Skate & snow' },
      { id: 'precision', title: 'Golf & tennis' },
    ],
  },
  {
    id: 'adventure', title: 'Story & Point-and-Click', icon: 'fa-comments', order: 150,
    subcategories: [
      { id: 'point-and-click', title: 'Point and click' },
      { id: 'narrative', title: 'Narrative & mystery' },
      { id: 'interactive-movie', title: 'Interactive movie' },
    ],
  },
  {
    id: 'horror', title: 'Horror & Stealth', icon: 'fa-user-ninja', order: 160,
    subcategories: [
      { id: 'survival-horror', title: 'Survival horror' },
      { id: 'stealth', title: 'Stealth' },
    ],
  },
  {
    id: 'rhythm', title: 'Music & Rhythm', icon: 'fa-music', order: 170,
    subcategories: [
      { id: 'play-along', title: 'Play-along' },
      { id: 'rhythm-action', title: 'Rhythm action' },
    ],
  },
  {
    id: 'uncategorized', title: 'Uncategorized', icon: 'fa-box-archive', order: 999,
    subcategories: [],
  },
]);

export const PROMPT_COLLECTIONS = Object.freeze([
  { id: 'arcade-classics', title: 'Arcade Classics', order: 10 },
  { id: 'home-computer', title: 'Home Computer', order: 20 },
  { id: 'console-classics', title: 'Console Classics', order: 30 },
  { id: 'pc-classics', title: 'PC Classics', order: 40 },
  { id: 'pc-2000s', title: 'PC 2000s', order: 42 },
  { id: 'pc-2010s', title: 'PC 2010s', order: 44 },
  { id: 'pc-2020s', title: 'PC 2020s', order: 46 },
  { id: 'modern-indie', title: 'Modern Indie', order: 50 },
  { id: 'forge-originals', title: 'Forge Originals', order: 55 },
  { id: 'c-games', title: 'C in the Browser', order: 57 },
  { id: 'quest-vr', title: 'Quest 3 Browser VR', order: 60 },
  { id: 'custom', title: 'Custom', order: 900 },
]);
