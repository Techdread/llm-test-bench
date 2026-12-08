// Forge 3D kit — input recordings.
//
// A recording is a starting snapshot, the input frame of every fixed step
// (run-length encoded: held keys repeat for hundreds of steps), and a state
// hash every `checkpointEvery` steps. Replaying applies the same frames from the
// same snapshot; on the same build and machine the hashes match. A revision that
// changes behaviour shows up as the first checkpoint that differs.

import { stableStringify } from './snapshot.js';

export const RECORDING_FORMAT = 'forge3d-recording/1';

export function createRecorder({ checkpointEvery = 60 } = {}) {
  let active = null;
  let lastKey = null;
  return {
    get active() { return !!active; },
    get length() { return active?.count ?? 0; },
    start({ snapshot, game, version, label = '' }) {
      active = { snapshot, game, version, label, runs: [], checkpoints: [], count: 0 };
      lastKey = null;
    },
    /** Call once per step, after the step has run: the frame it used, and a hash of the state it produced. */
    push(frame, hashAfter) {
      if (!active) return;
      const key = stableStringify(frame);
      if (key === lastKey) active.runs[active.runs.length - 1][0]++;
      else { active.runs.push([1, frame]); lastKey = key; }
      active.count++;
      if (active.count % checkpointEvery === 0 && hashAfter) active.checkpoints.push([active.count, hashAfter()]);
    },
    stop({ hashFinal } = {}) {
      if (!active) return null;
      const { snapshot, game, version, label, runs, checkpoints, count } = active;
      if (hashFinal && (!checkpoints.length || checkpoints.at(-1)[0] !== count)) checkpoints.push([count, hashFinal()]);
      active = null;
      return { format: RECORDING_FORMAT, game, version, label, steps: count, checkpointEvery, snapshot, frames: runs, checkpoints };
    },
  };
}

/** Every frame of a recording, in order. */
export function* recordingFrames(recording) {
  for (const [count, frame] of recording.frames || []) for (let i = 0; i < count; i++) yield frame;
}

export function checkRecording(recording, { game, version }) {
  if (!recording || recording.format !== RECORDING_FORMAT) return { ok: false, reason: 'not-a-recording' };
  if (recording.game !== game) return { ok: false, reason: 'other-game' };
  if (recording.version !== version) return { ok: false, reason: 'version' };
  return { ok: true };
}

/** Compare a replay's checkpoint hashes with the recording's. */
export function compareCheckpoints(expected = [], actual = []) {
  const got = new Map(actual);
  const rows = expected.map(([step, hash]) => ({ step, expected: hash, actual: got.get(step) ?? null, ok: got.get(step) === hash }));
  const first = rows.find(row => !row.ok);
  return { ok: !first, checkpoints: rows, firstDivergence: first ? first.step : null };
}
