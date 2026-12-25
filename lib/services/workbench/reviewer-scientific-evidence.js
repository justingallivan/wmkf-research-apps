/**
 * Internal J27 rehearsal service for staff-confirmed publication attribution.
 * Call inside withDalContext after requireAppAccess for the reviewer workspace.
 * Pass its result separately from input. The reviewer evidence route never invokes scoring.
 * Decisions concern one work and one exact binding, never invitation eligibility.
 */
import { createHash } from 'node:crypto';
import { sql } from '@vercel/postgres';
import { hasTrustedDalContext } from '../../dataverse/core/context';
import { classifyDeployment, classifyTarget } from '../../dataverse/core/interlock';
import { getById } from '../../dataverse/adapters/grant-request';
import { linkedCycleCode, linkedCycleExpand } from '../../dataverse/adapters/operations-grant-cycle';
import { findById, APPLICANT_DISPOSITION_MAP } from '../../dataverse/adapters/reviewer-suggestion';
import { actorRefFromSession } from '../../utils/actor-ref';
import { isGuid } from '../../utils/guid';
import { ServiceHttpError } from '../service-http-error';
import { authorizeReviewerRequestMutation } from '../reviewer-request-authorization';
import { resolveReviewerBindCapability } from '../test-requests/synthetic-reviewer-capability';
import { findCandidateBySuggestionAnchor } from '../reviewer-roster-store';
import { reviewSummaryFieldsReady } from '../../utils/workbench-field-readiness';
import { resolvePhaseAdmission, phaseRouteAdmitted } from './phase-admission';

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

async function binding(access, input, write, historical = false) {
  const host = rehearsalHost();
  const actor = actorRefFromSession(access?.session);
  requireCondition(access?.profileId && access.profileId === access.session?.user?.profileId
    && !access.session.authBypassed && isGuid(actor));
  const request = guid(input.requestId);
  const suggestion = guid(input.suggestionId);
  const reviewer = guid(input.reviewerId);
  if (write) {
    await authorizeReviewerRequestMutation({
      profileId: access.profileId, callerSystemId: actor, requestIds: [request],
    });
  }
  const row = await getById(request, { select: 'akoya_requestid', expand: linkedCycleExpand() });
  requireCondition(guid(row?.akoya_requestid) === request);
  const cycleCode = linkedCycleCode(row);
  if (historical) {
    // Only the server may select a history source. Never admit D26 to the J27 UI.
    requireCondition(cycleCode === 'D26' && await phaseRouteAdmitted(request, reviewSummaryFieldsReady));
  } else {
    requireCondition(cycleCode === 'J27' && await resolvePhaseAdmission({ requestId: request, cycleCode }));
  }
  const capability = await resolveReviewerBindCapability({ requestId: request, personId: reviewer });
  requireCondition(capability.kind === 'synthetic' && capability.requestState?.kind === 'synthetic'
    && capability.person?.statecode === 0);
  const run = guid(capability.requestState.runId);
  // findById also rejects excluded suggestions. Missing projections fail closed.
  const saved = await findById(suggestion);
  requireCondition(guid(saved?.wmkf_appreviewersuggestionid) === suggestion
    && guid(saved._wmkf_request_value) === request
    && guid(saved._wmkf_potentialreviewer_value) === reviewer
    && saved.wmkf_selected === true
    && [null, APPLICANT_DISPOSITION_MAP.recommended].includes(saved.wmkf_applicantdisposition)
    && typeof saved._etag === 'string' && saved._etag.length > 0
    && typeof capability.person._etag === 'string' && capability.person._etag.length > 0);
  const hash = createHash('sha256').update(JSON.stringify([
    host, run, request, suggestion, reviewer, saved._etag, capability.person._etag,
  ])).digest('hex');
  requireCondition(rehearsalHost() === host);
  return { host, run, request, suggestion, reviewer, hash, actor };
}

export async function readReviewerEvidence(access, input) {
  return readBoundWorks(await binding(access, input, false));
}

