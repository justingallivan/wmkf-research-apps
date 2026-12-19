/**
 * The real inventory read for both kinds (plan step B): the Scored read
 * selects wmkf_phaseistatus and passes the Scored rule through to prepare();
 * the courtesy read does neither. Only the Dynamics and SharePoint seams are
 * faked.
 *
 * @jest-environment node
 */
import { inventory } from '../../lib/services/board-directory/inventory';
import { listActive } from '../../lib/dataverse/adapters/grant-program';
import { queryAllRequests } from '../../lib/dataverse/adapters/grant-request';
import { listAll } from '../../lib/dataverse/adapters/keyword';
import { SCORING_STATUS } from '../../shared/config/j27Scoring.js';

jest.mock('../../lib/dataverse/adapters/grant-program', () => ({ listActive: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ queryAllRequests: jest.fn(), getById: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/keyword', () => ({ listAll: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({
  ...jest.requireActual('../../lib/dataverse/adapters/operations-grant-cycle'),
  linkedCycleFilter: () => 'cycle filter', linkedCycleExpand: () => 'cycle expand',
}));
jest.mock('../../lib/services/institution-names.js', () => ({ loadApplicantAkas: async () => new Map() }));
jest.mock('../../lib/utils/sharepoint-buckets', () => ({ getRequestSharePointBuckets: async () => [{ source: 'dynamics', library: 'akoya_request', folder: 'A' }] }));
jest.mock('../../lib/services/graph-service', () => ({ GraphService: { listFiles: async () => [{ name: 'School_Staff-Version_1.pdf' }, { name: 'School_Staff-Version_2.pdf' }] } }));

const id = '11111111-2222-4333-8444-555555555555';
const program = '22222222-2222-4333-8444-555555555555';
const taxonomy = [{ wmkf_programlevel3id: id, wmkf_keywordtype_formatted: 'Discipline', wmkf_name: 'Optics',
  wmkf_keyworddisciplinebranch_formatted: 'Physical Sciences', wmkf_keyworddisciplinegroup_formatted: 'Physics' }];
const row = (n, extra = {}) => ({ akoya_requestid: String(n).padStart(8, '0') + id.slice(8), akoya_requestnum: String(n),
  akoya_title: 'Study', _akoya_applicantid_value: id, _akoya_applicantid_value_formatted: 'School', _wmkf_projectleader_value_formatted: 'Leader',
  _wmkf_programareaserved_value: id, wmkf_GrantCycle: { wmkf_cyclecode: 'J27' }, wmkf_readyforreview: true,
  wmkf_istestrequest: false, wmkf_testcreationrunid: null, ...extra });

beforeEach(() => {
  jest.clearAllMocks();
  listActive.mockResolvedValue([{ wmkf_grantprogramid: program, wmkf_name: 'Research', statecode: 0 }]);
  listAll.mockResolvedValue({ records: taxonomy });
});

test('the Scored read selects the scoring status and keeps only Scored rows', async () => {
  queryAllRequests.mockResolvedValue({ records: [row(1, { wmkf_phaseistatus: SCORING_STATUS.yes }), row(2, { wmkf_phaseistatus: SCORING_STATUS.no })] });
  const snapshot = await inventory('J27', 'scored');
  expect(queryAllRequests.mock.calls[0][0].select.split(',')).toContain('wmkf_phaseistatus');
  expect(snapshot.items.map((item) => item.number)).toEqual(['1']);
  expect(snapshot.notScored).toEqual(['2']);
});

test('a Scored read whose rows lack the scoring status refuses', async () => {
  queryAllRequests.mockResolvedValue({ records: [row(1)] });
  await expect(inventory('J27', 'scored')).rejects.toThrow(/Scoring status is missing/);
});

test('the courtesy read neither selects nor applies the scoring status', async () => {
  queryAllRequests.mockResolvedValue({ records: [row(1), row(2, { wmkf_phaseistatus: SCORING_STATUS.no })] });
  const snapshot = await inventory('J27');
  expect(queryAllRequests.mock.calls[0][0].select.split(',')).not.toContain('wmkf_phaseistatus');
  expect(snapshot.items.map((item) => item.number)).toEqual(['1', '2']);
  expect(snapshot).not.toHaveProperty('notScored');
});
