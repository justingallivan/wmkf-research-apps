/**
 * @jest-environment node
 *
 * Ask model PR 1: readJ27IntegrityDetails partitions. A broken simulation store
 * marks only the simulated requests unavailable; ordinary requests still read.
 * (The SQL itself runs against real Postgres in tests/integration/j27-integrity-details.pg.test.js.)
 */
const SIM = 'aaaaaaaa-0000-4000-8000-00000000000a';
const ORD = 'bbbbbbbb-0000-4000-8000-00000000000b';
const appSql = jest.fn(async () => ({ rows: [{ request_id: ORD, job_state: 'queued', latest_decision: 'hold' }] }));
jest.mock('@vercel/postgres', () => ({ sql: (...a) => appSql(...a) }));
jest.mock('../../lib/services/workbench/j27-integrity-simulation', () => ({
  getJ27IntegritySimulationSql: () => { throw new Error('The isolated Preview screening database is unavailable'); },
}));
jest.mock('../../lib/utils/j27-integrity-readiness', () => ({
  ...jest.requireActual('../../lib/utils/j27-integrity-readiness'),
  j27IntegrityTarget: () => 'local.invalid',
  isJ27IntegritySimulationRequest: (id) => String(id).toLowerCase() === 'aaaaaaaa-0000-4000-8000-00000000000a',
}));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ findByIds: jest.fn(), getById: jest.fn() }));

import { readJ27IntegrityDetails } from '../../lib/services/workbench/j27-integrity-jobs';

test('a throwing simulation store fails only its own partition', async () => {
  const details = await readJ27IntegrityDetails('local.invalid', [ORD, SIM]);
  expect(details.get(ORD)).toEqual({ status: 'present', jobState: 'queued', latestDecision: 'hold' });
  expect(details.get(SIM)).toEqual({ status: 'unavailable' });
  expect(appSql).toHaveBeenCalledTimes(1);
});
