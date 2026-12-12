-- J27 Workbench save dates (Stage 3 decision panel, steps 13-16).
-- Keep only the latest changed save per Dataverse host, request and part.
-- The digest lets readers suppress stale dates without copying staff text.
-- Additive only: Dataverse remains authoritative for the values.
CREATE TABLE IF NOT EXISTS workbench_field_saves (
  target_host TEXT NOT NULL,
  request_id UUID NOT NULL,
  part TEXT NOT NULL CHECK (part IN ('assessment', 'pd-notes')),
  saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  saved_by UUID NOT NULL,
  value_hash TEXT NOT NULL CHECK (value_hash ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (target_host, request_id, part)
);

COMMENT ON TABLE workbench_field_saves IS 'J27 Workbench: latest save per host, request and part, dated only while the content hash matches.';
