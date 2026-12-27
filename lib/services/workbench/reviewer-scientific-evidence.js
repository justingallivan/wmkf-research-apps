/**
 * Internal J27 pilot service for staff-confirmed publication attribution.
 * Call inside withDalContext after requireAppAccess for the reviewer workspace.
 * Pass its result separately from input. The fit rehearsal uses the same server-side authorization and publication read.
 * Decisions concern one work and one exact binding, never invitation eligibility.
 */
import { manualConfirmationMatches } from '../../utils/reviewer-manual-confirmation';
import { pilotHost } from './peer-review-pilot';
import { classifyTestRequestSnapshot } from '../test-requests/isolation';
import { isCandidateOnlyRow } from '../../../shared/utils/reviewer-engagement-policy';
import { archivedFit } from './reviewer-fit-archive';
import { fixtureBinding, fixtureBibliography } from './reviewer-fit-fixture';
import { createHash } from 'node:crypto';
import { sql } from '@vercel/postgres';
import { hasTrustedDalContext } from '../../dataverse/core/context';
import { classifyDeployment, classifyTarget } from '../../dataverse/core/interlock';
import { getById } from '../../dataverse/adapters/grant-request';
import { getById as getPerson } from '../../dataverse/adapters/potential-reviewer';
import { isDataverseRecordNotFound } from '../../dataverse/core/errors';
import { linkedCycleCode, linkedCycleExpand } from '../../dataverse/adapters/operations-grant-cycle';
import { findById, APPLICANT_DISPOSITION_MAP } from '../../dataverse/adapters/reviewer-suggestion';
import { actorRefFromSession } from '../../utils/actor-ref';
import { isGuid } from '../../utils/guid';
import { ServiceHttpError } from '../service-http-error';
import { authorizeReviewerRequestMutation } from '../reviewer-request-authorization';
import { resolveReviewerBindCapability } from '../test-requests/synthetic-reviewer-capability';
import { findCandidateBySuggestionAnchor } from '../reviewer-roster-store';
import { reviewSummaryFieldsReady } from '../../utils/workbench-field-readiness';
import { loadPhaseAdmission, phaseRouteAdmitted } from './phase-admission';

function requireCondition(valid, httpStatus = 403) {
  if (!valid) throw new ServiceHttpError('Reviewer evidence unavailable or changed.', { httpStatus });
}

function rehearsalHost() {
  requireCondition(process.env.J27_REVIEWER_EVIDENCE === 'on'
    && ['test', 'development'].includes(process.env.NODE_ENV)
    && ['test', 'local'].includes(classifyDeployment())
    && classifyTarget(process.env.DYNAMICS_URL) === 'sandbox'
    && hasTrustedDalContext());
  return new URL(process.env.DYNAMICS_URL).hostname;
}

function guid(id) {
  requireCondition(isGuid(id), 400);
  return id.trim().toLowerCase();
}

function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

// Retry the read alone, never a user action. Only the admission predicate
// grants access. Its diagnostic distinguishes an unavailable setting from off.
async function requireJ27Admission(request) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const admits = await loadPhaseAdmission();
    if (admits(request, 'J27')) return;
    requireCondition(admits.diagnose(request, 'J27') === 'cannot-tell');
  }
  throw new ServiceHttpError('Phase setting unavailable', { httpStatus: 503, code: 'phase_setting_unavailable' });
}

