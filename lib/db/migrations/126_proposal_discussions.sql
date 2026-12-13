-- One private discussion per owner and request. No PDF or transcript.
CREATE TABLE IF NOT EXISTS proposal_discussions (
  realm text NOT NULL,
  profile_id integer NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  owner_oid uuid NOT NULL,
  request_id uuid NOT NULL,
  reference uuid NOT NULL UNIQUE,
  fingerprint text NOT NULL,
  expires_at timestamptz NOT NULL,
  draft text CHECK (length(draft) BETWEEN 1 AND 6000),
  read_until timestamptz,
  delivered boolean NOT NULL DEFAULT false,
  reads integer NOT NULL DEFAULT 0,
  PRIMARY KEY (realm, profile_id, owner_oid, request_id)
);
CREATE INDEX IF NOT EXISTS proposal_discussions_expiry ON proposal_discussions (expires_at);
