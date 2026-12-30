// Which Forge runs were cut short for a reason that is not the model's work.
//
// Nothing here changes a saved run. The result is derived on every scan, so the
// rule can be corrected later and every old run is re-read with it.

const REASONS = [
  [/usage limit|quota reached|rate.?limit/i, 'Usage limit reached'],
  [/already in progress/i, 'Another agent run was already in progress'],
  [/denied a tool/i, 'The agent was denied a tool'],
  [/terminal_reason=api_error|bodystreambuffer/i, 'Service error'],
  [/started with codex instead/i, 'Started with a different agent instead'],
];

/** A short reason when the run was stopped from outside, otherwise null. */
export function stoppedEarlyReason(meta, validation) {
  if (meta?.status === 'cancelled' || meta?.stopReason === 'cancelled') return 'Cancelled';
  // A run that left a page to look at is a result, however it ended.
  const issues = Array.isArray(validation?.issues) ? validation.issues : [];
  if (!issues.some((i) => (i?.code || i?.id) === 'missing_entry')) return null;
  const why = [meta?.error, meta?.failureReason, meta?.stopReason, meta?.telemetry?.error, meta?.telemetry?.exitReason, meta?.doneSummary]
    .map((v) => (typeof v === 'string' ? v : v ? JSON.stringify(v) : '')).join(' ');
  return REASONS.find(([pattern]) => pattern.test(why))?.[1] || null;
}
