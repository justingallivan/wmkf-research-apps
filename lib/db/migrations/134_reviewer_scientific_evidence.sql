-- Private work attribution history. No roster FK, cycle expiry or proposal fit.
-- Each confirmation or withdrawal appends a revision. A concurrent editor
-- with the same predecessor loses the unique-key race and must reload.
CREATE TABLE reviewer_scientific_evidence (
  target_host text NOT NULL,
  synthetic_run_id uuid NOT NULL,
  request_id uuid NOT NULL,
  suggestion_id uuid NOT NULL,
  reviewer_id uuid NOT NULL,
  binding_hash text NOT NULL CHECK (binding_hash ~ '^[a-f0-9]{64}$'),
  work_id text NOT NULL CHECK (length(work_id) BETWEEN 1 AND 256),
  revision integer NOT NULL CHECK (revision > 0),
  decision text NOT NULL CHECK (decision IN ('confirmed', 'withdrawn')),
  publication jsonb,
  actor_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (target_host, synthetic_run_id, request_id, suggestion_id, reviewer_id, work_id, revision),
  CHECK ((decision = 'withdrawn' AND publication IS NULL AND revision > 1)
      OR (decision = 'confirmed' AND publication IS NOT NULL
          AND jsonb_typeof(publication) = 'object'
          AND publication ?& ARRAY['title', 'authors', 'year', 'attribution']
          AND octet_length(publication::text) <= 65536))
);
