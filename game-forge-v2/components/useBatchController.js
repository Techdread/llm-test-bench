// Batch controller — owns the (single) live batch runner for this page and the
// list of saved batches. Lives in App so a batch keeps running whichever view
// is open; the Batches view only reads it.

import { useState, useEffect, useCallback, useRef } from 'preact/hooks';
import { AGENTS } from '../services/agentBackend.js';
import { promptGameSlug } from '../services/library.js';
import { runBatchRecord } from '../services/batchRunner.js';
import { listBatches, readBatch, saveBatch } from '../services/batchStore.js';
import {
  createBatchRecord, isLive, pauseBatch, queueRetry, restoreBatch, setAutoResume,
  startBatch,
} from '../services/batchPlan.js';

const HEARTBEAT_MS = 30_000;
const LIVE_LINES = 10;
const snapshot = record => JSON.parse(JSON.stringify(record));

/** One readable line for the live activity strip. */
export function stepLine({ backend, event, step }) {
  if (backend === 'model' && step) {
    const calls = (step.toolCalls || []).map(call => `${call.name}${call.arguments?.path ? ` ${call.arguments.path}` : ''}`);
    return `turn ${step.turn ?? '?'}${calls.length ? ` · ${calls.join(', ')}` : step.content ? ` · ${String(step.content).slice(0, 100)}` : ''}`;
  }
  if (!event) return null;
  if (event.type === 'tool') return `${event.name || event.tool || 'tool'} ${event.path || event.input?.file_path || event.input?.command || ''}`.trim().slice(0, 140);
  if (event.type === 'file') return `wrote ${event.path || ''}`;
  if (event.type === 'message' && event.text) return String(event.text).replace(/\s+/g, ' ').slice(0, 140);
  if (event.type === 'error') return `error: ${String(event.message || '').slice(0, 140)}`;
  if (event.type === 'done') return `finished (exit ${event.exitCode ?? '?'})`;
  return null;
}

