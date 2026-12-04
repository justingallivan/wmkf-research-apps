/**
 * Postgres ledger for advisor emails (migration 118,
 * docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md "Send record").
 * The lease and state steps follow the agenda ledger
 * (lib/services/meeting-tracker/agenda-store.js). No composed body and no URL
 * is stored; items point at advisor_proposal_links rows.
 */
import crypto from 'node:crypto';
import { sql } from '@vercel/postgres';

const ERROR_MAX = 1000;
const NO_OWNER = '00000000-0000-0000-0000-000000000000';

function leaseSeconds(lockSeconds) {
  return Math.min(900, Math.max(30, Number(lockSeconds) || 300));
}

/**
 * Insert one prepared send and its items in one statement (both or neither).
 * `items`: [{ linkId, section: 'new'|'earlier', position }].
 */
export async function createSendWithItems(input) {
  const items = JSON.stringify(input.items.map((item) => ({
    link_id: item.linkId, section: item.section, position: item.position,
  })));
  const result = await sql`
    WITH send AS (
      INSERT INTO advisor_email_sends (
        operation_id, cycle_code, list_kind, roster_id, owner_staff, recipient_name, recipient_email,
        from_email, acting_user_system_id, subject, message_text, body_sha256, preview_hash
      ) VALUES (
        ${input.operationId}, ${input.cycleCode}, ${input.listKind}, ${input.rosterId}, ${input.ownerStaff},
        ${input.recipientName}, ${input.recipientEmail}, ${input.fromEmail}, ${input.actingUserSystemId},
        ${input.subject}, ${input.messageText}, ${input.bodySha256}, ${input.previewHash}
      )
      RETURNING *
    ), items AS (
      INSERT INTO advisor_email_send_items (send_id, link_id, section, position)
      SELECT send.operation_id, item.link_id, item.section, item.position
        FROM send, jsonb_to_recordset(${items}::jsonb) AS item(link_id UUID, section TEXT, position INTEGER)
      RETURNING 1
    )
    SELECT send.*, (SELECT COUNT(*) FROM items)::int AS item_count FROM send
  `;
  return result.rows[0] || null;
}

export async function getSend(operationId) {
  const result = await sql`SELECT * FROM advisor_email_sends WHERE operation_id = ${operationId} LIMIT 1`;
  return result.rows[0] || null;
}

/** The send's items in email order, with each link's current state. */
export async function listSendItems(operationId) {
  const result = await sql`
    SELECT i.link_id, i.section, i.position, l.request_id, l.request_number, l.picked_at,
           l.token_digest, l.token_ciphertext, l.expires_at, l.revoked_at, l.roster_id,
           EXISTS (
             SELECT 1 FROM proposal_list_advisor_picks p
              WHERE p.request_id = l.request_id AND p.roster_id = l.roster_id AND p.picked_at = l.picked_at
           ) AS pick_live
      FROM advisor_email_send_items i
      JOIN advisor_proposal_links l ON l.id = i.link_id
     WHERE i.send_id = ${operationId}
     ORDER BY i.position
  `;
  return result.rows;
}

/** The unresolved (send_requested) send for one advisor scope, or null. */
export async function getUnresolvedSend({ cycleCode, listKind, rosterId, ownerStaff }) {
  const result = await sql`
    SELECT * FROM advisor_email_sends
     WHERE cycle_code = ${cycleCode} AND list_kind = ${listKind} AND roster_id = ${rosterId}
       AND COALESCE(owner_staff, ${NO_OWNER}::uuid) = COALESCE(${ownerStaff}::uuid, ${NO_OWNER}::uuid)
       AND state = 'send_requested'
     ORDER BY send_requested_at DESC NULLS LAST, created_at DESC
     LIMIT 1
  `;
  return result.rows[0] || null;
}

/**
 * A send in the same scope that reached `sent` after `operationId` was
 * prepared (another preview of the same advisor went out first). Compared in
 * SQL, so no timestamp passes through JavaScript.
 */
