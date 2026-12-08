// Helpers for app batch adapters (spec 355). An adapter turns its app's batch
// runner events into Batch API item reports.

export const FINAL_STATUSES = new Set(['saved', 'skipped', 'error', 'stopped']);

/**
 * For runners that report items by index into the prompt list they were given
 * (SVG Benchmark, Prompt Gallery). `resultOf(event)` picks the result fields of
 * a 'saved' event.
 */
export function indexReporter(items, report, resultOf = () => ({})) {
  return (event) => {
    if (!event || typeof event !== 'object') return;
    const item = typeof event.index === 'number' ? items[event.index] : null;
    if (event.type === 'log') { report.log(event.message, item?.key); return; }
    if (outputEvent(event, item, report)) return;
    if (event.type !== 'item' || !item) return;
    const status = event.status;
    if (FINAL_STATUSES.has(status)) {
      const patch = { status };
      if (status === 'error') patch.error = String(event.message || 'failed');
      if (status === 'saved') patch.result = resultOf(event);
      report.item(item.key, patch);
    } else {
      report.item(item.key, { status: 'running', phase: status === 'start' ? 'starting' : status });
    }
  };
}

/**
 * Output arriving for an item (streamed text, agent events): reported as
 * activity, so a long call shows as working rather than as a clock running.
 * True when the event was output.
 */
export function outputEvent(event, item, report) {
  if (!item || !report.output) return false;
  if (event.type === 'chunk') {
    report.output(item.key, { chars: String(event.svg ?? event.html ?? event.text ?? '').length });
    return true;
  }
  if (event.type === 'agent' || event.type === 'agentLive' || event.type === 'stats') {
    report.output(item.key, { event: true });
    return true;
  }
  return false;
}

/** The batch runner's pause/stop hooks, from the host's control object. */
export function runnerControl(control) {
  return {
    shouldStop: () => control.shouldStop(),
    shouldPause: () => control.shouldPause(),
    waitIfPaused: (context) => control.waitIfPaused(context),
  };
}
