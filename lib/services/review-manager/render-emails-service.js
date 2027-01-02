import { getByIdWithSelect as getSenderById } from '../../dataverse/adapters/system-user';
/**
 * Review Manager — per-recipient email draft rendering service
 * (Route→Service Consolidation Plan, Stage 2 wave).
 *
 * Holds ALL business logic for POST /api/review-manager/render-emails;
 * the route is a thin shell (method dispatch, auth, rate limit, input
 * validation, DAL context, HTTP mapping — the 500 envelope incl. its
 * dev-only `details` branch stays in the shell).
 *
 * Contract (plan Decision 3):
 *   - takes a plain argument object, never req/res;
 *   - returns { drafts, stats } (per-recipient skip semantics INSIDE the one
 *     200: a recipient without an email yields a draft row with
 *     skipped:'no_email'; every row carries emailConfidence; an invitation
 *     skipped as email_research_only never carries a preview-minted manualLink;
 *     staff must verify the address or use the explicit token-regeneration flow);
 *     every row (including skipped rows, for a uniform DTO) also carries
 *     `externalLinkExpected` — whether the source template requested
 *     `{{externalLink}}` in its subject or body. `send-emails-service` uses
 *     this stamp plus the final edited draft to mint and substitute the
 *     authoritative recipient JWT at send time;
 *   - throws RenderEmailsError (extends ServiceHttpError) for the 404
 *     no-reviewers case — this route speaks `{ error }`, so no `body`;
 *   - rendering never mints or rotates live token state. A JWT-shaped non-live
 *     placeholder preserves preview layout; send-emails owns live minting;
 *   - ASSUMES a trusted DAL context already exists — never establishes one.
 *
 * Recipient + proposal data come from Dataverse so the preview matches what
 * `send-emails` will use. Cycle-level template config lives on Dataverse
 * `wmkf_appgrantcycle` (W3 cutover); `loadCycleConfigs` keeps the snake_case
 * shape the renderer consumes.
 */

import { sql } from '@vercel/postgres';
import { pilotHost } from '../workbench/peer-review-pilot';
import { applicantListedEmailFromSuggestion } from '../../utils/applicant-listed-email';
import { cycleCodesByGrantCycleId, loadCycleConfigs } from './cycle-config-loader';
import {
  replacePlaceholders,
  buildTemplateData,
} from '../../utils/email-generator';
import { ContactParser } from '../../utils/contact-parser';
import { formatNameList, stripHonorific } from '../../utils/format-name-list';
import { reflowAbstract, abstractNeedsReflow } from '../../utils/abstract-format';
import { getHonorariumAmount } from '../honorarium-config';
import * as suggestionAdapter from '../../dataverse/adapters/reviewer-suggestion';
import { getByIdWithSelect as getReviewerByIdWithSelect } from '../../dataverse/adapters/potential-reviewer';
import { getById as getRequestById } from '../../dataverse/adapters/grant-request';
import { fetchCoPIs } from '../proposal-participants';
import { buildSendTimeExternalUrlPlaceholder } from '../../external/token-lifecycle';
import { emailConfidence } from '../../utils/reviewer-invite';
import { parseAddressTrustState } from '../../utils/reviewer-address-trust';
import { ServiceHttpError } from '../service-http-error';
import { resolveEffectiveReviewDueDate } from '../../external/reviewer-due-date.js';
import { resolveHonorariumNote } from '../../external/reviewer-reminder-email.js';
import { buildDraftFingerprintInputs, fingerprintDraft } from './draft-fingerprint';
import { REVIEW_DUE_DATE_PROBLEMS, resolveRequestReviewDueDate } from '../review-due-date-service.js';
import { requestInstitution } from '../../../shared/utils/institution';
import { loadApplicantAkas, displayInstitution } from '../institution-names.js';

const EXTERNAL_LINK_PLACEHOLDER = '{{externalLink}}';
export const FOLLOWUP_ACCESS_INSTRUCTION =
  'Please continue using the secure link in your original review materials email. If you no longer have that email, contact the Foundation for a replacement link.';

