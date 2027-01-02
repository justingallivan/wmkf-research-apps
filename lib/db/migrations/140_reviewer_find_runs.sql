CREATE TABLE IF NOT EXISTS reviewer_find_runs (
  id uuid PRIMARY KEY, host text NOT NULL, request_id uuid NOT NULL, actor uuid NOT NULL,
  revision text NOT NULL, brief text NOT NULL, started_at timestamptz NOT NULL DEFAULT now(),
  state text NOT NULL CHECK (state IN ('searching','contacts','complete','partial','failed')),
  warnings jsonb NOT NULL DEFAULT '[]', leads jsonb NOT NULL DEFAULT '[]'
);
CREATE UNIQUE INDEX IF NOT EXISTS reviewer_find_active ON reviewer_find_runs(host, request_id)
  WHERE state IN ('searching','contacts');
CREATE INDEX IF NOT EXISTS reviewer_find_recent ON reviewer_find_runs(host, request_id, started_at DESC);
CREATE TABLE IF NOT EXISTS reviewer_invitation_address (
  host text NOT NULL, request_id uuid NOT NULL, suggestion uuid NOT NULL, reviewer uuid NOT NULL,
  email text NOT NULL, actor uuid NOT NULL, version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(host,request_id,suggestion,reviewer)
);
