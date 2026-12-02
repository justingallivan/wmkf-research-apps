-- J27 triage recommendations (docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md, D83
-- (2), (9), (16), (19); confirmed 2026-12-02). Before each triage meeting a
-- Program Director recommends "Save for now" or "Triage" (with a reason) for a
-- proposal. A recommendation is working state, never the official Phase I
-- status: Dataverse is written only when a meeting confirms a triage (slice 2).
-- One row per request per PD so PDs who ask to read a proposal (D83 (7), not
-- yet built) can recommend beside the lead PD. reason holds the existing
-- wmkf_declinereason option value (shared/config/triageReasons.js); notes is the
-- Other explanation. A row is replaced on every save; history is not kept here.

CREATE TABLE IF NOT EXISTS triage_recommendations (
  request_id UUID NOT NULL,
  pd_systemuser_id UUID NOT NULL,
  recommendation TEXT NOT NULL CHECK (recommendation IN ('save', 'triage')),
  reason INTEGER,
  notes TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (request_id, pd_systemuser_id),
  CHECK ((recommendation = 'save' AND reason IS NULL AND notes IS NULL)
      OR (recommendation = 'triage' AND reason IS NOT NULL))
);

COMMENT ON TABLE triage_recommendations IS
  'J27 Program Director triage recommendations (Save for now / Triage with a reason); working state until a triage meeting confirms a disposition.';
