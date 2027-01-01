/**
 * Ownership: view module: renders a candidate card; controller owns state and operation hooks own commands.
 */
import { useContext, useState, useEffect, useRef, useId } from 'react';
import { FindCardFit } from '../FindScience';
import { CandidateEvaluationContext } from '../CandidateEvaluationContext';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { heldFindContactEmails } from '../../../../lib/utils/reviewer-address-trust';
import ContactLeads from '../ContactLeads';
import FindMailboxReview from '../FindMailboxReview';
import { Button } from '../../Layout';
import {
  emailHoldMessage,
  getCandidateCardStatus,
  getCandidateEmailReadiness,
  getCandidatePromotionDecision,
  getCandidateReasonPresentation,
} from '../reviewer-search-logic';
import { buildScholarSearchUrl, isRealScholarProfileUrl } from '../../../../lib/utils/scholar-url';
import { buildGoogleSearchUrl } from '../../../../lib/utils/google-search-url';
import { buildReviewerProvenance, provenanceLabelForCandidate } from '../../../../lib/utils/reviewer-provenance';
import { activeInstitutionStage2Presentation } from '../../../utils/institution-stage2-presentation';
import { priorRequestCardSummary, priorRequestRows, priorRequestReference } from '../../../utils/reviewer-prior-request-context';
import {
  affiliationEvidenceLabel,
  dataverseInstitutionSourceLabel,
  emailOwnershipLabel,
  emailSourceDisplayLabel,
} from './presentation';
import { correspondingAuthorNote } from '../address-evidence';

const CHIP_TONES = {
  green: 'border-green-200 bg-green-50 text-green-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-800',
  red: 'border-red-200 bg-red-50 text-red-700',
  gray: 'border-gray-200 bg-gray-100 text-gray-700',
};

const MATCH_TONES = {
  ok: { className: 'text-gray-900', Icon: CheckCircle2, iconClass: 'text-green-600' },
  neutral: { className: 'text-gray-900', Icon: Info, iconClass: 'text-gray-500' },
  warn: { className: 'font-medium text-amber-800', Icon: AlertTriangle, iconClass: 'text-amber-600' },
  bad: { className: 'font-medium text-red-700', Icon: XCircle, iconClass: 'text-red-600' },
};

function sameValue(a, b) {
  const left = String(a || '').trim().toLowerCase();
  const right = String(b || '').trim().toLowerCase();
  return !left || !right || left === right;
}

