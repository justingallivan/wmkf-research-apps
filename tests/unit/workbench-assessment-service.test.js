/** @jest-environment node */
import { createHash } from 'crypto';
import { getAssessment, saveAssessment, assessmentStatus } from '../../lib/services/workbench/assessment-service';
import { getById, updateById } from '../../lib/dataverse/adapters/grant-request';
import { getReasonMetadata } from '../../lib/services/workbench/not-scored-reason-service';
import { getUserRole } from '../../lib/utils/auth';
import { sql } from '@vercel/postgres';
import { TRIAGE_REASONS, OTHER_TRIAGE_REASON } from '../../shared/config/triageReasons';
jest.mock('@vercel/postgres', () => ({ sql: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ getById: jest.fn(), updateById: jest.fn() }));
jest.mock('../../lib/services/workbench/not-scored-reason-service', () => ({ getReasonMetadata: jest.fn() }));
jest.mock('../../lib/utils/auth', () => ({ getUserRole: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({ linkedCycleCode: r => r.cycleCode, linkedCycleExpand: () => 'cycle' }));

const UNSET = null; const SCORED = 100000004; const NOT_SCORED = 100000005;
const CHAIRS_YES = 707510005; const CHAIRS_NO = 707510006;
const row = { akoya_requestid: 'request', cycleCode: 'J27', _etag: 'W/"1"', wmkf_phaseistatus: NOT_SCORED,
  _wmkf_programdirector_value: 'lead', wmkf_initialassessmentrationale: 'Saved rationale', wmkf_declinereason: 682090000, wmkf_denialnotes: 'Existing notes' };
const input = () => ({ requestId: 'request', reason: 682090001, version: row._etag, actor: 'lead', profileId: 'profile', beforeWrite: jest.fn() });
const previousUrl = process.env.DYNAMICS_URL;
beforeEach(() => {
  jest.resetAllMocks(); getById.mockResolvedValue(row); getUserRole.mockResolvedValue('staff');
  getReasonMetadata.mockResolvedValue({ options: TRIAGE_REASONS.map(o => ({ ...o, available: true })), maxLength: 2000 });
  sql.mockResolvedValue({ rows: [] });
  process.env.DYNAMICS_URL = 'https://wmkf.crm.dynamics.com';
});
afterAll(() => { if (previousUrl === undefined) delete process.env.DYNAMICS_URL; else process.env.DYNAMICS_URL = previousUrl; });

describe('getAssessment', () => {
  it('preloads both saved branches in one request read', async () => {
    expect(await getAssessment('request')).toMatchObject({ rationale: 'Saved rationale', notes: 'Existing notes', reason: 682090000,
      status: 'not-scored', rationaleEditable: false, reasonEditable: true });
    expect(getById).toHaveBeenCalledTimes(1);
  });
  it.each([
    [UNSET, 'unset', false, false], [100000000, 'unset', false, false], [SCORED, 'scored', true, false],
    [NOT_SCORED, 'not-scored', false, true], [CHAIRS_YES, 'chairs-yes', true, false], [CHAIRS_NO, 'chairs-no', true, true],
    [100000003, 'invited', true, false], [100000001, 'unmapped', false, false], [100000002, 'not-invited', true, false], [999, 'unmapped', false, false],
  ])('status %s reads as %s (rationale %s, reason %s)', async (status, name, rationaleEditable, reasonEditable) => {
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: status });
    expect(await getAssessment('request')).toMatchObject({ status: name, rationaleEditable, reasonEditable });
    expect(assessmentStatus(status)).toBe(name);
  });
  it('dates the status from the latest close on this host, only if it wrote that status', async () => {
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: SCORED });
    sql.mockResolvedValue({ rows: [{ settled_at: new Date('2026-12-10T01:30:00Z'), written_status: SCORED }] });
    expect(await getAssessment('request')).toMatchObject({ closedAt: '2026-12-10T01:30:00.000Z' });
    const [strings, host, requestId] = sql.mock.calls[0];
    expect([host, requestId]).toEqual(['wmkf.crm.dynamics.com', 'request']);
    expect(strings.join('?')).toMatch(/written_status IS NOT NULL\s+ORDER BY i\.settled_at DESC LIMIT 1/);
    // The latest close wrote something else (the status was restored by hand since): no date.
    sql.mockResolvedValue({ rows: [{ settled_at: new Date('2026-12-20T01:30:00Z'), written_status: CHAIRS_YES }] });
    expect(await getAssessment('request')).toMatchObject({ closedAt: null });
  });
  it('has no date when no close wrote the status, when unset, or when the close log cannot be read', async () => {
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: SCORED });
    expect(await getAssessment('request')).toMatchObject({ closedAt: null });
    sql.mockRejectedValue(new Error('down'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await getAssessment('request')).toMatchObject({ status: 'scored', closedAt: null });
    sql.mockClear();
    sql.mockResolvedValue({ rows: [] });
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: UNSET });
    expect(await getAssessment('request')).toMatchObject({ closedAt: null });
    expect(sql).toHaveBeenCalledTimes(1);
    expect(sql.mock.calls[0][0].join('?')).toContain('workbench_field_saves');
  });
});

