/** @jest-environment node */
import { jest } from '@jest/globals';
import { DynamicsService } from '../../lib/services/dynamics-service';
import { RESPONSE_TYPE_MAP, REVIEW_STATUS_MAP } from '../../lib/dataverse/adapters/reviewer-suggestion';
import { fetchReviewerRollup, deriveWorkRemaining } from '../../lib/services/reviewer-rollup';
import { evaluateReviewSynthesisReadiness } from '../../lib/services/review-synthesis-readiness';
import { deriveJ27Stage, reviewerShortfall } from '../../lib/services/workbench/j27-read-model';
import { j27DashboardDto } from '../../lib/services/workbench/j27-read-model-inputs';
import { deriveJ27PageStage } from '../../shared/utils/j27PageStage';
import { rowChip, rowLine } from '../../shared/utils/j27CycleRows';
import { mergeReviewerFollowUpProposals, proposalNeedsAttention, isReviewerOverdue } from '../../shared/utils/reviewer-follow-up';

const id = '11111111-1111-4111-8111-111111111111';
const now = '2027-01-15T12:00:00Z';
const accepted = { wmkf_accepted: true, wmkf_reviewstatus: REVIEW_STATUS_MAP.accepted };
const received = { ...accepted, wmkf_reviewstatus: REVIEW_STATUS_MAP.review_received, wmkf_reviewreceivedat: now };
const complete = { ...received, wmkf_reviewstatus: REVIEW_STATUS_MAP.complete };
const released = { ...accepted, wmkf_reviewstatus: REVIEW_STATUS_MAP.released };
const archived = { wmkf_declined: true, wmkf_selected: false };

// Use the real rollup and synthesis consumers on the same synthetic records.
// Inputs here are rows returned by the adapter, not an emulation of its OData filter.
async function read(patches) {
  const records = patches.map((patch, i) => ({
    _wmkf_request_value: id, wmkf_appreviewersuggestionid: 'reviewer-' + i,
    wmkf_selected: true, wmkf_invited: true, wmkf_accepted: false, wmkf_declined: false,
    wmkf_externaltokenhash: 'fixture', wmkf_externaltokenissued: '2027-01-01T12:00:00Z',
    wmkf_externaltokenexpires: '2027-02-01T12:00:00Z', wmkf_externaltokenrevoked: false,
    ...patch,
  }));
  jest.spyOn(DynamicsService, 'queryAllRecords').mockResolvedValue({ records });
  const counts = (await fetchReviewerRollup([id]))[id];
  const input = {
    request: { status: 'present', requestStatus: 'Phase II Pending', statusClass: 'IN_FLIGHT',
      phaseIStatus: 100000003, phaseIIStatus: null, readyForReview: true, cycleCode: 'J27' },
    reviewers: { status: 'present', counts: { status: 'present', ...counts } },
    rationale: { status: 'present' }, reviewSummary: { status: 'absent' },
    rosterMemo: { status: 'absent' }, visitAssessment: { status: 'absent' },
    integrity: { status: 'present', latest: null }, recommendation: { status: 'present', recorded: false },
    calendar: { status: 'present', today: now.slice(0, 10), offrampMeetingDate: null },
    capabilities: { status: 'present', readOnly: false },
    features: { status: 'present', chairsRecommendationEnabled: true },
    ...Object.fromEntries(['presentation', 'roster', 'boardDraft', 'transition'].map(k => [k, { status: 'not-loaded' }])),
  };
  const j27 = j27DashboardDto({ ...deriveJ27Stage(input), input });
  const row = { requestId: id, reviewers: counts, workRemaining: deriveWorkRemaining(counts), j27 };
  return { input, row, counts, synthesis: evaluateReviewSynthesisReadiness(records, { now }) };
}

afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

test.each([
  ['uninvited shortlist', [{ wmkf_invited: false }], 'send-invitations'],
  ['released commitment', [accepted, accepted, released], 'identify-reviewers'],
  ['report awaiting closeout', [received, accepted, accepted], 'read-reports'],
  ['reports closed with a fourth invitation', [complete, complete, complete, {}], 'read-reports'],
])('list and request agree on staff tasks for %s', async (_, rows, task) => {
  const { input, row, counts } = await read(rows);
  const server = { ...input, reviewers: { status: 'present', counts: { status: 'not-loaded' } } };
  const page = deriveJ27PageStage(server, { progress: { status: 'ready', data: { counts } } });
  expect(page.taskKeys).toContain(task);
  expect(row.j27.taskKeys).toEqual(page.taskKeys);
  expect(row.j27.phase).toBe(page.phase);
});

