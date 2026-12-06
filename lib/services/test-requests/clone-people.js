/**
 * The people a form clone of a J27 request gets (owner, 2026-12-04): one
 * personnel row (`wmkf_apprequestperson`) naming the cast PI, and one
 * applicant-recommended suggestion (`wmkf_appreviewersuggestion`) for each of
 * the cast's suggested reviewers that exists, up to five. Never the source's
 * people (owner, 2026-12-03: test people only).
 *
 * The plan is fixed at reservation as `manifest.values.people` with
 * preallocated GUIDs and bound into the plan digest (with the PI contact and
 * cycle code the rows carry), so the run writes exactly those rows. The `attach_people` step (run-runner.js) journals each row,
 * POSTs it through its own fence and reads it back by GUID; verify reads every
 * row again. A manifest without `people` (sandbox, CLI, any run reserved
 * before this) attaches nothing. Pure helpers only: no I/O here.
 */
import { APPLICANT_DISPOSITION_MAP } from '../../../shared/config/reviewerLifecycle.js';
import { REQUEST_PERSON_ROLE_PI } from './production-write-fence.js';

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Local (not basic-clone-steps.js's), since basic-clone-steps imports this module.
function guidEqual(a, b) {
  return GUID.test(String(a ?? '')) && GUID.test(String(b ?? '')) && String(a).toLowerCase() === String(b).toLowerCase();
}
export const MAX_CLONE_REVIEWERS = 5;
export const REQUEST_PERSON_SET = '/wmkf_apprequestpersons';
export const REQUEST_PERSON_SELECT = [
  'wmkf_apprequestpersonid', '_wmkf_request_value', '_wmkf_contact_value', 'wmkf_role', 'wmkf_lineorder', 'statecode',
].join(',');

function invalid() {
  return new Error('Invalid manifest people value.');
}

/**
 * Build the reservation's people plan. `newId` preallocates each GUID.
 *
 * @param {{ reviewers: Array<{ memberId: string }>, newId: () => string }} input
 */
export function planClonePeople({ reviewers, newId }) {
  if (!Array.isArray(reviewers) || reviewers.length > MAX_CLONE_REVIEWERS) throw invalid();
  return {
    requestPersonId: newId().toLowerCase(),
    reviewers: reviewers.map((reviewer) => ({
      personId: String(reviewer.memberId).toLowerCase(),
      suggestionId: newId().toLowerCase(),
    })),
  };
}

/**
 * The manifest's people plan, or null when it has none. Throws on a malformed
 * plan: GUID shapes, at most five reviewers, no repeated person or GUID.
 */
export function manifestPeople(manifest) {
  const values = manifest?.values;
  if (!values || !Object.hasOwn(values, 'people')) return null;
  const people = values.people;
  if (!people || typeof people !== 'object' || Array.isArray(people)) throw invalid();
  if (Object.keys(people).sort().join(',') !== 'requestPersonId,reviewers') throw invalid();
  if (!GUID.test(String(people.requestPersonId)) || !Array.isArray(people.reviewers)
      || people.reviewers.length > MAX_CLONE_REVIEWERS) throw invalid();
  const ids = [people.requestPersonId];
  const persons = [];
  for (const reviewer of people.reviewers) {
    if (!reviewer || typeof reviewer !== 'object' || Object.keys(reviewer).sort().join(',') !== 'personId,suggestionId'
        || !GUID.test(String(reviewer.personId)) || !GUID.test(String(reviewer.suggestionId))) throw invalid();
    ids.push(reviewer.suggestionId);
    persons.push(reviewer.personId);
  }
  const lowered = (list) => new Set(list.map((id) => id.toLowerCase())).size === list.length;
  if (!lowered(ids) || !lowered(persons)) throw invalid();
  // The plan's PI is the clone's project leader; a plan without one is unusable.
  if (!GUID.test(String(values.piContactId || ''))) throw invalid();
  return people;
}

/**
 * The PI row's primary name in intake step 1's format, `<requestNum>-KP-<line>`
 * (read from Request 1003542's rows, 2026-12-06).
 */
export function requestPersonAssignmentKey(requestNumber) {
  if (!/^\d+$/.test(String(requestNumber ?? ''))) throw invalid();
  return `${requestNumber}-KP-1`;
}

/** The PI personnel row's create body (intake step 1's PI shape, without the free-text fields). */
export function buildRequestPersonBody({ requestPersonId, piContactId, requestId, requestNumber }) {
  return {
    wmkf_apprequestpersonid: requestPersonId,
    wmkf_assignmentkey: requestPersonAssignmentKey(requestNumber),
    wmkf_role: REQUEST_PERSON_ROLE_PI,
    wmkf_lineorder: 1,
    'wmkf_Request@odata.bind': `/akoya_requests(${requestId})`,
    'wmkf_Contact@odata.bind': `/contacts(${piContactId})`,
  };
}

/** Why a read-back personnel row is not the one this run wrote, or null when it is. */
export function requestPersonMismatch(row, { requestPersonId, piContactId, requestId }) {
  if (!row) return 'the PI personnel row is missing';
  if (!guidEqual(row.wmkf_apprequestpersonid, requestPersonId)) return 'the readback is a different personnel row';
  if (!guidEqual(row._wmkf_contact_value, piContactId)) return 'the personnel row does not name the cast PI';
  if (!guidEqual(row._wmkf_request_value, requestId)) return 'the personnel row is not on the destination Request';
  if (row.wmkf_role !== REQUEST_PERSON_ROLE_PI) return 'the personnel row is not the PI row';
  if (row.wmkf_lineorder !== 1) return 'the PI personnel row is not line 1';
  if (row.statecode !== undefined && row.statecode !== 0) return 'the personnel row is not active';
  return null;
}

/** Disposition a cast suggestion must keep (applicant-recommended), re-exported for the runner's checks. */
export const RECOMMENDED = APPLICANT_DISPOSITION_MAP.recommended;

/**
 * How many of the five cast reviewers a people plan does not suggest (they
 * are not set up yet, or no longer match), for the form's note. Zero for a
 * manifest with no people plan, or one this check cannot read.
 */
export function castReviewersMissing(manifest) {
  try {
    const people = manifestPeople(manifest);
    return people ? MAX_CLONE_REVIEWERS - people.reviewers.length : 0;
  } catch {
    return 0;
  }
}
