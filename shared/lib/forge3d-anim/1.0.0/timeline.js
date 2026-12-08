// Forge 3D animation runtime — the timeline (spec 353 phase 3). DOM-free and
// three.js-free, so it runs (and is tested) anywhere.
//
// src/timeline.json lists the shots IN ORDER, each with its LENGTH in seconds:
//
//   { "shots": [
//       { "id": "dawn",   "length": 10 },
//       { "id": "ignite", "length": 8,  "transition": { "type": "crossfade", "duration": 1 } },
//       { "id": "crane",  "length": 12, "transition": { "type": "dip", "duration": 1.5 } }
//   ] }
//
// Start times are not written down: each shot starts where the one before it ends.
// So making one shot longer moves every later shot by the same amount, and nothing
// else has to change. A transition belongs to the shot it leads INTO and is
// centred on the cut: a 1 s crossfade into "ignite" (starting at 10 s) blends
// 9.5 s → 10.5 s. During it, the outgoing shot is drawn at local times up to half
// the transition past its length, and the incoming shot from half the transition
// before 0, so both must draw sensibly a little outside [0, length].

export const TRANSITIONS = Object.freeze(['cut', 'crossfade', 'wipe', 'dip']);
export const SHOT_ID = /^[a-z0-9][a-z0-9-]{0,47}$/;

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);

/** Problems with a timeline object, as sentences (empty when it is usable). */
export function validateTimeline(timeline) {
  const problems = [];
  if (!timeline || typeof timeline !== 'object' || !Array.isArray(timeline.shots)) return ['timeline.json needs a "shots" array'];
  if (!timeline.shots.length) problems.push('the timeline has no shots');
  const seen = new Set();
  timeline.shots.forEach((shot, i) => {
    const where = `shot ${i + 1}${shot?.id ? ` ("${shot.id}")` : ''}`;
    if (!shot || typeof shot !== 'object') { problems.push(`${where} is not an object`); return; }
    if (typeof shot.id !== 'string' || !SHOT_ID.test(shot.id)) problems.push(`${where}: id must be lower-case letters, digits and dashes`);
    else if (seen.has(shot.id)) problems.push(`${where}: the id "${shot.id}" is used twice`);
    seen.add(shot.id);
    if (!(num(shot.length) > 0)) problems.push(`${where}: length must be a number of seconds above 0`);
    if ('start' in shot || 'end' in shot) problems.push(`${where}: write "length", not start/end (starts follow from the order)`);
    const tr = shot.transition;
    if (tr != null) {
      if (typeof tr !== 'object' || !TRANSITIONS.includes(tr.type)) problems.push(`${where}: transition.type must be one of ${TRANSITIONS.join(', ')}`);
      else if (tr.type !== 'cut' && !(num(tr.duration) > 0)) problems.push(`${where}: a ${tr.type} needs a duration in seconds`);
    }
  });
  return problems;
}

/**
 * Where every enabled shot sits: [{ id, index, start, end, length, transition }],
 * plus the total duration. Disabled shots are left out and later shots move up.
 * A transition is never longer than either shot it joins.
 */
export function layoutTimeline(timeline, { disabled = [] } = {}) {
  const off = new Set(disabled);
  const shots = [];
  let at = 0;
  for (const [index, shot] of (timeline?.shots || []).entries()) {
    if (off.has(shot.id)) continue;
    const length = num(shot.length) > 0 ? shot.length : 0;
    if (!length) continue;
    shots.push({ id: shot.id, index, start: at, end: at + length, length, transition: { type: 'cut', duration: 0 } });
    at += length;
  }
  for (let i = 1; i < shots.length; i++) {
    const tr = (timeline.shots[shots[i].index] || {}).transition;
    if (!tr || tr.type === 'cut' || !TRANSITIONS.includes(tr.type)) continue;
    const duration = Math.min(num(tr.duration) > 0 ? tr.duration : 0, shots[i - 1].length, shots[i].length);
    if (duration > 0) shots[i].transition = { type: tr.type, duration };
  }
  return { shots, duration: at };
}

