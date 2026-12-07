-- J27 triage meeting: the close run's frozen manifest and one outcome per proposal
-- (docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md, build order item 2;
-- section 8 requirements 1, 6 and 7).
--
-- Additive and replay-safe: #714 runs keep has_manifest = FALSE and are ignored
-- by the open-run partial unique index and by Resume. triage_placements is left
-- untouched so rollback to #714 requires no schema changes.

ALTER TABLE triage_close_runs
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'ordinary'
    CHECK (kind IN ('ordinary', 'about-50')),
  ADD COLUMN IF NOT EXISTS has_manifest BOOLEAN NOT NULL DEFAULT FALSE,
  -- Set when every item is settled and survivors are stored, or when superseded.
  ADD COLUMN IF NOT EXISTS finished_at TIMESTAMPTZ,
  -- Not a foreign key: the superseded run is updated before the replacement row is inserted.
  ADD COLUMN IF NOT EXISTS superseded_by UUID;

CREATE TABLE IF NOT EXISTS triage_close_items (
  run_id UUID NOT NULL REFERENCES triage_close_runs (run_id),
  request_id UUID NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  request_number TEXT,
  band TEXT NOT NULL CHECK (band IN ('above', 'below')),
  -- Raw wmkf_phaseistatus when confirmed (NULL: unset).
  expected_status INTEGER,
  target TEXT NOT NULL CHECK (target IN ('not-scored', 'scored')),
  reason INTEGER,
  notes TEXT,
  lead_pd_id UUID,
  recommendation TEXT CHECK (recommendation IN ('save', 'triage')),
  close_key TEXT NOT NULL CHECK (close_key ~ '^[0-9a-f]{16}$'),
  state TEXT NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'attempting', 'confirmed', 'skipped', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  -- Single close lease: live while attempt_at >= statement_timestamp() - INTERVAL '5 minutes'.
  attempt_at TIMESTAMPTZ,
  written_status INTEGER,
  message TEXT,
  settled_at TIMESTAMPTZ,
  PRIMARY KEY (run_id, request_id),
  CHECK ((target = 'not-scored' AND band = 'below' AND reason IS NOT NULL)
      OR (target = 'scored' AND band = 'above' AND reason IS NULL AND notes IS NULL)),
  CHECK (state <> 'attempting' OR (attempt_at IS NOT NULL AND attempts > 0)),
  CHECK ((state IN ('confirmed', 'skipped', 'failed')) = (settled_at IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS triage_close_runs_open_idx
  ON triage_close_runs (target_host, cycle_code, scope)
  WHERE has_manifest AND finished_at IS NULL;

-- Hot partial index (0-1 rows in steady state) for all live-attempt guards.
CREATE INDEX IF NOT EXISTS triage_close_items_attempting_idx
  ON triage_close_items (request_id, run_id, attempt_at)
  WHERE state = 'attempting';

-- Supports saveTriageRecommendation's post-check settled-not-scored guard and per-request lookups.
CREATE INDEX IF NOT EXISTS triage_close_items_request_idx
  ON triage_close_items (request_id);

COMMENT ON TABLE triage_close_items IS
  'J27 triage meeting: each close run''s frozen manifest, one row per proposal, with its single lease and outcome.';
