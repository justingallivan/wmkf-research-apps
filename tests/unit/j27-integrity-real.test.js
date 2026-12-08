/** @jest-environment node */
import { sql } from '@vercel/postgres';
import { findByIds, getById } from '../../lib/dataverse/adapters/grant-request';
import { j27ChairsRecommendationEnabled, j27IntegrityTarget } from '../../lib/utils/j27-integrity-readiness';
import {
  confirmJ27IntegrityEligibility, listJ27IntegrityAlerts, readLatestIntegrityStates, reserveJ27IntegrityScreen,
} from '../../lib/services/workbench/j27-integrity-jobs';

jest.mock('@vercel/postgres', () => ({ sql: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ getById: jest.fn(), findByIds: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({
  linkedCycleExpand: () => 'cycle', linkedCycleCode: row => row.cycle,
}));

const prod = 'wmkf.crm.dynamics.com';
const sandbox = 'orgd9e66399.crm.dynamics.com';
const id = '11111111-1111-4111-8111-111111111111';
const runId = '22222222-2222-4222-8222-222222222222';
const lead = '33333333-3333-4333-8333-333333333333';
const ordinary = { akoya_requestid: id, cycle: 'J27', wmkf_phaseistatus: 707510005, wmkf_istestrequest: null, wmkf_testcreationrunid: null };
const synthetic = { ...ordinary, wmkf_istestrequest: true, wmkf_testcreationrunid: runId };
const originalEnv = process.env;

beforeEach(() => {
  jest.resetAllMocks();
  process.env = { ...originalEnv, VERCEL_ENV: 'production', DYNAMICS_URL: 'https://' + prod,
    DYNAMICS_SANDBOX_URL: '', AUTOMATIC_INTEGRITY_SCREENING: 'on', WORKBENCH_PRODUCTION_SCHEMA_READY: 'on' };
});
afterEach(() => { process.env = originalEnv; });

test('Production screening has independent readiness and enablement', () => {
  expect(j27IntegrityTarget()).toBe(prod);
  expect(j27ChairsRecommendationEnabled()).toBe(false);
  process.env.WORKBENCH_PRODUCTION_SCHEMA_READY = 'off';
  expect(j27IntegrityTarget()).toBeNull();
  process.env.WORKBENCH_PRODUCTION_SCHEMA_READY = 'on';
  for (const mode of ['off', 'simulate', 'true']) {
    process.env.AUTOMATIC_INTEGRITY_SCREENING = mode;
    expect(j27IntegrityTarget()).toBeNull();
  }
});

const eligible = (row, target = prod) => {
  getById.mockResolvedValue(row);
  return confirmJ27IntegrityEligibility({ request_id: id, target_host: target });
};
test.each([
  [ordinary, true], [{ ...ordinary, wmkf_phaseistatus: 100000003 }, true], [synthetic, true],
  [{ ...ordinary, cycle: 'J26' }, false], [{ ...ordinary, wmkf_phaseistatus: 707510006 }, false],
  [{ ...ordinary, wmkf_istestrequest: true }, false], [{ cycle: 'J27', wmkf_phaseistatus: 707510005 }, false],
])('worker classifies the fresh Production projection %#', async (row, expected) => {
  expect(await eligible(row)).toBe(expected);
  const fields = getById.mock.calls[0][1].select.split(',');
  expect(fields).toEqual(expect.arrayContaining(['wmkf_istestrequest', 'wmkf_testcreationrunid']));
  expect(sql).not.toHaveBeenCalled();
});

test.each([true, false])('sandbox synthetic eligibility follows the ready Factory binding (%s)', async ready => {
  sql.mockResolvedValue({ rows: ready ? [{}] : [] });
  expect(await eligible(synthetic, sandbox)).toBe(ready);
  expect(sql.mock.calls[0].slice(1)).toEqual([runId, id, sandbox]);
});

test('Preview simulation admits only the configured pair to simulation', async () => {
  Object.assign(process.env, { VERCEL_ENV: 'preview', DYNAMICS_URL: 'https://' + sandbox,
    AUTOMATIC_INTEGRITY_SCREENING: 'simulate', INITIAL_RATIONALE_SCHEMA_READY: 'on',
    CHAIRS_RECOMMENDATION_ENABLED: 'on', TEST_REQUEST_ISOLATION: 'on', INTEGRITY_SIMULATION_REQUEST_IDS: id + ',' + runId });
  expect(j27IntegrityTarget()).toBe(sandbox);
  expect(await eligible({ cycle: 'J27', wmkf_phaseistatus: 707510005 }, sandbox)).toBe(true);
  process.env.INTEGRITY_SIMULATION_REQUEST_IDS = id;
  expect(j27IntegrityTarget()).toBeNull();
});

test('a real flagged screen reaches the lead PD alert and the read model', async () => {
  const records = [ordinary, { ...synthetic, akoya_requestid: runId },
    { ...ordinary, akoya_requestid: lead, wmkf_istestrequest: true }, { akoya_requestid: lead, cycle: 'J27' }];
  sql.mockResolvedValueOnce({ rows: records.map(row => ({ request_id: row.akoya_requestid })) });
  findByIds.mockResolvedValue({ records });
  const alerts = await listJ27IntegrityAlerts(lead);
  expect(alerts.map(row => row.requestId)).toEqual([id, runId]);
  const { filter, select } = findByIds.mock.calls[0][1];
  expect(filter).toContain('_wmkf_programdirector_value eq ' + lead);
  expect(select.split(',')).toEqual(expect.arrayContaining(['wmkf_istestrequest', 'wmkf_testcreationrunid']));

  sql.mockResolvedValueOnce({ rows: [{ request_id: id, results: [{ hasConcerns: true }],
    job_target_host: prod, automated: true, reviewed: false }] });
  const states = await readLatestIntegrityStates(j27IntegrityTarget(), [alerts[0].requestId]);
  expect(states.get(id)).toEqual({ status: 'present', latest: { flagged: true, reviewed: false, provenance: 'automated' } });
});

test('reservation without a visible winner fails closed in one statement', async () => {
  sql.mockResolvedValue({ rows: [] });
  expect(await reserveJ27IntegrityScreen({ target: prod, requestId: id, profileId: 1, version: 'new' }))
    .toEqual({ outcome: 'unknown', version: null });
  expect(sql).toHaveBeenCalledTimes(1);
});
