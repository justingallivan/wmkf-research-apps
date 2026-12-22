/** @jest-environment node */
import { loadApplicantAkas, loadApplicantAkasOrNone, displayInstitution } from '../../lib/services/institution-names.js';
import { withDynamicsContext } from '../../lib/services/dynamics-context.js';

const A = 'aaaaaaaa-1111-4111-8111-111111111111';
const B = 'bbbbbbbb-1111-4111-8111-111111111111';
const req = (applicant, formal) => ({ _akoya_applicantid_value: applicant, _akoya_applicantid_value_formatted: formal });
const echo = (akas) => jest.fn(async ({ filter }) => ({
  records: filter.split(' or ').map(part => { const id = part.slice('accountid eq '.length); return { accountid: id, akoya_aka: akas[id] ?? null }; }),
}));

test('shows the AKA, trimmed, and the formal name for a blank or missing AKA', async () => {
  const query = echo({ [A]: ' Boston University ', [B]: '  ' });
  const akas = await loadApplicantAkas([req(A.toUpperCase(), 'Trustees of Boston University'), req(B, 'Rice University'), req(A, 'x')], query);
  expect(query).toHaveBeenCalledTimes(1);
  expect(query.mock.calls[0][0]).toMatchObject({ select: 'accountid,akoya_aka', filter: `accountid eq ${A} or accountid eq ${B}` });
  expect(displayInstitution(req(A, 'Trustees of Boston University'), akas)).toBe('Boston University');
  expect(displayInstitution(req(B, 'Rice University'), akas)).toBe('Rice University');
  expect(displayInstitution(req(null, 'Contact Applicant'), akas)).toBe('Contact Applicant');
  expect(displayInstitution(req(A, 'Trustees of Boston University'), new Map())).toBe('Trustees of Boston University');
});

test('ignores ids that are not GUIDs, and makes no read when there are none', async () => {
  const query = echo({});
  await loadApplicantAkas([req("x' or 1 eq 1", 'X'), req(null, 'Y')], query);
  expect(query).not.toHaveBeenCalled();
});

test('a missing account, a truncated page or a failed read throws', async () => {
  const rows = [req(A, 'a'), req(B, 'b')];
  await expect(loadApplicantAkas(rows, async () => ({ records: [{ accountid: A, akoya_aka: 'x' }], totalCount: 1 }))).rejects.toThrow(/could not be read/);
  await expect(loadApplicantAkas(rows, async () => ({ records: [], hasMore: true }))).rejects.toThrow(/Incomplete read/);
  await expect(loadApplicantAkas(rows, async () => { throw new Error('denied'); })).rejects.toThrow('denied');
});

test('the display fallback returns no AKAs and warns instead of throwing', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  await expect(loadApplicantAkasOrNone([req(A, 'a')], { query: async () => { throw new Error('denied'); }, label: 'staff list' })).resolves.toEqual(new Map());
  expect(warn.mock.calls[0][0]).toMatch(/staff list: showing formal names/);
  warn.mockRestore();
});

describe('the real restriction checker refuses the account read', () => {
  const original = process.env;
  beforeEach(() => {
    process.env = { ...original, DYNAMICS_URL: 'https://example.crm.dynamics.com', DYNAMICS_TENANT_ID: 't', DYNAMICS_CLIENT_ID: 'c', DYNAMICS_CLIENT_SECRET: 's' };
    global.fetch = jest.fn(async () => { throw new Error('no network in this test'); });
  });
  afterEach(() => { process.env = original; });

  test.each([
    ['the account table', { table_name: 'account', field_name: null }],
    ['the akoya_aka field', { table_name: 'account', field_name: 'akoya_aka' }],
  ])('a restriction on %s stops the lookup before any request is sent', async (_, restriction) => {
    await expect(withDynamicsContext({ restrictions: [restriction] }, () => loadApplicantAkas([req(A, 'a')])))
      .rejects.toThrow(/Access denied/);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

test('withDisplayInstitution attaches the AKA, or the formal name when the account cannot be read', async () => {
  const { withDisplayInstitution } = require('../../lib/services/institution-names');
  const row = req(A, 'Trustees of Boston University');
  expect((await withDisplayInstitution(row, { query: echo({ [A]: 'Boston University' }) })).displayInstitution).toBe('Boston University');
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  expect((await withDisplayInstitution(row, { query: async () => { throw new Error('x'); } })).displayInstitution).toBe('Trustees of Boston University');
  warn.mockRestore();
  expect(await withDisplayInstitution(null)).toBeNull();
});

test('more than 25 applicants are read in parallel chunks; a gap in any chunk refuses', async () => {
  const { loadApplicantAkas } = require('../../lib/services/institution-names');
  const ids = Array.from({ length: 30 }, (_, i) => `${String(i).padStart(8, '0')}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`);
  const all = Object.fromEntries(ids.map((id, i) => [id, `AKA ${i}`]));
  const query = jest.fn(echo(all));
  const akas = await loadApplicantAkas(ids.map((id) => req(id, 'formal')), query);
  expect(query).toHaveBeenCalledTimes(2);
  expect(akas.size).toBe(30);
  const dropsLast = async (args) => {
    const out = await echo(all)(args);
    return { records: out.records.filter((row) => row.accountid !== ids[29]) };
  };
  await expect(loadApplicantAkas(ids.map((id) => req(id, 'formal')), dropsLast)).rejects.toMatchObject({ code: 'institution_names_unavailable' });
});

test('a denied geography read falls back to a names-only query', async () => {
  const { withDisplayInstitutions } = require('../../lib/services/institution-names');
  const query = echo({ [A]: 'Common name' }).mockRejectedValueOnce(new Error('Access denied'));
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const [row] = await withDisplayInstitutions([req(A, 'Formal name')], { query, includeGeography: true });
    expect(query.mock.calls.map(([options]) => options.select)).toEqual([
      'accountid,akoya_aka,wmkf_eastwest', 'accountid,akoya_aka',
    ]);
    expect(row.displayInstitution).toBe('Common name');
    expect(row.institutionGeography).toBeUndefined();
  } finally {
    warn.mockRestore();
  }
});