async function readBoundWorks({ host, run, request, suggestion, reviewer, hash }) {
  const { rows } = await sql`
    SELECT DISTINCT ON (work_id) work_id, revision, decision, publication,
           binding_hash = ${hash} AS current_binding, recorded_at
      FROM reviewer_scientific_evidence
     WHERE target_host = ${host} AND synthetic_run_id = ${run}
       AND request_id = ${request} AND suggestion_id = ${suggestion} AND reviewer_id = ${reviewer}
     ORDER BY work_id, revision DESC
  `;
  // Keep revision markers so staff can re-confirm, without exposing obsolete evidence.
  return { bindingHash: hash, works: rows.map(row => ({
    workId: row.work_id, revision: row.revision, recordedAt: row.recorded_at,
    status: row.current_binding ? row.decision : 'stale',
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
  if (input.sourceReceipt != null) {
    requireCondition(work && typeof input.sourceReceipt === 'string', 400);
    const target = await binding(access, input, true);
    requireCondition(target.hash === input.bindingHash, 409);
    const previous = await priorWorks(access, target, new Set());
    const source = previous.find(p => p.workId === workId && p.sourceReceipt === input.sourceReceipt);
    requireCondition(source, 409);
    // Historical identity and revision stay auditable without disclosing source request IDs.
    work.reconfirmedFrom = { cycle: source.source, receipt: source.sourceReceipt };
  }
  const payload = work ? JSON.stringify(work) : null;
  requireCondition(!payload || Buffer.byteLength(payload) <= 60000, 400);
  const { host, run, request, suggestion, reviewer, hash, actor } = await binding(access, input, true);
  requireCondition(input.bindingHash === hash, 409);
  const { rows } = await sql`
    INSERT INTO reviewer_scientific_evidence
      (target_host, synthetic_run_id, request_id, suggestion_id, reviewer_id, binding_hash,
       work_id, revision, decision, publication, actor_id)
    SELECT ${host}, ${run}, ${request}, ${suggestion}, ${reviewer}, ${hash},
           ${workId}, ${expectedRevision + 1}, ${decision}, ${payload}::jsonb, ${actor}
     WHERE ${expectedRevision}::integer = COALESCE((
       SELECT max(revision) FROM reviewer_scientific_evidence
        WHERE target_host = ${host} AND synthetic_run_id = ${run}
          AND request_id = ${request} AND suggestion_id = ${suggestion}
          AND reviewer_id = ${reviewer} AND work_id = ${workId}
     ), 0)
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
export function captureFindCitations(reviewerId, suggestionId, publications, references) {
  if (!isGuid(reviewerId) || !isGuid(suggestionId)) return null;
  const works = [];
  for (const p of [publications, references].filter(Array.isArray).flat().slice(0, 25)) {
    if (typeof p?.title !== 'string' || !p.title.trim()) continue;
    const doi = String(p.doi || '').trim().toLowerCase();
    const pmid = String(p.pmid || '').trim();
    const workId = /^10\.\d{4,9}\/\S+$/.test(doi) && doi.length <= 252 ? 'doi:' + doi
      : /^[1-9]\d{0,11}$/.test(pmid) ? 'pmid:' + pmid : '';
    works.push({ ...citation(p), workId });
  }
  return { reviewerId: guid(reviewerId), suggestionId: guid(suggestionId), works };
}

async function priorWorks(access, target, seen) {
  const { rows } = await sql`
    SELECT DISTINCT request_id, suggestion_id, synthetic_run_id
      FROM reviewer_scientific_evidence
     WHERE target_host = ${target.host} AND reviewer_id = ${target.reviewer}
       AND request_id <> ${target.request}
     ORDER BY request_id, suggestion_id, synthetic_run_id LIMIT 6
  `;
  const suggestions = [];
  for (const row of rows) {
    try {
      // Managing the destination alone never grants access to the source.
      const source = await binding(access, {
        requestId: row.request_id, suggestionId: row.suggestion_id, reviewerId: target.reviewer,
      }, true, true);
      if (source.run !== row.synthetic_run_id || source.host !== target.host) continue;
      const { works } = await readBoundWorks(source);
      for (const work of works) {
        if (work.status !== 'confirmed' || seen.has(work.workId)) continue;
        seen.add(work.workId);
        const sourceReceipt = createHash('sha256').update(JSON.stringify([
          source.hash, work.workId, work.revision,
        ])).digest('hex');
        suggestions.push({ workId: work.workId, source: 'D26', sourceReceipt, ...citation(work.publication) });
      }
    } catch {
      // Missing, excluded, changed or inaccessible history grants no credit.
      continue;
    }
  }
  return suggestions;
}

export async function loadReviewerEvidence(access, input) {
  const target = await binding(access, input, false);
  const current = await readBoundWorks(target);
  const seen = new Set(current.works.map(w => w.workId));
  const suggestions = [];
  if (input.includeHistory === 'yes') {
    await authorizeReviewerRequestMutation({
      profileId: access.profileId, callerSystemId: target.actor, requestIds: [target.request],
    });
    suggestions.push(...await priorWorks(access, target, seen));
  }
  const roster = await findCandidateBySuggestionAnchor(target.request, target.suggestion);
  const captured = roster?.scientificCitations;
  if (roster?.rosterStatus === 'saved' && roster.potentialReviewerId?.toLowerCase() === target.reviewer
    && captured?.reviewerId === target.reviewer && captured.suggestionId === target.suggestion
    && Array.isArray(captured.works)) {
    for (const p of captured.works.slice(0, 25)) {
      if (!p?.title || seen.has(p.workId)) continue;
      if (p.workId) seen.add(p.workId);
      suggestions.push({ source: 'Find', workId: p.workId, ...citation(p) });
    }
  }
  requireCondition((await binding(access, input, false)).hash === target.hash, 409);
  return { ...current, suggestions };
}
