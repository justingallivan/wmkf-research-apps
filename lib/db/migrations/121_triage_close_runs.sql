-- J27 triage meeting: one row per close run, written by the server before the
-- run's first Dataverse write (docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md,
-- build order item 1; Codex branch review, Session 716).
--
-- Binds the server-issued run id to its Dataverse host, cycle, scope ('real':
-- ordinary proposals only; 'rehearsal': test requests only) and a hash of the
-- confirmed list, so a later batch of the same run cannot switch scope or change
-- what the driver confirmed. A continuation whose run is unknown, or whose scope or
-- list differs, is refused before any write or stored band.
--
-- Additive only: the slice 2a close deployed before this file does not read it.
CREATE TABLE IF NOT EXISTS triage_close_runs (
  run_id UUID PRIMARY KEY,
  target_host TEXT NOT NULL,
  cycle_code TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('real', 'rehearsal')),
  -- sha256 (hex) of the confirmed list in order: [[request id, close key], ...].
  confirmed_hash TEXT NOT NULL CHECK (confirmed_hash ~ '^[0-9a-f]{64}$'),
  confirmed_count INTEGER NOT NULL CHECK (confirmed_count >= 0),
  started_by UUID NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS triage_close_runs_cycle_idx ON triage_close_runs (target_host, cycle_code, started_at DESC);

COMMENT ON TABLE triage_close_runs IS 'J27 triage meeting: each close run''s host, cycle, scope and confirmed-list hash, fixed at its first batch.';
