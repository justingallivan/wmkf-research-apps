/**
 * Workbench request integrity screening.
 *
 * Reads PI/Co-PI identities from Dataverse and persists one linked history row
 * per completed screen. The 10-person ceiling is a defensive spend bound, not
 * a business rule; it prevents a malformed junction from triggering unbounded
 * paid searches and summaries.
 */
import * as grantRequestAdapter from '../../dataverse/adapters/grant-request';
import * as appRequestPersonAdapter from '../../dataverse/adapters/app-request-person';
import * as contactAdapter from '../../dataverse/adapters/contact';
import * as odata from '../../dataverse/core/odata';
import { isDataverseRecordNotFound } from '../../dataverse/core/errors';
import { sql } from '@vercel/postgres';
import { requestInstitution } from '../../../shared/utils/institution';
import { ServiceHttpError } from '../service-http-error';
import { getUserRole } from '../../utils/auth';
import { isGuid } from '../../utils/guid';
import { currentDataverseHost } from '../../utils/j27-integrity-readiness';
import { integrityDatasetUnverified, isManualPubPeerSource } from '../../../shared/utils/integrity-evidence';

export const WORKBENCH_INTEGRITY_MAX_PEOPLE = 10;
// The run route has maxDuration 300s. Stop with a clear, nothing-saved error
// before the platform kills the function mid-screen.
export const WORKBENCH_INTEGRITY_TIME_BUDGET_MS = 240_000;
const ROLE_PI = 100000000;
const ROLE_COPI = 100000001;
const FORMATTED_PARENT_CUSTOMER = '_parentcustomerid_value@OData.Community.Display.V1.FormattedValue';

function identityName(row) {
  return String(row?.fullname || [row?.firstname, row?.lastname].filter(Boolean).join(' ') || '').trim();
}

/** Caller must already be inside a trusted withDalContext scope. */
async function loadRequestIntegrityData(requestId, dependencies = {}) {
  const requests = dependencies.grantRequestAdapter || grantRequestAdapter;
  const junction = dependencies.appRequestPersonAdapter || appRequestPersonAdapter;
  const contacts = dependencies.contactAdapter || contactAdapter;
  let request;
  try {
    request = await requests.getById(requestId, {
      select: 'akoya_requestid,_wmkf_projectleader_value,_akoya_applicantid_value,_wmkf_programdirector_value',
    });
  } catch (error) {
    if (error?.serviceName === 'dataverse' && error.status === 404) {
      throw new ServiceHttpError('Request not found', { httpStatus: 404 });
    }
    throw error;
  }
  if (!request) throw new ServiceHttpError('Request not found', { httpStatus: 404 });

  const junctionResult = await junction.queryAllPersons({
    select: '_wmkf_contact_value,wmkf_role,wmkf_authorposition',
    expand: 'wmkf_Contact($select=fullname,firstname,lastname,adx_organizationname,_parentcustomerid_value)',
    filter: `${odata.eqGuid('_wmkf_request_value', requestId)} and (wmkf_role eq ${ROLE_PI} or wmkf_role eq ${ROLE_COPI})`,
    orderby: 'wmkf_authorposition asc,createdon asc',
  });
  if (junctionResult?.capped) throw new Error('PI/Co-PI junction results were capped; refusing an incomplete screen');
  const junctionRows = junctionResult?.records || [];
  const peopleById = new Map();

  const add = (contactId, role, personRow = null) => {
    if (!contactId) return;
    const key = String(contactId).toLowerCase();
    const current = peopleById.get(key);
    const normalizedRole = role === 'PI' ? 'PI' : 'Co-PI';
    const expanded = personRow?.wmkf_Contact || personRow || {};
    if (current) {
      if (normalizedRole === 'PI') {
        current.role = 'PI';
        current.name = identityName(expanded) || current.name;
        current.institution = String(expanded.adx_organizationname || expanded._parentcustomerid_value_formatted || expanded[FORMATTED_PARENT_CUSTOMER] || '').trim() || current.institution;
      }
      return;
    }
    peopleById.set(key, {
      contactId: key,
      name: identityName(expanded),
      institution: String(expanded.adx_organizationname || expanded._parentcustomerid_value_formatted || expanded[FORMATTED_PARENT_CUSTOMER] || '').trim(),
      role: normalizedRole,
    });
  };

  // UNION the request's current Project Leader with PI/Co-PI junction rows.
  // PI role wins if an identity appears in both sources or both roles.
  add(request._wmkf_projectleader_value, 'PI');
  for (const row of junctionRows) {
    if (![ROLE_PI, ROLE_COPI].includes(Number(row.wmkf_role))) continue;
    add(row._wmkf_contact_value, Number(row.wmkf_role) === ROLE_PI ? 'PI' : 'Co-PI', row);
  }

  if (peopleById.size > WORKBENCH_INTEGRITY_MAX_PEOPLE) {
    throw new ServiceHttpError(`This request has more than ${WORKBENCH_INTEGRITY_MAX_PEOPLE} screenable people`, {
      httpStatus: 409,
      body: { error: `This request has more than ${WORKBENCH_INTEGRITY_MAX_PEOPLE} screenable people; contact support to review the Dataverse roster`, code: 'person_limit_exceeded' },
    });
  }

  // Hydrate names and affiliations for identities missing from the junction's
  // expansion (including a Project Leader that has no PI junction row).
  const needsHydration = [...peopleById.values()].filter((person) => !person.name || !person.institution);
  // getRecord throws on a non-OK response rather than returning null. Only
  // Dataverse's structured ObjectDoesNotExist error proves a deleted row;
  // authorization and routing 404s must remain loud.
  await Promise.all(needsHydration.map(async (person) => {
    let detail;
    try {
      detail = await contacts.getByIdWithSelect(person.contactId, [
        'contactid', 'fullname', 'firstname', 'lastname', 'adx_organizationname', '_parentcustomerid_value',
      ]);
    } catch (error) {
      if (isDataverseRecordNotFound(error)) {
        person.identityUnavailable = true;
        return;
      }
      throw error;
    }
    if (!detail) return;
    person.name = person.name || identityName(detail);
    person.institution = person.institution || String(detail.adx_organizationname || detail._parentcustomerid_value_formatted || detail[FORMATTED_PARENT_CUSTOMER] || '').trim();
  }));

  const fallbackInstitution = requestInstitution(request);
  const projectLeaderId = String(request._wmkf_projectleader_value || '').toLowerCase();
  const people = [...peopleById.values()]
    .map((person) => ({
      ...person,
      // The request applicant organization is a grounded fallback for its PI.
      // Co-PI affiliation remains blank when Dataverse has no contact-level value.
      institution: person.institution || (person.role === 'PI' && person.contactId === projectLeaderId ? fallbackInstitution : null) || '',
    }))
    .sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : (a.role === 'PI' ? -1 : 1)));
  return { request, people };
}

