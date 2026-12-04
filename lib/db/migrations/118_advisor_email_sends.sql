-- Advisor emails sent from Share Proposals
-- (docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md, decision 22).
-- One row per prepared email to one advisor; the CSO previews it, then sends it
-- through Dynamics from her own mailbox. The send follows the agenda ledger
-- (migration 041): prepared -> activity_created -> send_requested -> sent, or
-- failed when Dynamics closes the activity without sending it. A failed attempt
-- that may be retried keeps its state and records last_error_*.
-- No composed body and no URL is stored: the links are bearer tokens and
-- advisor_proposal_links already holds them sealed. The body is re-rendered
-- from message_text and the items' links; body_sha256 is the SHA-256 of the
-- rendered HTML (compared with the Dynamics activity's description) and
-- preview_hash covers that HTML plus sender, recipient, subject and item set.
-- owner_staff is set only for a test send (to the signed-in staff member, as in
-- migration 117), so ordinary sends to one advisor share one scope across staff.
-- resolved_by/resolved_at record a manual "Mark as sent" after the sender
-- checked Sent Items for a send Dynamics never confirmed.

CREATE TABLE IF NOT EXISTS advisor_email_sends (
  operation_id UUID PRIMARY KEY,
  cycle_code TEXT NOT NULL,
  list_kind TEXT NOT NULL,
  roster_id INTEGER NOT NULL,
  owner_staff UUID,
  recipient_name TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  from_email TEXT NOT NULL,
  acting_user_system_id UUID NOT NULL,
  subject TEXT NOT NULL,
  message_text TEXT NOT NULL,
  body_sha256 CHAR(64) NOT NULL,
  preview_hash CHAR(64) NOT NULL,
  state TEXT NOT NULL DEFAULT 'prepared',
  dynamics_email_id UUID,
  dynamics_statecode INTEGER,
  dynamics_statuscode INTEGER,
  send_requested_at TIMESTAMPTZ,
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
  CONSTRAINT advisor_email_sends_cycle_shape CHECK (cycle_code ~ '^[JD][0-9]{2}$'),
  CONSTRAINT advisor_email_sends_kind CHECK (list_kind IN ('ordinary', 'test')),
  CONSTRAINT advisor_email_sends_roster CHECK (roster_id > 0),
  CONSTRAINT advisor_email_sends_owner_shape CHECK ((list_kind = 'test') = (owner_staff IS NOT NULL)),
  CONSTRAINT advisor_email_sends_email_lower CHECK (
    recipient_email = lower(recipient_email) AND from_email = lower(from_email)
  ),
  CONSTRAINT advisor_email_sends_hash_shape CHECK (
    body_sha256 ~ '^[0-9a-f]{64}$' AND preview_hash ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT advisor_email_sends_state CHECK (
    state IN ('prepared', 'activity_created', 'send_requested', 'sent', 'failed')
  ),
  CONSTRAINT advisor_email_sends_lease_shape CHECK (
    (lease_token IS NULL AND locked_until IS NULL)
    OR (lease_token IS NOT NULL AND locked_until IS NOT NULL)
  ),
  CONSTRAINT advisor_email_sends_resolution_shape CHECK (
    (resolved_by IS NULL AND resolved_at IS NULL)
    OR (resolved_by IS NOT NULL AND resolved_at IS NOT NULL AND state = 'sent')
  )
);

-- One unresolved send per advisor scope: a second transport is refused while
-- Dynamics has not confirmed the first. COALESCE so ordinary sends (owner_staff
-- NULL) share one scope.
CREATE UNIQUE INDEX IF NOT EXISTS uq_advisor_email_sends_one_unresolved
  ON advisor_email_sends (
    cycle_code, list_kind, roster_id,
    COALESCE(owner_staff, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  WHERE state = 'send_requested';

-- Status reads per cycle and advisor.
CREATE INDEX IF NOT EXISTS idx_advisor_email_sends_scope
  ON advisor_email_sends (cycle_code, roster_id, state);

CREATE TABLE IF NOT EXISTS advisor_email_send_items (
  send_id UUID NOT NULL REFERENCES advisor_email_sends(operation_id) ON DELETE CASCADE,
  link_id UUID NOT NULL REFERENCES advisor_proposal_links(id),
  section TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (send_id, link_id),
  CONSTRAINT advisor_email_send_items_section CHECK (section IN ('new', 'earlier')),
  CONSTRAINT advisor_email_send_items_position CHECK (position >= 0)
);

-- "Already sent" reads by link.
CREATE INDEX IF NOT EXISTS idx_advisor_email_send_items_link
  ON advisor_email_send_items (link_id);

COMMENT ON TABLE advisor_email_sends IS
  'Advisor emails prepared and sent from Share Proposals through Dynamics, with lease-fenced send recovery; stores the authored message and hashes, never the composed body or any URL.';
COMMENT ON COLUMN advisor_email_sends.sent_at IS
  'When Dynamics readback proved Pending Send, Sending, or Sent (or a manual Mark as sent); not proof of inbox delivery.';
COMMENT ON TABLE advisor_email_send_items IS
  'The advisor proposal links one advisor email contained, in order, each marked new or sent earlier.';
