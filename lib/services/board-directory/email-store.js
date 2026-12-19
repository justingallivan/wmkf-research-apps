/**
 * Postgres ledger for emailing personal directory links (migration 131,
 * docs/plans/SCORED_PROPOSALS_SHARING_PLAN_2026-12-17.md "Sending by email").
 * State steps and the lease follow the advisor email ledger
 * (lib/services/proposal-lists/advisor-email-store.js) with two differences:
 * one email per link is enforced by the partial unique index
 * uq_board_directory_email_sends_one_per_link (send_requested, sent,
 * sent_by_hand), and a reserved record is never released once
 * dispatch_attempted_at is set, except by Dynamics proof or a manual
 * Mark as sent. No composed body and no URL is stored.
 */
import crypto from 'node:crypto';
import { sql } from '@vercel/postgres';

const ERROR_MAX = 1000;
export const RESERVING_STATES = Object.freeze(['send_requested', 'sent', 'sent_by_hand']);

function leaseSeconds(lockSeconds) {
  return Math.min(900, Math.max(30, Number(lockSeconds) || 300));
}

function isUniqueViolation(error) {
  return error?.code === '23505';
}

export async function createSend(input) {
  const result = await sql`
    INSERT INTO board_directory_email_sends (
      operation_id, link_id, acting_user_system_id, recipient_name, recipient_email,
      from_email, subject, message_text, body_sha256, preview_hash
    ) VALUES (
      ${input.operationId}, ${input.linkId}, ${input.actingUserSystemId}, ${input.recipientName}, ${input.recipientEmail},
      ${input.fromEmail}, ${input.subject}, ${input.messageText}, ${input.bodySha256}, ${input.previewHash}
    )
    RETURNING *
  `;
  return result.rows[0] || null;
}

export async function getSend(operationId) {
  const result = await sql`SELECT * FROM board_directory_email_sends WHERE operation_id = ${operationId} LIMIT 1`;
  return result.rows[0] || null;
}

/** The one record that is being sent, was sent, or was sent by hand for this link. */
export async function getReserving(linkId) {
  const result = await sql`
    SELECT * FROM board_directory_email_sends
     WHERE link_id = ${linkId} AND state IN ('send_requested', 'sent', 'sent_by_hand')
     LIMIT 1
  `;
  return result.rows[0] || null;
}

/** Per link: the reserving record, if any (for the staff overview). */
export async function listReserving(linkIds) {
  if (!linkIds.length) return [];
  const result = await sql`
    SELECT operation_id, link_id, state, sent_at, send_requested_at, resolved_at, last_error_code, preview_hash, acting_user_system_id
      FROM board_directory_email_sends
     WHERE link_id = ANY(${linkIds}::uuid[]) AND state IN ('send_requested', 'sent', 'sent_by_hand')
  `;
  return result.rows;
}

export async function claimSend(operationId, { lockSeconds = 300 } = {}) {
  const leaseToken = crypto.randomUUID();
  const seconds = leaseSeconds(lockSeconds);
  const result = await sql`
    UPDATE board_directory_email_sends
       SET lease_token = ${leaseToken},
           locked_until = NOW() + (${seconds} || ' seconds')::INTERVAL,
           attempt_count = attempt_count + 1,
           last_error_code = NULL,
           last_error_message = NULL,
           updated_at = NOW()
     WHERE operation_id = ${operationId}
       AND state NOT IN ('sent', 'failed', 'sent_by_hand')
       AND (locked_until IS NULL OR locked_until < NOW())
     RETURNING *
  `;
  return result.rows[0] || null;
}

