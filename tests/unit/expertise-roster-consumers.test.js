/** @jest-environment node */
jest.mock('@vercel/postgres', () => ({ sql: { query: jest.fn() }, db: { connect: jest.fn() } }));
jest.mock('../../lib/dataverse/adapters/expertise-profile', () => ({ list: jest.fn() }));
import { db, sql } from '@vercel/postgres';
import contract from '../../lib/services/expertise-finder/roster-contract.cjs';
import { list } from '../../lib/dataverse/adapters/expertise-profile';
import { readConsumerRoster, eligibleRoster, hydrateFeedbackAuthors } from '../../lib/services/expertise-finder/roster-consumer-service';
import { listEligibleConsultants, loadSharedConsultantFeedbackForBriefing, writeFeedbackEntry } from '../../lib/services/consultant-feedback-service';
const id = '11111111-1111-4111-8111-111111111111';
beforeEach(() => {
  process.env.EXPERTISE_ROSTER_BACKEND = 'dataverse'; process.env.DYNAMICS_URL = 'https://wmkf.crm.dynamics.com';
  list.mockResolvedValue([{ wmkf_expertiseprofileid: id, wmkf_name: 'Historical person', wmkf_category: 100000001, statecode: 1 }]);
  sql.query.mockResolvedValue({ rows: [{ roster_id: 13, dataverse_profile_guid: id }] });
});
afterEach(() => { delete process.env.EXPERTISE_ROSTER_BACKEND; jest.clearAllMocks(); });
test('numeric identities hydrate inactive authors; excluded 35 stays unavailable', async () => {
  expect(await eligibleRoster(['Consultant'])).toEqual([]);
  expect(await hydrateFeedbackAuthors([{ consultant_roster_id: 13 }, { consultant_roster_id: 35 }])).toEqual([
    expect.objectContaining({ roster_name: 'Historical person' }), expect.objectContaining({ roster_name: 'Unavailable consultant' }),
  ]);
});
test('unbound profiles fail closed, including inactive direct CRM creations', async () => {
  sql.query.mockResolvedValue({ rows: [] });
  await expect(readConsumerRoster()).rejects.toMatchObject({ httpStatus: 503 });
});
test('read outage cannot masquerade as empty roster or unavailable individual', async () => {
  list.mockRejectedValue(Error('outage'));
  await expect(hydrateFeedbackAuthors([{ consultant_roster_id: 35 }])).rejects.toMatchObject({ httpStatus: 503, code: 'roster_unavailable' });
});
test('external shared briefing marks entire feedback unavailable on roster outage', async () => {
  sql.query.mockImplementation(async q => ({ rows: q.includes('FROM consultant_feedback') ? [{ id: 1, consultant_roster_id: 35 }] : [] }));
  list.mockRejectedValue(Error('outage'));
  const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
  expect(await loadSharedConsultantFeedbackForBriefing(id)).toMatchObject({ status: 'unavailable', items: [] });
  spy.mockRestore();
});

test('Dataverse roster: Board members are eligible feedback authors and their entries start unshared', async () => {
  const guid = n => `${n}${n}${n}${n}${n}${n}${n}${n}-${n}${n}${n}${n}-4${n}${n}${n}-8${n}${n}${n}-${n.repeat(12)}`;
  const person = (n, role, statecode = 0) => ({ wmkf_expertiseprofileid: guid(n), wmkf_name: `Person ${n}`, wmkf_category: contract.CATEGORIES[role], statecode });
  list.mockResolvedValue([person('a', 'Consultant'), person('b', 'Board'), person('c', 'Research Program Staff'), person('d', 'Board', 1)]);
  sql.query.mockResolvedValue({ rows: ['a', 'b', 'c', 'd'].map((n, i) => ({ roster_id: i + 1, dataverse_profile_guid: guid(n) })) });
  expect((await listEligibleConsultants()).map(r => [r.id, r.roleType])).toEqual([[2, 'Board'], [1, 'Consultant']]);
  const client = { query: jest.fn(async (q) => ({ rows: q.includes('SELECT cf.id') ? [{ id: 9, consultant_roster_id: 2, shared: false, received_on: '2026-12-01', body_html: '<p>Thanks.</p>', updated_at: new Date() }] : [] })), release: jest.fn() };
  db.connect.mockResolvedValue(client);
  await writeFeedbackEntry({ requestId: id, actorProfileId: 7, mutationId: '22222222-2222-4222-8222-222222222222', consultantRosterId: 2, bodyHtml: '<p>Thanks.</p>', receivedOn: '2026-12-01' });
  const insert = client.query.mock.calls.find(([q]) => q.startsWith('INSERT INTO consultant_feedback'));
  expect(insert[1][7]).toBe(false);
  for (const ineligible of [3, 4]) {
    await expect(writeFeedbackEntry({ requestId: id, actorProfileId: 7, mutationId: '33333333-3333-4333-8333-333333333333', consultantRosterId: ineligible, bodyHtml: '<p>x</p>', receivedOn: '2026-12-01' }))
      .rejects.toMatchObject({ body: { reason: 'consultant_not_eligible' } });
  }
});
