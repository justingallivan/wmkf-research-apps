/**
 * Preference keys for Reviewer Finder settings stored in Dataverse
 * `wmkf_appuserpreferences` (via the database-service dispatcher; the
 * Postgres `user_preferences` table was retired 2026-05-12). These settings
 * are per-user and persisted when a profile is selected.
 */
/**
 * Default candidate count for a reviewer-finder analyze draw.
 *
 * S249: raised 12 → 15. This is the recall lever — a single deeper draw walks
 * further down Claude's ranked list and surfaces tail names in one call;
 * re-drawing at temp 0.3 just returns the same head (wasted call). It replaces
 * the recall Track B used to add (now archived off). The UI slider range stays
 * 1–25. Canonical rationale + the "watch the padding ceiling; validate that 15
 * returns real names before going higher" caveat live in
 * docs/REVIEWER_FINDER_D26_PIPELINE_FLOWCHART.md §2. Single source of truth —
 * every analyze default (prompt, composer, service, route, both UI sliders)
 * imports this rather than re-hardcoding the number.
 */
export const DEFAULT_REVIEWER_COUNT = 15;

export const PREFERENCE_KEYS = {
  EMAIL_SIGNATURE: 'email_signature',
  SENDER_INFO: 'reviewer_finder_sender_info',
  GRANT_CYCLE_SETTINGS: 'reviewer_finder_grant_cycle_settings',
  EMAIL_TEMPLATE: 'reviewer_finder_email_template',
  CURRENT_CYCLE_ID: 'reviewer_finder_current_cycle_id',
  // Sticky review-process values last used when inviting reviewers. Stored as a
  // JSON string { respondOffsetDays, proposalSendDate, reviewDueDate }. Admin
  // cycle defaults now override this sticky value, and request campaign config
  // then overrides respondOffsetDays/reviewDueDate when present. See InviteEmailModal.
  INVITE_TIMING: 'reviewer_invite_timing',
  // Per-user reviewer email templates, keyed by type:
  //   { invitation, materials, followup, thankyou } → { subject, body }.
  // Distinct from the legacy single-template EMAIL_TEMPLATE key above (which the
  // standalone Reviewer Finder still uses) so the two shapes never collide.
  EMAIL_TEMPLATES: 'reviewer_email_templates',
  // Separate from the retained manual/legacy thankyou map.
  REVIEWER_AUTOMATIC_ACCEPTANCE_TEMPLATE: 'reviewer_automatic_acceptance_template',
  REVIEWER_AUTOMATIC_THANKYOU_TEMPLATE: 'reviewer_automatic_thankyou_template',
  // Per-user reviewer-finder PROMPT overrides (S222), keyed by prompt name:
  //   { 'reviewer-finder.analyze': { body, basePromptId, baseVersion, updatedAt },
  //     'reviewer-finder.score-candidates': { ... } }
  // The override `body` layers over the shared Dataverse template; `baseVersion`
  // drives stale-override detection. WRITE PATH IS GATED: only
  // /api/reviewer-finder/prompt-override may write this key (the generic
  // /api/user-preferences endpoint blocks it). See the migration plan.
  PROMPT_OVERRIDES: 'reviewer_finder_prompt_overrides',
  // Per-user custom grantee-invitation email BODY (S272). Body-only — never a
  // signature (the server appends the assigned-PD signature at send/preview).
  // Plain string; absent (or whitespace-only) => fall back to the admin-editable
  // grantee invite body read from /api/email-defaults/grantee-invite. Written via
  // the generic /api/user-preferences endpoint (not reserved); "Reset to default"
  // DELETEs the key.
  GRANTEE_INVITE_BODY: 'grantee_invite_body',
  // Sibling of the existing plain-string body preference. Subject placeholders
  // are filled for the current request only after this reusable template loads.
  GRANTEE_INVITE_SUBJECT: 'grantee_invite_subject',
  SITE_VISIT_MATERIALS_INVITATION_TEMPLATE: 'site_visit_materials_invitation_template',
  SITE_VISIT_MATERIALS_REMINDER_TEMPLATE: 'site_visit_materials_reminder_template',
  REVIEWER_RESPOND_REMINDER_TEMPLATE: 'reviewer_respond_reminder_template',
  REVIEWER_REVIEW_DUE_REMINDER_TEMPLATE: 'reviewer_review_due_reminder_template',
  REVIEWER_WITHDRAW_TEMPLATE: 'reviewer_withdraw_template',
  SCHEDULED_GRANTEE_REMINDER_TEMPLATE: 'scheduled_grantee_reminder_template',
  DELIBERATION_SHARE_TEMPLATE: 'deliberation_share_template',
  MEETING_AGENDA_TEMPLATE: 'meeting_agenda_template',
  // The CSO's advisor email wording (Share Proposals → Advisors to consult).
  ADVISOR_EMAIL_TEMPLATE: 'advisor_email_template',
  // The sender's wording for emailing personal All proposals links (Share Proposals → All proposals).
  DIRECTORY_EMAIL_TEMPLATE: 'directory_email_template',
  // The same for personal Scored proposals links (Share Proposals → Scored proposals).
  SCORED_EMAIL_TEMPLATE: 'scored_email_template',
  REVIEWER_DEADLINE_UPDATE_TEMPLATE: 'reviewer_deadline_update_template',
  REVIEWER_RELEASE_TEMPLATE: 'reviewer_release_template',
  // Per-PD scheduled-email review-all override: { reviewAll: boolean }
  // (contract in shared/config/emailAutomation.js). Absent means the default,
  // VIP-only review. Writes use the dedicated /api/email-automation-preferences
  // route so validation cannot be bypassed through the generic preference
  // endpoint.
  EMAIL_AUTOMATION: 'email_automation',
};

