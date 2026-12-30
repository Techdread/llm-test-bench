// Game Forge's Batch API adapter (spec 355): the shared Forge adapter
// (batch-api/forgeAdapter.js) over this app's own library and batch services.

import { getAllPrompts, promptGameSlug } from '../services/library.js';
import { runBatchRecord } from '../services/batchRunner.js';
import { listBatches, saveBatch } from '../services/batchStore.js';
import {
  HEARTBEAT_STALE_MS, createBatchRecord, lastAttempt, restoreBatch, startBatch,
} from '../services/batchPlan.js';
import { forgeBatchAdapter } from '../../batch-api/forgeAdapter.js';

export const { listPrompts, run } = forgeBatchAdapter({
  getAllPrompts, promptGameSlug, runBatchRecord, listBatches, saveBatch,
  HEARTBEAT_STALE_MS, createBatchRecord, lastAttempt, restoreBatch, startBatch,
  recordOptions: ({ levelEditor, sound, gamepad, quest }) => ({
    buildOptions: { levelEditor: !!levelEditor, sound: !!sound, gamepad: !!gamepad, quest: !!quest },
  }),
}, p => ({
  id: p.id, title: p.title, set: p.targetStack || 'web', category: p.category,
  subcategory: p.subcategory, tags: p.tags, era: p.era, prompt: p.prompt, source: p.source,
}));
