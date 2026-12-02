/** @jest-environment node */
/**
 * lib/services/workbench/triage-recommendation-service — J27 lead PD triage
 * recommendations (D83 slice 1): Postgres working state, lead PD only.
 */
import { sql } from '@vercel/postgres';
import { getById } from '../../lib/dataverse/adapters/grant-request';
import {
  getTriageRecommendation, saveTriageRecommendation, listLeadRecommendations, listRecommendationsByRequest,
} from '../../lib/services/workbench/triage-recommendation-service';
import { OTHER_TRIAGE_REASON } from '../../shared/config/triageReasons';
import { DATAVERSE_RECORD_NOT_FOUND_CODE } from '../../lib/dataverse/core/errors';
import { TRIAGE_RECOMMENDATION_REASONS } from '../../shared/config/triageRecommendationReasons';

jest.mock('@vercel/postgres', () => {
  const sql = jest.fn();
  sql.query = jest.fn();
  return { sql };
});
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ getById: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({
  linkedCycleCode: (row) => row?.cycleCode,
  linkedCycleExpand: () => 'cycle',
}));

const requestId = '11111111-1111-4111-8111-111111111111';
const lead = 'AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE';
const other = '22222222-2222-4222-8222-222222222222';
const row = { akoya_requestid: requestId, cycleCode: 'J27', _wmkf_programdirector_value: lead };
const STANDARD_REASON = 682090001;

/** The values bound into a tagged-template call. */
const bound = (call) => call.slice(1);
const insertCalls = () => sql.mock.calls.filter(([strings]) => strings.join('?').includes('INSERT INTO triage_recommendations'));

beforeEach(() => {
  jest.resetAllMocks();
  getById.mockResolvedValue(row);
  sql.mockImplementation(async (strings) => (strings.join('?').includes('SELECT')
    ? { rows: [{ recommendation: 'save', reason: null, notes: null, updated_at: '2026-12-02T00:00:00Z' }] }
    : { rows: [] }));
});

describe('saveTriageRecommendation', () => {
  test('the lead PD (any case) saves Save for now with no reason or notes', async () => {
    const saved = await saveTriageRecommendation({ requestId, actor: lead.toLowerCase(), recommendation: 'save' });
    expect(insertCalls()).toHaveLength(1);
    expect(bound(insertCalls()[0])).toEqual([requestId, lead.toLowerCase(), 'save', null, null]);
    expect(saved).toEqual({ recommendation: 'save', reason: null, notes: '', updatedAt: '2026-12-02T00:00:00Z' });
  });

  test('the lead PD saves Triage with a standard reason; notes are not stored', async () => {
    await saveTriageRecommendation({ requestId, actor: lead, recommendation: 'triage', reason: STANDARD_REASON, notes: '' });
    expect(bound(insertCalls()[0])).toEqual([requestId, lead.toLowerCase(), 'triage', STANDARD_REASON, null]);
  });

  test('Triage with Other stores the explanation trimmed', async () => {
    await saveTriageRecommendation({ requestId, actor: lead, recommendation: 'triage', reason: OTHER_TRIAGE_REASON, notes: '  Overlaps a funded grant.\n' });
    expect(bound(insertCalls()[0])).toEqual([requestId, lead.toLowerCase(), 'triage', OTHER_TRIAGE_REASON, 'Overlaps a funded grant.']);
  });

  test('Other at exactly the length limit is accepted', async () => {
    await saveTriageRecommendation({ requestId, actor: lead, recommendation: 'triage', reason: OTHER_TRIAGE_REASON, notes: 'a'.repeat(2000) });
    expect(insertCalls()).toHaveLength(1);
  });

  test.each([
    ['another PD', other],
    ['a missing actor', null],
  ])('refuses %s with 403 and writes nothing', async (_label, actor) => {
    await expect(saveTriageRecommendation({ requestId, actor, recommendation: 'save' })).rejects.toMatchObject({ httpStatus: 403 });
    expect(insertCalls()).toHaveLength(0);
  });

  test('a request with no lead PD refuses everyone with 403', async () => {
    getById.mockResolvedValue({ ...row, _wmkf_programdirector_value: null });
    await expect(saveTriageRecommendation({ requestId, actor: lead, recommendation: 'save' })).rejects.toMatchObject({ httpStatus: 403 });
    expect(insertCalls()).toHaveLength(0);
  });

  test.each([
    ['an earlier cycle', { cycleCode: 'D26' }],
    ['no cycle', { cycleCode: null }],
    ['a missing request', { akoya_requestid: null }],
  ])('returns 404 for %s', async (_label, override) => {
    getById.mockResolvedValue({ ...row, ...override });
    await expect(saveTriageRecommendation({ requestId, actor: lead, recommendation: 'save' })).rejects.toMatchObject({ httpStatus: 404 });
    expect(insertCalls()).toHaveLength(0);
  });

  test('a Dataverse not-found reads as 404', async () => {
    getById.mockRejectedValue({ serviceName: 'dataverse', status: 404, dataverseCode: DATAVERSE_RECORD_NOT_FOUND_CODE });
    await expect(saveTriageRecommendation({ requestId, actor: lead, recommendation: 'save' })).rejects.toMatchObject({ httpStatus: 404 });
  });

  test.each([
    ['an unknown recommendation', { recommendation: 'maybe' }],
    ['Save with a reason', { recommendation: 'save', reason: STANDARD_REASON }],
    ['Save with notes', { recommendation: 'save', notes: 'why' }],
    ['Triage without a reason', { recommendation: 'triage' }],
    ['Triage with an unknown reason', { recommendation: 'triage', reason: 42 }],
    ['Triage with a reason not offered for recommendations', { recommendation: 'triage', reason: 682090003 }],
    ['notes on a standard reason', { recommendation: 'triage', reason: STANDARD_REASON, notes: 'why' }],
    ['blank Other', { recommendation: 'triage', reason: OTHER_TRIAGE_REASON, notes: '   ' }],
    ['missing Other notes', { recommendation: 'triage', reason: OTHER_TRIAGE_REASON }],
    ['oversize Other', { recommendation: 'triage', reason: OTHER_TRIAGE_REASON, notes: 'a'.repeat(2001) }],
  ])('rejects %s with 400 before any read or write', async (_label, input) => {
    await expect(saveTriageRecommendation({ requestId, actor: lead, ...input })).rejects.toMatchObject({ httpStatus: 400 });
    expect(getById).not.toHaveBeenCalled();
    expect(sql).not.toHaveBeenCalled();
  });

  test('the reasons offered are the five recommendation reasons, ending with Other', () => {
    expect(TRIAGE_RECOMMENDATION_REASONS).toHaveLength(5);
    expect(TRIAGE_RECOMMENDATION_REASONS.at(-1).value).toBe(OTHER_TRIAGE_REASON);
  });
});