function PaperList({ pubs }) {
  const evaluation = useContext(CandidateEvaluationContext);
  return (
    <ul className="mt-1 space-y-0.5 pl-4 list-disc marker:text-gray-400">
      {pubs.map((pub, i) => (
        <li key={i} className="text-gray-700">
          {pub.title}{pub.year ? ` (${pub.year})` : ''}
          {/^https?:\/\//i.test(pub.url) && (
            <a href={pub.url} target="_blank" rel="noopener noreferrer" aria-label={evaluation ? `Open paper ${pub.title}` : undefined} className="ml-1 text-blue-700 underline underline-offset-2 hover:text-blue-900">
              link
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

// The evaluation layout surfaces exceptions and consolidates the supporting
// records under View evidence. The legacy layout keeps View details.
// The status is computed by
// getCandidateCardStatus from the existing promotion/readiness helpers; this
// view never decides selectability. `readOnly` renders without the Select
// checkbox; `onExclude` adds Not a fit; `onPromote` adds Reconsider (the
// collapsed Excluded section).
function FindContactSave({ candidate, onReview, onSave }) {
  const [review, setReview] = useState(null);
  const [email, setEmail] = useState('');
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const choices = heldFindContactEmails(candidate);
  if (!choices.length || !onSave || !onReview) return null;
  async function open() {
    setBusy(true);
    setError('');
    try {
      const row = await onReview(candidate);
      if (!row) return;
      const current = heldFindContactEmails(row);
      if (!current.length) throw new Error('This lead has changed. Reload Find.');
      setReview(row);
      setEmail(current[0]);
      setSource('');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try { await onSave(review, email, source); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <div className="mt-2 text-sm">
    {review ? <form onSubmit={submit} className="space-y-2">
      <label className="block">Reviewer email
        <select className="block border rounded p-1" value={email} onChange={e => setEmail(e.target.value)}>
          {heldFindContactEmails(review).map(value => <option key={value}>{value}</option>)}
        </select>
      </label>
      <label className="block">Institutional page confirming ownership
        <input type="url" required className="block w-full border rounded p-1" value={source}
          onChange={e => setSource(e.target.value)} />
      </label>
      <button type="submit" className="text-blue-700 underline" disabled={busy}>Save verified email only</button>
      <button type="button" className="ml-3" disabled={busy} onClick={() => setReview(null)}>Cancel</button>
    </form> : <button type="button" className="text-blue-700 underline" disabled={busy} onClick={open}>Verify contact only</button>}
    {error && <p role="alert">{error}</p>}
  </div>;
}


export function CandidateCard({ compact = false, candidate, applicantListed = null, checked, onToggle, readOnly = false, previousResult = false, onExclude, onPromote, onAddToInvite, addingToInvite = false, onUseLead, onSaveFindContact, onReviewFindContact, onEdit, onConfirmIdentity, onRequestRepair, onReviewAddressConflict, onRetryAddressCheck, onRetryInstitution, canManage = true, repairAttention = false, repairRequest = null, repairRequestsUnavailable = false, onRetryRepairStatus }) {
  const evaluation = useContext(CandidateEvaluationContext);
  const cardRef = useRef(null);
  const baseId = useId();
  const evidenceId = `${baseId}-evidence`;
  const papersRef = useRef(null);
  const selectId = `${baseId}-select`;
  const titleId = `${baseId}-name`;
  useEffect(() => {
    if (repairAttention && typeof cardRef.current?.scrollIntoView === 'function') {
      cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [repairAttention]);

  const c = candidate;
  const status = getCandidateCardStatus(c);
  const activePresentation = activeInstitutionStage2Presentation(c);
  // Saved rows enriched before the identical-text short-circuit still carry a
  // note comparing one institution with itself; it says nothing, so hide it.
  const sameInstitutionText = (left, right) => {
    const norm = (value) => (typeof value === 'string'
      ? value.normalize('NFKC').toLowerCase().replace(/[.,;:\s…]+$/u, '').replace(/\s+/gu, ' ').trim()
      : '');
    return Boolean(norm(left)) && norm(left) === norm(right);
  };
  const institutionPresentation = activePresentation
    && activePresentation.kind !== 'current_conflict'
    && sameInstitutionText(activePresentation.evidenceInstitution, activePresentation.recordedInstitution)
    ? null
    : activePresentation;
  const reasonPresentation = getCandidateReasonPresentation(c);
  const provenanceLabel = provenanceLabelForCandidate(c);
  const pubs = Array.isArray(c.publications) ? c.publications : [];
  // "0 publications" (resolved profile, no recent works) differs from "no
  // bibliometric data" (author never resolved: publicationCount5yr is null).
  const hasPubCount = Number.isFinite(c.publicationCount5yr) || pubs.length > 0;
  const pubCount = Number.isFinite(c.publicationCount5yr) ? c.publicationCount5yr : pubs.length;
  const lowPublicationCount = !!c.lowPublicationCount;
  const lowPublicationFound = Number.isFinite(c.lowPublicationCountFound) ? c.lowPublicationCountFound : pubs.length;
  const enr = c.contactEnrichment || {};
  const knownReviewer = c.applicantKnownReviewer || null;
  const manualEmail = Array.isArray(c.manualContactFields) && c.manualContactFields.includes('email');
  const email = manualEmail
    ? (c.email || enr.email || null)
    : (knownReviewer?.email || c.email || enr.email || null);
  const emailSource = manualEmail
    ? (c.emailSource || enr.emailSource || null)
    : (knownReviewer?.emailSource || c.emailSource || enr.emailSource || null);
  const emailReadiness = getCandidateEmailReadiness(c);
  const emailAction = email ? emailReadiness.action : 'missing';
  const emailEvidence = enr.emailEvidence || null;
  const evidencePublications = Array.isArray(emailEvidence?.publications)
    ? emailEvidence.publications.filter((publication) => publication?.url).slice(0, 3)
    : [];
  const ownershipLabel = emailOwnershipLabel(emailEvidence);
  const alternativeAddressCount = Array.isArray(emailEvidence?.alternatives) ? emailEvidence.alternatives.length : 0;
  const website = c.website || enr.website || null;
  const orcidUrl = c.orcidUrl || enr.orcidUrl || null;
  const scholarUrl = c.googleScholarUrl || enr.googleScholarUrl || buildScholarSearchUrl(c.name, c.affiliation);
  const hasRealScholar = isRealScholarProfileUrl(c.googleScholarUrl || enr.googleScholarUrl);
  const googleUrl = buildGoogleSearchUrl(c.name, c.affiliation);
  const hIndex = c.hIndex ?? enr.hIndex ?? null;
  const citations = c.totalCitations ?? enr.totalCitations ?? null;
  const coauthorships = Array.isArray(c.coauthorships) ? c.coauthorships : [];
  const eligibilityStatus = c.eligibilityStatus || enr.eligibilityStatus || 'unknown';
  const eligibilityEvidence = c.eligibilityEvidence || enr.eligibilityEvidence || null;
  const dataverseEvidence = enr.dataverseContactEvidence || null;
  const priorRequestSummary = priorRequestCardSummary(dataverseEvidence?.priorRequestContext);
  const dataverseInstitutions = Array.isArray(dataverseEvidence?.institutions)
    ? dataverseEvidence.institutions.filter((entry) => entry?.value && dataverseInstitutionSourceLabel(entry.source))
    : [];
  const promotionDecision = getCandidatePromotionDecision(c);
  const needsIdentityConfirmation = promotionDecision?.decision === 'needs_identity_confirmation';
  const needsRecordRepair = promotionDecision?.decision === 'needs_record_repair';
  const needsCombinedReview = needsIdentityConfirmation && c.addressConflictPending === true;

  // Unresolved identity never enters Invite. Contact details, metrics and the
  // stored Scholar profile could belong to a namesake, so they stay hidden;
  // the retrieved evidence is offered inside View details, labelled
  // unconfirmed, with the Scholar link as a name search only.
  const identityUnverified = needsIdentityConfirmation
    && promotionDecision?.reason === 'identity_not_resolved';

  // Status → remedy routing. A handler is required for every action shown.
  const addressConflictHandler = needsIdentityConfirmation ? onConfirmIdentity : onReviewAddressConflict;
  const canReviewAddressConflict = c.addressConflictPending === true
    && typeof addressConflictHandler === 'function';
  const canEditAddress = c.addressConflictPending !== true
    && !identityUnverified
    && typeof onEdit === 'function';
  const openAddressRemedy = (canManage
    && c.conflictRecordUnavailable !== true
    && (canReviewAddressConflict || canEditAddress))
    ? () => (canReviewAddressConflict ? addressConflictHandler(c) : onEdit(c))
    : null;
  const openIdentityRemedy = (onConfirmIdentity && canManage) ? () => onConfirmIdentity(c) : null;
  const repairEligible = canManage && onRequestRepair
    && c.addressConflictPending !== true
    && (emailReadiness.action === 'blocked' || c.conflictRecordUnavailable);
  const openRepairRemedy = (!repairRequest && !repairRequestsUnavailable && repairEligible)
    ? () => onRequestRepair(c)
    : null;
  const retryRecordCheck = canManage && onRetryAddressCheck && (c.conflictRecordUnavailable === true || needsRecordRepair)
    ? () => onRetryAddressCheck(c)
    : null;
  const retryInstitution = canManage && onRetryInstitution ? () => onRetryInstitution(c) : null;
  const institutionRemedies = new Set(Array.isArray(institutionPresentation?.remedies) ? institutionPresentation.remedies : []);
  const editAffiliation = canEditAddress
    && (institutionRemedies.has('correct_current_institution') || institutionRemedies.has('record_joint_appointment'))
    ? () => onEdit(c)
    : null;

  const ACTIONS = {
    add_to_invite: !compact && onAddToInvite
      ? {
        label: evaluation ? (addingToInvite ? 'Saving…' : 'Save to shortlist') : (addingToInvite ? 'Adding to Invite…' : 'Add to Invite'),
        aria: evaluation ? `Save ${c.name} to shortlist` : `Add ${c.name} to Invite`,
        run: () => onAddToInvite(c),
        disabled: addingToInvite,
      }
      : null,
    confirm_identity: openIdentityRemedy
      ? { label: 'Confirm identity', aria: `Confirm identity for ${c.name}`, run: openIdentityRemedy, title: 'Confirm the exact person and contact details' }
      : null,
    review_and_confirm: openAddressRemedy
      ? { label: 'Review and confirm', aria: `Review and confirm for ${c.name}`, run: openAddressRemedy, title: 'Confirm the person and choose which email address to use' }
      : null,
    review_email_choice: openAddressRemedy
      ? { label: 'Review email choice', aria: `Review email choice for ${c.name}`, run: openAddressRemedy }
      : null,
    verify_address: openAddressRemedy
      ? { label: 'Verify address', aria: `Verify address for ${c.name}`, run: openAddressRemedy, title: 'Review the evidence, correct the address if needed, and verify the exact person and address' }
      : null,
    retry_record_check: retryRecordCheck
      ? { label: needsRecordRepair ? 'Retry record check' : 'Retry conflict check', aria: `${needsRecordRepair ? 'Retry record check' : 'Retry conflict check'} for ${c.name}`, run: retryRecordCheck }
      : null,
    retry_conflict_check: retryRecordCheck
      ? { label: 'Retry conflict check', aria: `Retry conflict check for ${c.name}`, run: retryRecordCheck }
      : null,
    retry_institution: retryInstitution
      ? { label: 'Retry institution check', aria: `Retry institution check for ${c.name}`, run: retryInstitution }
      : null,
  };
  // When the status's own remedy is unavailable, fall back to the other
  // remedy that resolves the same state (missing email: identity dialog or
  // contact edit; unavailable institution check: confirm instead).
  const FALLBACKS = {
    confirm_identity: ['verify_address'],
    retry_institution: ['confirm_identity'],
  };
  const primaryKey = status.primary
    ? [status.primary, ...(FALLBACKS[status.primary] || [])].find((key) => ACTIONS[key])
    : null;
  const primary = primaryKey ? ACTIONS[primaryKey] : null;

  const secondary = [];
  const pushSecondary = (key, action) => {
    if (action && key !== primaryKey && !secondary.some((item) => item.key === key)) secondary.push({ key, ...action });
  };
  // Advise-only saving: any card the caller lets the PD save keeps its Add to
  // Invite action, as a secondary when the status names another first step.
  pushSecondary('add_to_invite', ACTIONS.add_to_invite);
  if (needsIdentityConfirmation && !needsCombinedReview) pushSecondary('confirm_identity', ACTIONS.confirm_identity);
  if (needsCombinedReview) pushSecondary('review_and_confirm', ACTIONS.review_and_confirm);
  // A partly matching AkoyaGO record is resolved through the identity dialog.
  if (dataverseEvidence?.status === 'review_required' && !needsCombinedReview && !identityUnverified) {
    pushSecondary('confirm_identity', ACTIONS.confirm_identity);
  }
  if (status.key === 'check_email' || (status.key === 'listed_by_applicant' && !needsIdentityConfirmation)
    || (!needsIdentityConfirmation && c.addressConflictPending === true)) {
    pushSecondary(c.addressConflictPending ? 'review_email_choice' : 'verify_address', c.addressConflictPending ? ACTIONS.review_email_choice : ACTIONS.verify_address);
  }
  if (retryRecordCheck) pushSecondary(needsRecordRepair ? 'retry_record_check' : 'retry_conflict_check', needsRecordRepair ? ACTIONS.retry_record_check : ACTIONS.retry_conflict_check);
  if (institutionRemedies.has('retry_enrichment')) pushSecondary('retry_institution', ACTIONS.retry_institution);
  if (editAffiliation) pushSecondary('edit_affiliation', { label: 'Edit affiliation', aria: `Edit affiliation for ${c.name}`, run: editAffiliation });
  if (openRepairRemedy) {
    pushSecondary('create_repair', { label: 'Create repair request', aria: `Create repair request for ${c.name}`, run: openRepairRemedy, title: 'Create a durable repair request if neither address can be verified safely' });
  }
  const repairStatusUnavailable = !repairRequest && repairRequestsUnavailable && repairEligible;
  // Edit contact sits in View details when no status action already opens it.
  const editContact = openAddressRemedy
    && !['review_and_confirm', 'review_email_choice', 'verify_address'].some((key) => key === primaryKey || secondary.some((item) => item.key === key))
    ? openAddressRemedy
    : null;

  // Header institution. For an unresolved identity, the retrieved affiliation
  // may be a namesake's, so show the AkoyaGO record or the suggested value.
  const headerInstitution = identityUnverified
    ? (knownReviewer?.affiliation || c.suggestedInstitution || null)
    : (c.affiliation || knownReviewer?.affiliation || null);
  const provenance = buildReviewerProvenance(c);
  const provenanceSources = [
    ...(Array.isArray(provenance?.sources) ? provenance.sources : []),
    ...(Array.isArray(c.sources) ? c.sources : []),
  ];
  const sourceLine = c.isApplicantRecommended || provenance?.kind === 'applicant_suggested'
    ? 'Recommended by the applicant'
    : provenance?.kind === 'referred'
      ? (provenance.referredBy ? `Referred by ${provenance.referredBy}` : 'Referred by a reviewer')
      : provenanceSources.includes('staff_manual')
        ? 'Added by staff'
        : provenance?.kind === 'proposal_named'
          ? 'Named in the proposal'
          : provenance?.kind === 'cited_reference'
            ? 'Cited in the proposal'
            : (provenance?.kind === 'literature_retrieved' || provenance?.kind === 'grounded_seed')
              ? 'Found by literature search'
              : 'Found by search';

  // View details: AkoyaGO record vs what the search found. The applicant's
  // own listed details join as a third column once the roster projects them.
  // For an unresolved identity, the AkoyaGO match came from the same search
  // result, so it is not an independent record column; it is listed below.
  const recordInstitutionEntries = knownReviewer?.affiliation
    ? [{ value: knownReviewer.affiliation, source: null }]
    : (identityUnverified ? [] : dataverseInstitutions);
  const recordInstitution = recordInstitutionEntries.length
    ? recordInstitutionEntries.map((entry) => entry.value).join('; ')
    : null;
  const recordEmail = knownReviewer?.email || null;
  const foundInstitution = c.affiliation || null;
  const foundEmail = manualEmail ? (c.email || null) : (enr.email || c.email || null);
  const showRecordColumn = Boolean(recordInstitution || recordEmail);
  // What the applicant typed on the form (joined by suggestion id). Display
  // only: it never changes the status, the action or the evidence rule.
  const listedInstitution = typeof applicantListed?.institution === 'string' ? applicantListed.institution : null;
  const listedEmail = typeof applicantListed?.email === 'string' ? applicantListed.email : null;
  // Corresponding-author evidence for the applicant-listed address. Shown only
  // on the plain applicant-listed card: it changes no status or action, and it
  // never appears beside an address conflict or another address question.
  const addressEvidenceText = status.key === 'listed_by_applicant' && c.addressConflictPending !== true
    ? correspondingAuthorNote(applicantListed?.addressEvidence)
    : null;
  const showApplicantColumn = Boolean(listedInstitution || listedEmail);
  // Intake creates the AkoyaGO record from what the applicant listed, so the two
  // are usually identical. When they are, show them once.
  const recordSameAsListed = showApplicantColumn && showRecordColumn
    && Boolean(listedEmail && recordEmail) && sameValue(listedEmail, recordEmail)
    && recordInstitutionEntries.length <= 1 && sameValue(listedInstitution, recordInstitution);
  const recordColumnShown = showRecordColumn && !recordSameAsListed;
  // Only exact email differences are highlighted. Institution names are free
  // text in different formats ("Department of X, University Y, City"), so a
  // raw string difference is not evidence of a mismatch.
  const shownEmails = [
    showApplicantColumn ? listedEmail : null,
    showRecordColumn ? recordEmail : null,
    foundEmail,
  ].filter(Boolean).map((value) => value.trim().toLowerCase());
  const emailDiffers = new Set(shownEmails).size > 1;
  // The applicant named this reviewer and the search could not confirm a match.
  // The card then leads with the applicant's details and says so in one line.
  const listedUnverified = status.key === 'listed_by_applicant' && identityUnverified;
  // For an unconfirmed identity the server withholds the institutions the search
  // found, so an "unresolved" comparison between them names places the card does
  // not otherwise show and that may be namesakes'. Leave it out. When the
  // applicant identified the reviewer, no search-derived institution note helps.
  const hideInstitutionNote = listedUnverified
    || (identityUnverified && institutionPresentation?.kind === 'unresolved');
  const hasFitWarning = Boolean(c.expertiseMismatch || c.aiFlaggedNotRelevant || c.lowPublicationCount
    || (typeof c.verificationConfidence === 'number' && c.verificationConfidence < 0.65));
  // Auto-open ignores the applicant's values: they arrive after the cards
  // mount, and a late open would shift the page under the director.
  const recordFoundEmailDiffers = Boolean(showRecordColumn && recordEmail && foundEmail
    && recordEmail.trim().toLowerCase() !== foundEmail.trim().toLowerCase());
  const compareDefaultOpen = (evaluation && ((identityUnverified && status.key !== 'listed_by_applicant') || c.addressConflictPending || emailDiffers || coauthorships.length > 0))
    || status.key === 'check_identity'
    || recordFoundEmailDiffers
    || (!evaluation && hasFitWarning)
    || dataverseEvidence?.status === 'review_required';
  // Follows the computed default (enrichment can change it after mount) until
  // the director opens or closes the disclosure themselves.
  const [compareToggled, setCompareToggled] = useState(null);
  const compareOpen = Boolean(compareToggled === null ? !compact && compareDefaultOpen : compareToggled);
  const Evidence = evaluation ? 'section' : 'details';
  const evidenceProps = evaluation ? {
    id: evidenceId,
    hidden: !compareOpen,
    className: 'mt-4 space-y-3 border-t border-gray-200 pt-3 text-sm text-gray-700',
  } : {
    className: 'mt-2.5',
    open: compareOpen,
    onToggle: event => {
      const nextOpen = event.currentTarget.open;
      if (nextOpen !== compareOpen) setCompareToggled(nextOpen);
    },
  };
  function reviewPapers() {
    setCompareToggled(true);
    requestAnimationFrame(() => {
      papersRef.current?.focus({ preventScroll: true });
      papersRef.current?.scrollIntoView?.({ block: 'center' });
    });
  }

  // Blocking line: only an issue the status chip does not already name.
  const statusNamesCOI = status.key === 'conflict' || status.key === 'possible_conflict';
  const hasInstitutionCOI = !!c.hasInstitutionCOI;
  const isFlaggedInstitutionCOI = hasInstitutionCOI && c.institutionCOIDetails?.dropDecision === 'flagged';
  const coauthorStrength = c.coauthorCOIStrength || (c.hasCoauthorCOI ? 'likely' : null);
  let blocking = null;
  if (!statusNamesCOI && hasInstitutionCOI) {
    blocking = {
      tone: isFlaggedInstitutionCOI ? 'amber' : 'red',
      text: isFlaggedInstitutionCOI
        ? 'Possible institution conflict: a low-confidence match with the PI that current evidence disagrees with.'
        : `Same institution as the PI${c.institutionCOIDetails?.reviewerInstitution ? ` (${c.institutionCOIDetails.reviewerInstitution})` : ''}.`,
    };
  } else if (!compact && !statusNamesCOI && coauthorStrength && coauthorships.length > 0) {
    blocking = {
      tone: coauthorStrength === 'likely' ? 'red' : 'amber',
      text: coauthorStrength === 'likely'
        ? 'Coauthor conflict with a proposal author. See View details.'
        : 'Possible coauthor overlap with a proposal author; it may be a large collaboration. See View details.',
    };
  } else if (needsRecordRepair) {
    blocking = { tone: 'amber', text: 'Fix this reviewer record in AkoyaGO, then use Retry record check.' };
  } else if (needsIdentityConfirmation && !primary && canManage) {
    blocking = {
      tone: 'amber',
      text: "Confirming isn't available for this reviewer yet. If the evidence isn't theirs, choose Not a fit; otherwise repair the linked AkoyaGO record and retry.",
    };
  } else if (!needsIdentityConfirmation && !institutionPresentation && c.institutionMismatch && c.suggestedInstitution) {
    const found = typeof c.affiliation === 'string' ? c.affiliation.split(',')[0].trim() : '';
    blocking = {
      tone: 'amber',
      text: `${c.isApplicantRecommended ? 'The applicant listed' : 'The suggestion listed'} ${c.suggestedInstitution}, but ${found ? `linked evidence shows ${found}` : "the publications found couldn't be matched to it"}.`,
    };
  }

  // Expertise fit, shown inside View details.
  const confidence = typeof c.verificationConfidence === 'number' ? c.verificationConfidence : undefined;
  const isLowConfidence = confidence !== undefined && confidence < 0.35;
  const isWeakMatch = confidence !== undefined && confidence >= 0.35 && confidence < 0.65;
  const expertiseTerms = Array.isArray(c.expertiseAreas) ? c.expertiseAreas.filter(Boolean).slice(0, 2) : [];
  const fitWarning = c.expertiseMismatch || isLowConfidence
    ? (pubs.length > 0
      ? pubs.length === 1 ? 'The retrieved paper did not match the stated expertise.' : `None of the ${pubs.length} retrieved papers matched the stated expertise.`
      : 'No retrieved papers confirmed the stated expertise.')
    : (isWeakMatch || c.aiFlaggedNotRelevant)
      ? 'The retrieved papers give limited support for the stated expertise.'
      : null;

  // Address readiness says nothing about the strength of scientific evidence.
  const needsEmail = status.key === 'check_email' && status.primary === 'verify_address';
  const showStatusChip = !evaluation || (status.key !== 'ready' && !needsEmail);
  const issueStyle = 'relative mt-1 pl-4 text-sm font-medium text-amber-800';
  const issueDot = <span aria-hidden="true" className="absolute left-0 top-1.5 h-2 w-2 rounded-full bg-amber-600" />;
  const chipTone = CHIP_TONES[status.tone] || CHIP_TONES.gray;
  const matchTone = MATCH_TONES[status.match.tone] || MATCH_TONES.neutral;
  const MatchIcon = matchTone.Icon;
  const prior = priorRequestRows(dataverseEvidence?.priorRequestContext);
  const border = checked ? 'border-blue-500 bg-blue-50' : 'border-gray-200 bg-white';

  const blocker = blocking && (
    <p
      className={`mt-3 rounded-lg border px-3 py-2 text-[13px] ${blocking.tone === 'red' ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}
      data-testid="candidate-blocking-line"
    >
      {evaluation ? blocking.text.replace('See View details.', 'See evidence below.') : blocking.text}
    </p>
  );
  const scientificEvidence = (
    <>
      {(!compact || (!identityUnverified && !coauthorStrength)) && coauthorships.length > 0 && (
        <div>
          <p className="font-medium text-gray-900">Coauthorship with the proposal authors</p>
          <ul className="mt-1 space-y-0.5 pl-4 list-disc marker:text-gray-400">
            {coauthorships.map((co, idx) => (
              <li key={idx}>
                {co.proposalAuthor}: {co.paperCount} paper{co.paperCount === 1 ? '' : 's'}
                {evaluation && Array.isArray(co.recentPapers) && <PaperList pubs={co.recentPapers} />}
                {!evaluation && co.recentPapers?.[0]?.title && <span className="text-gray-500">, for example “{co.recentPapers[0].title.substring(0, 80)}”</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* LOAD-BEARING: the papers are the one item a director can check
          against the PROPOSAL; affiliation, address and the AkoyaGO
          match all descend from the same retrieval. Keep the list in
          full and easy to scan; do not truncate it to reduce clutter. */}
      {/* Nothing to show and nothing the PD must do: the applicant named this
          reviewer, and unconfirmed papers are withheld. */}
      <div hidden={listedUnverified && pubs.length === 0}>
        <p ref={papersRef} tabIndex={evaluation ? -1 : undefined} className="scroll-mt-24 font-medium text-gray-900">
          {identityUnverified ? 'Recent papers found for this name' : 'Recent papers'}
          {evaluation && !identityUnverified && !hasPubCount && <span className="font-normal text-gray-600">
            {hIndex != null ? ` · h-index ${hIndex}` : ''}
            {citations != null ? ` · ${citations.toLocaleString()} citations` : ''}
          </span>}
          {!identityUnverified && hasPubCount && (
            <span className="font-normal text-gray-500">
              {' '}· {pubCount} {evaluation && !Number.isFinite(c.publicationCount5yr) ? 'retrieved ' : ''}publication{pubCount === 1 ? '' : 's'}
              {evaluation && Number.isFinite(c.publicationCount5yr) && ' in five years'}
              {hIndex != null ? ` · h-index ${hIndex}` : ''}
              {citations != null ? ` · ${citations.toLocaleString()} citations` : ''}
            </span>
          )}
          {(!evaluation || !identityUnverified) && pubs.length > 0 && hasPubCount && pubCount > pubs.length && (
            <span className="font-normal text-gray-500"> (showing {pubs.length} of {pubCount})</span>
          )}
        </p>
        {pubs.length === 0
          ? (
            <p className="text-gray-500">
              {identityUnverified
                ? "Papers aren't shown until this person's identity is confirmed."
                : (hasPubCount ? 'None found.' : 'Publication count unavailable.')}
            </p>
          )
          : (
            <>
              <p className="text-gray-500">{evaluation
                ? identityUnverified ? 'Check these papers against the proposal to help confirm identity.' : 'Compare the retrieved papers with the proposal.'
                : "Do these match what the proposal is about? This is the check the other details can't make."}</p>
              <PaperList pubs={evaluation && !identityUnverified ? pubs.slice(0, 3) : pubs} />
              {evaluation && !identityUnverified && pubs.length > 3 && (
                <details>
                  <summary className="cursor-pointer text-blue-800">More papers ({pubs.length - 3})</summary>
                  <PaperList pubs={pubs.slice(3)} />
                </details>
              )}
            </>
          )}
        {lowPublicationCount && (
          <p className="mt-1 text-amber-800">
            Only {lowPublicationFound} publication{lowPublicationFound === 1 ? ' was' : 's were'} retrieved, and the count may be incomplete.
          </p>
        )}
      </div>

      {(fitWarning || (!evaluation && reasonPresentation?.kind === 'suggestion')) && (
        <div>
          <p className="font-medium text-gray-900">Fit</p>
          {fitWarning && <p className="text-amber-800">{fitWarning} Based on retrieved papers, not the full publication record.</p>}
          {!evaluation && reasonPresentation?.kind === 'suggestion' && <p>{reasonPresentation.text}</p>}
        </div>
      )}
    </>
  );

  const actions = (evaluation || primary || secondary.length > 0 || repairStatusUnavailable || onExclude || onPromote) && (
    <div className={`mt-4 flex flex-wrap items-center gap-y-2 ${evaluation ? 'gap-x-3 sm:gap-x-4 [&_button]:min-h-9' : 'gap-x-4'}`}>
      {primary && (
        <Button
          type="button"
          size="sm"
          onClick={primary.run}
          disabled={primary.disabled}
          aria-label={primary.aria}
          title={primary.title}
        >
          {primary.label}
        </Button>
      )}
      {evaluation && (
        <Button type="button" variant="link" aria-expanded={compareOpen} aria-controls={evidenceId}
          onClick={() => setCompareToggled(!compareOpen)}>
          {compareOpen ? (compact ? 'Hide details' : 'Hide evidence') : compact ? 'Identity and evidence' : 'View evidence'}
        </Button>
      )}
      {secondary.map((action) => (
        <Button
          key={action.key}
          type="button"
          variant="outline"
          size="sm"
          onClick={action.run}
          disabled={action.disabled}
          aria-label={action.aria}
          title={action.title}
        >
          {action.label}
        </Button>
      ))}
      {repairStatusUnavailable && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetryRepairStatus}
          disabled={!onRetryRepairStatus}
          aria-label={`Retry repair request status for ${c.name}`}
          title="Repair request status could not be checked, so creating another request is temporarily disabled"
        >
          Repair status unavailable · Retry
        </Button>
      )}
      {onExclude && (
        <Button
          variant="link"
          type="button"
          onClick={() => onExclude(c)}
          aria-label={(compact ? 'Exclude from Find: ' : 'Not a fit: ') + c.name}
          title="Set aside: moves to the Excluded list and won't be surfaced again by a search for this request (recoverable)"
        >
          {compact ? 'Exclude from Find' : 'Not a fit'}
        </Button>
      )}
      {onPromote && (
        <Button
          variant="link"
          type="button"
          onClick={() => onPromote(c)}
          aria-label={`Reconsider ${c.name}`}
          title="Return to the active candidate list"
        >
          Reconsider
        </Button>
      )}
    </div>
  );

  return (
    <article
      ref={cardRef}
      aria-labelledby={compact ? undefined : titleId}
      aria-label={compact ? 'Details for ' + c.name : undefined}
      data-repair-target={repairAttention ? 'true' : undefined}
      data-card-status={status.key}
      className={compact ? "min-w-0 [overflow-wrap:anywhere]" : `rounded-xl border px-5 py-4 shadow-sm transition-colors ${evaluation ? "[overflow-wrap:anywhere]" : ""} ${border} ${repairAttention ? 'ring-2 ring-amber-400 ring-offset-2' : ''}`}
    >
      <div className="relative flex items-start gap-3">
        {!compact && !readOnly && (
          <label htmlFor={selectId} className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-xs font-medium text-gray-600 ${evaluation ? 'absolute -right-3 -top-2 h-10 w-10 justify-center' : 'mt-1'}`}>
            <input
              id={selectId}
              type="checkbox"
              checked={checked}
              onChange={onToggle}
              aria-label={`Select ${c.name}`}
              className="h-4 w-4 rounded border-gray-300 text-blue-600"
            />
            {!evaluation && <span>Select</span>}
          </label>
        )}
        <div className="min-w-0 flex-1">
          {!compact && <div className={evaluation ? `flex flex-wrap items-start gap-x-3 ${readOnly ? '' : 'pr-8'}` : 'flex items-start gap-3'}>
            <div className="min-w-0 flex-1">
              <div className={evaluation ? 'sm:flex sm:flex-wrap sm:items-baseline sm:gap-x-2' : undefined}>
                <h4 id={titleId} className={evaluation ? 'text-lg font-semibold text-gray-900' : 'text-base font-semibold text-gray-900'}>{c.name}</h4>
                {headerInstitution && <p className={evaluation ? 'text-sm text-gray-600' : 'truncate text-sm text-gray-500'}>
                  {evaluation && <span aria-hidden="true" className="mr-2 hidden text-gray-400 sm:inline">·</span>}
                  {headerInstitution}
                </p>}
              </div>
              {evaluation && !identityUnverified && (
                <p className="mt-1 text-sm text-gray-800">{expertiseTerms.join(' · ') || 'Expertise unavailable'}</p>
              )}
              {!evaluation && <p className="mt-0.5 text-[13px] text-gray-700">
                {sourceLine}
                {previousResult && <span className="text-gray-500"> · Found in an earlier search</span>}
                {priorRequestSummary && <span className="text-gray-500"> · {priorRequestSummary}</span>}
              </p>}
            </div>
            <div className={evaluation ? 'flex flex-wrap gap-1.5 sm:max-w-[45%] sm:justify-end' : 'flex shrink-0 flex-wrap items-center justify-end gap-1.5'}>
              {eligibilityStatus === 'emeritus' && (
                <span className="rounded-full border border-gray-200 bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600">Emeritus / retired</span>
              )}
              {!evaluation && c.seniorityEstimate && !identityUnverified && (
                <span className="rounded-full border border-gray-200 bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600" title="Estimated career stage">
                  {c.seniorityEstimate}
                </span>
              )}
              {showStatusChip && (
                <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${chipTone}`} data-testid="candidate-status-chip">
                  {status.label}
                </span>
              )}
            </div>
          </div>}
          {compact && !identityUnverified && <>
            {reasonPresentation?.kind === 'suggestion' && <p className="mb-1 text-slate-800">{reasonPresentation.text}</p>}
            {pubs.length > 0 && <PaperList pubs={pubs.slice(0, 1)} />}
          </>}
          {compact && (identityUnverified || (!pubs.length && !coauthorships.length)) && <p className="text-slate-600">
            No linked publications. Expertise and coauthorship are unassessed.
            {' '}<a href={buildScholarSearchUrl(c.name)} target="_blank" rel="noopener noreferrer" className="text-blue-800 underline">Look up researcher</a>
          </p>}
          {compact && identityUnverified && <p className="mt-1 text-amber-900">Identity unconfirmed. Check the listed details before attributing research.</p>}
          {evaluation && status.key === 'ready' ? (
            <p className="mt-0.5 text-sm text-gray-600" data-testid="candidate-match-line">{email}</p>
          ) : evaluation && needsEmail ? (
            <p className={issueStyle} data-testid="candidate-match-line">{issueDot}Email needs verification</p>
          ) : (
            <p className={`mt-3 flex items-start gap-1.5 text-sm ${matchTone.className}`} data-testid="candidate-match-line">
              <MatchIcon aria-hidden="true" className={`mt-0.5 h-4 w-4 shrink-0 ${matchTone.iconClass}`} />
              <span>
                {addressEvidenceText ? `${listedEmail} — listed by the applicant.` : status.match.text}
                {addressEvidenceText && <span data-testid="address-evidence-note"> {addressEvidenceText}</span>}
              </span>
            </p>
          )}

          {evaluation && (
            <>
              {blocker}
              {emailDiffers && <p className="mt-1 text-sm font-medium text-amber-800">Email addresses differ across sources.</p>}
              {!compact && !identityUnverified && hasFitWarning && (
                <div className={issueStyle}>
                  {issueDot}
                  {pubs.length ? 'Limited evidence of scientific fit.' : 'No papers retrieved to assess scientific fit.'}
                  {pubs.length > 0 && (
                    <button type="button" className="ml-2 underline underline-offset-2" aria-controls={evidenceId} onClick={reviewPapers}>
                      Review papers
                    </button>
                  )}
                </div>
              )}
              {!compact && <FindCardFit candidate={c} />}
              {actions}
            </>
          )}
          <Evidence {...evidenceProps} data-testid="candidate-compare-details">
            {evaluation ? (
              <>
                {!compact && <p>{sourceLine}{previousResult && ' · Found in an earlier search'}
                  {!identityUnverified && c.seniorityEstimate && ` · Estimated career stage: ${c.seniorityEstimate}`}
                </p>}
                {!identityUnverified && (
                  <>
                    {!compact && <div>
                      <p className="font-medium text-gray-900">Why this reviewer</p>
                      <p>{reasonPresentation?.kind === 'suggestion' ? reasonPresentation.text : 'No scientific rationale available.'}</p>
                    </div>}
                    {scientificEvidence}
                  </>
                )}
                <p className="font-medium text-gray-900">Identity and contact</p>
                {(status.key === 'ready' || needsEmail) && <p>{status.match.text}</p>}
              </>
            ) : (
              <summary className="w-fit max-w-full cursor-pointer text-[13px] font-medium text-blue-700 underline underline-offset-2 hover:text-blue-900">
                View details
              </summary>
            )}
            <div className={evaluation ? 'mt-2 space-y-3 overflow-x-auto text-sm text-gray-700' : 'mt-2 space-y-3 text-[13px] text-gray-700'}>
              {listedUnverified && !addressEvidenceText && (
                <p className="text-gray-500" data-testid="listed-unverified-note">
                  Automated lookup couldn’t confirm a matching researcher
                  {headerInstitution ? ` at ${headerInstitution}` : ''}. These are the applicant’s details.
                </p>
              )}
              {identityUnverified && !listedUnverified && (
                <p className="text-gray-500">
                  Found for the name “{c.name}”. None of this is confirmed to be the person the proposal named;
                  use it to decide, not as a record of who they are.
                </p>
              )}
              <table className={evaluation ? 'w-full min-w-[26rem] border-collapse text-left' : 'w-full border-collapse text-left'}>
                <thead>
                  <tr className="text-gray-500">
                    <th scope="col" className="w-28 py-1.5 pr-2 font-medium"><span className="sr-only">Detail</span></th>
                    {showApplicantColumn && <th scope="col" className="py-1.5 pr-2 font-medium">{recordSameAsListed ? 'Applicant listed (same on the AkoyaGO record)' : 'Applicant listed'}</th>}
                    {recordColumnShown && <th scope="col" className="py-1.5 pr-2 font-medium">AkoyaGO record</th>}
                    <th scope="col" className="py-1.5 pr-2 font-medium">{identityUnverified ? 'Found for this name' : 'Found by search'}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t border-gray-200 align-top">
                    <th scope="row" className="py-1.5 pr-2 font-medium text-gray-500">Institution</th>
                    {showApplicantColumn && <td className="py-1.5 pr-2">{listedInstitution || (recordSameAsListed ? recordInstitution : null)}</td>}
                    {recordColumnShown && (
                      <td className="py-1.5 pr-2">
                        {recordInstitutionEntries.length > 0
                          ? recordInstitutionEntries.map((entry, index) => (
                            <span key={`${entry.source || 'record'}:${entry.value}`}>
                              {index > 0 ? '; ' : ''}{entry.value}
                              {entry.source && <span className="font-normal text-gray-500"> ({dataverseInstitutionSourceLabel(entry.source)})</span>}
                            </span>
                          ))
                          : <span className="text-gray-500">None on record</span>}
                        {recordInstitutionEntries.length > 1 && (
                          <span className="block font-normal text-gray-500">May include joint appointments or history.</span>
                        )}
                      </td>
                    )}
                    <td className="py-1.5 pr-2">
                      {foundInstitution || <span className="text-gray-500">None found</span>}
                      {foundInstitution && affiliationEvidenceLabel(c.affiliationSource || enr.affiliationSource) && (
                        <span className="font-normal text-gray-500"> · {affiliationEvidenceLabel(c.affiliationSource || enr.affiliationSource)}</span>
                      )}
                    </td>
                  </tr>
                  <tr className="border-t border-gray-200 align-top">
                    <th scope="row" className="py-1.5 pr-2 font-medium text-gray-500">Email</th>
                    {showApplicantColumn && (
                      <td className={`break-all py-1.5 pr-2 ${emailDiffers && listedEmail ? 'bg-amber-50 font-medium text-amber-800' : ''}`} data-testid="applicant-listed-email">
                        {listedEmail}
                        {recordSameAsListed && emailSource && sameValue(recordEmail, email) && (
                          <span className="font-normal text-gray-500"> · {emailSourceDisplayLabel(emailSource)}</span>
                        )}
                      </td>
                    )}
                    {recordColumnShown && (
                      <td className={`break-all py-1.5 pr-2 ${emailDiffers && recordEmail ? 'bg-amber-50 font-medium text-amber-800' : ''}`}>
                        {recordEmail ? <span>{recordEmail}</span> : <span className="text-gray-500">None on record</span>}
                        {recordEmail && emailSource && sameValue(recordEmail, email) && (
                          <span className="font-normal text-gray-500"> · {emailSourceDisplayLabel(emailSource)}</span>
                        )}
                      </td>
                    )}
                    <td className={`break-all py-1.5 pr-2 ${emailDiffers && foundEmail ? 'bg-amber-50 font-medium text-amber-800' : ''}`}>
                      {foundEmail ? <span>{foundEmail}</span> : <span className="text-gray-500">{emailHoldMessage(c)?.text || 'None found'}</span>}
                      {foundEmail && emailSource && sameValue(foundEmail, email) && !(recordEmail && sameValue(recordEmail, email)) && (
                        <span className="font-normal text-gray-500"> · {emailSourceDisplayLabel(emailSource)}{enr.emailYear ? `, ${enr.emailYear}` : ''}</span>
                      )}
                    </td>
                  </tr>
                  {expertiseTerms.length > 0 && (
                    <tr className="border-t border-gray-200 align-top">
                      <th scope="row" className="py-1.5 pr-2 font-medium text-gray-500">Field</th>
                      {showApplicantColumn && <td className="py-1.5 pr-2" />}
                      {recordColumnShown && <td className="py-1.5 pr-2 text-gray-500">Not recorded</td>}
                      <td className="py-1.5 pr-2">{expertiseTerms.join(', ')}</td>
                    </tr>
                  )}
                </tbody>
              </table>

              {!hideInstitutionNote && institutionPresentation?.heading && institutionPresentation?.detail && status.match.text !== institutionPresentation.detail && (
                <p data-testid="institution-stage2-presentation">
                  <span className="font-medium">{institutionPresentation.heading}:</span> {institutionPresentation.detail}
                </p>
              )}

              {/* Identity-confirmation evidence (AkoyaGO match). For an
                  unresolved identity the match key came from the same search
                  result, so it shows the key is on file, not who this is. */}
              {dataverseEvidence?.status === 'review_required' && (
                <p className="text-amber-800" data-testid="akoyago-review-required">
                  An AkoyaGO person record partly matches this reviewer and needs review before it can be linked.
                </p>
              )}
              {dataverseEvidence?.status === 'known' && (
                <p>
                  {identityUnverified
                    ? `The ${dataverseEvidence.matchKey || 'key'} found for this name is already on an AkoyaGO person record. That does not confirm this is the person the proposal named.`
                    : `An AkoyaGO person record matches this reviewer's ${dataverseEvidence.matchKey || 'details'} exactly.`}
                </p>
              )}
              {identityUnverified && dataverseInstitutions.length > 0 && (
                <p>
                  Institutions on that AkoyaGO record:{' '}
                  {dataverseInstitutions.map((entry, index) => (
                    <span key={`${entry.source}:${entry.value}`}>
                      {index > 0 ? '; ' : ''}{entry.value} ({dataverseInstitutionSourceLabel(entry.source)})
                    </span>
                  ))}.
                  {dataverseInstitutions.length > 1 ? ' These may include joint appointments or history.' : ''}
                </p>
              )}

              {(!evaluation || (identityUnverified && !compact)) && scientificEvidence}

              {evaluation && !identityUnverified && emailEvidence && (evidencePublications.length > 0 || emailEvidence.sourceUrl)
                && <p className="font-medium text-gray-900">Address evidence</p>}
              {!identityUnverified && emailEvidence && (evidencePublications.length > 0 || (emailEvidence.sourceKind === 'institution_page' && emailEvidence.sourceUrl)) && (
                <p>
                  <span className="font-medium text-gray-900">Email evidence: </span>
                  {evidencePublications.length > 0 && (
                    <>
                      listed on {evidencePublications.length === 1 ? 'a paper' : 'papers'} from{' '}
                      {evidencePublications.map((publication, index) => (
                        <span key={publication.url}>
                          {index > 0 ? ', ' : ''}
                          <a href={publication.url} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline underline-offset-2" title={publication.title || 'Publication evidence'}>
                            {publication.year || index + 1}
                          </a>
                        </span>
                      ))}
                    </>
                  )}
                  {emailEvidence.sourceKind === 'institution_page' && emailEvidence.sourceUrl && (
                    <>
                      {evidencePublications.length > 0 ? '; ' : ''}
                      <a href={emailEvidence.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline underline-offset-2" title="Open the institutional page used to verify this address">
                        official profile
                      </a>
                      {ownershipLabel ? ` (${ownershipLabel})` : ''}
                      {alternativeAddressCount > 0
                        ? `; ${alternativeAddressCount} other page ${alternativeAddressCount === 1 ? 'address' : 'addresses'} not selected`
                        : ''}
                    </>
                  )}
                </p>
              )}

              {eligibilityStatus === 'emeritus' && eligibilityEvidence?.url && (
                <p>
                  An{' '}
                  <a href={eligibilityEvidence.url} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline underline-offset-2">official institutional source</a>{' '}
                  lists this reviewer as emeritus or retired.
                </p>
              )}

              {c.identityNote && <p className="text-gray-500">{c.identityNote}</p>}

              {!c.isApplicantRecommended && provenanceLabel && <p className="text-gray-500">Source: {provenanceLabel}</p>}

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {identityUnverified ? (
                  <>
                    <a
                      href={buildScholarSearchUrl(c.name, c.affiliation)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-700 underline underline-offset-2"
                      title="Search Google Scholar by name; results may include other researchers with this name"
                    >
                      Search Google Scholar for this name
                    </a>
                    <span className="text-gray-500">Results may include other people with this name.</span>
                  </>
                ) : (
                  <>
                    {website && <a href={website} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline underline-offset-2">Website</a>}
                    {orcidUrl && <a href={orcidUrl} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline underline-offset-2">ORCID</a>}
                    <a href={scholarUrl} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline underline-offset-2" title={hasRealScholar ? "Open this researcher's Google Scholar profile" : 'Search Google Scholar for this researcher'}>
                      {hasRealScholar ? 'Scholar profile' : 'Scholar search'}
                    </a>
                    {googleUrl && <a href={googleUrl} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline underline-offset-2">Google search</a>}
                    {email && emailAction === 'ready' && (
                      <a href={`mailto:${email}`} className="text-blue-700 underline underline-offset-2">Email {email}</a>
                    )}
                    {editContact && (
                      <Button variant="link" type="button" onClick={editContact} className="text-[13px]">Edit contact</Button>
                    )}
                  </>
                )}
              </div>
            </div>
            {evaluation && prior.length > 0 && (
              <div>
                <p className="font-medium text-gray-900">Prior consideration at WMKF</p>
                <p className="mt-1">Listed as a potential reviewer. Completed reviews are unconfirmed.</p>
                <ul className="list-disc pl-4">
                  {prior.map((request, i) => <li key={i}>{priorRequestReference(request)}</li>)}
                </ul>
                {dataverseEvidence.priorRequestContext.complete && Number.isInteger(dataverseEvidence.priorRequestContext.totalCount)
                  && dataverseEvidence.priorRequestContext.totalCount > prior.length
                  && <p>Showing {prior.length} of {dataverseEvidence.priorRequestContext.totalCount} linked requests.</p>}
                {!dataverseEvidence.priorRequestContext.complete
                  && <p>Additional request history may be available.</p>}
              </div>
            )}
          </Evidence>
          {c.contactOnlyVerification?.email && c.contactOnlyVerification.email === email && (
            <p hidden={evaluation && !compareOpen} className="mt-3 text-sm">Contact saved: {email}. <a className="text-blue-700 underline"
              href={c.contactOnlyVerification.evidenceUrl} target="_blank" rel="noopener noreferrer">Ownership evidence</a></p>
          )}
          <FindContactSave candidate={c} onReview={onReviewFindContact} onSave={onSaveFindContact} />
          <FindMailboxReview
            name={c.name}
            institution={c.suggestedInstitution}
            review={enr.tierResults?.find_mailbox || c.findProfileReview}
            verifiedEmail={c.contactOnlyVerification?.email === email ? email : emailAction === 'ready' && c.addressTrustReceipt?.personConfirmed
              && c.addressTrustReceipt.email === email ? email : null}
            savedContact={Boolean(c.contactOnlyVerification?.email && c.contactOnlyVerification.email === email)}
            leads={enr.contactLeads}
          />

          <ContactLeads
            leads={identityUnverified
              ? enr.contactLeads?.filter(l => ['ownership_unconfirmed', 'profile_alternative'].includes(l.rejectedReason))
              : enr.contactLeads}
            hideValues={[email, website]}
            onUse={!identityUnverified && !readOnly && canManage && onUseLead ? (lead) => onUseLead(candidate, lead) : undefined}
          />

          {!evaluation && blocker}

          {!evaluation && actions}
        </div>
      </div>
    </article>
  );
}