export async function evidenceRequest(access, input, write, historical = false) {
  const actor = actorRefFromSession(access?.session);
  requireCondition(access?.profileId && access.profileId === access.session?.user?.profileId
    && !access.session.authBypassed && isGuid(actor));
  const request = guid(input.requestId);
  const staff = pilotHost(actor, request);
  const host = staff || rehearsalHost();
  requireCondition(hasTrustedDalContext());
  const suggestion = guid(input.suggestionId);
  const reviewer = guid(input.reviewerId);
  if (write) {
    await authorizeReviewerRequestMutation({
      profileId: access.profileId, callerSystemId: actor, requestIds: [request],
    });
  }
  const row = await getById(request, { select: staff
    ? 'akoya_requestid,akoya_title,wmkf_istestrequest,wmkf_testcreationrunid' : 'akoya_requestid,akoya_title', expand: linkedCycleExpand() });
  requireCondition(guid(row?.akoya_requestid) === request);
  if (staff) requireCondition(classifyTestRequestSnapshot(row).kind === 'ordinary');
  const cycleCode = linkedCycleCode(row);
  if (historical && !(staff && cycleCode === 'J27')) {
    // Only the server may select a history source. Never admit D26 to the J27 UI.
    requireCondition(cycleCode === 'D26');
    // Admission can also fail because the rollout setting timed out.
    requireCondition(await phaseRouteAdmitted(request, reviewSummaryFieldsReady), 503);
  } else {
    requireCondition(cycleCode === 'J27');
    await requireJ27Admission(request);
  }
  return { host, staff, request, suggestion, reviewer, actor, profileId: access.profileId, mutationAuthorized: write, cycleCode, title: row.akoya_title };
}

// A missing person is local to a panel row. A missing request must still fail.
const panelPeople = {
  async getById(id) {
    try {
      return await getPerson(id);
    } catch (err) {
      if (isDataverseRecordNotFound(err)) return null;
      throw err;
    }
  },
};

// One server-authorized request per panel pass. Only the pair varies, and
// binding still validates both links, isolation, activity and row versions.
export async function panelAdmission(access, input, write) {
  const admitted = await evidenceRequest(access, input, write);
  return { ...admitted, async member({ suggestionId, reviewerId }) {
    const scope = await bindPair({ ...admitted, suggestion: guid(suggestionId), reviewer: guid(reviewerId) }, input, false, true);
    if (!scope) return null;
    const works = scope.saved.wmkf_selected ? (await readBoundWorks(scope)).works : [];
    return { ...scope, works };
  } };
}

async function binding(access, input, write, historical = false) {
  return bindPair(await evidenceRequest(access, input, write, historical), input, historical, false);
}

// Only a server-stored, actor-bound confirmation for this contact can
// authorize review. It never changes resolver status or attests authorship.
function staffConfirmed(roster, actor, profileId) {
  const receipt = roster.staffIdentityConfirmation;
  return roster.pdIdentityConfirmed === true && isGuid(receipt?.confirmationId)
    && receipt.confirmationId === roster.pdIdentityConfirmationId
    && isGuid(receipt.actorSystemUserId) && receipt.actorSystemUserId.toLowerCase() === actor.toLowerCase()
    && !!receipt.actorProfileId && String(receipt.actorProfileId) === String(profileId)
    && !!receipt.email && !!receipt.normalizedName && manualConfirmationMatches(receipt, roster);
}