test('a failed request read does not suggest recruiting from zero', async () => {
  const { input } = await read([{ wmkf_invited: false }]);
  const page = deriveJ27PageStage(input, { progress: { status: 'error', data: null } });
  expect(page.taskKeys).not.toContain('identify-reviewers');
  expect(page.taskKeys).not.toContain('send-invitations');
});

test('identical list counts can hide opposite synthesis decisions', async () => {
  const live = await read([received, received, received, {}]);
  const expired = await read([received, received, received, { wmkf_externaltokenexpires: now }]);
  expect(live.counts).toEqual(expired.counts);
  expect(live.synthesis.ready).toBe(false);
  expect(expired.synthesis.ready).toBe(true);
});

test('malformed fourth invitation blocks synthesis even with three reports', async () => {
  const { synthesis } = await read([received, received, received, { wmkf_externaltokenexpires: 'invalid' }]);
  expect(synthesis).toMatchObject({ ready: false, submittedCount: 3,
    blockers: [{ suggestionId: 'reviewer-3', reason: 'malformed_token_expires_at' }] });
});

test('three closed reports can coexist with an unresolved fourth invitation', async () => {
  const { row, counts, synthesis } = await read([complete, complete, complete, {}]);
  expect(counts).toMatchObject({ received: 3, completed: 3, outstanding: 0, progress: { pending: 1 } });
  expect(row.workRemaining).toBe('done');
  expect(row.j27.taskKeys).toContain('read-reports');
  expect(synthesis).toMatchObject({ ready: false, submittedCount: 3,
    blockers: [{ suggestionId: 'reviewer-3', reason: 'active_invitation' }] });
});

test.each([
  ['expired', { wmkf_externaltokenexpires: now }, 1],
  ['revoked', { wmkf_externaltokenrevoked: true }, 1],
  ['withdrawn', { wmkf_responsetype: RESPONSE_TYPE_MAP.withdrawn_sufficient }, 0],
  ['no response', { wmkf_responsetype: RESPONSE_TYPE_MAP.no_response }, 0],
  ['archived decline', archived, 0],
])('%s fourth invitation resolves synthesis independently of pending counts', async (_, fourth, pending) => {
  const { counts, synthesis } = await read([received, received, received, fourth]);
  expect(counts.progress.pending).toBe(pending);
  expect(synthesis).toMatchObject({ ready: true, submittedCount: 3, blockingCount: 0 });
});

test('a fourth acceptance is still owed after three reports', async () => {
  const { counts, synthesis } = await read([received, received, received, accepted]);
  expect(counts).toMatchObject({ received: 3, outstanding: 1, accepted: 4 });
  expect(synthesis).toMatchObject({ ready: false, blockingCount: 1 });
});

test('staff receipt counts before closeout, including alongside a released commitment', async () => {
  const { counts, row, synthesis } = await read([{ ...received, wmkf_reviewuploadedbystaff: true }, received, received, released]);
  expect(counts).toMatchObject({ received: 3, completed: 0, outstanding: 0, accepted: 4 });
  expect(row.workRemaining).toBe('review');
  expect(synthesis).toMatchObject({ ready: true, submittedCount: 3 });
});

test('a release leaves a historical acceptance but the J27 task overrides the coarse stage', async () => {
  const { counts, row } = await read([accepted, accepted, released]);
  expect(counts).toMatchObject({ accepted: 3, outstanding: 2, progress: { accepted: 2, released: 1 } });
  expect(row.workRemaining).toBe('review');
  expect(row.j27.phase).toBe('peer-review');
  expect(rowChip(row).key).toBe('short');
  expect(rowLine(row).key).toBe('identify-reviewers');
});

test('uninvited reserves cover a shortfall but do not count as commitments', async () => {
  const { counts, row } = await read([accepted, accepted, archived, { wmkf_invited: false }]);
  expect(counts).toMatchObject({ outstanding: 2, progress: { uninvited: 1, declined: 1 } });
  expect(row.j27.taskKeys).not.toContain('identify-reviewers');
  expect(row.j27.taskKeys).toContain('send-invitations');
});

test('an archived decline retaining receipt evidence cannot supply a third selected report', async () => {
  const { counts, synthesis } = await read([received, received, { ...received, ...archived }]);
  expect(counts.received).toBe(2);
  expect(synthesis).toMatchObject({ submittedCount: 2, ready: true });
});