export async function getSentSince({ cycleCode, listKind, rosterId, ownerStaff, operationId }) {
  const result = await sql`
    SELECT operation_id, sent_at FROM advisor_email_sends
     WHERE cycle_code = ${cycleCode} AND list_kind = ${listKind} AND roster_id = ${rosterId}
       AND COALESCE(owner_staff, ${NO_OWNER}::uuid) = COALESCE(${ownerStaff}::uuid, ${NO_OWNER}::uuid)
       AND state = 'sent' AND operation_id <> ${operationId}
       AND sent_at > (SELECT created_at FROM advisor_email_sends WHERE operation_id = ${operationId})
     LIMIT 1
  `;
  return result.rows[0] || null;
}

/**
 * For the status projection, in one cycle: every live link (ordinary, and the
 * owner's own test links; never another staff member's), with whether its pick
 * is still the same one, when a confirmed email last contained it, and whether
 * any prepared email ever contained it (a live link in no email was made by
 * the old Copy email); every unresolved send; and each advisor's last
 * confirmed email per kind, which stays after an untick.
 */
export async function listCycleSendState({ cycleCode, ownerStaff }) {
  const [links, unresolved, lastSent] = await Promise.all([
    sql`
      SELECT l.id, l.list_kind, l.roster_id, l.request_id, l.picked_at, l.expires_at,
             EXISTS (
               SELECT 1 FROM proposal_list_advisor_picks p
                WHERE p.request_id = l.request_id AND p.roster_id = l.roster_id AND p.picked_at = l.picked_at
             ) AS pick_live,
             (SELECT MAX(s.sent_at) FROM advisor_email_send_items i
                JOIN advisor_email_sends s ON s.operation_id = i.send_id
               WHERE i.link_id = l.id AND s.state = 'sent') AS last_sent_at,
             EXISTS (SELECT 1 FROM advisor_email_send_items i WHERE i.link_id = l.id) AS has_items
        FROM advisor_proposal_links l
       WHERE l.cycle_code = ${cycleCode} AND l.revoked_at IS NULL
         AND (l.list_kind = 'ordinary' OR l.owner_staff = ${ownerStaff}::uuid)
    `,
    sql`
      SELECT operation_id, list_kind, roster_id, send_requested_at, last_error_code, preview_hash
        FROM advisor_email_sends
       WHERE cycle_code = ${cycleCode} AND state = 'send_requested'
         AND (list_kind = 'ordinary' OR owner_staff = ${ownerStaff}::uuid)
    `,
    sql`
      SELECT roster_id, list_kind, MAX(sent_at) AS sent_at
        FROM advisor_email_sends
       WHERE cycle_code = ${cycleCode} AND state = 'sent'
         AND (list_kind = 'ordinary' OR owner_staff = ${ownerStaff}::uuid)
       GROUP BY roster_id, list_kind
    `,
  ]);
  return { links: links.rows, unresolved: unresolved.rows, lastSent: lastSent.rows };
}

export async function claimSend(operationId, { lockSeconds = 300 } = {}) {
  const leaseToken = crypto.randomUUID();
  const seconds = leaseSeconds(lockSeconds);
  const result = await sql`
    UPDATE advisor_email_sends
       SET lease_token = ${leaseToken},
           locked_until = NOW() + (${seconds} || ' seconds')::INTERVAL,
           attempt_count = attempt_count + 1,
           last_error_code = NULL,
           last_error_message = NULL,
           updated_at = NOW()
     WHERE operation_id = ${operationId}
       AND state NOT IN ('sent', 'failed')
       AND (locked_until IS NULL OR locked_until < NOW())
     RETURNING *
  `;
  return result.rows[0] || null;
}

export async function recordEmailActivity(attempt, emailId) {
  const result = await sql`
    UPDATE advisor_email_sends
       SET dynamics_email_id = COALESCE(dynamics_email_id, ${emailId}),
           state = CASE WHEN state = 'prepared' THEN 'activity_created' ELSE state END,
           updated_at = NOW()
     WHERE operation_id = ${attempt.operation_id}
       AND lease_token = ${attempt.lease_token}
       AND (dynamics_email_id IS NULL OR dynamics_email_id = ${emailId})
     RETURNING *
  `;
  return result.rows[0] || null;
}

/** Durable send intent. The partial unique index refuses a second unresolved send in the scope. */
export async function recordSendRequested(attempt) {
  const result = await sql`
    UPDATE advisor_email_sends
       SET state = 'send_requested',
           send_requested_at = COALESCE(send_requested_at, NOW()),
           updated_at = NOW()
     WHERE operation_id = ${attempt.operation_id}
       AND lease_token = ${attempt.lease_token}
       AND dynamics_email_id IS NOT NULL
     RETURNING *
  `;
  return result.rows[0] || null;
}

