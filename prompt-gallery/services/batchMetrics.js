// Re-exported from shared/services/artefact-telemetry.js so Prompt Gallery,
// SVG Benchmark, and Model Insights share one single source of truth.
export {
  completionTokenCount,
  estimatedTokenCount,
  reasoningTokenCount,
  tokensPerSecond,
  formatTokensPerSecond,
  formatElapsed,
  formatBytes,
  formatStatsLine,
} from '../../shared/services/artefact-telemetry.js';
