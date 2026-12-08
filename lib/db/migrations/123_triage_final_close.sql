-- J27 triage meeting: the final close (docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md,
-- build order item 4; section 1).
--
-- The final close writes Phase I status Recommended Invite (707510005, target
-- 'chairs-yes') Above the line and Recommended Do Not Invite (707510006, target
-- 'chairs-no', with its reason) Below the line, plus Not Scored for Below proposals
-- that were never Scored. Each Recommended Invite starts the automatic integrity
-- screen; the item records that screen's outcome and the job version it used.
--
-- Additive and replay-safe. The CHECKs replaced here are the auto-named inline
-- CHECKs of migration 122 (names read from pg_constraint). After a rollback to
-- #715/#717 code, an unfinished 'final' run cannot be resumed: the server refuses
-- it (its CLOSE_KINDS lacks it) and that code's Resume panel fails to render it.
-- Replace it with a new close instead; finish or replace final runs before rolling back.

ALTER TABLE j27_integrity_jobs ADD COLUMN IF NOT EXISTS reservation_token UUID;

ALTER TABLE triage_close_runs DROP CONSTRAINT IF EXISTS triage_close_runs_kind_check;
ALTER TABLE triage_close_runs ADD CONSTRAINT triage_close_runs_kind_check
  CHECK (kind IN ('ordinary', 'about-50', 'final'));

ALTER TABLE triage_close_items
  -- 'scheduled': a new screen started and confirmed; 'existing': a screen for this
  -- request was already queued, running or completed; 'unconfirmed': Recommended
  -- Invite written but the screen's confirmation failed; 'not-started': written but
  -- no screen could be started (left for staff).
  ADD COLUMN IF NOT EXISTS screen_outcome TEXT,
  -- The j27_integrity_jobs.expected_version this item reserved (a record; recovery uses the current ETag).
  ADD COLUMN IF NOT EXISTS screen_version TEXT;

ALTER TABLE triage_close_items DROP CONSTRAINT IF EXISTS triage_close_items_target_check;
ALTER TABLE triage_close_items ADD CONSTRAINT triage_close_items_target_check
  CHECK (target IN ('not-scored', 'scored', 'chairs-yes', 'chairs-no'));

ALTER TABLE triage_close_items DROP CONSTRAINT IF EXISTS triage_close_items_check;
ALTER TABLE triage_close_items ADD CONSTRAINT triage_close_items_check
  CHECK ((target IN ('not-scored', 'chairs-no') AND band = 'below' AND reason IS NOT NULL)
      OR (target IN ('scored', 'chairs-yes') AND band = 'above' AND reason IS NULL AND notes IS NULL));

ALTER TABLE triage_close_items DROP CONSTRAINT IF EXISTS triage_close_items_screen_outcome_check;
ALTER TABLE triage_close_items ADD CONSTRAINT triage_close_items_screen_outcome_check
  CHECK (screen_outcome IS NULL
      OR (target = 'chairs-yes' AND screen_outcome IN ('scheduled', 'existing', 'unconfirmed', 'not-started')));