describe('saveAssessment never writes the status (slice 2b, Q9)', () => {
  it.each([UNSET, SCORED, NOT_SCORED, CHAIRS_YES, CHAIRS_NO])('refuses a superuser decision at status %s', async status => {
    getUserRole.mockResolvedValue('superuser');
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: status });
    for (const decision of ['yes', 'no']) {
      await expect(saveAssessment({ ...input(), decision })).rejects.toMatchObject({ httpStatus: 400 });
    }
    expect(updateById).not.toHaveBeenCalled();
  });
  it.each([UNSET, SCORED, NOT_SCORED, CHAIRS_YES, CHAIRS_NO])('no allowed save at status %s carries the status field', async status => {
    getUserRole.mockResolvedValue('superuser');
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: status });
    await saveAssessment({ ...input(), reason: undefined, rationale: 'Revised' }).catch(() => {});
    await saveAssessment(input()).catch(() => {});
    for (const [, patch] of updateById.mock.calls) expect(patch).not.toHaveProperty('wmkf_phaseistatus');
  });
});

describe('saveAssessment by status', () => {
  it('refuses an empty save', async () => {
    await expect(saveAssessment({ ...input(), reason: undefined })).rejects.toMatchObject({ httpStatus: 400 });
  });
  it.each([UNSET, SCORED, CHAIRS_YES])('refuses a reason at status %s as a status change, without a write', async status => {
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: status });
    await expect(saveAssessment(input())).rejects.toMatchObject({ httpStatus: 409, code: 'status_changed' });
    expect(updateById).not.toHaveBeenCalled();
  });
  it.each([UNSET, NOT_SCORED])('refuses a rationale at status %s as a status change, without a write', async status => {
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: status });
    await expect(saveAssessment({ ...input(), reason: undefined, rationale: 'Revised' })).rejects.toMatchObject({ httpStatus: 409, code: 'status_changed' });
    expect(updateById).not.toHaveBeenCalled();
  });
  it('lets staff save a Not Scored reason in one conditional write, preserving both text fields', async () => {
    const args = { ...input(), actor: 'other-staff' }; await expect(saveAssessment(args)).resolves.toEqual({ success: true, changed: true });
    expect(updateById).toHaveBeenCalledWith('request', { wmkf_declinereason: 682090001 }, { ifMatch: row._etag, actingUserSystemId: 'other-staff', noFallback: true });
    expect(args.beforeWrite).toHaveBeenCalledTimes(1);
  });
  it('saves a Recommended Do Not Invite reason with Other notes (Q7)', async () => {
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: CHAIRS_NO });
    await saveAssessment({ ...input(), reason: OTHER_TRIAGE_REASON, notes: ' New notes\n' });
    expect(updateById.mock.calls[0][1]).toEqual({ wmkf_declinereason: OTHER_TRIAGE_REASON, wmkf_denialnotes: ' New notes\n' });
  });
  it('saves the rationale and reason together on Recommended Do Not Invite', async () => {
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: CHAIRS_NO });
    await saveAssessment({ ...input(), rationale: ' Revised ' });
    expect(updateById.mock.calls[0][1]).toEqual({ wmkf_initialassessmentrationale: 'Revised', wmkf_declinereason: 682090001 });
  });
  it.each([SCORED, CHAIRS_YES])('lets the lead PD edit the rationale at status %s without touching the status', async status => {
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: status });
    await saveAssessment({ ...input(), reason: undefined, rationale: 'Revised' });
    expect(updateById.mock.calls[0][1]).toEqual({ wmkf_initialassessmentrationale: 'Revised' });
  });
  it('refuses another staff member editing the rationale; a superuser may (owner, 2026-11-29)', async () => {
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: SCORED });
    const edit = { ...input(), actor: 'staff', reason: undefined, rationale: 'Revised' };
    await expect(saveAssessment(edit)).rejects.toMatchObject({ httpStatus: 403 });
    expect(updateById).not.toHaveBeenCalled();
    getUserRole.mockResolvedValue('superuser');
    await saveAssessment(edit);
    expect(updateById.mock.calls[0][1]).toEqual({ wmkf_initialassessmentrationale: 'Revised' });
  });
  it('lets another staff member save an unchanged rationale (no write, no refusal)', async () => {
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: SCORED });
    await saveAssessment({ ...input(), actor: 'staff', reason: undefined, rationale: ' Saved rationale ' });
    expect(updateById).not.toHaveBeenCalled();
  });
  it.each([
    ['unavailable reason', { reason: 42 }], ['stale version', { version: 'W/"0"' }],
    ['notes on standard reason', { notes: 'erase' }],
    ['blank Other', { reason: OTHER_TRIAGE_REASON, notes: ' ' }], ['oversize Other', { reason: OTHER_TRIAGE_REASON, notes: 'a'.repeat(2001) }],
  ])('rejects %s without any write', async (_name, overrides) => {
    await expect(saveAssessment({ ...input(), ...overrides })).rejects.toThrow(); expect(updateById).not.toHaveBeenCalled();
  });
  it('rejects an oversize rationale without any write', async () => {
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: SCORED });
    await expect(saveAssessment({ ...input(), reason: undefined, rationale: 'a'.repeat(10001) })).rejects.toMatchObject({ httpStatus: 400 });
    expect(updateById).not.toHaveBeenCalled();
  });
  it('respects the admission recheck and ETag race', async () => {
    await expect(saveAssessment({ ...input(), beforeWrite: async () => { throw new Error('Admission changed'); } })).rejects.toThrow('Admission');
    expect(updateById).not.toHaveBeenCalled();
    updateById.mockRejectedValue({ status: 412 });
    await expect(saveAssessment(input())).rejects.toMatchObject({ httpStatus: 409, code: 'version_changed' }); expect(updateById).toHaveBeenCalledTimes(1);
  });
  it('does not write an identical assessment again', async () => {
    await expect(saveAssessment({ ...input(), reason: row.wmkf_declinereason })).resolves.toEqual({ success: true, changed: false }); expect(updateById).not.toHaveBeenCalled();
  });
});