async function bindPair({ host, staff, request, suggestion, reviewer, actor, profileId, mutationAuthorized, cycleCode, title }, input, historical, panel, allowPreview = false) {
  const capability = await resolveReviewerBindCapability({
    requestId: request, personId: reviewer, ...(panel ? { personAdapter: panelPeople } : {}),
  });
  const matched = staff ? capability.kind === 'ordinary'
    : capability.kind === 'synthetic' && capability.requestState?.kind === 'synthetic';
  if (panel && (!matched || capability.person?.statecode !== 0)) return null;
  requireCondition(matched && capability.person?.statecode === 0);
  const run = staff ? request : guid(capability.requestState.runId);
  // findById also rejects excluded suggestions. Missing projections fail closed.
  let saved;
  try {
    saved = await findById(suggestion);
  } catch (err) {
    if (panel && (isDataverseRecordNotFound(err) || err.code === 'reviewer_suggestion_excluded')) return null;
    throw err;
  }
  // Historical D26 discovery can only surface unverified leads. Require
  // the full live Find binding for recommendations that were never selected.
  const find = !panel && (historical ? staff && cycleCode === 'D26' : ['find', 'find-fit'].includes(input.view));
  if (panel && saved?.wmkf_applicantdisposition != null
    && saved.wmkf_applicantdisposition !== APPLICANT_DISPOSITION_MAP.recommended) return null;
  // A missing version is an incomplete read. Abort before invalidating decisions.
  if (panel) requireCondition(typeof saved?._etag === 'string' && saved._etag.trim()
    && typeof capability.person._etag === 'string' && capability.person._etag.trim(), 503);
  requireCondition(guid(saved?.wmkf_appreviewersuggestionid) === suggestion
    && guid(saved._wmkf_request_value) === request
    && guid(saved._wmkf_potentialreviewer_value) === reviewer
    && (saved.wmkf_selected === true || ((panel || find) && saved.wmkf_selected === false))
    && [null, APPLICANT_DISPOSITION_MAP.recommended].includes(saved.wmkf_applicantdisposition)
    && typeof saved._etag === 'string' && saved._etag.length > 0
    && typeof capability.person._etag === 'string' && capability.person._etag.length > 0);
  // ETags protect an open editor, but a contact/status edit does not
  // change authorship. Keep the old token readable for unchanged v1 rows.
  const scope = [host, run, request, suggestion, reviewer];
  const person = capability.person;
  const identity = personDigest(scope, person);
  let roster;
  let previewReason;
  if (find && !saved.wmkf_selected) {
    requireCondition(saved.wmkf_applicantdisposition === APPLICANT_DISPOSITION_MAP.recommended
      && isCandidateOnlyRow(saved) && !saved.wmkf_accepted && saved.wmkf_responsetype == null
      && saved.wmkf_reviewstatus == null && !saved.wmkf_externaltokenrevoked);
    roster = await findCandidateBySuggestionAnchor(request, suggestion);
    // Only the Find GET may return unverified leads. Never widen fit,
    // mutations, cross-cycle reads, or the synthetic rehearsal path.
    const probable = staff && !historical && roster?.identityStatus === 'probable';
    if (probable) {
      if (!staffConfirmed(roster, actor, profileId)) previewReason = 'identity';
      else if (roster.coauthorCheckStatus !== 'complete') previewReason = 'coauthors';
    }
    // Factory rows bypass discovery. With no search cache the synthetic
    // applicant suggestion itself is the authoritative pre-save roster row.
    if ((staff && !roster) || (roster && !(roster.rosterStatus === 'active' && roster.rosterUpdatedAt
      && roster.potentialReviewerId?.toLowerCase() === reviewer
      && (roster.identityStatus === 'confirmed' || (probable && (!previewReason || allowPreview)))
      && (!probable || (roster.suggestionId?.toLowerCase() === suggestion && !roster.institutionMismatch
        && roster.hasInstitutionCOI === false && roster.hasCoauthorCOI === false
        && Array.isArray(roster.scientificCitations?.works)))
      && roster.eligibilityStatus !== 'deceased' && !roster.needsIdentification && !roster.unverified && !roster.hasInstitutionCOI && !roster.hasCoauthorCOI
      && roster.scientificCitations?.identity === identity && roster.scientificCitations?.reviewerId === reviewer && roster.scientificCitations.suggestionId === suggestion))) {
      throw new ServiceHttpError('Verify the applicant identity and eligibility again.', { httpStatus: 409, code: 'roster_review_required' });
    }
    // A historical receipt cannot stand in for current request authority.
    if (probable && previewReason !== 'identity' && !mutationAuthorized) {
      await authorizeReviewerRequestMutation({ profileId, callerSystemId: actor, requestIds: [request] });
    }
  }
  const hash = digest([...scope, saved._etag, person._etag, ...(roster ? [roster.rosterUpdatedAt] : [])]);
  requireCondition((staff ? pilotHost(actor, request) : rehearsalHost()) === host);
  return { host, staff, run, request, suggestion, reviewer, hash, identity, actor, cycleCode, title, saved, roster, previewReason, person, reviewerName: person.wmkf_name };
}

// Server only. Never return the internal authority or source IDs in the API.
export async function fitEvidenceContext(access, input, write) {
  const admission = await evidenceRequest(access, input, write);
  async function readPair() {
    const scope = await bindPair(admission, input, false, false);
    const { works } = await readBoundWorks(scope);
    return { ...scope, works };
  }
  return { ...await readPair(), ...(write ? {} : { readPair }) };
}

