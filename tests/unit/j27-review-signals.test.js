import { enrichReviewSignals } from '../../lib/services/workbench/j27-review-signals';
import { queryAllRequests } from '../../lib/dataverse/adapters/grant-request';
import { queryAllSuggestions } from '../../lib/dataverse/adapters/reviewer-suggestion';
import { REVIEW_STATUS_MAP as status } from '../../shared/config/reviewerLifecycle';

jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ queryAllRequests: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/reviewer-suggestion', () => ({
  queryAllSuggestions: jest.fn(), notExcludedFilter: () => 'notExcluded',
}));

const now = new Date('2027-01-18T00:05:00Z');
const id = i => '00000000-0000-0000-0000-' + String(i).padStart(12, '0');
const row = {
  requestId: id(99), cycleCode: 'J27', isTestRequest: true, j27: { phase: 'peer-review', basis: 'full' },
};
const active = {
  wmkf_invited: true, wmkf_externaltokenhash: 'private', wmkf_externaltokenissued: '2027-01-01',
  wmkf_externaltokenexpires: '2027-02-01', wmkf_externaltokenrevoked: false,
};
const accepted = { ...active, wmkf_accepted: true, wmkf_reviewstatus: status.under_review };
const receipt = { ...accepted, wmkf_reviewreceivedat: '2027-01-14' };

async function read(records, received, outstanding, pending = 0, due = '2027-01-17', offset = null) {
  const reviewers = { candidates: records.length, received, outstanding, needed: 3, progress: { pending } };
  const proposal = { ...row, reviewers };
  queryAllRequests.mockResolvedValue({ records: [{ akoya_requestid: row.requestId, wmkf_reviewduedate: due, wmkf_respondoffsetdays: offset }] });
  queryAllSuggestions.mockResolvedValue({ records: records.map((r, i) => ({
    wmkf_appreviewersuggestionid: id(i), _wmkf_request_value: row.requestId, wmkf_selected: true, ...r,
  })) });
  await enrichReviewSignals([proposal], now);
  expect(proposal.reviewers).toBe(reviewers);
  expect(JSON.stringify(proposal)).not.toContain('private');
  return proposal.reviewSignals;
}

test('uses strict UTC days, overrides and rescission', async () => {
  expect(await read([accepted], 0, 1)).toEqual(['overdue']);
  expect(await read([accepted], 0, 1, 0, '2027-01-18')).toEqual([]);
  expect(await read([{ ...accepted, wmkf_reviewduedateoverride: '2027-02-10' }], 0, 1)).toEqual([]);
  expect(await read([{ ...accepted, wmkf_reviewduedateoverride: null }], 0, 1)).toEqual(['overdue']);
  expect(await read([accepted], 0, 1, 0, null)).toEqual(['unavailable']);
  expect(await read([{ ...accepted, wmkf_reviewstatus: status.released }], 0, 0)).toEqual([]);
});
test('distinguishes open invitations from additional commitments', async () => {
  const reports = [receipt, receipt, receipt];
  expect(await read([...reports, active], 3, 0, 1)).toEqual(['blocking']);
  expect(await read([...reports, accepted], 3, 1)).toEqual(['overdue', 'owed']);
  expect(await read([...reports, { ...active, wmkf_externaltokenexpires: now.toISOString() }], 3, 0, 1)).toEqual([]);
  expect(await read([...reports, { ...active, wmkf_externaltokenrevoked: true }], 3, 0, 0)).toEqual([]);
  expect(await read([...reports, { ...active, wmkf_externaltokenexpires: null }], 3, 0, 1)).toEqual(['unavailable']);
  expect(await read([receipt, receipt, accepted, active], 2, 1, 1, '2027-01-20')).toEqual(['awaiting']);
  expect(await read([active], 0, 0, 1)).toEqual([]);
});
test('partial reads and stale counts never replace the rollup', async () => {
  queryAllSuggestions.mockRejectedValueOnce(new Error('private'));
  expect(await read([accepted], 0, 1)).toEqual(['unavailable']);
  queryAllSuggestions.mockResolvedValueOnce({ records: [], capped: true });
  expect(await read([accepted], 0, 1)).toEqual(['unavailable']);
  expect(await read([receipt], 0, 1)).toEqual(['unavailable']);
});
test('batches only test requests in the admitted phase', async () => {
  jest.clearAllMocks();
  const rows = Array.from({ length: 26 }, (_, i) => ({ ...row, requestId: id(i), reviewers: { candidates: 1 } }));
  await enrichReviewSignals([...rows, { ...rows[0], requestId: id(99), isTestRequest: false },
    { ...rows[0], requestId: id(99), j27: null }], now);
  expect(queryAllRequests).toHaveBeenCalledTimes(2);
  expect(queryAllSuggestions).toHaveBeenCalledTimes(2);
  for (const [{ filter, select }] of queryAllSuggestions.mock.calls) {
    expect(filter).not.toContain(id(99));
    expect(filter).toContain('notExcluded');
    expect(select).not.toMatch(/emailaddress|name|contact/);
  }
});

test('reply deadlines use Foundation days and distinguish extra invitations from missing reports', async () => {
  const sent = { ...active, wmkf_emailsentat: '2027-01-16T02:00:00Z' };
  expect(await read([sent], 0, 0, 1, null, 2)).toEqual([]);
  expect(await read([sent], 0, 0, 1, null, 1)).toEqual(['reply_overdue']);
  expect(await read([sent], 0, 0, 1)).toEqual([]);
  expect(await read([{ ...sent, wmkf_externaltokenrevoked: true }], 0, 0, 0, null, 0)).toEqual([]);
  expect(await read([receipt, receipt, receipt, sent], 3, 0, 1, null, 1)).toEqual(['extra_reply_overdue', 'blocking']);
});
