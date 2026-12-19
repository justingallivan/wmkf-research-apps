/**
 * Wording for emailing a personal All proposals or Scored proposals link
 * (docs/plans/SCORED_PROPOSALS_SHARING_PLAN_2026-12-17.md, "Sending by email").
 * The sender's subject and message only; the link and signature are added by
 * the server. One placeholder, {{name}}, the recipient's name. Validation and
 * placeholder rules are the advisor email's (shared/config/advisorEmail.js).
 */
export const DIRECTORY_EMAIL_SEED = Object.freeze({
  subject: 'Proposals for the upcoming Board meeting from the W. M. Keck Foundation',
  body: 'Dear {{name}},\n\n'
    + 'The link below opens all of this cycle’s proposals in one searchable page. '
    + 'It needs no login and works until the Board meeting. Please do not forward it.',
});

// Scored proposals in two sections by recommendation to Chairs (owner to edit).
export const SCORED_EMAIL_SEED = Object.freeze({
  subject: 'Scored proposals for the upcoming Board meeting from the W. M. Keck Foundation',
  body: 'Dear {{name}},\n\n'
    + 'The link below opens this cycle\'s Scored proposals in one searchable page, in two sections: '
    + 'those staff recommend inviting and those staff recommend not inviting. '
    + 'It needs no login and works until the Board meeting. Please do not forward it.',
});