export async function readReviewerEvidence(access, input) {
  return readBoundWorks(await binding(access, input, false));
}

async function readBoundWorks({ host, run, request, suggestion, reviewer, hash, identity, person, staff }) {
  // Only additive identity changes can offer bibliographic hints. The prior
  // digest must still match the exact scope and all three name fields.
  const hints = new Set();
  if (staff) {
    for (const orcid of person.wmkf_orcid ? [person.wmkf_orcid, null] : [person.wmkf_orcid]) {
      for (const contact of person._wmkf_contact_value ? [person._wmkf_contact_value, null] : [person._wmkf_contact_value]) {
        hints.add(personDigest([host, run, request, suggestion, reviewer], {
          ...person, wmkf_orcid: orcid, _wmkf_contact_value: contact,
        }));
      }
    }
  }
  const { rows } = await sql`
    SELECT DISTINCT ON (work_id) work_id, revision, decision, publication, binding_hash,
           binding_hash IN (${identity}, ${hash}) AS current_binding, recorded_at
      FROM reviewer_scientific_evidence
     WHERE target_host = ${host} AND synthetic_run_id = ${run}
       AND request_id = ${request} AND suggestion_id = ${suggestion} AND reviewer_id = ${reviewer}
     ORDER BY work_id, revision DESC
  `;
  // Keep revision markers so staff can re-confirm, without exposing obsolete evidence.
  return { bindingHash: hash, works: rows.map(row => ({
    workId: row.work_id, revision: row.revision, recordedAt: row.recorded_at,
    status: row.current_binding ? row.decision : 'stale',
    ...(!row.current_binding && row.decision === 'confirmed' && hints.has(row.binding_hash)
      ? { reconfirm: citation(row.publication) } : {}),
    publication: row.current_binding && row.decision === 'confirmed' ? row.publication : null,
  })) };
}

function text(value, max) {
  requireCondition(typeof value === 'string' && value.trim().length > 0
    && value.length <= max && !value.includes('\0'), 400);
  return value.trim();
}

// Allowlist bibliographic fields. Never spread a candidate, contact or proposal DTO.
function publication(work) {
  requireCondition(Number.isInteger(work?.year) && work.year >= 1000 && work.year <= 9999
    && Array.isArray(work.authors) && work.authors.length > 0 && work.authors.length <= 200, 400);
  return {
    title: text(work.title, 1000), year: work.year,
    authors: work.authors.map(name => text(name, 200)),
    attribution: text(work.attribution, 1000),
    ...(work.abstract && work.abstractPermitted === true
      ? { abstract: text(work.abstract, 12000), abstractPermitted: true } : {}),
  };
}

