-- Advisor proposal links (docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md,
-- "Advisor links", decision 21). One expiring, revocable no-login link per
-- advisor and proposal: it opens that one proposal's staff version and nothing
-- else (no list page), so forwarding one link shares one proposal. Separate from
-- proposal_list_links, so a Board list action can never change what an advisor
-- link opens.
-- roster_id is the advisor (expertise roster identity, no foreign key, as in
-- proposal_list_advisor_picks); recipient_email is the delivery address: the
-- roster email for an ordinary link, the signed-in staff member for a test link.
-- owner_staff is set only for test links, so two test advisors rehearsed by one
-- staff member, or the same advisor rehearsed by two, never share a link.
-- token_digest is the SHA-256 of the token (checked on every open);
-- token_ciphertext is the token sealed with lib/utils/encryption.js so the same
-- URL can be copied again. The raw token is never stored in clear.
-- An untick revokes the advisor's live links for that proposal in the same
-- statement that deletes the pick (lib/services/proposal-lists/list-store.js).
-- picked_at copies the pick's own picked_at when the link is made: a link opens
-- only while that same pick exists, so a link that raced an untick stays dead
-- even after a re-tick (a re-tick is a new pick with a new picked_at).

CREATE TABLE IF NOT EXISTS advisor_proposal_links (
  id UUID PRIMARY KEY,
  cycle_code TEXT NOT NULL,
  list_kind TEXT NOT NULL,
  roster_id INTEGER NOT NULL,
  recipient_name TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  owner_staff UUID,
  request_id UUID NOT NULL,
  request_number TEXT NOT NULL,
  picked_at TIMESTAMPTZ NOT NULL,
  jti TEXT NOT NULL UNIQUE,
  token_digest CHAR(64) NOT NULL UNIQUE,
  token_ciphertext TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  revoked_by UUID,
  CONSTRAINT advisor_proposal_links_cycle_shape CHECK (cycle_code ~ '^[JD][0-9]{2}$'),
  CONSTRAINT advisor_proposal_links_kind CHECK (list_kind IN ('ordinary', 'test')),
  CONSTRAINT advisor_proposal_links_roster CHECK (roster_id > 0),
  CONSTRAINT advisor_proposal_links_email_lower CHECK (recipient_email = lower(recipient_email)),
  CONSTRAINT advisor_proposal_links_owner_shape CHECK ((list_kind = 'test') = (owner_staff IS NOT NULL)),
  CONSTRAINT advisor_proposal_links_number_shape CHECK (request_number ~ '^[0-9]{1,12}$'),
  CONSTRAINT advisor_proposal_links_digest_shape CHECK (token_digest ~ '^[0-9a-f]{64}$'),
  CONSTRAINT advisor_proposal_links_revocation_shape CHECK (
    (revoked_at IS NULL AND revoked_by IS NULL) OR revoked_at IS NOT NULL
  )
);

-- At most one live link per cycle, kind, advisor, proposal and (test only)
-- staff member. A concurrent second create conflicts here and reads the winner.
CREATE UNIQUE INDEX IF NOT EXISTS idx_advisor_proposal_links_live
  ON advisor_proposal_links (
    cycle_code, list_kind, roster_id, request_id,
    COALESCE(owner_staff, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  WHERE revoked_at IS NULL;

-- The untick path revokes by request and advisor.
CREATE INDEX IF NOT EXISTS idx_advisor_proposal_links_pick
  ON advisor_proposal_links (request_id, roster_id)
  WHERE revoked_at IS NULL;

COMMENT ON TABLE advisor_proposal_links IS
  'Expiring, revocable no-login links, one per advisor and proposal, each opening that one proposal''s staff version; stores a token digest and sealed token, never the raw token. Revoked on untick.';
