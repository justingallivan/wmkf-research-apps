/**
 * One feedback request per advisor send (migration 133).
 * Frozen membership comes from the send items. Recheck the exact pick
 * generation, scope and revocation on every list and document request.
 */
import { verifyToken, hashToken } from '../external-token';
import { isGuid } from '../../utils/guid';
import { isProposalListSchemaReady } from '../../utils/proposal-list-readiness';
import { cycleCodeToLabel } from '../../utils/cycle-code';
import * as store from './advisor-email-store';

export const FEEDBACK_AUDIENCE = 'advisor-feedback';
export const FEEDBACK_OP = 'view_feedback_proposals';

export async function verifyFeedbackToken(token, ledger = store, ready = isProposalListSchemaReady) {
  if (!ready() || typeof token !== 'string') return null;
  const { valid, payload } = await verifyToken(token);
  if (!valid || payload.aud !== FEEDBACK_AUDIENCE || !isGuid(payload.subject)
    || !Array.isArray(payload.ops) || !payload.ops.includes(FEEDBACK_OP)) return null;
  const send = await ledger.getSend(payload.subject);
  // Dynamics can deliver before confirmation reaches the ledger. A definite
  // non-send returns to activity_created or failed, closing the link again.
  if (!['send_requested', 'sent'].includes(send?.state) || send.feedback_digest !== hashToken(token)) return null;

  const items = await ledger.listSendItems(send.operation_id);
  const live = items.filter(item => item.pick_live === true && !item.revoked_at
    && new Date(item.expires_at).getTime() > Date.now()
    && item.roster_id === send.roster_id && item.list_kind === send.list_kind
    && item.owner_staff === send.owner_staff && item.cycle_code === send.cycle_code
    && item.feedback_title && /^\d{1,12}$/.test(item.request_number));
  if (!live.length) return null;
  return { cycle_code: send.cycle_code, name: send.recipient_name, items: live };
}

export function publicFeedback(link) {
  return {
    kind: 'feedback', name: link.name, cycleLabel: cycleCodeToLabel(link.cycle_code),
    items: link.items.map(item => ({
      number: item.request_number, title: item.feedback_title,
      institution: item.feedback_institution || 'Institution not recorded',
    })),
  };
}