export async function recordReviewerEvidence(access, input) {
  const workId = text(input.workId, 256).toLowerCase();
  requireCondition(/^(?:doi:10\.\d{4,9}\/\S+|pmid:[1-9]\d{0,11})$/.test(workId), 400);
  const { decision, expectedRevision } = input;
  requireCondition(['confirmed', 'withdrawn'].includes(decision)
    && Number.isInteger(expectedRevision) && expectedRevision >= 0 && expectedRevision < 2147483647
    && (decision === 'confirmed' || expectedRevision > 0), 400);
  const work = decision === 'confirmed' ? publication(input.publication) : null;
  const target = await binding(access, input, true);
  requireCondition(target.hash === input.bindingHash, 409);
  let source;
  if (input.sourceReceipt != null) {
    requireCondition(work && expectedRevision === 0 && typeof input.sourceReceipt === 'string', 400);
    const previous = await priorWorks(access, target, new Set());
    source = previous.suggestions.find(p => p.workId === workId && p.sourceReceipt === input.sourceReceipt);
    requireCondition(source, previous.incomplete ? 503 : 409);
    requireCondition(digest(citation(work)) === digest(citation(source)), 409);
    // The history scan may have checked several other requests since this
    // match. Recheck the source grant and exact pairing before importing.
    const fresh = await binding(access, {
      requestId: source.request, suggestionId: source.suggestion, reviewerId: target.reviewer,
    }, true, true);
    requireCondition(fresh.cycleCode === source.source && fresh.hash === source.hash && fresh.identity === source.identity, 409);
    work.reconfirmedFrom = { cycle: source.source, receipt: source.sourceReceipt };
  } else if (work && expectedRevision > 0) {
    const current = await readBoundWorks(target);
    const prior = current.works.find(w => w.workId === workId && w.revision === expectedRevision);
    requireCondition(prior, 409);
    const origin = prior.publication?.reconfirmedFrom;
    if (origin) {
      work.reconfirmedFrom = { ...origin, edited: !!origin.edited
        || digest(citation(work)) !== digest(citation(prior.publication)) };
    }
  }
  const payload = work ? JSON.stringify(work) : null;
  requireCondition(!payload || Buffer.byteLength(payload) <= 60000, 400);
  const { host, run, request, suggestion, reviewer, hash, identity, actor } = source || expectedRevision > 0 || !target.saved.wmkf_selected
    ? await binding(access, input, true) : target;
  requireCondition(input.bindingHash === hash, 409);
  const { rows } = await sql`
    INSERT INTO reviewer_scientific_evidence
      (target_host, synthetic_run_id, request_id, suggestion_id, reviewer_id, binding_hash,
       work_id, revision, decision, publication, actor_id)
    SELECT ${host}, ${run}, ${request}, ${suggestion}, ${reviewer}, ${identity},
           ${workId}, ${expectedRevision + 1}, ${decision}, ${payload}::jsonb, ${actor}
     WHERE ${expectedRevision}::integer = COALESCE((
       SELECT max(revision) FROM reviewer_scientific_evidence
        WHERE target_host = ${host} AND synthetic_run_id = ${run}
          AND request_id = ${request} AND suggestion_id = ${suggestion}
          AND reviewer_id = ${reviewer} AND work_id = ${workId}
     ), 0)
    AND (${source == null}::boolean OR ${source?.revision ?? null}::integer = (
      SELECT max(revision) FROM reviewer_scientific_evidence
       WHERE target_host = ${host} AND synthetic_run_id = ${source?.run ?? null}
         AND request_id = ${source?.request ?? null} AND suggestion_id = ${source?.suggestion ?? null}
         AND reviewer_id = ${reviewer} AND work_id = ${workId}
    ))
    ON CONFLICT DO NOTHING RETURNING revision
  `;
  requireCondition(rows.length === 1, 409);
  return { workId, revision: rows[0].revision };
}

// Project only bibliographic fields. Previous explanations, attribution notes,
// contacts, abstracts and source request identifiers stay in their own scope.
function citation(p) {
  return {
    title: typeof p.title === 'string' ? p.title.slice(0, 1000) : '',
    year: Number.isInteger(p.year) ? p.year : null,
    authors: Array.isArray(p.authors)
      ? p.authors.filter(a => typeof a === 'string').slice(0, 200).map(a => a.slice(0, 200)) : [],
  };
}

// Preserve the original person and suggestion before roster finalization can
// replace either anchor. These papers remain unverified until staff confirm.
export function captureFindCitations(reviewerId, suggestionId, publications, references, previous, binding) {
  if (!isGuid(reviewerId) || !isGuid(suggestionId)) return null;
  let identity;
  if (binding) {
    try {
      identity = personDigest([binding.staff || rehearsalHost(), guid(binding.run), guid(binding.request),
        guid(suggestionId), guid(reviewerId)], binding.person);
    } catch {
      return null;
    }
  }
  const works = [];
  for (const p of [publications, references].filter(Array.isArray).flat().slice(0, 25)) {
    if (typeof p?.title !== 'string' || !p.title.trim()) continue;
    const doi = String(p.doi || '').trim().toLowerCase();
    const pmid = String(p.pmid || '').trim();
    const workId = /^10\.\d{4,9}\/\S+$/.test(doi) && doi.length <= 252 ? 'doi:' + doi
      : /^[1-9]\d{0,11}$/.test(pmid) ? 'pmid:' + pmid : '';
    works.push({ ...citation(p), workId });
  }
  // Keep unverified suggestions across sparse discovery retries on the
  // same pair. Never copy roster metadata or a different person's papers.
  if (previous?.reviewerId === guid(reviewerId) && previous.identity === identity && previous.suggestionId === guid(suggestionId)
    && Array.isArray(previous.works)) {
    for (const old of previous.works.slice(0, 25)) {
      if (works.length >= 25) break;
      if (!old?.title || typeof old.workId !== 'string' || old.workId.length > 256) continue;
      if (!works.some(w => old.workId ? w.workId === old.workId : w.title === old.title)) {
        works.push({ ...citation(old), workId: old.workId });
      }
    }
  }
  return { reviewerId: guid(reviewerId), suggestionId: guid(suggestionId), identity, works };
}

