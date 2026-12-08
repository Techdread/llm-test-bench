// Forge 3D kit — tunable config and the forge-tune/1 bridge.
//
// Config is plain JSON. Beside any section, an optional `$meta` object
// describes its values for the tuning panel:
//
//   player: {
//     jumpHeight: 2.2, gravity: 24, color: '#ff8800',
//     $meta: { jumpHeight: { min: 0.5, max: 6, step: 0.1, units: 'm' },
//              gravity: { min: 5, max: 60, cold: true } }
//   }
//
// Numbers, booleans, '#rrggbb' colours and values with `options` are tunable.
// A value is hot (applied while playing) unless its meta says cold: true, in
// which case the game restarts from the last snapshot after the change.

export const TUNE_PROTOCOL = 'forge-tune/1';

const isPlainObject = value => value && typeof value === 'object' && !Array.isArray(value);
const isColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

export function collectTunables(config, prefix = '') {
  const out = [];
  if (!isPlainObject(config)) return out;
  const meta = isPlainObject(config.$meta) ? config.$meta : {};
  for (const [key, value] of Object.entries(config)) {
    if (key.startsWith('$')) continue;
    const path = prefix ? `${prefix}.${key}` : key;
    const m = isPlainObject(meta[key]) ? meta[key] : {};
    if (m.tunable === false) continue;
    if (isPlainObject(value)) { out.push(...collectTunables(value, path)); continue; }
    let type = null;
    if (Array.isArray(m.options)) type = 'enum';
    else if (typeof value === 'number') type = 'number';
    else if (typeof value === 'boolean') type = 'boolean';
    else if (isColor(value)) type = 'color';
    if (!type) continue;
    const item = { path, type, value, label: m.label || key, hot: m.cold !== true };
    if (type === 'number') {
      if (Number.isFinite(m.min)) item.min = m.min;
      if (Number.isFinite(m.max)) item.max = m.max;
      item.step = Number.isFinite(m.step) ? m.step : (Number.isInteger(value) && !Number.isFinite(m.max) ? 1 : undefined);
      if (m.integer) item.integer = true;
    }
    if (type === 'enum') item.options = [...m.options];
    if (m.units) item.units = m.units;
    if (m.group) item.group = m.group;
    out.push(item);
  }
  return out;
}

export function getPath(config, path) {
  return String(path).split('.').reduce((node, key) => (node == null ? undefined : node[key]), config);
}

/** Set one tunable value, coerced and clamped by its meta. Never creates new paths. */
export function setTunable(config, path, raw) {
  const item = collectTunables(config).find(t => t.path === path);
  if (!item) return { ok: false, reason: `no tunable value at "${path}"` };
  let value = raw;
  if (item.type === 'number') {
    value = Number(raw);
    if (!Number.isFinite(value)) return { ok: false, reason: `"${raw}" is not a number` };
    if (item.min != null) value = Math.max(item.min, value);
    if (item.max != null) value = Math.min(item.max, value);
    if (item.integer) value = Math.round(value);
  } else if (item.type === 'boolean') value = raw === true || raw === 'true' || raw === 1;
  else if (item.type === 'color' && !isColor(raw)) return { ok: false, reason: `"${raw}" is not a #rrggbb colour` };
  else if (item.type === 'enum' && !item.options.includes(raw)) return { ok: false, reason: `"${raw}" is not one of ${item.options.join(', ')}` };
  const keys = path.split('.');
  const parent = keys.slice(0, -1).reduce((node, key) => node[key], config);
  const previous = parent[keys.at(-1)];
  parent[keys.at(-1)] = value;
  return { ok: true, path, value, previous, hot: item.hot };
}

/** Deep-merge overrides onto defaults (objects merge, everything else replaces). New object; inputs untouched. */
export function mergeConfig(defaults, overrides) {
  if (!isPlainObject(defaults)) return overrides === undefined ? structuredClone(defaults) : structuredClone(overrides);
  const out = structuredClone(defaults);
  if (!isPlainObject(overrides)) return out;
  for (const [key, value] of Object.entries(overrides)) {
    out[key] = isPlainObject(value) && isPlainObject(out[key]) ? mergeConfig(out[key], value) : structuredClone(value);
  }
  return out;
}

/** Only the values that differ from the defaults (what a tuning session changed). */
export function configDiff(defaults, current) {
  const out = {};
  for (const [key, value] of Object.entries(current || {})) {
    if (key.startsWith('$')) continue;
    if (isPlainObject(value) && isPlainObject(defaults?.[key])) {
      const inner = configDiff(defaults[key], value);
      if (Object.keys(inner).length) out[key] = inner;
    } else if (JSON.stringify(value) !== JSON.stringify(defaults?.[key])) out[key] = value;
  }
  return out;
}

/**
 * The forge-tune/1 bridge: Forge (the parent page) talks to the running game.
 * Only messages from the parent window are accepted. Requests carry `id`;
 * replies echo it. See CONTRACT.md for the message list.
 */
export function createTuneBridge(game, { host = globalThis, parent = globalThis.parent } = {}) {
  if (!parent || parent === host) return { active: false, stop() {}, post() {} };
  const post = (type, data = {}, id = undefined) => {
    try { parent.postMessage({ protocol: TUNE_PROTOCOL, type, id, game: game.id, ...data }, '*'); } catch { /* parent gone */ }
  };
  const hello = () => post('hello', game.describe());
  const handlers = {
    hello: () => hello(),
    'config.get': () => ({ type: 'config', data: { config: game.config, changed: game.changedConfig() } }),
    set: msg => {
      const result = game.setConfig(msg.path, msg.value);
      return result.ok ? { type: 'ack', data: { path: result.path, value: result.value, hot: result.hot } } : { type: 'error', data: { reason: result.reason } };
    },
    pause: () => { game.pause('bridge'); return { type: 'ack' }; },
    resume: () => { game.resume(); return { type: 'ack' }; },
    step: msg => { game.advance(Math.max(1, Math.min(600, msg.steps | 0 || 1))); return { type: 'ack', data: { frame: game.frame } }; },
    'snapshot.save': msg => ({ type: 'snapshot', data: { snapshot: game.snapshot(msg.label) } }),
    'snapshot.load': msg => {
      const result = game.restore(msg.snapshot);
      return result.ok ? { type: 'ack', data: { frame: game.frame } } : { type: 'error', data: { reason: result.reason } };
    },
    'record.start': msg => { game.startRecording(msg.label); return { type: 'ack' }; },
    'record.stop': () => ({ type: 'recording', data: { recording: game.stopRecording() } }),
    replay: async msg => ({ type: 'replay.result', data: await game.replay(msg.recording) }),
    'mechanic.toggle': msg => {
      const ok = game.mechanics.enable(msg.mechanic, msg.enabled !== false);
      return ok ? { type: 'ack', data: { mechanics: game.mechanics.list() } } : { type: 'error', data: { reason: `no mechanic "${msg.mechanic}"` } };
    },
  };
  const onMessage = event => {
    if (event.source !== parent) return;
    const msg = event.data;
    if (!msg || msg.protocol !== TUNE_PROTOCOL || !handlers[msg.type]) return;
    Promise.resolve()
      .then(() => handlers[msg.type](msg))
      .then(reply => { if (reply) post(reply.type, reply.data, msg.id); })
      .catch(error => post('error', { reason: String(error?.message || error) }, msg.id));
  };
  host.addEventListener('message', onMessage);
  hello();
  return {
    active: true,
    post,
    hello,
    stop() { host.removeEventListener('message', onMessage); },
  };
}
