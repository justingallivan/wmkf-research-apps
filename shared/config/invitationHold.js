/**
 * Staff-facing text for the J27 invitation hold (owner, 2026-12-05), shared by
 * the server checks (lib/services/review-manager/invitation-chairs-hold.js)
 * and the Invite panel so they say the same thing. Browser-safe: no imports.
 */
export const INVITATION_HOLD_MESSAGE = {
  held: 'Invitations open once the Chairs have invited this proposal (Phase I Status Invited and Phase II Pending). You can find and save reviewers before then.',
  unavailable: 'Could not check whether the Chairs have invited this proposal. Nothing was sent; try again in a few minutes.',
};
