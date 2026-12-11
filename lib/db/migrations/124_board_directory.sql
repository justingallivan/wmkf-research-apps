-- One immutable publication per cycle and environment. Exceptions are recorded
-- in the items alongside the approving staff identity and timestamp.
CREATE TABLE board_directory_editions (
  scope TEXT PRIMARY KEY CHECK (scope IN ('production:J27','sandbox:J27')),
  items JSONB NOT NULL CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) > 0),
  approved_by UUID NOT NULL,
  approved_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE board_directory_links (
  id UUID PRIMARY KEY,
  scope TEXT NOT NULL REFERENCES board_directory_editions(scope),
  roster_id BIGINT NOT NULL,
  recipient_name TEXT NOT NULL,
  email TEXT NOT NULL CHECK (email = lower(email)),
  institutions JSONB NOT NULL CHECK (jsonb_typeof(institutions) = 'array'),
  token_digest TEXT NOT NULL UNIQUE,
  token_ciphertext TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  ceiling TIMESTAMPTZ NOT NULL CHECK (expires_at <= ceiling),
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID,
  updated_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX board_directory_member ON board_directory_links(scope, roster_id) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX board_directory_address ON board_directory_links(scope, email) WHERE revoked_at IS NULL;