async function priorWorks(access, target, seen) {
  const { rows } = await sql`
    SELECT DISTINCT request_id, suggestion_id, synthetic_run_id
      FROM reviewer_scientific_evidence
     WHERE target_host = ${target.host} AND reviewer_id = ${target.reviewer}
       AND request_id <> ${target.request}
     UNION
    SELECT request_id, suggestion_id, synthetic_run_id FROM reviewer_find_citations
     WHERE ${!!target.staff}::boolean AND target_host = ${target.host} AND reviewer_id = ${target.reviewer}
       AND request_id <> ${target.request}
     ORDER BY request_id, suggestion_id, synthetic_run_id
  `;
  const suggestions = [];
  const pendingLeads = new Map();
  let incomplete = false;
  for (const row of rows) {
    try {
      // Managing the destination alone never grants access to the source.
      const source = await binding(access, {
        requestId: row.request_id, suggestionId: row.suggestion_id, reviewerId: target.reviewer,
      }, true, true);
      if (source.run !== row.synthetic_run_id || source.host !== target.host) continue;
      const { works } = await readBoundWorks(source);
      for (const work of works) {
        if (!source.saved.wmkf_selected || work.status !== 'confirmed' || seen.has(work.workId)) continue;
        seen.add(work.workId);
        const paper = citation(work.publication);
        const sourceReceipt = digest([source.identity, work.workId, work.revision, paper]);
        suggestions.push({ workId: work.workId, source: source.cycleCode, sourceReceipt, ...paper,
          hash: source.hash, identity: source.identity,
          request: source.request, suggestion: source.suggestion, run: source.run, revision: work.revision });
      }
      // Historical Find packets are leads only. Never revive a withdrawn
      // or stale work, or issue an attribution receipt for a discovery hit.
      if (source.staff && source.cycleCode === 'D26') {
        const leads = [];
        const skip = new Set([...seen, ...works.map(w => w.workId)]);
        await reconcileCitations(source, skip, leads);
        for (const lead of leads) {
          if (!lead.workId || seen.has(lead.workId)) continue;
          pendingLeads.set(lead.workId, { ...lead, source: 'D26 Find (unverified)' });
        }
      }
    } catch (error) {
      // Never disclose which source failed or was outside the caller's scope.
      if (error?.code === 'reviewer_suggestion_excluded') continue;
      if (![400, 403, 404, 409].includes(error?.httpStatus ?? error?.status)) incomplete = true;
    }
  }
  // Confirmed receipts take precedence regardless of source request ordering.
  for (const [id, lead] of pendingLeads) {
    if (seen.has(id)) continue;
    seen.add(id);
    suggestions.push(lead);
  }
  return { suggestions, incomplete };
}

