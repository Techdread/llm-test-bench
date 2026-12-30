// Supported generator apps in Model Insights (Spec 359).
// Adding another Forge app (e.g. game-forge-3d) is one entry here.

export const INSIGHTS_APPS = Object.freeze([
  { id: 'prompt-gallery',      label: 'Prompt Gallery',      short: 'Prompt Gallery', icon: 'fa-images',               color: '#6366f1', kind: 'prompt-gallery' },
  { id: 'game-forge-v2',       label: 'Game Forge v2',       short: 'Game Forge',     icon: 'fa-gamepad',              color: '#10b981', kind: 'forge' },
  { id: 'svg-benchmark',       label: 'SVG Benchmark',       short: 'SVG',            icon: 'fa-bezier-curve',         color: '#f59e0b', kind: 'svg-benchmark' },
  { id: 'animation-forge-3d',  label: 'Animation Forge 3D',  short: 'Anim Forge',     icon: 'fa-film',                 color: '#ec4899', kind: 'forge' },
  { id: 'simulation-forge-3d', label: 'Simulation Forge 3D', short: 'Sim Forge',      icon: 'fa-atom',                 color: '#06b6d4', kind: 'forge' },
  { id: 'llm-mesh-studio',     label: 'LLM Mesh Studio',     short: 'Mesh Studio',    icon: 'fa-cubes',                color: '#a855f7', kind: 'llm-mesh-studio' },
]);

// The apps that ship on the public site; the web edition shows only these.
export const WEB_APP_IDS = Object.freeze(['prompt-gallery', 'game-forge-v2', 'svg-benchmark']);

export function insightsApps({ web = false } = {}) {
  return web ? INSIGHTS_APPS.filter(a => WEB_APP_IDS.includes(a.id)) : INSIGHTS_APPS;
}

export const APP_BY_ID = Object.freeze(Object.fromEntries(INSIGHTS_APPS.map(a => [a.id, a])));

export function appMeta(appId) {
  return APP_BY_ID[appId] || { id: appId, label: appId, short: appId, icon: 'fa-cube', color: '#64748b', kind: 'unknown' };
}
