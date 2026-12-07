-- J27 triage meeting: the close run's frozen manifest and one outcome per proposal
-- (docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md, build order item 2;
-- section 8 requirements 1, 6 and 7).
--
-- The first call of a close stores every proposal it will write (band, expected
-- status, target write, reason, lead PD, close key) before any write. Later calls
-- resume this manifest only. Each item is acquired with a conditional update
-- (pending -> attempting) before its Dataverse write, so two deliveries cannot write
-- the same proposal, and settled exactly once.
--
-- Additive only: runs started by the deployed scoped close (#714) keep
-- has_manifest = false and are never resumed by the manifest close.
ALTER TABLE triage_close_runs
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'ordinary' CHECK (kind IN ('ordinary', 'about-50')),
  ADD COLUMN IF NOT EXISTS has_manifest BOOLEAN NOT NULL DEFAULT FALSE,
  -- Set when every item is settled and the survivors' bands are stored, or when a
  -- later close supersedes the run.
  ADD COLUMN IF NOT EXISTS finished_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS superseded_by UUID;

CREATE TABLE IF NOT EXISTS triage_close_items (
  run_id UUID NOT NULL REFERENCES triage_close_runs (run_id),
  request_id UUID NOT NULL,
  position INTEGER NOT NULL,
  request_number TEXT,
  band TEXT NOT NULL CHECK (band IN ('above', 'below')),
  -- Raw wmkf_phaseistatus when confirmed (NULL: unset).
  expected_status INTEGER,
  target TEXT NOT NULL CHECK (target IN ('not-scored', 'scored')),
  reason INTEGER,
  notes TEXT,
  lead_pd_id UUID,
  recommendation TEXT,
  close_key TEXT NOT NULL CHECK (close_key ~ '^[0-9a-f]{16}$'),
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'attempting', 'confirmed', 'skipped', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  -- Lease: an attempt older than 5 minutes has lapsed and may be recovered.
  attempt_at TIMESTAMPTZ,
  written_status INTEGER,
  message TEXT,
  settled_at TIMESTAMPTZ,
  PRIMARY KEY (run_id, request_id),
  CHECK ((target = 'not-scored' AND band = 'below' AND reason IS NOT NULL)
      OR (target = 'scored' AND band = 'above' AND reason IS NULL AND notes IS NULL)),
  CHECK ((state IN ('confirmed', 'skipped', 'failed')) = (settled_at IS NOT NULL))
);

-- NULL remains valid for claims made by #714 after rollback.
ALTER TABLE triage_placements ADD COLUMN IF NOT EXISTS closing_attempt INTEGER;

-- Record the recommendation that supplied a survivor placement. A concurrent
-- save can commit later with an earlier transaction timestamp.
ALTER TABLE triage_placements ADD COLUMN IF NOT EXISTS survivor_recommendation TEXT
  CHECK (survivor_recommendation IN ('save', 'triage', 'none'));

CREATE UNIQUE INDEX IF NOT EXISTS triage_close_runs_open_idx ON triage_close_runs (target_host, cycle_code, scope)
  WHERE has_manifest AND finished_at IS NULL;

COMMENT ON TABLE triage_close_items IS 'J27 triage meeting: each close run''s frozen manifest, one row per proposal, with its single outcome.';