export async function loadReviewerEvidence(access, input) {
  const admission = await evidenceRequest(access, input, false);
  const readPair = () => bindPair(admission, input, false, false, input.view === 'find');
  const target = await readPair();
  // A lost promotion response can be checked even during a citation-store outage.
  // Default binding requires a selected suggestion and the exact synthetic pair.
  if (input.view === 'selection') return { selected: target.saved.wmkf_selected };
  if (input.view === 'link') {
    requireCondition((await readPair()).hash === target.hash, 409);
    return { link: await reconcileCitations(target, new Set(), []) };
  }
  const current = await readBoundWorks(target);
  const seen = new Set(current.works.map(w => w.workId));
  const suggestions = [];
  let historyIncomplete = false;
  if (!target.previewReason && input.includeHistory === 'yes') {
    await authorizeReviewerRequestMutation({
      profileId: access.profileId, callerSystemId: target.actor, requestIds: [target.request],
    });
    const history = await priorWorks(access, target, seen);
    historyIncomplete = history.incomplete;
    for (const { workId, source, sourceReceipt, title, authors, year } of history.suggestions) {
      suggestions.push({ workId, source, sourceReceipt, title, authors, year });
    }
  }
  const roster = target.roster || await findCandidateBySuggestionAnchor(target.request, target.suggestion);
  const captured = roster?.scientificCitations;
  if ((target.roster || roster?.rosterStatus === 'saved') && roster.potentialReviewerId?.toLowerCase() === target.reviewer
    && captured?.identity === target.identity && captured.reviewerId === target.reviewer && captured.suggestionId === target.suggestion
    && Array.isArray(captured.works)) {
    for (const p of captured.works.slice(0, 25)) {
      if (!p?.title || seen.has(p.workId)) continue;
      if (p.workId) seen.add(p.workId);
      suggestions.push({ source: 'Find', workId: p.workId, ...citation(p) });
    }
  }
  requireCondition((await readPair()).hash === target.hash, 409);
  let link;
  try {
    link = await reconcileCitations(target, seen, suggestions);
  } catch {
    // Optional discovery history must not obscure confirmed publication revisions.
    link = 'pending';
  }
  if (target.previewReason) {
    // Return bibliography only. No editor hash, receipts, fit or confirmed works.
    return { previewReason: target.previewReason, suggestions, historyIncomplete: link === 'pending' };
  }
  const example = input.view === 'find' && target.reviewerName?.trim() === 'TEST · Evidence Retest'
    && digest([target.run, target.request, target.suggestion, target.reviewer]) === fixtureBinding;
  if (example && !target.saved.wmkf_selected) {
    for (const p of fixtureBibliography()) {
      const workId = 'doi:' + p.doi;
      if (!seen.has(workId)) suggestions.push({ source: 'Frozen example', workId, ...citation(p) });
    }
  }
  return { ...current, evidenceVersion: evidenceVersion(target, current.works), suggestions, historyIncomplete, link, selected: target.saved.wmkf_selected,
    archiveReplay: !!archivedFit(target),
    fitAvailable: !!target.title || !!archivedFit(target) || digest([target.run, target.request, target.suggestion, target.reviewer]) === fixtureBinding };
}


function personDigest(scope, person) {
  return digest([...scope, 'identity-v2', person.wmkf_name, person.wmkf_firstname,
    person.wmkf_lastname, person.wmkf_orcid, person._wmkf_contact_value]);
}

// Rebind only to the same ordinary person. Enrichment can fill a missing
// ORCID but must not bind a namesake or carry papers across a contact change.
export function citationIdentityMatches(before, after, expectedOrcid) {
  return before?.kind === 'ordinary' && after?.kind === 'ordinary' && after.person?.statecode === 0
    && !!before.person?.wmkf_potentialreviewersid
    && ['wmkf_potentialreviewersid', 'wmkf_name', 'wmkf_firstname', 'wmkf_lastname', '_wmkf_contact_value']
      .every(field => before.person[field] === after.person[field])
    && (before.person.wmkf_orcid === after.person.wmkf_orcid
      || (!before.person.wmkf_orcid && !!expectedOrcid && expectedOrcid === after.person.wmkf_orcid));
}

// Called only from server discovery, before the ten-paper display projection.
// This archive never confers authorship or permits a save.
export async function staffCitationScope(actor, profileId, requestId) {
  const staff = pilotHost(actor, requestId);
  if (!staff || !profileId || !hasTrustedDalContext()) return null;
  const request = guid(requestId);
  const row = await getById(request, { select: 'akoya_requestid,wmkf_istestrequest,wmkf_testcreationrunid', expand: linkedCycleExpand() });
  const cycle = linkedCycleCode(row);
  requireCondition(guid(row.akoya_requestid) === request && ['J27', 'D26'].includes(cycle)
    && classifyTestRequestSnapshot(row).kind === 'ordinary');
  if (cycle === 'D26') requireCondition(await phaseRouteAdmitted(request, reviewSummaryFieldsReady), 503);
  else await requireJ27Admission(request);
  await authorizeReviewerRequestMutation({ profileId, callerSystemId: actor, requestIds: [request] });
  return { staff, actor, profileId, run: request, cycle };
}