export async function loadRequestIntegrityPeople(requestId, dependencies = {}) {
  return (await loadRequestIntegrityData(requestId, dependencies)).people;
}

function savedRunDto(row) {
  if (!row) return null;
  return {
    id: row.id,
    createdAt: row.created_at,
    screenedNames: row.screened_names,
    results: row.results,
    matchCount: row.match_count,
    status: row.status,
  };
}

/**
 * Every request-scoped screening read below filters with the same predicate:
 * an automated screening whose job ran against another Dataverse host is not
 * this deployment's evidence, even though it shares the request GUID. Manual
 * screenings have no job row and stay visible (target unverified). A null host
 * filters nothing. The J27 read model (`readLatestIntegrityStates`) applies the
 * same rule, so the list and this panel pick the same latest run.
 */
function screeningHost(dependencies) {
  return dependencies.dataverseHost !== undefined ? dependencies.dataverseHost : currentDataverseHost();
}

export async function getLatestRequestIntegrityRun(requestId, dependencies = {}) {
  const db = dependencies.sql || sql;
  const host = screeningHost(dependencies);
  const result = await db`
    SELECT id, created_at, screened_names, results, match_count, status
    FROM integrity_screenings
    WHERE request_id = ${requestId}
      AND NOT EXISTS (SELECT 1 FROM j27_integrity_jobs AS other_job WHERE other_job.screening_id = integrity_screenings.id AND other_job.target_host <> ${host})
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  `;
  return savedRunDto(result.rows[0] || null);
}

const HISTORY_PAGE_SIZE = 20;
const SCREENING_SOURCES = ['retraction_watch', 'pubpeer', 'news'];
const DECISIONS = new Set(['approved', 'hold']);

function reviewError(message, code, httpStatus = 400) {
  return new ServiceHttpError(message, {
    httpStatus,
    code,
    body: { error: message, code },
  });
}