/**
 * What to draw at time t: { a: { id, local }, b?: { id, local }, mix, type }.
 * `mix` runs 0 → 1 across a transition (0 = all a). Past the end, the last shot
 * holds its final frame; before 0, the first shot's first frame.
 */
export function shotsAt(layout, t) {
  const shots = layout?.shots || [];
  if (!shots.length) return null;
  const time = Math.max(0, Math.min(num(t) || 0, layout.duration));
  for (let i = 1; i < shots.length; i++) {
    const { transition, start } = shots[i];
    if (transition.type === 'cut') continue;
    const half = transition.duration / 2;
    if (time >= start - half && time < start + half) {
      const prev = shots[i - 1];
      return {
        a: { id: prev.id, local: time - prev.start }, b: { id: shots[i].id, local: time - start },
        mix: (time - (start - half)) / transition.duration, type: transition.type,
      };
    }
  }
  let shot = shots.find(s => time >= s.start && time < s.end) || shots[shots.length - 1];
  if (time < shots[0].start) shot = shots[0];
  return { a: { id: shot.id, local: Math.min(time - shot.start, shot.length) }, mix: 0, type: 'cut' };
}

/** A marker at the start of every shot (the player's chapter buttons). */
export function shotMarkers(layout, titles = {}) {
  return (layout?.shots || []).map(s => ({ t: s.start, label: titles[s.id] || s.id }));
}

/** The shots that overlap [from, to] (a moment: from === to). */
export function shotsInRange(layout, from, to = from) {
  const a = Math.min(from, to);
  const b = Math.max(from, to);
  return (layout?.shots || []).filter(s => s.end > a && s.start <= b).map(s => s.id);
}

/**
 * How a change moved the shots: lengths that changed, starts that moved, shots
 * added or removed, and the new total. Compares two timeline objects.
 */
export function timelineShift(before, after) {
  const a = layoutTimeline(before);
  const b = layoutTimeline(after);
  const byId = new Map(a.shots.map(s => [s.id, s]));
  const afterIds = new Set(b.shots.map(s => s.id));
  const lengths = [];
  const moved = [];
  for (const s of b.shots) {
    const old = byId.get(s.id);
    if (!old) continue;
    if (Math.abs(old.length - s.length) > 1e-9) lengths.push({ id: s.id, from: old.length, to: s.length });
    if (Math.abs(old.start - s.start) > 1e-9) moved.push({ id: s.id, from: old.start, to: s.start, by: +(s.start - old.start).toFixed(6) });
  }
  return {
    lengths, moved,
    added: b.shots.filter(s => !byId.has(s.id)).map(s => s.id),
    removed: a.shots.filter(s => !afterIds.has(s.id)).map(s => s.id),
    durationFrom: a.duration, durationTo: b.duration,
    changed: !!(lengths.length || moved.length || a.duration !== b.duration || a.shots.length !== b.shots.length),
  };
}

/** The shift in words, for the change's report ("" when nothing moved). */
export function describeShift(shift) {
  if (!shift?.changed) return '';
  const s = v => `${+v.toFixed(2)} s`;
  const parts = [];
  for (const l of shift.lengths) parts.push(`"${l.id}" is now ${s(l.to)} (was ${s(l.from)})`);
  if (shift.added.length) parts.push(`added ${shift.added.map(id => `"${id}"`).join(', ')}`);
  if (shift.removed.length) parts.push(`removed ${shift.removed.map(id => `"${id}"`).join(', ')}`);
  if (shift.moved.length) {
    const by = [...new Set(shift.moved.map(m => m.by))];
    parts.push(by.length === 1
      ? `${shift.moved.length} later shot${shift.moved.length === 1 ? '' : 's'} (${shift.moved.map(m => `"${m.id}"`).join(', ')}) start ${by[0] > 0 ? `${s(by[0])} later` : `${s(-by[0])} earlier`}`
      : `later shots moved: ${shift.moved.map(m => `"${m.id}" ${m.by > 0 ? '+' : ''}${s(m.by)}`).join(', ')}`);
  }
  if (shift.durationFrom !== shift.durationTo) parts.push(`the animation is now ${s(shift.durationTo)} (was ${s(shift.durationFrom)})`);
  return parts.join('; ');
}
