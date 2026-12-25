-- Request-scoped specialty history, independent of candidate retention.
CREATE TABLE reviewer_specialty_history (
  target_host text NOT NULL,
  synthetic_run_id uuid NOT NULL,
  request_id uuid NOT NULL,
  proposal_hash text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  areas jsonb NOT NULL CHECK (jsonb_typeof(areas) = 'array'),
  next_role integer NOT NULL CHECK (next_role > 0),
  actor_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (target_host, synthetic_run_id, request_id, proposal_hash, revision)
);

-- Bibliographic suggestions only. Never authoritative attribution or contact.
CREATE TABLE reviewer_find_citations (
  target_host text NOT NULL,
  synthetic_run_id uuid NOT NULL,
  request_id uuid NOT NULL,
  suggestion_id uuid NOT NULL,
  reviewer_id uuid NOT NULL,
  identity_hash text NOT NULL,
  packet_hash text NOT NULL,
  works jsonb NOT NULL CHECK (jsonb_typeof(works) = 'array'),
  captured_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  linked_at timestamptz,
  PRIMARY KEY (target_host, synthetic_run_id, request_id, suggestion_id, reviewer_id, identity_hash, packet_hash)
);
