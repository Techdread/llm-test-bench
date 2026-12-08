// Stoppable model calls (the "model" backend; the CLI-agent backend has
// useCodingAgentRun). AI generation has no time limit, so Stop is how a call
// that will not finish gets ended. Each task has its own key ('cell',
// 'notebook', 'fix', 'explain:<cellId>') so stopping one leaves the others.
//
//   const signal = modelRuns.start('cell');
//   try { await generateCell({ …, signal }); }
//   catch (e) { if (signal.aborted) … stopped … }
//   finally { modelRuns.finish('cell', signal); }

import { useCallback, useMemo, useRef, useState } from 'preact/hooks';

export function useModelRuns() {
  const controllers = useRef(new Map());
  // key → 'running' | 'stopping'
  const [states, setStates] = useState({});

  const start = useCallback(key => {
    controllers.current.get(key)?.abort();
    const controller = new AbortController();
    controllers.current.set(key, controller);
    setStates(current => ({ ...current, [key]: 'running' }));
    return controller.signal;
  }, []);

  const finish = useCallback((key, signal) => {
    if (controllers.current.get(key)?.signal !== signal) return;
    controllers.current.delete(key);
    setStates(current => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  }, []);

  const cancel = useCallback(key => {
    const controller = controllers.current.get(key);
    if (!controller || controller.signal.aborted) return;
    setStates(current => ({ ...current, [key]: 'stopping' }));
    controller.abort();
  }, []);

  return useMemo(() => ({
    start,
    finish,
    cancel,
    running: key => Boolean(states[key]),
    stopping: key => states[key] === 'stopping',
    /** One task as the { running, cancelling, cancel } shape the dialogs' Stop button reads. */
    run: key => ({ running: Boolean(states[key]), cancelling: states[key] === 'stopping', cancel: () => cancel(key) }),
  }), [states, start, finish, cancel]);
}