test('two accepted and two pending satisfy recruitment coverage, not report receipt', async () => {
  const { counts, row } = await read([accepted, accepted, {}, {}, archived]);
  expect(counts).toMatchObject({ received: 0, outstanding: 2, progress: { pending: 2 } });
  expect(row.j27.taskKeys).not.toContain('identify-reviewers');
  expect(reviewerShortfall({ status: 'unavailable' })).toBeNull();
});

test('the tracking filter excludes invitation-only activity but retains an accepted fourth reviewer', () => {
  const tracked = ['complete', 'complete', 'complete'].map(reviewStatus => ({ reviewStatus, reviewReceivedAt: now }));
  const attention = reviewStatus => proposalNeedsAttention(mergeReviewerFollowUpProposals(
    [{ requestId: id }], [{ proposalId: id, reviewers: [...tracked, { reviewStatus }] }],
  )[0]);
  expect(attention(null)).toBe(false);
  expect(attention('accepted')).toBe(true);
});

test.each([
  ['accepted', '2027-01-14', true], ['accepted', '2027-01-15', false],
  ['accepted', '2027-01-16', false], ['accepted', null, false],
  ['released', '2027-01-14', false], ['review_received', '2027-01-14', false],
])('tracking deadline for %s on %s is overdue = %s', (reviewStatus, effectiveReviewDeadline, expected) => {
  expect(isReviewerOverdue({ reviewStatus, effectiveReviewDeadline }, '2027-01-15')).toBe(expected);
});

// Virtual time is deterministic. This measures the chunk scheduler, not network performance.
const requests = Array.from({ length: 101 }, (_, i) => id.slice(0, -3) + String(i).padStart(3, '0'));
test('101 requests take five reads in two waves at 25 ms simulated latency', async () => {
  jest.useFakeTimers({ now: 0 });
  const starts = [];
  jest.spyOn(DynamicsService, 'queryAllRecords').mockImplementation(async () => {
    starts.push(Date.now());
    await new Promise(resolve => setTimeout(resolve, 25));
    return { records: [] };
  });
  const result = fetchReviewerRollup(requests);
  await jest.advanceTimersByTimeAsync(50);
  expect(await result).toEqual({}); // Successful reads omit requests without rows.
  expect(Date.now()).toBe(50);
  expect(starts).toEqual([0, 0, 0, 0, 25]);
});

test('a rejected read stops the next wave and rejects the whole rollup', async () => {
  const query = jest.spyOn(DynamicsService, 'queryAllRecords')
    .mockRejectedValueOnce(new Error('fixture unavailable')).mockResolvedValue({ records: [] });
  await expect(fetchReviewerRollup(requests)).rejects.toThrow('fixture unavailable');
  expect(query).toHaveBeenCalledTimes(4);
});

test('a selected candidate enters the invite stage before an email is sent', async () => {
  const { row, counts } = await read([{ wmkf_invited: false }]);
  expect(counts).toMatchObject({ candidates: 1, invited: 0, accepted: 0, received: 0 });
  expect(row.workRemaining).toBe('invite');
  expect(row.j27.taskKeys).toContain('send-invitations');
});

test('the query projection has no person key or snapshot of the advertised response deadline', async () => {
  const spy = jest.spyOn(DynamicsService, 'queryAllRecords').mockResolvedValue({ records: [] });
  expect(await fetchReviewerRollup([id])).toEqual({});
  const { select } = spy.mock.calls[0][1];
  expect(select.split(',')).toContain('wmkf_emailsentat');
  expect(select).not.toMatch(/potentialreviewer|respondby|respondoffset|deadline|reviewduedate/i);
});

test('repeated receipt rows are counted independently, not deduplicated by reviewer', async () => {
  // Inject an anomalous repeated row at the adapter boundary. No claim about production prevalence.
  const duplicate = { ...received, wmkf_appreviewersuggestionid: 'repeated-row' };
  const { counts } = await read([duplicate, duplicate]);
  expect(counts.received).toBe(2);
});

test('legacy status-only completion and a missing receipt stamp diverge', async () => {
  const { counts, synthesis } = await read([{ ...complete, wmkf_reviewreceivedat: null }]);
  expect(counts).toMatchObject({ completed: 1, received: 0, outstanding: 1 });
  expect(synthesis.submittedCount).toBe(0);
});
