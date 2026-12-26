-- Append-only planning decisions. Never a delivery queue.
CREATE TABLE reviewer_panel_history (
  target_host text NOT NULL,
  synthetic_run_id uuid NOT NULL,
  request_id uuid NOT NULL,
  proposal_hash text NOT NULL CHECK (proposal_hash ~ '^[0-9a-f]{64}$'),
  revision integer NOT NULL CHECK (revision > 0),
  decisions jsonb NOT NULL CHECK (jsonb_typeof(decisions) = 'array'),
  actor_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (target_host, synthetic_run_id, request_id, proposal_hash, revision)
);