/**
 * Legacy localStorage keys used before database storage.
 * These keys are used for fallback when no profile is selected,
 * and for migration when a user first selects a profile.
 */
export const STORAGE_KEYS = {
  SENDER_INFO: 'email_sender_info',
  GRANT_CYCLE: 'email_grant_cycle',
  EMAIL_TEMPLATE: 'email_reviewer_template',
  CURRENT_CYCLE: 'reviewer_finder_current_cycle',
};

/**
 * Default values for settings
 */
export const DEFAULT_VALUES = {
  EMAIL_SIGNATURE: {
    name: '',
    email: '',
    signature: '',
    customClosing: false,
  },
  SENDER_INFO: {
    name: '',
    email: '',
    signature: '',
    customClosing: false,
  },
  GRANT_CYCLE_SETTINGS: {
    programName: 'W. M. Keck Foundation',
    reviewDeadline: '',
    customFields: [],
    attachments: {
      reviewTemplate: null,
      additionalFiles: [],
    },
  },
  EMAIL_TEMPLATE: {
    subject: 'Invitation to Review {{programName}} Research Grant Proposal',
    body: `{{greeting}},

I am reaching out on behalf of the {{programName}} to invite you to serve as an external reviewer for a research grant proposal.

{{investigatorTeam}} submitted a proposal titled "{{proposalTitle}}" which falls within your area of expertise.

{{#if reviewDeadline}}
We would need your review by {{reviewDeadline}}.
{{/if}}

Please let me know at your earliest convenience if you are available and willing to serve as a reviewer.

Thank you for considering this invitation.

{{signature}}`,
  },
};

// Compatibility only for preferences saved before `customClosing` existed.
// Every new save persists the explicit boolean, so arbitrary staff-authored
// closings do not depend on this bounded legacy recognizer.
const LEGACY_CUSTOM_CLOSING_PATTERN =
  /^(?:thank you(?: very much)?|thanks|with appreciation|with gratitude|sincerely|best|all the best|best wishes|best regards|kind regards|warm regards|regards|warmly|respectfully|cordially|cheers)\s*[,!]?\s*$/i;

function inferLegacyCustomClosing(signature) {
  const firstLine = String(signature || '')
    .split(/\r?\n/)
    .find((line) => line.trim());
  return LEGACY_CUSTOM_CLOSING_PATTERN.test(String(firstLine || '').trim());
}

export function normalizeEmailSignatureValue(value) {
  if (value === null || value === undefined || value === '') {
    return { ...DEFAULT_VALUES.EMAIL_SIGNATURE };
  }

  let decoded = value;
  if (typeof value === 'string') {
    try {
      decoded = JSON.parse(value);
    } catch {
      decoded = { signature: value };
    }
  }

  if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) {
    return { ...DEFAULT_VALUES.EMAIL_SIGNATURE };
  }

  const signature = typeof decoded.signature === 'string' ? decoded.signature : '';
  return {
    signature,
    name: typeof decoded.name === 'string' ? decoded.name : '',
    email: typeof decoded.email === 'string' ? decoded.email : '',
    customClosing: typeof decoded.customClosing === 'boolean'
      ? decoded.customClosing
      : inferLegacyCustomClosing(signature),
  };
}

export function readEmailSignaturePreference(preferences = {}) {
  const hasUnified = Object.prototype.hasOwnProperty.call(preferences, PREFERENCE_KEYS.EMAIL_SIGNATURE);
  const raw = hasUnified
    ? preferences[PREFERENCE_KEYS.EMAIL_SIGNATURE]
    : preferences[PREFERENCE_KEYS.SENDER_INFO];
  return normalizeEmailSignatureValue(raw);
}

export function serializeEmailSignaturePreference(value) {
  return JSON.stringify(normalizeEmailSignatureValue(value));
}
