// Time limits on model calls: none by default.
//
// A generation ends because it finished, because something is provably broken
// (the server went away, the connection dropped, the process exited), or
// because someone pressed Stop — never because a clock ran out. How long a
// model takes is not a fault: a 27B model on a 100k-token prompt can be silent
// for a quarter of an hour and still be fine. Liveness is shown instead (Batch
// API activity, serve.py's agent activity), and a person or agent decides.
//
// A provider may still be given a limit in its settings (streamTimeoutMs,
// generationTimeoutMs) or a caller may pass one (timeouts); 0 or unset means
// none. Connection checks (listing models, "is the server there?") keep their
// short timeouts: they answer in seconds and do not bound a generation.

export const NO_TIME_LIMIT = 0;

/** The first finite number of the candidates, else 0 (no limit). */
export function limitMs(...candidates) {
  const value = candidates.find(v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)));
  return Math.max(0, Number(value) || 0);
}

/** An AbortSignal that fires after `ms`, or undefined when there is no limit. */
export function timeoutSignal(ms) {
  return ms > 0 ? AbortSignal.timeout(ms) : undefined;
}