export async function recordEmailActivity(attempt, emailId) {
  const result = await sql`
    UPDATE board_directory_email_sends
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

/**
 * Durable send intent. The partial unique index admits it only when no other
 * record for the link is being sent, was sent, or was sent by hand.
 * @returns {Promise<{ row: object|null, conflict: null|'reserved' }>}
 */
export async function recordSendRequested(attempt) {
  try {
    const result = await sql`
      UPDATE board_directory_email_sends
         SET state = 'send_requested',
             send_requested_at = COALESCE(send_requested_at, NOW()),
             updated_at = NOW()
       WHERE operation_id = ${attempt.operation_id}
         AND lease_token = ${attempt.lease_token}
         AND dynamics_email_id IS NOT NULL
         AND state IN ('activity_created', 'send_requested')
       RETURNING *
    `;
    return { row: result.rows[0] || null, conflict: null };
  } catch (error) {
    if (isUniqueViolation(error)) return { row: null, conflict: 'reserved' };
    throw error;
  }
}

/** Set just before the Dynamics SendEmail call; from here the record stays reserved. */
export async function recordDispatchAttempted(attempt) {
  const result = await sql`
    UPDATE board_directory_email_sends
       SET dispatch_attempted_at = COALESCE(dispatch_attempted_at, NOW()),
           updated_at = NOW()
     WHERE operation_id = ${attempt.operation_id}
       AND lease_token = ${attempt.lease_token}
       AND state = 'send_requested'
     RETURNING *
  `;
  return result.rows[0] || null;
}

/**
 * Release a send-requested record back to activity_created, only when nothing
 * can have been dispatched: no dispatch was attempted, or the transport
 * refused before its SendEmail POST (`refused`).
 */
export async function releaseUndispatched(attempt, { refused = false, status = {} } = {}) {
  const result = await sql`
    UPDATE board_directory_email_sends
       SET state = 'activity_created',
           send_requested_at = NULL,
           dispatch_attempted_at = NULL,
           dynamics_statecode = ${status.statecode ?? null},
           dynamics_statuscode = ${status.statuscode ?? null},
           updated_at = NOW()
     WHERE operation_id = ${attempt.operation_id}
       AND lease_token = ${attempt.lease_token}
       AND state = 'send_requested'
       AND (dispatch_attempted_at IS NULL OR ${refused === true})
     RETURNING *
  `;
  return result.rows[0] || null;
}

export async function recordTerminalFailure(attempt, status = {}, message = 'Dynamics closed the email without sending it.') {
  const result = await sql`
    UPDATE board_directory_email_sends
       SET state = 'failed',
           dynamics_statecode = ${status.statecode ?? null},
           dynamics_statuscode = ${status.statuscode ?? null},
           lease_token = NULL,
           locked_until = NULL,
           last_error_code = 'directory_email_send_terminal',
           last_error_message = ${String(message).slice(0, ERROR_MAX)},
           last_failed_at = NOW(),
           updated_at = NOW()
     WHERE operation_id = ${attempt.operation_id}
       AND lease_token = ${attempt.lease_token}
       AND state IN ('activity_created', 'send_requested')
       AND dynamics_email_id IS NOT NULL
     RETURNING *
  `;
  return result.rows[0] || null;
}

export async function renewSendLease(attempt, { lockSeconds = 300 } = {}) {
  const seconds = leaseSeconds(lockSeconds);
  const result = await sql`
    UPDATE board_directory_email_sends
       SET locked_until = NOW() + (${seconds} || ' seconds')::INTERVAL,
           updated_at = NOW()
     WHERE operation_id = ${attempt.operation_id}
       AND lease_token = ${attempt.lease_token}
       AND state = 'send_requested'
     RETURNING *
  `;
  return result.rows[0] || null;
}

/**
 * Dynamics proved the email was accepted for sending. Normally from
 * send_requested; from activity_created only when Dynamics already accepted
 * the draft. A unique-index refusal there returns null (another record holds
 * the link) and the caller reports it.
 */
export async function recordSent(attempt, status = {}) {
  let result;
  try {
    result = await sql`
    UPDATE board_directory_email_sends
       SET state = 'sent',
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
       AND state IN ('activity_created', 'send_requested')
       AND dynamics_email_id IS NOT NULL
     RETURNING *
  `;
  } catch (error) {
    if (isUniqueViolation(error)) return null;
    throw error;
  }
  return result.rows[0] || null;
}

/** Drop the lease and note the error; the state (and any reservation) is kept. */
export async function recordFailure(attempt, error, code = 'directory_email_send_failed') {
  const message = String(error?.message || error || 'Directory email send failed').slice(0, ERROR_MAX);
  const result = await sql`
    UPDATE board_directory_email_sends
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

/** Manual Mark as sent after the sender found the email in Sent Items. */
export async function markSentManually(operationId, resolvedBy) {
  const result = await sql`
    UPDATE board_directory_email_sends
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

/** "Sent by hand": refused (null) when the link already has a reserving record. */
export async function recordSentByHand({ operationId, linkId, recipientName, actingUserSystemId }) {
  try {
    const result = await sql`
      INSERT INTO board_directory_email_sends (
        operation_id, link_id, state, acting_user_system_id, recipient_name, sent_at, resolved_by, resolved_at
      ) VALUES (
        ${operationId}, ${linkId}, 'sent_by_hand', ${actingUserSystemId}, ${recipientName}, NOW(), ${actingUserSystemId}, NOW()
      )
      RETURNING *
    `;
    return result.rows[0] || null;
  } catch (error) {
    if (isUniqueViolation(error)) return null;
    throw error;
  }
}
