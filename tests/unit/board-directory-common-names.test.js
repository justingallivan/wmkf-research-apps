/** @jest-environment node */
// Institution common names (akoya_aka) end to end: the check reads them, the
// reader and staff preview match flags on either name, search finds the formal
// name, and a flag may be issued under either name. Search is tested in
// board-directory-view.test.js.

jest.mock('../../lib/dataverse/adapters/grant-program', () => ({ listActive: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ getById: jest.fn(), queryAllRequests: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/keyword', () => ({ listAll: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/account', () => ({ queryAccounts: jest.fn() }));
jest.mock('../../lib/services/workbench/program-scope-service', () => ({ readinessOnlyProgramIds: (rows) => rows.map((r) => r.id) }));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({
  linkedCycleFilter: () => 'cycle', linkedCycleExpand: () => 'expand', linkedCycleCode: (row) => row.cycle,
  getBoardSetupDatesByCode: jest.fn(),
}));
jest.mock('../../lib/services/graph-service', () => ({ GraphService: { listFiles: jest.fn() } }));
jest.mock('../../lib/utils/sharepoint-buckets', () => ({ getRequestSharePointBuckets: jest.fn() }));
jest.mock('@vercel/postgres', () => ({ sql: jest.fn() }));
jest.mock('../../lib/services/site-visit/recipient-directory-service', () => ({ getSiteVisitRecipientDirectory: jest.fn() }));
jest.mock('../../lib/services/external-token', () => ({ mintScopedToken: jest.fn(async () => ({ jwt: 'j', hash: 'h' })), hashToken: () => 'h', verifyToken: jest.fn() }));
jest.mock('../../lib/utils/encryption', () => ({ encrypt: () => 'sealed', decrypt: () => 'j' }));
jest.mock('../../lib/services/deliberation-briefing/briefing-link-service', () => ({ getBriefingBaseUrl: () => 'https://apps.example.org' }));

const { listActive } = require('../../lib/dataverse/adapters/grant-program');
const { queryAllRequests } = require('../../lib/dataverse/adapters/grant-request');
const { listAll } = require('../../lib/dataverse/adapters/keyword');
const { queryAccounts } = require('../../lib/dataverse/adapters/account');
const { getBoardSetupDatesByCode } = require('../../lib/dataverse/adapters/operations-grant-cycle');
const { sql } = require('@vercel/postgres');
const { getSiteVisitRecipientDirectory } = require('../../lib/services/site-visit/recipient-directory-service');
const { inventory } = require('../../lib/services/board-directory/inventory');
const { publicDirectory } = require('../../lib/services/board-directory/access');
const { manageDirectory } = require('../../lib/services/board-directory/staff');

const KEY = '11111111-2222-4333-8444-555555555555';
const BU = 'aaaaaaaa-1111-4111-8111-111111111111';
const RICE = 'bbbbbbbb-1111-4111-8111-111111111111';
const row = (n, applicant, formal) => ({
  akoya_requestid: String(n).padStart(8, '0') + '-0000-4000-8000-000000000000', akoya_requestnum: String(n), akoya_title: 'Study ' + n,
  _akoya_applicantid_value: applicant, _akoya_applicantid_value_formatted: formal, _wmkf_projectleader_value_formatted: 'Lead',
  _wmkf_programareaserved_value: KEY, cycle: 'J27', wmkf_readyforreview: true, wmkf_istestrequest: false, wmkf_testcreationrunid: null,
});
const page = (records) => ({ records, hasMore: false });

beforeEach(() => {
  jest.clearAllMocks();
  listActive.mockResolvedValue([{ id: 'program' }]);
  listAll.mockResolvedValue(page([{ wmkf_programlevel3id: KEY, wmkf_keywordtype_formatted: 'Discipline', wmkf_name: 'Optics',
    wmkf_keyworddisciplinebranch_formatted: 'Physical Sciences', wmkf_keyworddisciplinegroup_formatted: 'Physics' }]));
  queryAllRequests.mockResolvedValue(page([row(1, BU, 'Trustees of Boston University'), row(2, RICE, 'Rice University')]));
  queryAccounts.mockResolvedValue(page([{ accountid: BU, akoya_aka: 'Boston University' }, { accountid: RICE, akoya_aka: 'Rice University' }]));
  require('../../lib/utils/sharepoint-buckets').getRequestSharePointBuckets.mockResolvedValue({ active: [] });
});

test('the check shows common names and keeps a differing formal name', async () => {
  const snapshot = await inventory('J27');
  expect(queryAccounts).toHaveBeenCalledTimes(1);
  expect(snapshot.items.map(({ institution, formalName }) => ({ institution, formalName })))
    .toEqual([{ institution: 'Boston University', formalName: 'Trustees of Boston University' }, { institution: 'Rice University', formalName: undefined }]);
});

test('a refused account read stops the check instead of falling back to formal names', async () => {
  queryAccounts.mockRejectedValue(new Error('denied'));
  await expect(inventory('J27')).rejects.toThrow('denied');
});

test('the reader flags a proposal saved under either name, and passes the formal name for search', () => {
  const items = [{ number: '1', institution: 'Boston University', formalName: 'Trustees of Boston University' }, { number: '2', institution: 'Rice University' }];
  const view = (institutions) => publicDirectory({ recipient_name: 'Ada', items, institutions, cycle: 'J27' }).items;
  expect(view(['Trustees of Boston University']).map((i) => i.own)).toEqual([true, false]);
  expect(view(['Boston University']).map((i) => i.own)).toEqual([true, false]);
  expect(view(['Rice University'])[0]).toMatchObject({ own: false, formalName: 'Trustees of Boston University' });
  expect(view([])[1]).not.toHaveProperty('formalName');
});

describe('issuing a link', () => {
  const edition = { items: [{ number: '1', institution: 'Boston University', formalName: 'Trustees of Boston University' }], approved_at: 'x', revision: '1' };
  const original = process.env;
  beforeEach(() => {
    process.env = { ...original, BOARD_DIRECTORY_READY: 'on', VERCEL_ENV: 'production', DYNAMICS_URL: 'https://wmkf.crm.dynamics.com' };
    sql.mockImplementation(async (parts) => (parts.join('?').includes('FROM board_directory_editions') ? { rows: [edition] } : { rows: [] }));
    getSiteVisitRecipientDirectory.mockResolvedValue({ external: [{ roleType: 'Board', rosterId: 7, name: 'Ada', email: 'ada@example.org' }] });
    getBoardSetupDatesByCode.mockResolvedValue({ wmkf_meetingdate: '2099-06-11' });
  });
  afterEach(() => { process.env = original; });
  const actor = '99999999-1111-4111-8111-111111111111';
  const issue = async (institutions) => {
    const { cutoff } = require('../../lib/services/board-directory/staff');
    return manageDirectory(actor, { action: 'issue', cycle: 'J27', rosterId: 7, email: 'ada@example.org', cutoff: await cutoff('J27'), institutions });
  };

  test.each([['the common name', 'Boston University'], ['the formal name', 'Trustees of Boston University']])('accepts a flag under %s', async (_, name) => {
    await expect(issue([name])).resolves.toEqual({});
    expect(sql.mock.calls.some(([parts]) => parts.join('').includes('INSERT INTO board_directory_links'))).toBe(true);
  });

  test('refuses an institution not in the edition', async () => {
    await expect(issue(['Somewhere Else'])).rejects.toThrow(/Choose institutions/);
  });
});