it('dates a partial PATCH using the complete normalized tuple, including hidden notes', async () => {
  const savedAt = '2026-12-10T01:30:00.000Z';
  const original = { ...row, wmkf_initialassessmentrationale: ' Saved rationale ', wmkf_denialnotes: ' Existing notes ' };
  getById.mockResolvedValue(original);
  expect((await getAssessment('request')).savedAt).toBeNull();
  sql.mockClear();
  expect(await saveAssessment(input())).toEqual({ success: true, changed: true });
  expect(updateById.mock.calls[0][1]).toEqual({ wmkf_declinereason: input().reason });
  const hash = createHash('sha256').update(JSON.stringify(['Saved rationale', input().reason, original.wmkf_denialnotes])).digest('hex');
  expect(sql.mock.calls[0].slice(1)).toEqual(['wmkf.crm.dynamics.com', 'request', 'assessment', 'lead', hash]);
  expect(sql.mock.calls[0][0].join('?')).toMatch(/WHERE workbench_field_saves.saved_at <= EXCLUDED.saved_at/);
  sql.mockResolvedValue({ rows: [{ saved_at: savedAt, value_hash: hash }] });
  expect((await getAssessment('request')).savedAt).toBeNull();
  getById.mockResolvedValue({ ...original, wmkf_declinereason: input().reason });
  expect((await getAssessment('request')).savedAt).toBe(savedAt);
  sql.mockClear();
  expect(await saveAssessment(input())).toEqual({ success: true, changed: false });
  expect(sql).not.toHaveBeenCalled();
});

it('keeps a successful assessment PATCH when ledger host resolution fails', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  delete process.env.DYNAMICS_URL;
  expect(await saveAssessment(input())).toEqual({ success: true, changed: true });
  expect((await getAssessment('request')).savedAt).toBeNull();
  expect(sql).not.toHaveBeenCalled();
  expect(log).toHaveBeenCalledTimes(2);
  log.mockRestore();
});
