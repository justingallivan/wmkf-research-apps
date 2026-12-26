// Browser-local safety net for the J27 rehearsal. The server remains authoritative.
// Only opaque request/suggestion IDs and a disposition survive navigation. No
// addresses, drafts, tokens or operator identity. Never expire an unknown send.
import { requestEnvelope } from '../../utils/api-request';

const prefix = 'j27:invitation:';
const key = (requestId, id) => prefix + requestId.toLowerCase() + ':' + id.toLowerCase();
export const deliveryChanged = 'j27-invitation-changed';

export function deliveryState(requestId, id) {
  try {
    return localStorage.getItem(key(requestId, id)) || '';
  } catch {
    return 'unavailable';
  }
}

export function listenForDelivery(notify) {
  const changed = event => {
    if (event.key?.startsWith(prefix)) notify();
  };
  window.addEventListener('storage', changed);
  window.addEventListener(deliveryChanged, notify);
  return () => {
    window.removeEventListener('storage', changed);
    window.removeEventListener(deliveryChanged, notify);
  };
}

const address = value => value?.trim().toLowerCase();
const stale = 'Invitation details changed or could not be verified. Refresh and review the recipients again.';

export async function reserveInvitations(requestId, candidates, drafts, current, panelCheck) {
  if (!navigator.locks?.request) throw new Error('This browser cannot protect against duplicate sends. Sending is disabled.');
  const ids = drafts.map(d => d.suggestionId);
  if (!ids.length || ids.some(id => !id) || new Set(ids).size !== ids.length
    || new Set(drafts.map(d => address(d.candidateEmail))).size !== ids.length) throw new Error(stale);

  const { ok, data } = await requestEnvelope(
    '/api/reviewer-finder/my-candidates?requestId=' + encodeURIComponent(requestId),
    { tolerantBody: true, headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout?.(15000) },
  );
  const proposal = data?.proposals?.[0];
  if (!ok || data?.success !== true || data?.invitationHold !== 'allowed' || data.proposals.length !== 1
    || proposal?.proposalId?.toLowerCase() !== requestId.toLowerCase() || !Array.isArray(proposal.candidates)) throw new Error(stale);

  for (const draft of drafts) {
    const saved = candidates.find(c => c.suggestionId === draft.suggestionId);
    const matches = proposal.candidates.filter(c => c.suggestionId === draft.suggestionId);
    const row = matches[0];
    if (!saved || matches.length !== 1 || !row.email || address(row.email) !== address(draft.candidateEmail)
      || address(row.email) !== address(saved.email) || row.name !== saved.name
      || (row.potentialReviewerId || null) !== (saved.potentialReviewerId || null)
      || row.canRemove !== true || row.invited || row.emailSentAt || row.accepted || row.declined
      || row.responseType || row.reviewReceivedAt) throw new Error(stale);
  }

  if (panelCheck) {
    // Only plan-originated drafts have a revision. Recheck after the roster read,
    // before any delivery claim. Never forward this private context to mail.
    const message = 'Panel changed or could not be verified. Nothing was sent. Reload the panel and review the drafts again.';
    if (!current() || panelCheck.requestId !== requestId || panelCheck.action !== 'drafts'
      || panelCheck.view !== 'panel' || panelCheck.recipients.length !== ids.length) throw new Error(message);
    let check;
    try {
      check = await requestEnvelope('/api/reviewer-finder/scientific-evidence', {
        method: 'POST', body: panelCheck, signal: AbortSignal.timeout?.(60000),
      });
    } catch { throw new Error(message); }
    const verified = check.data?.draftIds;
    if (!check.ok || check.data?.revision !== panelCheck.expectedRevision || !Array.isArray(verified)
      || verified.length !== ids.length || !ids.every(id => verified.includes(id))) throw new Error(message);
  }

  // Serialize only the check and claim. A crash after this point leaves the
  // recipient held for verification, even if no response frame ever arrives.
  await navigator.locks.request(prefix + requestId.toLowerCase(), () => {
    if (!current()) throw new Error(stale);
    if (ids.some(id => deliveryState(requestId, id))) {
      throw new Error('A recipient has a previous or pending send. Verify delivery in Dynamics before proceeding.');
    }
    const claimed = [];
    try {
      for (const id of ids) {
        localStorage.setItem(key(requestId, id), 'verify');
        claimed.push(id);
      }
    } catch {
      for (const id of claimed) localStorage.removeItem(key(requestId, id));
      throw new Error('Could not protect the batch against duplicate sends. Nothing was sent.');
    }
  });
}

// Merge terminal and individual frames conservatively. Even a truncated
// stream may have confirmed one recipient before losing the connection.
export function settleInvitations(requestId, drafts, events, final) {
  const result = { sent: [], failed: [], skipped: [], unconfirmed: [] };
  for (const draft of drafts) {
    const id = draft.suggestionId;
    const matches = field => [final, events].flatMap(frame =>
      Array.isArray(frame?.[field]) ? frame[field].filter(r => r?.suggestionId === id) : []);
    const sent = matches('sent');
    const failed = matches('failed')[0];
    const skipped = matches('skipped')[0];
    const uncertain = matches('unconfirmed')[0];
    let state = 'verify';
    if (sent.length) {
      const recorded = sent.every(r => r.inviteRecorded === true);
      result.sent.push({ ...sent[0], inviteRecorded: recorded });
      if (recorded) state = 'recorded';
    } else if (uncertain || (!failed && !skipped)) {
      result.unconfirmed.push(uncertain || { suggestionId: id, candidateName: draft.candidateName, error: 'No delivery confirmation received.' });
    } else if (skipped?.reason === 'already_invited') {
      result.skipped.push(skipped);
      state = 'recorded';
    } else {
      if (failed) result.failed.push(failed);
      else result.skipped.push(skipped);
      state = '';
    }
    try {
      if (state) localStorage.setItem(key(requestId, id), state);
      else localStorage.removeItem(key(requestId, id));
    } catch { /* The initial verification hold remains if storage becomes unavailable. */ }
  }
  window.dispatchEvent(new Event(deliveryChanged));
  return result;
}