function screeningTimeBudgetError() {
  return new ServiceHttpError('Integrity screen exceeded its time budget', {
    httpStatus: 503,
    body: { error: 'The screen took too long and was stopped. Nothing was saved; try again later.', code: 'screening_time_budget_exceeded' },
  });
}

function validProfileId(profileId) {
  return Number.isSafeInteger(profileId) && profileId > 0;
}

function sameId(left, right) {
  return String(left || '').toLowerCase() === String(right || '').toLowerCase();
}

async function reviewerAuthority({ request, profileId, actingUserSystemId }, dependencies = {}) {
  if (!validProfileId(profileId) || !isGuid(actingUserSystemId)) {
    return { allowed: false, profileId: null, actingUserSystemId: null, isSuperuser: false };
  }
  const getRole = dependencies.getUserRole || getUserRole;
  const role = await getRole(profileId);
  const isSuperuser = role === 'superuser';
  const isLeadPd = sameId(request?._wmkf_programdirector_value, actingUserSystemId);
  return { allowed: isSuperuser || isLeadPd, profileId, actingUserSystemId, isSuperuser };
}

function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : null;
    } catch { return null; }
  }
  return null;
}

function normalizedRoster(people) {
  if (!Array.isArray(people)) return null;
  const normalized = [];
  for (const person of people) {
    if (!person || !isGuid(person.contactId)
      || typeof person.name !== 'string' || !person.name.trim()
      || typeof person.institution !== 'string'
      || !['PI', 'Co-PI'].includes(person.role)) return null;
    normalized.push([
      String(person.contactId).toLowerCase(),
      person.name,
      person.institution,
      person.role,
    ]);
  }
  return normalized.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

export function integrityRosterMatches(left, right) {
  const a = normalizedRoster(left);
  const b = normalizedRoster(right);
  return Boolean(a && b && JSON.stringify(a) === JSON.stringify(b));
}

function hasCompleteSourceCoverage(screening, { forNewApproval = false } = {}) {
  const roster = parseJsonArray(screening?.screened_names);
  const results = parseJsonArray(screening?.results);
  if (!roster || !results || roster.length === 0 || results.length !== roster.length) return false;
  for (let i = 0; i < roster.length; i += 1) {
    const person = roster[i];
    const result = results[i];
    if (!person || typeof person.name !== 'string'
      || !result || result.name !== person.name
      || result.institution !== person.institution
      || ![1, 2, 3].includes(result.sourceCoverageVersion)
      || (forNewApproval && result.sourceCoverageVersion !== 3)) return false;
    const sources = result.sources;
    const requiredSources = result.sourceCoverageVersion === 3 ? ['retraction_watch', 'news'] : SCREENING_SOURCES;
    if (!sources || requiredSources.some((sourceName) => (
      !sources[sourceName] || sources[sourceName].searched !== true || sources[sourceName].error
    ))) return false;
    if (result.sourceCoverageVersion === 3 && !isManualPubPeerSource(sources.pubpeer)) return false;
    if ([2, 3].includes(result.sourceCoverageVersion)) {
      if (((forNewApproval || result.sourceCoverageVersion === 3) && !sources.retraction_watch.dataset) || result.matchingVersion !== 2 || integrityDatasetUnverified(sources.retraction_watch.dataset) || !Array.isArray(sources.retraction_watch.matches)
        || (result.sourceCoverageVersion === 2 && (sources.pubpeer.sourceValidationVersion !== 2
          || typeof sources.pubpeer.summary !== 'string' || !sources.pubpeer.summary.trim()
          || !Number.isSafeInteger(sources.pubpeer.resultCount) || sources.pubpeer.resultCount < 0))
        || sources.retraction_watch.matches.some((match) => !match || match.matchingVersion !== 2
          || match.identityStatus !== 'unverified'
          || !['exact_name', 'compatible_initials', 'recognized_variant', 'ambiguous_name'].includes(match.nameEvidence))) return false;
    }
  }
  return true;
}

function hasUnavailableIdentity(people) {
  return Array.isArray(people) && people.some((person) => (
    person?.identityUnavailable === true || !String(person?.name || '').trim()
  ));
}

function reviewDto(row) {
  if (!row) return null;
  return {
    id: row.id,
    screeningId: row.screening_id,
    decision: row.decision,
    notes: row.notes || '',
    createdAt: row.created_at,
    reviewerProfileId: row.reviewer_profile_id,
    reviewerName: row.reviewer_name || null,
    reviewerSystemId: row.reviewer_systemuser_id,
  };
}

async function readIntegrityHistory(requestId, beforeRunId, dependencies = {}) {
  const db = dependencies.sql || sql;
  const host = screeningHost(dependencies);
  let cursor = null;
  if (beforeRunId !== undefined && beforeRunId !== null) {
    if (!Number.isSafeInteger(beforeRunId) || beforeRunId < 1) {
      throw reviewError('beforeRunId must be a positive screening id', 'invalid_history_cursor');
    }
    const cursorResult = await db`
      SELECT id, created_at
      FROM integrity_screenings
      WHERE request_id = ${requestId} AND id = ${beforeRunId}
        AND NOT EXISTS (SELECT 1 FROM j27_integrity_jobs AS other_job WHERE other_job.screening_id = integrity_screenings.id AND other_job.target_host <> ${host})
      LIMIT 1
    `;
    cursor = cursorResult.rows[0] || null;
    if (!cursor) throw reviewError('History cursor was not found for this request', 'invalid_history_cursor');
  }

  const page = cursor
    ? await db`
        SELECT screening.id, screening.created_at, screening.screened_names, screening.results,
               screening.match_count, screening.status
        FROM integrity_screenings AS screening
        CROSS JOIN (
          SELECT created_at, id
          FROM integrity_screenings
          WHERE request_id = ${requestId} AND id = ${beforeRunId}
          LIMIT 1
        ) AS cursor
        WHERE screening.request_id = ${requestId}
          AND (screening.created_at, screening.id) < (cursor.created_at, cursor.id)
          AND NOT EXISTS (SELECT 1 FROM j27_integrity_jobs AS other_job WHERE other_job.screening_id = screening.id AND other_job.target_host <> ${host})
        ORDER BY screening.created_at DESC, screening.id DESC
        LIMIT ${HISTORY_PAGE_SIZE + 1}
      `
    : await db`
        SELECT id, created_at, screened_names, results, match_count, status
        FROM integrity_screenings
        WHERE request_id = ${requestId}
          AND NOT EXISTS (SELECT 1 FROM j27_integrity_jobs AS other_job WHERE other_job.screening_id = integrity_screenings.id AND other_job.target_host <> ${host})
        ORDER BY created_at DESC, id DESC
        LIMIT ${HISTORY_PAGE_SIZE + 1}
      `;
  const hasMore = page.rows.length > HISTORY_PAGE_SIZE;
  const rows = page.rows.slice(0, HISTORY_PAGE_SIZE);
  const screeningIds = [...new Set(rows.map((row) => row.id))];
  const reviewsByScreening = new Map(screeningIds.map((id) => [String(id), []]));
  if (screeningIds.length) {
    const reviews = await db`
      SELECT r.id, r.screening_id, r.decision, r.notes, r.created_at,
             r.reviewer_profile_id, p.display_name, p.name AS profile_name,
             r.reviewer_systemuser_id
      FROM integrity_screening_reviews r
      LEFT JOIN user_profiles p ON p.id = r.reviewer_profile_id
      WHERE r.screening_id = ANY(${screeningIds}::int[])
      ORDER BY r.created_at DESC, r.id DESC
    `;
    for (const row of reviews.rows) {
      const list = reviewsByScreening.get(String(row.screening_id));
      if (list) list.push(reviewDto({ ...row, reviewer_name: row.display_name || row.profile_name }));
    }
  }
  const history = rows.map((row) => ({
    ...savedRunDto(row),
    reviews: reviewsByScreening.get(String(row.id)) || [],
  }));
  return {
    history,
    historyHasMore: hasMore,
    historyNextBeforeId: hasMore ? rows[rows.length - 1]?.id ?? null : null,
  };
}

async function readReviewsForScreening(screeningId, dependencies = {}) {
  const db = dependencies.sql || sql;
  const result = await db`
    SELECT r.id, r.screening_id, r.decision, r.notes, r.created_at,
           r.reviewer_profile_id, p.display_name, p.name AS profile_name,
           r.reviewer_systemuser_id
    FROM integrity_screening_reviews r
    LEFT JOIN user_profiles p ON p.id = r.reviewer_profile_id
    WHERE r.screening_id = ${screeningId}
    ORDER BY r.created_at DESC, r.id DESC
  `;
  return result.rows.map((row) => reviewDto({ ...row, reviewer_name: row.display_name || row.profile_name }));
}

function deriveReviewState({ latestRun, reviews, people, authorized }) {
  const latestDecision = reviews[0] || null;
  const runPeople = parseJsonArray(latestRun?.screenedNames);
  const rosterChanged = Boolean(latestRun && !integrityRosterMatches(runPeople, people));
  const sourceComplete = latestRun ? hasCompleteSourceCoverage({
    screened_names: latestRun.screenedNames,
    results: latestRun.results,
  }) : false;
  const eligibleForApproval = latestRun ? hasCompleteSourceCoverage({
    screened_names: latestRun.screenedNames, results: latestRun.results,
  }, { forNewApproval: true }) : false;
  const identityUnavailable = hasUnavailableIdentity(people);
  let status = 'not_screened';
  let reason = null;
  if (identityUnavailable) {
    status = 'identity_unavailable';
    reason = 'A current PI or Co-PI has no usable name in Dataverse. Fix the contact before screening or approval.';
  } else if (latestRun && rosterChanged) {
    status = 'roster_changed';
    reason = 'The PI/Co-PI roster changed after this run. Screen the current roster before approval.';
  } else if (latestDecision?.decision === 'hold') {
    status = 'hold';
    reason = 'The latest screening is on hold.';
  } else if (latestRun && !sourceComplete) {
    status = 'incomplete';
    reason = 'This run does not contain verified results from all required sources.';
  } else if (latestDecision?.decision === 'approved') {
    status = 'approved';
    reason = eligibleForApproval ? null : 'Approved under earlier rules; a new screen is required for any new approval.';
  } else if (latestRun) {
    status = 'needs_review';
    reason = eligibleForApproval ? 'The latest screening is ready for Program Director review.'
      : 'Screened under earlier rules; run a new screen before recording approval.';
  } else {
    reason = 'Run an integrity screen before recording a disposition.';
  }
  const canReview = Boolean(authorized && latestRun);
  const canApprove = Boolean(canReview && latestRun && !identityUnavailable && !rosterChanged && eligibleForApproval
    && latestDecision?.decision !== 'approved');
  return { status, canReview, canApprove, reason, latestDecision };
}

export async function getWorkbenchIntegrityContext({
  requestId, profileId = null, actingUserSystemId = null, beforeRunId = null,
}, dependencies = {}) {
  const { request, people } = await loadRequestIntegrityData(requestId, dependencies);
  const authority = await reviewerAuthority({ request, profileId, actingUserSystemId }, dependencies);
  return buildIntegrityContext({ requestId, people, authority, beforeRunId }, dependencies);
}

async function buildIntegrityContext({ requestId, people, authority, beforeRunId }, dependencies) {
  const page = await readIntegrityHistory(requestId, beforeRunId, dependencies);
  let latestRun = null;
  let latestReviews = [];
  if (beforeRunId === null || beforeRunId === undefined) {
    // The uncursored first page uses getLatestRequestIntegrityRun's order, so
    // its head is the latest run, already joined with its reviews.
    const head = page.history[0];
    if (head) {
      const { reviews, ...run } = head;
      latestRun = run;
      latestReviews = reviews;
    }
  } else {
    latestRun = await getLatestRequestIntegrityRun(requestId, dependencies);
    if (latestRun) latestReviews = await readReviewsForScreening(latestRun.id, dependencies);
  }
  const review = deriveReviewState({
    latestRun,
    reviews: latestReviews,
    people,
    authorized: authority.allowed,
  });
  return { requestId, people, latestRun, ...page, review };
}

/**
 * Screen Dataverse-sourced PI/Co-PI people and require durable request linkage.
 * Caller must establish withDalContext before invoking this function.
 */
export async function runWorkbenchIntegrityScreen({ requestId, actorProfileId, claudeApiKey, serpApiKey }, dependencies = {}) {
  const now = dependencies.now || Date.now;
  const startedAt = now();
  const budgetMs = dependencies.timeBudgetMs ?? WORKBENCH_INTEGRITY_TIME_BUDGET_MS;
  const deadlineAt = startedAt + budgetMs;
  const deadlineSignal = AbortSignal.timeout(Math.max(0, Math.ceil(budgetMs)));
  const throwIfDeadlineExceeded = () => {
    if (deadlineSignal.aborted || now() >= deadlineAt) throw screeningTimeBudgetError();
  };
  if (!actorProfileId) {
    throw new ServiceHttpError('Authenticated profile id is required to save a workbench screen', {
      httpStatus: 401,
      body: { error: 'Sign in again before running a screen', code: 'profile_required' },
    });
  }
  const people = await loadRequestIntegrityPeople(requestId, dependencies);
  throwIfDeadlineExceeded();
  if (people.length === 0) {
    throw new ServiceHttpError('No PI or Co-PI people are available to screen', {
      httpStatus: 409,
      body: { error: 'No PI or Co-PI people are available to screen', code: 'no_people' },
    });
  }
  if (hasUnavailableIdentity(people)) {
    throw new ServiceHttpError('A PI or Co-PI contact is missing a usable name', {
      httpStatus: 409,
      body: { error: 'A PI or Co-PI contact is missing a usable name', code: 'person_identity_unavailable' },
    });
  }
  // Preflight the new column before any paid provider call. If migration 056
  // has not been applied yet, fail before screening starts.
  await getLatestRequestIntegrityRun(requestId, dependencies);
  throwIfDeadlineExceeded();
  if (!claudeApiKey) {
    throw new ServiceHttpError('Claude API key not configured on server', {
      httpStatus: 503,
      body: { error: 'Claude API key not configured on server', code: 'screening_unavailable' },
    });
  }

  const engine = dependencies.IntegrityService || (await import('../integrity-service')).IntegrityService;
  // Persist only the established roster DTO. identityUnavailable is transient
  // hydration state and a marked roster is rejected above, never serialized.
  const screenedPeople = people.map(({ contactId, name, institution, role }) => ({ contactId, name, institution, role }));
  const applicants = screenedPeople.map(({ name, role, institution }) => ({ name, role, institution }));
  let completed = null;
  try {
    for await (const update of engine.screenApplicants(
      applicants, claudeApiKey, serpApiKey || null, null, {
        strictSourceErrors: true,
        signal: deadlineSignal,
        deadlineAt,
      },
    )) {
      throwIfDeadlineExceeded();
      if (update.type === 'complete') completed = update;
    }
  } catch (error) {
    if (deadlineSignal.aborted || now() >= deadlineAt) throw screeningTimeBudgetError();
    if (error?.code === 'retraction_corpus_unavailable') {
      throw new ServiceHttpError('Retraction Watch corpus unavailable', {
        httpStatus: 503,
        body: { error: 'Retraction Watch data is unavailable, so no screen was run. Try again later.', code: 'retraction_corpus_unavailable' },
      });
    }
    throw error;
  }
  throwIfDeadlineExceeded();
  if (!completed) throw new Error('Integrity screening did not produce a completed result');

  // Explicitly awaited and fail-closed: the engine's standalone mode keeps its
  // historical fail-soft auto-save, while this request-scoped mode must not
  // return success unless its request-linked row is durable.
  const matchCount = completed.results.reduce((sum, result) => sum + (Number(result.matchCount) || 0), 0);
  const db = dependencies.sql || sql;
  throwIfDeadlineExceeded();
  const row = dependencies.saveRun
    ? await dependencies.saveRun({ screenedPeople, results: completed.results, matchCount })
    : (await db`
    INSERT INTO integrity_screenings (
      user_profile_id, screening_type, screened_names, results, match_count, status, request_id
    ) VALUES (
      ${actorProfileId}, 'workbench', ${JSON.stringify(screenedPeople)}, ${JSON.stringify(completed.results)},
      ${matchCount}, 'pending', ${requestId}
    )
    RETURNING id, created_at, screened_names, results, match_count, status
  `).rows[0];
  const persisted = savedRunDto(row || null);
  if (!persisted) throw new Error('Request screening insert returned no persisted row');
  return { requestId, people, run: persisted };
}

async function getRequestScreeningRow(requestId, screeningId, dependencies = {}) {
  const db = dependencies.sql || sql;
  const host = screeningHost(dependencies);
  const result = await db`
    SELECT id, request_id, created_at, screened_names, results, match_count, status
    FROM integrity_screenings
    WHERE request_id = ${requestId} AND id = ${screeningId}
      AND NOT EXISTS (SELECT 1 FROM j27_integrity_jobs AS other_job WHERE other_job.screening_id = integrity_screenings.id AND other_job.target_host <> ${host})
    LIMIT 1
  `;
  return result.rows[0] || null;
}

async function getCurrentRequestScreeningRow(requestId, dependencies = {}) {
  const db = dependencies.sql || sql;
  const host = screeningHost(dependencies);
  const result = await db`
    SELECT id, request_id, created_at, screened_names, results, match_count, status
    FROM integrity_screenings
    WHERE request_id = ${requestId}
      AND NOT EXISTS (SELECT 1 FROM j27_integrity_jobs AS other_job WHERE other_job.screening_id = integrity_screenings.id AND other_job.target_host <> ${host})
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  `;
  return result.rows[0] || null;
}

/** Append a lead-PD/superuser disposition for the exact current request run. */
export async function recordWorkbenchIntegrityReview({
  requestId, screeningId, decision, notes = '', profileId, actingUserSystemId,
}, dependencies = {}) {
  if (!Number.isSafeInteger(screeningId) || screeningId < 1) {
    throw reviewError('screeningId must be a positive safe integer', 'invalid_screening_id');
  }
  if (!DECISIONS.has(decision)) {
    throw reviewError('decision must be approved or hold', 'invalid_decision');
  }
  if (typeof notes !== 'string' || [...notes].length > 2000) {
    throw reviewError('notes must be a string of at most 2000 characters', 'invalid_notes');
  }
  const cleanNotes = notes.trim();
  if (decision === 'hold' && !cleanNotes) {
    throw reviewError('Notes are required when placing a screening on hold', 'hold_notes_required');
  }

  const { request, people } = await loadRequestIntegrityData(requestId, dependencies);
  const authority = await reviewerAuthority({ request, profileId, actingUserSystemId }, dependencies);
  if (!authority.allowed) {
    throw reviewError('Only this request’s lead Program Director or a superuser can record a disposition', 'integrity_review_forbidden', 403);
  }

  // Usually the target is the latest run, so one read suffices; only a
  // mismatch needs the second read that separates 404 from 409.
  const target = await getCurrentRequestScreeningRow(requestId, dependencies);
  if (!target || String(target.id) !== String(screeningId)) {
    if (!(await getRequestScreeningRow(requestId, screeningId, dependencies))) {
      throw reviewError('Screening was not found for this request', 'screening_not_found', 404);
    }
    throw reviewError('Only the latest screening for this request can receive a disposition', 'screening_not_latest', 409);
  }

  if (decision === 'approved') {
    if (hasUnavailableIdentity(people)) {
      throw reviewError('A current PI or Co-PI has no usable name; fix the contact before approval', 'person_identity_unavailable', 409);
    }
    if (!integrityRosterMatches(target.screened_names, people)) {
      throw reviewError('The current PI/Co-PI roster differs from the screened roster; run a new screen before approval', 'integrity_roster_changed', 409);
    }
    if (!hasCompleteSourceCoverage(target, { forNewApproval: true })) {
      throw reviewError('Approval requires a new screen under current rules with complete Retraction Watch and news results; PubPeer is a manual link only', 'integrity_screen_incomplete', 409);
    }
  }

  const db = dependencies.sql || sql;
  const host = screeningHost(dependencies);
  const inserted = await db`
    INSERT INTO integrity_screening_reviews (
      screening_id, request_id, reviewer_profile_id, reviewer_systemuser_id, decision, notes
    )
    SELECT ${screeningId}, ${requestId}, ${authority.profileId}, ${authority.actingUserSystemId}, ${decision}, ${cleanNotes}
    WHERE ${screeningId} = (
      SELECT id
      FROM integrity_screenings
      WHERE request_id = ${requestId}
        AND NOT EXISTS (SELECT 1 FROM j27_integrity_jobs AS other_job WHERE other_job.screening_id = integrity_screenings.id AND other_job.target_host <> ${host})
      ORDER BY created_at DESC, id DESC
      LIMIT 1
    )
    RETURNING id
  `;
  if (!inserted?.rows?.length) {
    throw reviewError('A newer screening started before this disposition was recorded', 'screening_not_latest', 409);
  }

  // Re-read saved runs and reviews after the append: a newer run committed
  // concurrently must become the effective latest status in the response. The
  // Dataverse roster and authority loaded above are reused rather than re-read.
  return buildIntegrityContext({ requestId, people, authority, beforeRunId: null }, dependencies);
}