function linkFreeTemplate(template, templateType) {
  if (templateType !== 'followup' && templateType !== 'thankyou') return template;

  const subject = String(template?.subject || '')
    .split(EXTERNAL_LINK_PLACEHOLDER)
    .join('')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const paragraphs = String(template?.body || '').split(/\n\s*\n/);
  const linkFreeParagraphs = [];
  for (const paragraph of paragraphs) {
    if (!paragraph.includes(EXTERNAL_LINK_PLACEHOLDER)) {
      linkFreeParagraphs.push(paragraph);
      continue;
    }

    // Some saved templates put a stale "use the link in this email" direction
    // in the paragraph immediately before the placeholder. Remove that paired
    // direction as well so the fixed existing-link instruction cannot contradict it.
    if (/\blinks?\b/i.test(linkFreeParagraphs.at(-1) || '')) {
      linkFreeParagraphs.pop();
    }
    if (templateType === 'followup') {
      linkFreeParagraphs.push(FOLLOWUP_ACCESS_INSTRUCTION);
    }
  }
  const body = linkFreeParagraphs.filter((paragraph) => paragraph.trim()).join('\n\n');

  return {
    subject,
    body,
  };
}

/**
 * Domain error carrying an HTTP status for the route shell to map.
 * This route speaks `{ error }`, so no explicit `body` is set.
 */
export class RenderEmailsError extends ServiceHttpError {
  constructor(message, httpStatus) {
    super(message, { httpStatus });
    this.name = 'RenderEmailsError';
  }
}

/**
 * Render per-recipient email drafts for a set of reviewer suggestions.
 *
 * @param {Object} args
 * @param {string[]} args.suggestionIds - GUIDs (already validated by the shell)
 * @param {{subject: string, body: string}} args.template
 * @param {Object} args.settings - { signature, reviewerFormLink, customFields, ... }
 * @param {string|null} args.actingUserSystemId - Dynamics systemuser of the staff actor
 * @returns {Promise<{ drafts: Array, stats: { total: number, ready: number, skipped: number } }>}
 * @throws {RenderEmailsError} httpStatus 404 when no suggestion rows resolve
 *
 * templateType is validated (and defaulted) in the shell. Invitation renders
 * refuse research-only address leads; post-engagement messages are unaffected.
 */
