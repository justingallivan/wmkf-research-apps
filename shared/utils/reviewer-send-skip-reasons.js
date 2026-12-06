/**
 * Reviewer Lifecycle Stage 6D — shared `skipped[].reason` vocabulary for
 * `POST /api/review-manager/send-emails`.
 *
 * `SEND_SKIP_REASON` is the single named producer of every value the send
 * service pushes as `skipped[].reason`; the service imports and pushes
 * `SEND_SKIP_REASON.x` everywhere instead of a bare string literal, so a new
 * reason cannot bypass this file. `SEND_SKIP_REASON_LABEL` is the matching
 * consumer — user-facing copy for both modals' sent-summary lists.
 * `scripts/check-status-enum-parity.js` enforces every produced value has a
 * label (rule: subset — the label map may also carry render-time `d.skipped`
 * values the invite modal labels separately; 6D does not merge the two
 * vocabularies).
 *
 * Both object literals below must stay bare `{ ... }` literals (no
 * `Object.freeze`, no computed values) — the parity gate's extractors match
 * `NAME = { ... }` textually and would silently stop extracting otherwise.
 */

export const SEND_SKIP_REASON = {
  no_email: 'no_email',
  program_director_sender_unavailable: 'program_director_sender_unavailable',
  program_director_changed: 'program_director_changed',
  manual_institution_coi: 'manual_institution_coi',
  manual_institution_coi_unavailable: 'manual_institution_coi_unavailable',
  manual_invitation_changed: 'manual_invitation_changed',
  not_accepted: 'not_accepted',
  materials_already_sent: 'materials_already_sent',
  materials_release_ineligible: 'materials_release_ineligible',
  materials_release_in_progress: 'materials_release_in_progress',
  address_conflict_pending: 'address_conflict_pending',
  email_research_only: 'email_research_only',
  email_unconfirmed: 'email_unconfirmed',
  already_invited: 'already_invited',
  unresolved_placeholder: 'unresolved_placeholder',
  missing_secure_link: 'missing_secure_link',
  // Literal, not an imported identifier reference: the parity gate's
  // extractor only reads quoted string values, so aliasing this to the
  // `INVALID_SECURE_LINK_SKIP_REASON` import would hide it from the gate.
  // Identity with that constant is pinned by a unit test instead.
  invalid_secure_link: 'invalid_secure_link',
  draft_stale: 'draft_stale',
  draft_fingerprint_missing: 'draft_fingerprint_missing',
  review_due_date_unavailable: 'review_due_date_unavailable',
  proposal_pdf_missing: 'proposal_pdf_missing',
  proposal_pdf_unavailable: 'proposal_pdf_unavailable',
  chairs_invitation_pending: 'chairs_invitation_pending',
  chairs_invitation_unavailable: 'chairs_invitation_unavailable',
};

export const SEND_SKIP_REASON_LABEL = {
  no_email: 'No email address on file.',
  program_director_sender_unavailable: 'The assigned Program Director\'s sender mailbox is unavailable.',
  program_director_changed: 'The assigned Program Director changed while this invitation was being prepared. Reopen the preview and confirm authorization before sending.',
  manual_institution_coi: 'The reviewer’s confirmed current institution conflicts with this proposal. Nothing was sent to this reviewer.',
  manual_institution_coi_unavailable: 'The first-invitation institution check is unavailable. Nothing was sent to this reviewer; check the reviewer and proposal records before trying again.',
  manual_invitation_changed: 'The reviewer’s invitation state changed while this first invitation was being prepared. Nothing was sent by this attempt; reopen the preview before continuing.',
  not_accepted: 'The reviewer has not accepted — materials were withheld.',
  materials_already_sent: 'Materials were already sent to this reviewer.',
  materials_release_ineligible: 'The reviewer is not currently awaiting materials.',
  materials_release_in_progress: 'Materials are already being sent to this reviewer. Nothing was sent by this attempt.',
  address_conflict_pending: 'The stored and newly found addresses conflict and need review.',
  email_research_only: 'The address is research-only, not invite-ready.',
  email_unconfirmed: 'The address has not been confirmed.',
  already_invited: 'This reviewer was already invited.',
  unresolved_placeholder: 'The invitation has an unfilled field placeholder — not sent.',
  missing_secure_link: 'The invitation is missing its secure link — not sent.',
  invalid_secure_link: 'The invitation has an invalid secure link — restore the external link placeholder in the template.',
  draft_stale: 'The reviewer or proposal details changed after this preview was rendered. '
    + 'Nothing was sent to this reviewer — reopen the preview to render a fresh draft.',
  draft_fingerprint_missing: 'This draft was rendered before the current version of the app. '
    + 'Nothing was sent — reopen the preview to render it again.',
  review_due_date_unavailable: 'The review due date could not be confirmed from the cycle calendar and saved on the proposal. '
    + 'Nothing was sent to this reviewer — check the Reviews Due Date on the cycle calendar and try again.',
  proposal_pdf_missing: 'The reviewer proposal PDF is not in the proposal’s SharePoint folder. '
    + 'Nothing was sent — add the PDF, then send the invitation again.',
  proposal_pdf_unavailable: 'The proposal’s SharePoint folder could not be checked for the reviewer PDF. '
    + 'Nothing was sent — try again in a few minutes.',
  chairs_invitation_pending: 'The Chairs have not invited this proposal yet (Phase I Status Invited and Phase II Pending). '
    + 'Nothing was sent — the candidate stays saved for later.',
  chairs_invitation_unavailable: 'Could not check whether the Chairs have invited this proposal. '
    + 'Nothing was sent — try again in a few minutes.',
};