describe('getTriageRecommendation', () => {
  test('the lead PD can recommend and reads the lead row', async () => {
    const result = await getTriageRecommendation({ requestId, actor: lead.toLowerCase() });
    expect(result).toMatchObject({ hasLeadPd: true, canRecommend: true, notesMaxLength: 2000, reasons: TRIAGE_RECOMMENDATION_REASONS });
    expect(result.recommendation).toMatchObject({ recommendation: 'save' });
    expect(bound(sql.mock.calls[0])).toEqual([requestId, lead.toLowerCase()]);
  });

  test('another PD or a null actor reads the lead recommendation but cannot recommend', async () => {
    expect(await getTriageRecommendation({ requestId, actor: other })).toMatchObject({ canRecommend: false, recommendation: { recommendation: 'save' } });
    expect(await getTriageRecommendation({ requestId, actor: null })).toMatchObject({ canRecommend: false });
  });

  test('no lead PD: nothing to read', async () => {
    getById.mockResolvedValue({ ...row, _wmkf_programdirector_value: null });
    expect(await getTriageRecommendation({ requestId, actor: lead })).toMatchObject({ hasLeadPd: false, canRecommend: false, recommendation: null });
    expect(sql).not.toHaveBeenCalled();
  });

  test('a non-J27 request is 404', async () => {
    getById.mockResolvedValue({ ...row, cycleCode: 'D26' });
    await expect(getTriageRecommendation({ requestId, actor: lead })).rejects.toMatchObject({ httpStatus: 404 });
  });
});

describe('batch reads', () => {
  test('listRecommendationsByRequest groups by request then PD, lower-casing ids, in one query', async () => {
    const reqUpper = requestId.toUpperCase();
    const second = '33333333-3333-4333-8333-333333333333';
    sql.query.mockResolvedValue({ rows: [
      { request_id: reqUpper, pd_systemuser_id: lead, recommendation: 'triage', reason: String(STANDARD_REASON), notes: null, updated_at: 't1' },
      { request_id: requestId, pd_systemuser_id: other, recommendation: 'save', reason: null, notes: null, updated_at: 't2' },
      { request_id: second, pd_systemuser_id: lead, recommendation: 'save', reason: null, notes: null, updated_at: 't3' },
    ] });
    const result = await listRecommendationsByRequest([reqUpper, requestId, second, null]);
    expect(sql.query).toHaveBeenCalledTimes(1);
    expect(sql.query.mock.calls[0][1]).toEqual([[requestId, second]]);
    expect([...result.keys()]).toEqual([requestId, second]);
    expect(result.get(requestId).get(lead.toLowerCase())).toEqual({ recommendation: 'triage', reason: STANDARD_REASON, notes: '', updatedAt: 't1' });
    expect(result.get(requestId).get(other).recommendation).toBe('save');
    expect(result.get(second).size).toBe(1);
  });

  test('listRecommendationsByRequest with no ids skips the query', async () => {
    expect((await listRecommendationsByRequest([])).size).toBe(0);
    expect(sql.query).not.toHaveBeenCalled();
  });

  test('listLeadRecommendations pairs request and lead ids, lower-cased, skipping rows without a lead', async () => {
    sql.query.mockResolvedValue({ rows: [{ request_id: requestId.toUpperCase(), recommendation: 'save', reason: null, notes: null, updated_at: 't' }] });
    const result = await listLeadRecommendations([
      { requestId: requestId.toUpperCase(), leadPdId: lead }, { requestId: other, leadPdId: null },
    ]);
    expect(sql.query.mock.calls[0][1]).toEqual([[requestId], [lead.toLowerCase()]]);
    expect(result.get(requestId)).toMatchObject({ recommendation: 'save' });
  });
});