export function useBatchController({ hasRoot }) {
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(false);
  const [runningId, setRunningId] = useState(null);
  const [pauseRequested, setPauseRequested] = useState(false);
  const [live, setLive] = useState(null);       // { batchId, key, lines: [] }
  const [error, setError] = useState(null);
  const runnerRef = useRef(null);               // { batchId, record, controller, pause }

  const upsert = useCallback(record => {
    const copy = snapshot(record);
    setBatches(list => {
      const at = list.findIndex(item => item.batchId === copy.batchId);
      if (at < 0) return [copy, ...list];
      const next = list.slice();
      next[at] = copy;
      return next;
    });
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listBatches();
      const own = runnerRef.current;
      const out = [];
      for (const record of list) {
        if (own && record.batchId === own.batchId) { out.push(snapshot(own.record)); continue; }
        if (restoreBatch(record)) await saveBatch(record).catch(e => console.warn('[batch] restore save failed', e));
        out.push(record);
      }
      setBatches(out);
    } catch (e) {
      console.warn('[batch] list failed', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (hasRoot) refresh(); }, [hasRoot]);

  // Heartbeat: a batch marked running with a stale beat lost its page.
  useEffect(() => {
    if (!runningId) return undefined;
    const timer = setInterval(() => {
      const own = runnerRef.current;
      if (!own) return;
      own.record.heartbeatAt = new Date().toISOString();
      saveBatch(own.record).catch(() => {});
    }, HEARTBEAT_MS);
    return () => clearInterval(timer);
  }, [runningId]);

  // Leaving mid-batch is safe now (Resume picks it up), but say so.
  useEffect(() => {
    if (!runningId) return undefined;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [runningId]);

  const run = useCallback(async record => {
    if (runnerRef.current) throw new Error('A batch is already running — pause or stop it first.');
    const controller = new AbortController();
    const own = { batchId: record.batchId, record, controller, pause: false };
    runnerRef.current = own;
    setRunningId(record.batchId);
    setPauseRequested(false);
    setError(null);
    setLive({ batchId: record.batchId, key: null, lines: [] });
    try {
      await runBatchRecord({
        record,
        signal: controller.signal,
        shouldPause: () => own.pause,
        persist: saveBatch,
        onUpdate: upsert,
        onStep: payload => {
          const line = stepLine(payload);
          if (!line) return;
          setLive(current => {
            const lines = current?.key === payload.key ? current.lines : [];
            return { batchId: record.batchId, key: payload.key, lines: [...lines, line].slice(-LIVE_LINES) };
          });
        },
      });
    } catch (e) {
      setError(e.message);
      if (record.status === 'running') {
        pauseBatch(record, { reason: 'stopped', message: e.message });
        await saveBatch(record).catch(() => {});
      }
      upsert(record);
    } finally {
      runnerRef.current = null;
      setRunningId(null);
      setPauseRequested(false);
      setLive(null);
    }
  }, [upsert]);

  /** Fresh from disk, refusing one another tab is running. */
  const loadForRun = useCallback(async batchId => {
    if (runnerRef.current) throw new Error('A batch is already running — pause or stop it first.');
    const record = (await readBatch(batchId)) || batches.find(item => item.batchId === batchId);
    if (!record) throw new Error('That batch could not be read.');
    if (isLive(record)) throw new Error('This batch is running in another tab.');
    restoreBatch(record); // not live → a "running" record lost its page

    return record;
  }, [batches]);

  const start = useCallback(async ({ games, executor, options, budgets, name }) => {
    const agentLabel = executor.backend === 'agent'
      ? AGENTS.find(agent => agent.id === executor.agentId)?.label || executor.agentId : null;
    const record = createBatchRecord({
      games, name, budgets, options, slugOf: promptGameSlug,
      executor: { ...executor, agentLabel },
    });
    await saveBatch(record);
    upsert(record);
    run(record).catch(e => setError(e.message));
    return record.batchId;
  }, [run, upsert]);

  const resume = useCallback(async batchId => {
    try {
      const record = await loadForRun(batchId);
      startBatch(record);
      run(record).catch(e => setError(e.message));
    } catch (e) { setError(e.message); }
  }, [loadForRun, run]);

  const retry = useCallback(async (batchId, keys = null) => {
    try {
      const record = await loadForRun(batchId);
      if (!queueRetry(record, { keys })) { setError('Nothing to retry.'); return; }
      startBatch(record);
      run(record).catch(e => setError(e.message));
    } catch (e) { setError(e.message); }
  }, [loadForRun, run]);

  const pauseAfterCurrent = useCallback(() => {
    if (!runnerRef.current) return;
    runnerRef.current.pause = !runnerRef.current.pause;
    setPauseRequested(runnerRef.current.pause);
  }, []);

  const stopNow = useCallback(() => runnerRef.current?.controller.abort(), []);

  const toggleAutoResume = useCallback(async (batchId, enabled) => {
    const own = runnerRef.current;
    if (own?.batchId === batchId) {
      own.record.options = { ...own.record.options, autoResume: !!enabled };
      await saveBatch(own.record);
      upsert(own.record);
      return;
    }
    const record = await readBatch(batchId);
    if (!record) return;
    setAutoResume(record, enabled);
    await saveBatch(record);
    upsert(record);
  }, [upsert]);

  // Auto-resume: the earliest paused batch whose limit has a resume time.
  useEffect(() => {
    if (runningId) return undefined;
    const due = batches
      .filter(item => item.status === 'paused' && item.pause?.resumeAt && item.options?.autoResume)
      .sort((a, b) => Date.parse(a.pause.resumeAt) - Date.parse(b.pause.resumeAt))[0];
    if (!due) return undefined;
    const wait = Math.max(0, Date.parse(due.pause.resumeAt) - Date.now());
    // setTimeout overflows past ~24.8 days; re-arm in steps instead.
    const timer = setTimeout(() => {
      if (Date.now() >= Date.parse(due.pause.resumeAt) - 1000) resume(due.batchId);
      else setBatches(list => list.slice());
    }, Math.min(wait, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [batches, runningId, resume]);

  const running = batches.find(item => item.batchId === runningId) || null;

  return {
    batches, loading, runningId, running, pauseRequested, live, error,
    clearError: () => setError(null),
    refresh, start, resume, retry, pauseAfterCurrent, stopNow, toggleAutoResume,
  };
}