export async function renderEmails({
  suggestionIds,
  template,
  settings = {},
  templateType = 'invitation',
  actingUserSystemId,
  previewOnly = false,
  fromEmail = null,
}) {
  const effectiveTemplate = linkFreeTemplate(template, templateType);
  // Hydrate each suggestion: suggestion row + linked person + linked request.
  const rows = [];
  for (const suggestionId of suggestionIds) {
    const sug = await suggestionAdapter.findById(suggestionId);
    if (!sug) continue;
    const personId = sug._wmkf_potentialreviewer_value;
    const requestId = sug._wmkf_request_value;
    const [person, request] = await Promise.all([
      personId ? getReviewerByIdWithSelect(personId, {
        select: 'wmkf_name,wmkf_emailaddress,wmkf_organizationname,wmkf_primaryaffiliation,wmkf_emailsource,wmkf_identitystatus,wmkf_addresstruststatejson',
      }).catch(() => null) : null,
      requestId ? getRequestById(requestId, {
        select: 'akoya_requestid,akoya_requestnum,akoya_title,wmkf_abstract,wmkf_organizationname,_akoya_applicantid_value,_wmkf_projectleader_value,_wmkf_programdirector_value,_wmkf_grantcycle_value,wmkf_reviewduedate',
      }).catch(() => null) : null,
    ]);
    const host = previewOnly && templateType === 'invitation' && pilotHost(actingUserSystemId, requestId);
    let recipient = person;
    if (host && person && request && sug.wmkf_selected === true) {
      const [edit] = (await sql`SELECT email FROM reviewer_invitation_address WHERE host=${host}
        AND request_id=${requestId} AND suggestion=${suggestionId} AND reviewer=${personId}`).rows;
      if (edit) recipient = { ...person, wmkf_emailaddress: edit.email, wmkf_emailsource: 'staff_proposal' };
    }
    rows.push({ suggestionId, sug, person: recipient, request });
  }

  if (rows.length === 0) {
    throw new RenderEmailsError('No reviewers found for the provided IDs', 404);
  }

  // The institution is the account AKA. Send reads it the same way and the draft
  // fingerprint covers it, so a failed lookup stops the preview, never falls back.
  try {
    const akas = await loadApplicantAkas(rows.map((row) => row.request).filter(Boolean));
    for (const row of rows) if (row.request) row.request = { ...row.request, displayInstitution: displayInstitution(row.request, akas) };
  } catch {
    throw new RenderEmailsError('Institution names could not be read. Try again.', 503);
  }

  // An invitation promises the request's stored review due date, or, before the
  // first invitation stores it, the cycle calendar's Reviews Due Date (D48).
  // The preview behaves as if that date were already stored, so the send
  // service's fingerprint (which reads it after storing) matches. No date, no
  // invitation.
  if (templateType === 'invitation') {
    const dueByRequest = new Map();
    for (const row of rows) {
      const requestId = row.request?.akoya_requestid;
      if (!requestId) continue;
      if (!dueByRequest.has(requestId)) dueByRequest.set(requestId, await resolveRequestReviewDueDate(row.request));
      const due = dueByRequest.get(requestId);
      if (!due.ok) throw new RenderEmailsError(REVIEW_DUE_DATE_PROBLEMS[due.reason], 409);
      row.request = { ...row.request, wmkf_reviewduedate: due.date };
    }
  }

  // Co-PIs come from the wmkf_apprequestperson junction (role=Co-PI), the same
  // source the external-reviewer Proposal card uses. Fetch once per distinct
  // request (a batch usually shares one). Best-effort: a failed lookup yields no
  // co-PI line rather than blocking the render. Runs inside the route-established
  // trusted DAL context, which fetchCoPIs requires.
  const coPIsByRequest = new Map();
  const distinctRequestIds = [...new Set(rows.map((r) => r.request?.akoya_requestid).filter(Boolean))];
  await Promise.all(distinctRequestIds.map(async (rid) => {
    coPIsByRequest.set(rid, await fetchCoPIs(rid).catch(() => []));
  }));

  // Cycle-level config from Dataverse `wmkf_appgrantcycle` (W3 cutover), for
  // the cycle each request's Grant Cycle link names (never its meeting date).
  const cycleCodeById = await cycleCodesByGrantCycleId(rows.map((r) => r.request?._wmkf_grantcycle_value));
  const distinctCycleCodes = [...new Set(Object.values(cycleCodeById))];
  // Shared loader (stage 2b extraction); this caller's historical snake_case
  // projection is preserved exactly — see cycle-config-loader.js.
  const cycleByCode = await loadCycleConfigs(distinctCycleCodes, {
    fields: {
      name: 'name',
      program_name: 'programName',
      custom_fields: 'customFields',
    },
  });

  // Honorarium amount is a single Dataverse ground-truth (decided S199);
  // read once server-side and override any client/cycle value so the
  // {{customField:honorarium}} placeholder can't drift per-user. On a read
  // failure, leave the existing customFields value rather than fail the whole
  // render (email is lower-stakes than the money-stamping create path).
  // `honorariumAmount` (raw, for the Stage 6D fingerprint) is kept separate
  // from `honorariumOverride` (the stringified customField the template
  // consumes) so both sides of the fingerprint see the same sentinel: `null`
  // on a read failure, symmetric with send-emails-service.js.
  let honorariumAmount = null;
  let honorariumOverride = {};
  try {
    honorariumAmount = await getHonorariumAmount();
    honorariumOverride = { honorarium: String(honorariumAmount) };
  } catch (e) {
    console.warn('[render-emails] honorarium amount read failed; using existing customField:', e.message);
  }

  // Preview the final link position without touching durable token authority.
  // The placeholder is JWT-shaped so the send service can replace ONLY that
  // path segment after PD edits, preserving every surrounding byte.
  const needsExternalLink = (effectiveTemplate.body || '').includes(EXTERNAL_LINK_PLACEHOLDER) ||
    (effectiveTemplate.subject || '').includes(EXTERNAL_LINK_PLACEHOLDER);
  const externalLinkPreview = needsExternalLink ? buildSendTimeExternalUrlPlaceholder() : '';

  const senderByRequest = new Map();
  if (templateType === 'invitation') {
    await Promise.all(rows.map(async ({ request }) => {
      const pdId = request?._wmkf_programdirector_value;
      if (!pdId || senderByRequest.has(pdId)) return;
      try {
        const pd = await getSenderById(pdId, 'systemuserid,internalemailaddress,isdisabled');
        senderByRequest.set(pdId, pd?.isdisabled === false ? String(pd.internalemailaddress || '').trim() || null : null);
      } catch { senderByRequest.set(pdId, null); }
    }));
  }
  const drafts = rows.map(({ suggestionId, sug, person, request }) => {
    const requestNumber = request?.akoya_requestnum || null;
    const candidateName = ContactParser.normalizeDisplayName(person?.wmkf_name);
    const candidateEmail = person?.wmkf_emailaddress || null;
    const confidence = emailConfidence(person, { applicantListedEmail: applicantListedEmailFromSuggestion(sug) });
    // Per-proposal abstract-quality signal for the invite modal's "edit abstract"
    // gate. Carried on every draft (the modal is single-proposal, so they agree)
    // so the modal can flag the proposal and seed the editor with the reflowed
    // text without a second round-trip. `requestId` (the GUID) is what the edit
    // save writes back to — the draft otherwise only carries requestNumber.
    const rawAbstract = request?.wmkf_abstract || null;
    const reflowedAbstract = reflowAbstract(rawAbstract || '');
    const abstractFields = {
      requestId: request?.akoya_requestid || null,
      // Flag exactly when the reflow would change the stored text (see
      // abstractNeedsReflow): that makes the modal's "auto-cleaned for these
      // emails" claim true whenever the banner shows, lets a save of the reflowed
      // text clear the flag on re-render, and leaves a header-style intentional
      // break (which reflow does not touch) correctly UN-flagged.
      abstractFlagged: abstractNeedsReflow(rawAbstract),
      currentAbstract: rawAbstract,
      reflowedAbstract,
    };

    if (!candidateEmail) {
      return {
        suggestionId,
        candidateName,
        candidateEmail: null,
        requestNumber,
        subject: '',
        body: '',
        skipped: 'no_email',
        emailConfidence: confidence,
        externalLinkExpected: needsExternalLink,
        draftFingerprint: null,
        ...abstractFields,
      };
    }

    if (confidence.action === 'blocked') {
      const parsedTrust = parseAddressTrustState(person?.wmkf_addresstruststatejson, {
        storedEmail: candidateEmail,
      });
      const conflict = parsedTrust.valid && parsedTrust.state.status === 'conflict_pending'
        ? parsedTrust.state.conflict
        : null;
      return {
        suggestionId,
        candidateName,
        candidateEmail,
        requestNumber,
        subject: '',
        body: '',
        skipped: 'address_conflict_pending',
        emailConfidence: confidence,
        addressConflict: conflict ? {
          storedEmail: conflict.storedEmail,
          foundEmail: conflict.foundEmail,
          reason: conflict.reason,
        } : null,
        remediation: confidence.remediation || [],
        externalLinkExpected: needsExternalLink,
        draftFingerprint: null,
        ...abstractFields,
      };
    }

    const candidate = {
      name: candidateName,
      affiliation: person?.wmkf_primaryaffiliation || person?.wmkf_organizationname || null,
      email: candidateEmail,
    };
    const coPINames = coPIsByRequest.get(request?.akoya_requestid) || [];
    const cycle = cycleByCode[cycleCodeById[request?._wmkf_grantcycle_value]] || {};
    const proposal = {
      title: request?.akoya_title || null,
      abstract: request?.wmkf_abstract || null,
      // PI ONLY — do NOT fall back to the applicant account, which is an
      // ORGANIZATION and would wrongly be labeled the Principal Investigator
      // (Codex S274). A missing PI drops the line via the composed details block.
      // Honorifics are stripped: the PI/co-PI listing uses plain full names
      // (the reviewer's own greeting still keeps its honorific).
      authors: stripHonorific(request?._wmkf_projectleader_value_formatted) || null,
      institution: request?.displayInstitution ?? requestInstitution(request),
      // Co-PI display names from the apprequestperson junction (names only),
      // joined into a grammatical serial list ("A", "A and B", "A, B, and C")
      // so the email reads correctly for any number of co-PIs.
      coInvestigators: formatNameList(coPINames.map(stripHonorific)) || null,
      coInvestigatorCount: coPINames.length,
    };
    const templateSettings = {
      signature: settings.signature || '',
      // The same date every durable consumer reads: the per-engagement
      // override, else the request date (for an invitation, the calendar date
      // the first send stores). No composer or Reviewer Finder cycle date.
      reviewDueDate: resolveEffectiveReviewDueDate({
        overrideDate: sug?.wmkf_reviewduedateoverride,
        defaultDate: request?.wmkf_reviewduedate || null,
      }),
      reviewerFormLink: settings.reviewerFormLink || '',
      externalLink: externalLinkPreview,
      grantCycle: {
        programName: cycle.program_name || '',
        reviewDeadline: request?.wmkf_reviewduedate || null,
        customFields: { ...(cycle.custom_fields || {}), ...(settings.customFields || {}), ...honorariumOverride },
      },
    };

    const baseTemplateData = buildTemplateData(candidate, proposal, templateSettings);
    const templateData = {
      ...baseTemplateData,
      // {{reviewDue}} (invitation wording) is filled here, server-side, with the
      // same date as {{reviewDueDate}}; the composer no longer supplies it.
      reviewDue: baseTemplateData.reviewDueDate,
      // Same server-authoritative rule as the thank-you sweep: the stored thank-you
      // body carries {{honorariumNote}}, which must never reach a reviewer verbatim.
      honorariumNote: resolveHonorariumNote(sug?.wmkf_honorariumoptout),
    };
    // Stage 6D: fingerprint every server-observed input the rendered body
    // depends on. send-emails-service.js recomputes the same fingerprint from
    // its own reads immediately before dispatch and refuses a draft whose
    // fingerprint no longer matches (a CRM edit between preview and send).
    const draftFingerprint = fingerprintDraft(buildDraftFingerprintInputs({
      templateType,
      suggestionId,
      suggestion: sug,
      person,
      request,
      coPINames,
      cycle,
      honorariumAmount,
    }));
    return {
      suggestionId,
      candidateName,
      candidateEmail,
      from: templateType === 'invitation' ? senderByRequest.get(request?._wmkf_programdirector_value) || null : fromEmail,
      requestNumber,
      subject: replacePlaceholders(effectiveTemplate.subject, templateData),
      body: replacePlaceholders(effectiveTemplate.body, templateData),
      // Slice G — per-recipient email confidence (Opt-B: stamped server-side; the modal's
      // recipient DTO is too thin to compute it client-side). Drives the modal's
      // Quick-check warning + per-recipient acknowledgement; research-only rows
      // are returned as skipped and cannot be promoted by the client.
      // the modal then sends to `send-emails` (which re-derives and enforces it).
      emailConfidence: confidence,
      externalLinkExpected: needsExternalLink,
      draftFingerprint,
      reviewDueDate: templateSettings.reviewDueDate,
      ...abstractFields,
    };
  });

  return {
    drafts,
    stats: {
      total: drafts.length,
      ready: drafts.filter((d) => !d.skipped).length,
      skipped: drafts.filter((d) => d.skipped).length,
    },
  };
}