export async function preserveFindCitations(requestId, candidate, capability, scope) {
  const host = scope?.staff || rehearsalHost();
  const request = guid(requestId);
  const reviewer = guid(candidate.potentialReviewerId);
  const suggestion = guid(candidate.suggestionId);
  const run = scope?.staff ? request : guid(capability?.requestState?.runId);
  const packet = candidate.scientificCitations;
  requireCondition((scope?.staff ? capability.kind === 'ordinary'
    : capability.kind === 'synthetic' && capability.requestState.kind === 'synthetic')
    && guid(capability.person.wmkf_potentialreviewersid) === reviewer && capability.person.statecode === 0
    && packet?.reviewerId === reviewer && packet.suggestionId === suggestion);
  // Staff discovery retains probable leads in the existing identity partition.
  // A durable lead is neither a verified publication nor an identity decision.
  const probable = scope?.staff && candidate.identityStatus === 'probable'
    && !candidate.needsIdentification && !candidate.institutionMismatch;
  if (!packet.works.length || (!probable && candidate.identityStatus !== 'confirmed') || candidate.unverified) return;
  const row = await getById(request, { select: 'akoya_requestid', expand: linkedCycleExpand() });
  const cycle = linkedCycleCode(row);
  if (cycle !== 'J27' && (probable || !scope?.staff || cycle !== 'D26')) return;
  requireCondition(guid(row.akoya_requestid) === request);
  if (!scope?.staff) await requireJ27Admission(request);
  const saved = await findById(suggestion);
  requireCondition(guid(saved._wmkf_request_value) === request && guid(saved._wmkf_potentialreviewer_value) === reviewer
    && saved.wmkf_selected === false && saved.wmkf_applicantdisposition === APPLICANT_DISPOSITION_MAP.recommended
    && isCandidateOnlyRow(saved));
  requireCondition((scope?.staff ? (await staffCitationScope(scope.actor, scope.profileId, request))?.staff : rehearsalHost()) === host);
  const identity = personDigest([host, run, request, suggestion, reviewer], capability.person);
  requireCondition(packet.identity === identity);
  const works = packet.works.map(w => ({ ...citation(w), workId: w.workId }));
  await sql`INSERT INTO reviewer_find_citations
    (target_host, synthetic_run_id, request_id, suggestion_id, reviewer_id, identity_hash, packet_hash, works)
    VALUES (${host}, ${run}, ${request}, ${suggestion}, ${reviewer}, ${identity}, ${digest(works)}, ${JSON.stringify(works)}::jsonb)
    ON CONFLICT DO NOTHING`;
}

async function reconcileCitations(target, seen, suggestions) {
  const { host, run, request, suggestion, reviewer, identity, saved } = target;
  const { rows } = await sql`SELECT works FROM reviewer_find_citations
    WHERE target_host = ${host} AND synthetic_run_id = ${run} AND request_id = ${request}
      AND suggestion_id = ${suggestion} AND reviewer_id = ${reviewer} AND identity_hash = ${identity}
    ORDER BY captured_at DESC LIMIT 25`;
  if (!rows.length) return 'unresolved';
  // Derive linkage from current selection and identity. No GET side effect.
  const unresolved = new Set(suggestions.filter(p => !p.workId).map(p => digest(citation(p))));
  for (const row of rows) {
    for (const p of row.works) {
      const key = p.workId || digest(citation(p));
      const keys = p.workId ? seen : unresolved;
      if (keys.has(key) || suggestions.length >= 50) continue;
      keys.add(key);
      suggestions.push({ source: 'Find', workId: p.workId, ...citation(p) });
    }
  }
  return saved.wmkf_selected ? 'linked' : 'captured';
}


export function evidenceVersion(target, works) {
  return digest([target.hash, target.identity, works.map(w => [w.workId, w.revision, w.status])]);
}
