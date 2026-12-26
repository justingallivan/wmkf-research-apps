-- Append-only local pilot. A request confirms the frozen specialties once.
-- Subsequent revisions are scoped to an exact saved reviewer/suggestion pair.
CREATE TABLE reviewer_fit_history (
  target_host text NOT NULL,
  synthetic_run_id uuid NOT NULL,
  request_id uuid NOT NULL,
  proposal_hash text NOT NULL CHECK (proposal_hash ~ '^[0-9a-f]{64}$'),
  suggestion_id uuid,
  reviewer_id uuid,
  revision integer NOT NULL CHECK (revision > 0),
  action text NOT NULL CHECK (action IN ('confirm', 'assess', 'override', 'reset')),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  actor_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((action = 'confirm' AND suggestion_id IS NULL AND reviewer_id IS NULL AND revision = 1)
      OR (action <> 'confirm' AND suggestion_id IS NOT NULL AND reviewer_id IS NOT NULL))
);
CREATE UNIQUE INDEX reviewer_fit_confirmation ON reviewer_fit_history
  (target_host, synthetic_run_id, request_id, proposal_hash) WHERE action = 'confirm';
CREATE UNIQUE INDEX reviewer_fit_revision ON reviewer_fit_history
  (target_host, synthetic_run_id, request_id, proposal_hash, suggestion_id, reviewer_id, revision)
  WHERE action <> 'confirm';
