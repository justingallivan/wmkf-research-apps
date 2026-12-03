-- J27 triage meeting screen, slice 2a (docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md;
-- D83 (4)-(6), (13)-(15), (18), (19), (21) in docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md).
-- Working state for the meeting. Dataverse is written only when a meeting closes
-- (Below the line -> Not Scored with its reason). Every row carries the
-- Dataverse host (as migration 115) because Preview can share this database.

-- Who is driving the meeting for a cycle. Anyone with Workbench access can take over.
CREATE TABLE IF NOT EXISTS triage_meeting_driver (
  target_host TEXT NOT NULL,
  cycle_code TEXT NOT NULL,
  driver_systemuser_id UUID NOT NULL,
  driver_name TEXT,
  since TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (target_host, cycle_code)
);

-- Where a proposal sits. No row: the band comes from the lead PD recommendation.
-- Each close stores a row for every surviving proposal, so the next meeting starts
-- where this one ended. A confirmed triage deletes its row.
CREATE TABLE IF NOT EXISTS triage_placements (
  target_host TEXT NOT NULL,
  request_id UUID NOT NULL,
  cycle_code TEXT NOT NULL,
  band TEXT NOT NULL CHECK (band IN ('above', 'bubble', 'below')),
  reason INTEGER,
  notes TEXT,
  placed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  placed_by UUID,
  -- Set while a close is writing this proposal (claimed before the Dataverse write);
  -- moves are refused while it is set, and a claim older than 5 minutes has lapsed.
  closing_run UUID,
  closing_at TIMESTAMPTZ,
  PRIMARY KEY (target_host, request_id),
  CHECK ((band = 'below' AND reason IS NOT NULL) OR (band <> 'below' AND reason IS NULL AND notes IS NULL))
);

-- Permanent log: moves, take-overs and each close's result per proposal.
CREATE TABLE IF NOT EXISTS triage_moves (
  id BIGSERIAL PRIMARY KEY,
  target_host TEXT NOT NULL,
  cycle_code TEXT NOT NULL,
  request_id UUID,
  action TEXT NOT NULL CHECK (action IN ('move', 'take-over', 'close-confirmed', 'close-skipped', 'close-failed')),
  from_band TEXT,
  to_band TEXT,
  reason INTEGER,
  notes TEXT,
  message TEXT,
  -- Server-issued id of one close (all its batches), so a retry excludes only this run's attempts.
  run_id UUID,
  actor_systemuser_id UUID NOT NULL,
  actor_name TEXT,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS triage_moves_cycle_idx ON triage_moves (target_host, cycle_code, at DESC);

COMMENT ON TABLE triage_meeting_driver IS 'J27 triage meeting: the current driver per Dataverse host and cycle.';
COMMENT ON TABLE triage_placements IS 'J27 triage meeting: a proposal''s band (above, bubble, below) and its triage reason when below.';
COMMENT ON TABLE triage_moves IS 'J27 triage meeting: permanent log of moves, take-overs and close results.';
