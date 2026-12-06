/**
 * Review Manager — external-token regeneration service
 * (Route→Service Consolidation Plan, Stage 2 wave).
 *
 * Holds ALL business logic for POST /api/review-manager/regenerate-token;
 * the route is a thin shell (method dispatch, auth, input validation,
 * DAL context, HTTP mapping).
 *
 * Contract (plan Decision 3):
 *   - takes a plain argument object, never req/res;
 *   - returns { ok: true, url, expiresAt: ISO string, jti };
 *   - throws RegenerateTokenError (extends ServiceHttpError) with an explicit
 *     `body` (this route speaks `{ ok: false, reason }`, not `{ error }`):
 *       404 not_found (lookup 404 or missing _wmkf_request_value),
 *       409 excluded (applicant-disposition fail-closed chokepoint) or
 *       not_eligible (terminal/unknown lifecycle state);
 *   - ASSUMES a trusted DAL context already exists — never establishes one.
 *
 * Expiry is server-derived from accepted state plus the effective reviewer
 * due date. Regeneration replaces token authority but preserves any saved
 * review draft because the draft belongs to the engagement, not to one token:
 *   - fail closed on APPLICANT_DISPOSITION_EXCLUDED — this is a direct-mint
 *     path (mintAndStore, not ensureToken), so it carries its own disposition
 *     chokepoint (Phase 0.7);
 *   - no draft deletion occurs here; explicit revoke/remove/submit/manual-entry
 *     paths retain their own terminal cleanup semantics.
 */

import { mintAndStore } from '../../external/token-lifecycle';
import {
  APPLICANT_DISPOSITION_EXCLUDED,
  RESPONSE_TYPE_BY_VALUE,
  RESPONSE_TYPE_MAP,
  REVIEW_STATUS_MAP,
  getForTokenRegeneration,
} from '../../dataverse/adapters/reviewer-suggestion';
import { TERMINAL_REVIEW_STATUS_VALUES } from '../../../shared/config/reviewerStatus.js';
import { isConcreteEtag } from '../../utils/etag.js';
import { ServiceHttpError } from '../service-http-error';
import { getById as getRequestById } from '../../dataverse/adapters/grant-request.js';
import { computeReviewerTokenExpiry } from '../../external/reviewer-token-ttl.js';
import { resolveEffectiveReviewDueDate } from '../../external/reviewer-due-date.js';
import { checkInvitationProposalPdf } from './invitation-proposal-pdf.js';
import { INVITATION_HOLD, INVITATION_HOLD_MESSAGE, invitationHoldForRequest } from './invitation-chairs-hold.js';
import {
  ReviewerFirstManualInvitationCoiError,
  screenFirstManualInvitationInstitutionCOI,
} from '../reviewer-first-manual-invitation-coi';

/**
 * Domain error carrying an HTTP status AND the exact non-`{ error }` JSON
 * body the shell must send (plan Decision 3, `body` set explicitly).
 */
export class RegenerateTokenError extends ServiceHttpError {
  constructor(message, httpStatus, body) {
    super(message, { httpStatus, body });
    this.name = 'RegenerateTokenError';
  }
}

/**
 * Mint a fresh external-access token for a suggestion and persist its hash.
 *
 * @param {Object} args
 * @param {string} args.suggestionId - GUID (already validated by the shell)
 * @param {string|null} args.actingUserSystemId - Dynamics systemuser of the staff actor
 * @returns {Promise<{ ok: true, url: string, expiresAt: string, jti: string }>}
 * @throws {RegenerateTokenError} 404 (body { ok:false, reason:'not_found' }),
 *   or 409 (body { ok:false, reason:'excluded'|'not_eligible'|'proposal_pdf_missing'|'proposal_pdf_unavailable'
 *   |'chairs_invitation_pending'|'chairs_invitation_unavailable' })
 */
