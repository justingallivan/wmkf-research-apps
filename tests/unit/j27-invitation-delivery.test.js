/** @jest-environment jsdom */
import { reserveInvitations, settleInvitations, deliveryState } from '../../shared/components/reviewers/invitation-delivery';
import { requestEnvelope } from '../../shared/utils/api-request';

jest.mock('../../shared/utils/api-request', () => ({ requestEnvelope: jest.fn() }));
const people = ['A', 'B', 'C', 'D'].map(suggestionId => ({
  suggestionId, email: suggestionId + '@example.org', name: 'Person ' + suggestionId, canRemove: true,
}));
const drafts = people.map(c => ({ suggestionId: c.suggestionId, candidateEmail: c.email, candidateName: c.name }));
const reserve = (batch = drafts, current = () => true) => reserveInvitations('request', people, batch, current);
const snapshot = (rows = people, hold = 'allowed') => ({ ok: true, data: {
  success: true, proposals: [{ proposalId: 'request', candidates: rows }], invitationHold: hold,
} });

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: async (_, fn) => fn() } });
  requestEnvelope.mockResolvedValue(snapshot());
});
afterEach(() => { localStorage.clear(); delete navigator.locks; });

test('concurrent claims reject a second batch and keep drafts and addresses out of storage', async () => {
  const results = await Promise.allSettled([reserve(), reserve()]);
  expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(JSON.stringify(localStorage)).not.toMatch(/@|Person/);
  expect(deliveryState('request', 'A')).toBe('verify');
});

test('partial delivery, lost terminal frame and stamp failure protect all except a confirmed failure', async () => {
  await reserve();
  const results = settleInvitations('request', drafts, {
    sent: [{ suggestionId: 'A', inviteRecorded: true }, { suggestionId: 'B', inviteRecorded: false }],
    failed: [{ suggestionId: 'C' }],
  }, null);
  expect(results.unconfirmed.map(r => r.suggestionId)).toEqual(['D']);
  expect(people.map(c => deliveryState('request', c.suggestionId))).toEqual(['recorded', 'verify', '', 'verify']);
  await expect(reserve([drafts[0]])).rejects.toThrow(/Verify delivery/);
  await expect(reserve([drafts[1]])).rejects.toThrow(/Verify delivery/);
  await expect(reserve([drafts[3]])).rejects.toThrow(/Verify delivery/);
  await reserve([drafts[2]]);
});

test('conflicting frames and an already invited skip never re-enable a stale recipient', async () => {
  await reserve();
  settleInvitations('request', drafts, {
    unconfirmed: [{ suggestionId: 'A' }], sent: [{ suggestionId: 'C', inviteRecorded: true }],
  }, {
    failed: [{ suggestionId: 'A' }, { suggestionId: 'C' }],
    skipped: [{ suggestionId: 'B', reason: 'already_invited' }],
  });
  expect(people.map(c => deliveryState('request', c.suggestionId))).toEqual(['verify', 'recorded', 'recorded', 'verify']);
});

test.each([{ email: 'changed@example.org' }, { accepted: true }, { invited: true }, { reviewReceivedAt: '2027-01-18' },
  { declined: true }, { canRemove: false }, { responseType: 'no_response' }, { potentialReviewerId: 'other' }])(
  'stale contact or outcome blocks the entire batch %j', async patch => {
    requestEnvelope.mockResolvedValue(snapshot([...people.slice(0, 3), { ...people[3], ...patch }]));
    await expect(reserve()).rejects.toThrow(/changed/);
    expect(localStorage.length).toBe(0);
  });

test('permission loss, hold, navigation during verification and unavailable cross-tab lock fail closed', async () => {
  requestEnvelope.mockResolvedValueOnce({ ok: false, status: 403 }).mockResolvedValueOnce(snapshot(people, 'held'));
  await expect(reserve()).rejects.toThrow(/changed/);
  await expect(reserve()).rejects.toThrow(/changed/);
  await expect(reserve(drafts, () => false)).rejects.toThrow(/changed/);
  delete navigator.locks;
  await expect(reserve()).rejects.toThrow(/duplicate/);
  expect(localStorage.length).toBe(0);
});
