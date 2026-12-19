-- All proposals for any cycle, and emailing each personal link
-- (docs/plans/SCORED_PROPOSALS_SHARING_PLAN_2026-12-17.md, step A; owner decisions 36 to 39).
--
-- 1. The edition scope CHECK becomes one anchored pattern. Courtesy scopes are
--    {environment}:{cycle}; Scored scopes ({environment}:{cycle}:scored) are
--    admitted now so step B needs no second change to this rule. The two
--    existing values (production:J27, sandbox:J27) match it unchanged. Cycles
--    before June 2027 also match; the staff actions refuse them.
-- 2. board_directory_email_sends: one row per email prepared for one personal
--    link, or one "sent by hand" record. The app send follows the advisor email
--    ledger (migration 118): prepared -> activity_created -> send_requested ->
--    sent, or failed when Dynamics closes the activity without sending it.
--    dispatch_attempted_at is set just before the Dynamics SendEmail call; once
--    it is set the record stays reserved (send_requested) until Dynamics proves
--    it was sent or closed unsent, or a person marks it sent. There is no
--    manual release: to send again, staff revoke the link and issue a new one.
--    No composed body and no URL is stored; the token stays sealed in
--    board_directory_links. preview_hash covers the rendered HTML (which holds
--    the URL), sender, recipient, subject and link.

-- Drop the J27-only scope CHECK from migration 124 whatever name it was given
-- (unnamed there; Postgres normally calls it board_directory_editions_scope_check),
-- and any earlier copy of the new rule, so a replay is safe. The items CHECK is
-- left alone.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'board_directory_editions'::regclass AND contype = 'c'
       AND (conname = 'board_directory_editions_scope_shape' OR pg_get_constraintdef(oid) LIKE '%scope%')
  LOOP
    EXECUTE format('ALTER TABLE board_directory_editions DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE board_directory_editions ADD CONSTRAINT board_directory_editions_scope_shape
  CHECK (scope ~ '^(production|sandbox):[JD][0-9]{2}(:scored)?$');

CREATE TABLE IF NOT EXISTS board_directory_email_sends (
  operation_id UUID PRIMARY KEY,
  link_id UUID NOT NULL REFERENCES board_directory_links(id),
  state TEXT NOT NULL DEFAULT 'prepared',
  acting_user_system_id UUID NOT NULL,
  recipient_name TEXT,
  recipient_email TEXT,
  from_email TEXT,
  subject TEXT,
  message_text TEXT,
  body_sha256 CHAR(64),
  preview_hash CHAR(64),
  dynamics_email_id UUID,
  dynamics_statecode INTEGER,
  dynamics_statuscode INTEGER,
  send_requested_at TIMESTAMPTZ,
  dispatch_attempted_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  resolved_by UUID,
  resolved_at TIMESTAMPTZ,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  lease_token UUID,
  locked_until TIMESTAMPTZ,
  last_error_code TEXT,
  last_error_message TEXT,
  last_failed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT board_directory_email_sends_state CHECK (
    state IN ('prepared', 'activity_created', 'send_requested', 'sent', 'failed', 'sent_by_hand')
  ),
  -- An app email carries its full preview; a hand record carries none of it.
  CONSTRAINT board_directory_email_sends_shape CHECK (
    (state = 'sent_by_hand'
      AND recipient_email IS NULL AND from_email IS NULL AND subject IS NULL AND message_text IS NULL
      AND body_sha256 IS NULL AND preview_hash IS NULL AND dynamics_email_id IS NULL
      AND send_requested_at IS NULL AND dispatch_attempted_at IS NULL AND sent_at IS NOT NULL)
    OR (state <> 'sent_by_hand'
      AND recipient_name IS NOT NULL AND recipient_email IS NOT NULL AND from_email IS NOT NULL
      AND subject IS NOT NULL AND message_text IS NOT NULL
      AND body_sha256 IS NOT NULL AND preview_hash IS NOT NULL)
  ),
  CONSTRAINT board_directory_email_sends_email_lower CHECK (
    (recipient_email IS NULL OR recipient_email = lower(recipient_email))
    AND (from_email IS NULL OR from_email = lower(from_email))
  ),
  CONSTRAINT board_directory_email_sends_hash_shape CHECK (
    (body_sha256 IS NULL OR body_sha256 ~ '^[0-9a-f]{64}$')
    AND (preview_hash IS NULL OR preview_hash ~ '^[0-9a-f]{64}$')
  ),
  -- A dispatch can only be attempted after send intent is recorded.
  CONSTRAINT board_directory_email_sends_dispatch_shape CHECK (
    dispatch_attempted_at IS NULL OR send_requested_at IS NOT NULL
  ),
  CONSTRAINT board_directory_email_sends_lease_shape CHECK (
    (lease_token IS NULL AND locked_until IS NULL)
    OR (lease_token IS NOT NULL AND locked_until IS NOT NULL)
  ),
  CONSTRAINT board_directory_email_sends_resolution_shape CHECK (
    (resolved_by IS NULL AND resolved_at IS NULL)
    OR (resolved_by IS NOT NULL AND resolved_at IS NOT NULL AND state IN ('sent', 'sent_by_hand'))
  )
);

-- One email per link (decision 39), however it went out: at most one record
-- that is being sent, was sent, or was sent by hand.
CREATE UNIQUE INDEX IF NOT EXISTS uq_board_directory_email_sends_one_per_link
  ON board_directory_email_sends (link_id)
  WHERE state IN ('send_requested', 'sent', 'sent_by_hand');

CREATE INDEX IF NOT EXISTS idx_board_directory_email_sends_link
  ON board_directory_email_sends (link_id, created_at DESC);

COMMENT ON TABLE board_directory_email_sends IS
  'Emails of personal directory links sent from Share Proposals through Dynamics, plus "sent by hand" records; at most one reserving record per link; stores the authored message and hashes, never the composed body or any URL.';
COMMENT ON COLUMN board_directory_email_sends.dispatch_attempted_at IS
  'Set just before the Dynamics SendEmail call. Once set, the record is released only on Dynamics proof (sent or closed unsent) or a manual Mark as sent.';