export async function regenerateToken({ suggestionId, actingUserSystemId }) {
  // Look up the suggestion to get its requestId — required for token payload.
  let suggestion;
  try {
    suggestion = await getForTokenRegeneration(suggestionId);
  } catch (e) {
    if (/Get record failed \(404\)/.test(e.message || '')) {
      throw new RegenerateTokenError('suggestion not found', 404, { ok: false, reason: 'not_found' });
    }
    throw e;
  }

  // Fail closed on an applicant-"excluded" engagement — never regenerate a
  // magic link for a reviewer the applicant asked us not to use.
  if (suggestion?.wmkf_applicantdisposition === APPLICANT_DISPOSITION_EXCLUDED) {
    throw new RegenerateTokenError('engagement excluded by applicant', 409, { ok: false, reason: 'excluded' });
  }

  // Re-read lifecycle state at the server chokepoint. The menu is only a
  // convenience gate: a revoked token does not make a terminal engagement
  // eligible for a replacement link, and a client can always bypass that UI.
  // Declined, no-response, and withdrawn-sufficient are terminal response
  // outcomes. Held is an in-flight, regenerable response state; accepted is
  // also eligible here.
  const responseType = suggestion?.wmkf_responsetype;
  const knownResponseType = responseType == null
    ? null
    : RESPONSE_TYPE_BY_VALUE[responseType];
  const terminalResponseTypes = new Set([
    RESPONSE_TYPE_MAP.declined,
    RESPONSE_TYPE_MAP.no_response,
    RESPONSE_TYPE_MAP.withdrawn_sufficient,
  ]);
  const knownReviewStatuses = new Set(Object.values(REVIEW_STATUS_MAP));
  const terminalReviewStatuses = new Set(Object.values(TERMINAL_REVIEW_STATUS_VALUES));
  const unknownResponseType = responseType != null && !knownResponseType;
  const unknownReviewStatus = suggestion?.wmkf_reviewstatus != null
    && !knownReviewStatuses.has(suggestion.wmkf_reviewstatus);
  if (unknownResponseType
      || unknownReviewStatus
      || terminalResponseTypes.has(responseType)
      || terminalReviewStatuses.has(suggestion?.wmkf_reviewstatus)) {
    throw new RegenerateTokenError('engagement is not eligible for token regeneration', 409, {
      ok: false,
      reason: 'not_eligible',
    });
  }

  const requestId = suggestion?._wmkf_request_value;
  if (!requestId) {
    throw new RegenerateTokenError('suggestion has no request', 404, { ok: false, reason: 'not_found' });
  }

  // The lifecycle read and token write must describe the same engagement
  // version. Without a concrete ETag, a concurrent release/revoke could be
  // silently cleared by setExternalToken; fail closed before request lookup
  // or minting instead of issuing an unbound replacement.
  if (!isConcreteEtag(suggestion?._etag)) {
    throw new RegenerateTokenError('engagement version is unavailable', 409, {
      ok: false,
      reason: 'not_eligible',
    });
  }

  // Manual Add/Refer rows need the trusted current-institution check before a
  // first copyable link is minted. Accepted/engaged and previously invited
  // rows stay on their existing regeneration path.
  try {
    // This token-specific path asks the helper to classify the fresh source
    // and lifecycle row; only a first staff_manual invitation is screened.
    await screenFirstManualInvitationInstitutionCOI({
      suggestionId,
      expectedRequestId: requestId,
    });
  } catch (error) {
    if (error instanceof ReviewerFirstManualInvitationCoiError) {
      throw new RegenerateTokenError(error.message, error.httpStatus, {
        ok: false,
        reason: error.code,
        message: error.message,
      });
    }
    throw error;
  }

  const request = await getRequestById(requestId, { select: 'akoya_requestid,akoya_requestnum,wmkf_reviewduedate' });

  // D48: a first copyable link for a never-invited, not-yet-responded
  // reviewer is an invitation staff send by hand, so it needs the proposal
  // PDF like an emailed one. Replacement links for invited (flag or sent
  // timestamp, as `isInvitedRow`) or engaged reviewers are unaffected.
  const firstInvitationLink = suggestion.wmkf_invited !== true
    && !suggestion.wmkf_emailsentat
    && suggestion.wmkf_accepted !== true
    && responseType == null;
  if (firstInvitationLink) {
    // Owner, 2026-12-05: a first link is an invitation, so a J27 Research
    // request waits for the Chairs as an emailed one does (invitation-chairs-hold.js).
    const hold = await invitationHoldForRequest(requestId);
    if (hold !== INVITATION_HOLD.allowed) {
      const pending = hold === INVITATION_HOLD.held;
      const message = pending ? INVITATION_HOLD_MESSAGE.held : INVITATION_HOLD_MESSAGE.unavailable;
      throw new RegenerateTokenError(message, 409, {
        ok: false,
        reason: pending ? 'chairs_invitation_pending' : 'chairs_invitation_unavailable',
        message,
      });
    }
    const pdf = await checkInvitationProposalPdf(request);
    if (pdf !== 'present') {
      const message = pdf === 'missing'
        ? 'The reviewer proposal PDF is not in the proposal’s SharePoint folder. Add it before inviting this reviewer.'
        : 'The proposal’s SharePoint folder could not be checked for the reviewer PDF. Try again in a few minutes.';
      throw new RegenerateTokenError(message, 409, {
        ok: false,
        reason: pdf === 'missing' ? 'proposal_pdf_missing' : 'proposal_pdf_unavailable',
        message,
      });
    }
  }
  const expiresAt = computeReviewerTokenExpiry({
    accepted: suggestion.wmkf_accepted === true,
    reviewDueDate: resolveEffectiveReviewDueDate({
      overrideDate: suggestion.wmkf_reviewduedateoverride,
      defaultDate: request?.wmkf_reviewduedate,
    }),
  });

  const result = await mintAndStore({
    suggestionId,
    requestId,
    expiresAt,
    actingUserSystemId,
    ifMatch: suggestion._etag,
  });

  return {
    ok: true,
    url: result.url,
    expiresAt: result.expiresAt.toISOString(),
    jti: result.jti,
  };
}