export async function recordDraftReconciled(attempt, status = {}) {
  const result = await sql`
    UPDATE advisor_email_sends
       SET state = 'activity_created',
           send_requested_at = NULL,
           dynamics_statecode = ${status.statecode ?? null},
           dynamics_statuscode = ${status.statuscode ?? null},
           updated_at = NOW()
     WHERE operation_id = ${attempt.operation_id}
       AND lease_token = ${attempt.lease_token}
       AND state = 'send_requested'
       AND dynamics_email_id IS NOT NULL
     RETURNING *
  `;
  return result.rows[0] || null;
}

export async function recordTerminalFailure(attempt, status = {}, message = 'Dynamics closed the email without sending it.') {
  const result = await sql`
    UPDATE advisor_email_sends
       SET state = 'failed',
           dynamics_statecode = ${status.statecode ?? null},
           dynamics_statuscode = ${status.statuscode ?? null},
           lease_token = NULL,
           locked_until = NULL,
           last_error_code = 'advisor_email_send_terminal',
           last_error_message = ${String(message).slice(0, ERROR_MAX)},
           last_failed_at = NOW(),
           updated_at = NOW()
     WHERE operation_id = ${attempt.operation_id}
       AND lease_token = ${attempt.lease_token}
       AND state = 'send_requested'
       AND dynamics_email_id IS NOT NULL
     RETURNING *
  `;
  return result.rows[0] || null;
}

export async function renewSendLease(attempt, { lockSeconds = 300 } = {}) {
  const seconds = leaseSeconds(lockSeconds);
  const result = await sql`
    UPDATE advisor_email_sends
       SET locked_until = NOW() + (${seconds} || ' seconds')::INTERVAL,
           updated_at = NOW()
     WHERE operation_id = ${attempt.operation_id}
       AND lease_token = ${attempt.lease_token}
       AND state = 'send_requested'
     RETURNING *
  `;
  return result.rows[0] || null;
}

export async function recordSent(attempt, status = {}) {
  const result = await sql`
    UPDATE advisor_email_sends
       SET state = 'sent',
           send_requested_at = COALESCE(send_requested_at, NOW()),
           sent_at = COALESCE(sent_at, NOW()),
           dynamics_statecode = ${status.statecode ?? null},
           dynamics_statuscode = ${status.statuscode ?? null},
           lease_token = NULL,
           locked_until = NULL,
           last_error_code = NULL,
           last_error_message = NULL,
           updated_at = NOW()
     WHERE operation_id = ${attempt.operation_id}
       AND lease_token = ${attempt.lease_token}
       AND dynamics_email_id IS NOT NULL
     RETURNING *
  `;
  return result.rows[0] || null;
}

export async function recordFailure(attempt, error, code = 'advisor_email_send_failed') {
  const message = String(error?.message || error || 'Advisor email send failed').slice(0, ERROR_MAX);
  const result = await sql`
    UPDATE advisor_email_sends
       SET lease_token = NULL,
           locked_until = NULL,
           last_error_code = ${String(code).slice(0, 100)},
           last_error_message = ${message},
           last_failed_at = NOW(),
           updated_at = NOW()
     WHERE operation_id = ${attempt.operation_id}
       AND lease_token = ${attempt.lease_token}
     RETURNING *
  `;
  return result.rows[0] || null;
}

/**
 * Manual "Mark as sent" for an unresolved send after the sender checked Sent
 * Items. Only a send_requested row no other request holds a live lease on.
 */
export async function markSentManually(operationId, resolvedBy) {
  const result = await sql`
    UPDATE advisor_email_sends
       SET state = 'sent',
           sent_at = COALESCE(sent_at, NOW()),
           resolved_by = ${resolvedBy},
           resolved_at = NOW(),
           lease_token = NULL,
           locked_until = NULL,
           updated_at = NOW()
     WHERE operation_id = ${operationId}
       AND state = 'send_requested'
       AND (locked_until IS NULL OR locked_until < NOW())
     RETURNING *
  `;
  return result.rows[0] || null;
}
