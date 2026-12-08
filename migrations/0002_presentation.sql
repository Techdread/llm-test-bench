-- Spec 356: the HoloDeck presentation (Act I slides + Act II Platonic vault).
-- Append-only: every save is a new revision, nothing is updated or deleted.
-- The public page shows the newest one; "restore" saves an old body again.

CREATE TABLE IF NOT EXISTS presentation_revisions (
  rev           INTEGER PRIMARY KEY AUTOINCREMENT,
  body          TEXT NOT NULL,                     -- checked JSON (functions/lib/presentation-model.js)
  note          TEXT NOT NULL DEFAULT '',
  restored_from INTEGER,                           -- rev this one copies, if a restore
  at            TEXT NOT NULL,
  actor         TEXT NOT NULL
);
