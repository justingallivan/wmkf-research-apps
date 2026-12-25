/**
 * Phase 0.7 coverage for the applicant-disposition guard on the
 * wmkf_appreviewersuggestion adapter.
 *
 * - notExcludedFilter() is null-safe (keeps null-disposition rows, the normal
 *   case) — a bare `ne` would drop them because Dataverse omits rows whose
 *   filter evaluates to null.
 * - findById is the action chokepoint: it THROWS on an applicant-excluded row
 *   so the email/token/complete paths can't act on a reviewer the applicant
 *   asked us not to use.
 * - list readers (findByRequest) carry the disposition guard in their filter.
 * - upsert never silently converts an excluded row into a selected candidate.
 *
 * @jest-environment node
 */

import { jest } from '@jest/globals';
import { DynamicsService } from '../../lib/services/dynamics-service.js';
import * as suggestionAdapter from '../../lib/dataverse/adapters/reviewer-suggestion.js';

const {
  notExcludedFilter,
  selectedAndNotRevokedFilter,
  isExcluded,
  findById,
  getForEmailReconcile,
  findByRequest,
  findApplicantRecommendedByRequest,
  upsert,
  updateLifecycle,
  selectIfUnengaged,
  ensureApplicantRecommended,
  dismissDeclineReferral,
  restore,
  APPLICANT_DISPOSITION_EXCLUDED,
  APPLICANT_DISPOSITION_MAP,
  RESPONSE_TYPE_MAP,
  REVIEW_STATUS_MAP,
  HONORARIUM_ELIGIBILITY_MAP,
} = suggestionAdapter;

const REVIEW_STATUS_COMPLETE = 100000004;

const REQUEST_ID = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const PR_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const SUGGESTION_ID = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

function createError(message, status) {
  const error = new Error(message);
  if (status !== undefined) error.status = status;
  return error;
}

const CREATE_CONFLICT_ERRORS = [
  ['numeric 409 with neutral message', createError('write conflict', 409)],
  ['numeric 412 with neutral message', createError('write conflict', 412)],
  ['duplicate text without status', createError('Duplicate reviewer request key')],
  ['already-exists text without status', createError('record already exists')],
  ['matching-key text without status', createError('matching key values')],
  ['case-insensitive message with non-conflict status', createError('ALTERNATE KEY collision', 503)],
];

const NON_CONFLICT_CREATE_ERRORS = [
  ['neutral 400', createError('request rejected', 400)],
  ['neutral 403', createError('permission denied', 403)],
  ['neutral 429', createError('throttled', 429)],
  ['neutral 500', createError('server failure', 500)],
  ['no status or message', createError('')],
  ['string 409 status', createError('write conflict', '409')],
  ['string 412 status', createError('write conflict', '412')],
  ['Entity Key text alone', createError('Entity Key conflict', 400)],
  ['Dataverse code text alone', createError('0x80060892', 400)],
];

const ENGAGEMENT_STAMP_RESET_PAYLOAD = {
  wmkf_accepted: false,
  wmkf_declined: false,
  wmkf_responsetype: null,
  wmkf_reviewstatus: null,
  wmkf_externaltokenrevoked: true,
  wmkf_invited: false,
  wmkf_emailsentat: null,
  wmkf_respondremindersentat: null,
  wmkf_remindersentat: null,
  wmkf_remindercount: null,
  wmkf_materialssentat: null,
  wmkf_reviewreceivedat: null,
  wmkf_responsereceivedat: null,
  wmkf_thankyousentat: null,
  wmkf_completedat: null,
  wmkf_honorariumeligibility: null,
  wmkf_withdrawnsufficientat: null,
  wmkf_proposalfirstaccessed: null,
  wmkf_reviewduedateoverride: null,
};

function setOrdinaryBindFixture() {
  process.env.SYNTHETIC_REVIEWER_ISOLATION = 'on';
  DynamicsService.getRecord.mockResolvedValue({
    wmkf_potentialreviewersid: PR_ID,
    wmkf_issyntheticreviewer: false,
    statecode: 0,
  });
}

let original;
beforeEach(() => {
  original = {
    queryRecords: DynamicsService.queryRecords,
    getRecord: DynamicsService.getRecord,
    createRecord: DynamicsService.createRecord,
    updateRecord: DynamicsService.updateRecord,
  };
  DynamicsService.queryRecords = jest.fn().mockResolvedValue({ records: [] });
  DynamicsService.getRecord = jest.fn().mockResolvedValue(null);
  DynamicsService.createRecord = jest.fn().mockResolvedValue({ wmkf_appreviewersuggestionid: SUGGESTION_ID });
  DynamicsService.updateRecord = jest.fn().mockResolvedValue({});
});
afterEach(() => {
  delete process.env.SYNTHETIC_REVIEWER_ISOLATION;
  DynamicsService.queryRecords = original.queryRecords;
  DynamicsService.getRecord = original.getRecord;
  DynamicsService.createRecord = original.createRecord;
  DynamicsService.updateRecord = original.updateRecord;
});

describe('disposition optionset + helpers', () => {
  test('excluded value is 100000001 and distinct from recommended', () => {
    expect(APPLICANT_DISPOSITION_MAP.recommended).toBe(100000000);
    expect(APPLICANT_DISPOSITION_EXCLUDED).toBe(100000001);
  });

  test('notExcludedFilter is null-safe — keeps null-disposition rows', () => {
    const f = notExcludedFilter();
    // Must OR in `eq null` so the common (null) case is not dropped by Dataverse
    // three-valued filter logic.
    expect(f).toBe('(wmkf_applicantdisposition eq null or wmkf_applicantdisposition ne 100000001)');
    expect(f).toContain('eq null or');
  });

  test('isExcluded reflects the excluded optionset value only', () => {
    expect(isExcluded({ wmkf_applicantdisposition: 100000001 })).toBe(true);
    expect(isExcluded({ wmkf_applicantdisposition: 100000000 })).toBe(false);
    expect(isExcluded({ wmkf_applicantdisposition: null })).toBe(false);
    expect(isExcluded({})).toBe(false);
    expect(isExcluded(null)).toBe(false);
  });

  test('selectedAndNotRevokedFilter is null-safe — requires selected, keeps never-revoked (null) rows (T2)', () => {
    const f = selectedAndNotRevokedFilter();
    expect(f).toBe('wmkf_selected eq true and (wmkf_externaltokenrevoked eq false or wmkf_externaltokenrevoked eq null)');
    // Must OR in `eq null` so the common (never-revoked) case is not dropped by
    // Dataverse three-valued filter logic — a bare `ne true` would disable the sweep.
    expect(f).toContain('eq false or wmkf_externaltokenrevoked eq null');
    expect(f).not.toMatch(/wmkf_externaltokenrevoked\s+ne\s+true/);
  });
});

describe('decline-referral dismissal', () => {
  test('preserves the original text behind an ETag-guarded resolved marker', async () => {
    DynamicsService.getRecord.mockResolvedValue({
      _etag: 'W/"7"',
      _wmkf_request_value: REQUEST_ID,
      wmkf_declined: true,
      wmkf_declinereferral: 'Ada Lovelace, Example University',
    });

    const result = await dismissDeclineReferral({
      suggestionId: SUGGESTION_ID,
      requestId: REQUEST_ID,
      referralVersion: 'legacy:Ada Lovelace, Example University',
    }, { actingUserSystemId: 'user-1' });

    expect(result).toEqual({ dismissed: true, alreadyDismissed: false });
    expect(DynamicsService.updateRecord).toHaveBeenCalledWith(
      'wmkf_appreviewersuggestions',
      SUGGESTION_ID,
      { wmkf_declinereferral: 'wmkf-referral-resolved:v1:Ada Lovelace, Example University' },
      { actingUserSystemId: 'user-1', ifMatch: 'W/"7"' },
    );
  });

  test('marks one structured row resolved behind the same ETag guard', async () => {
    const stored = 'wmkf-referrals:v1:[{"n":"Ada Lovelace"},{"n":"Grace Hopper"}]';
    DynamicsService.getRecord.mockResolvedValue({
      _etag: 'W/"12"',
      _wmkf_request_value: REQUEST_ID,
      wmkf_declined: true,
      wmkf_declinereferral: stored,
    });

    const result = await dismissDeclineReferral({
      suggestionId: SUGGESTION_ID,
      requestId: REQUEST_ID,
      referralIndex: 1,
      referralVersion: 'structured:[{"n":"Ada Lovelace"},{"n":"Grace Hopper"}]',
    }, { actingUserSystemId: 'user-1' });

    expect(result).toEqual({ dismissed: true, alreadyDismissed: false });
    expect(DynamicsService.updateRecord).toHaveBeenCalledWith(
      'wmkf_appreviewersuggestions',
      SUGGESTION_ID,
      { wmkf_declinereferral: 'wmkf-referrals:r2:[{"n":"Ada Lovelace"},{"n":"Grace Hopper"}]' },
      { actingUserSystemId: 'user-1', ifMatch: 'W/"12"' },
    );
  });

  test('structured dismissal is idempotent for the exact row', async () => {
    DynamicsService.getRecord.mockResolvedValue({
      _etag: 'W/"13"',
      _wmkf_request_value: REQUEST_ID,
      wmkf_declined: true,
      wmkf_declinereferral: 'wmkf-referrals:r2:[{"n":"Ada Lovelace"},{"n":"Grace Hopper"}]',
    });

    await expect(dismissDeclineReferral({
      suggestionId: SUGGESTION_ID,
      requestId: REQUEST_ID,
      referralIndex: 1,
      referralVersion: 'structured:[{"n":"Ada Lovelace"},{"n":"Grace Hopper"}]',
    })).resolves.toEqual({ dismissed: true, alreadyDismissed: true });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('is idempotent and refuses a referral from another request', async () => {
    DynamicsService.getRecord.mockResolvedValueOnce({
      _etag: 'W/"8"',
      _wmkf_request_value: REQUEST_ID,
      wmkf_declined: true,
      wmkf_declinereferral: 'wmkf-referral-resolved:v1:Ada Lovelace',
    });
    await expect(dismissDeclineReferral({
      suggestionId: SUGGESTION_ID,
      requestId: REQUEST_ID,
      referralVersion: 'legacy:Ada Lovelace',
    })).resolves.toEqual({ dismissed: true, alreadyDismissed: true });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();

    DynamicsService.getRecord.mockResolvedValueOnce({
      _etag: 'W/"9"',
      _wmkf_request_value: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      wmkf_declined: true,
      wmkf_declinereferral: 'Ada Lovelace',
    });
    await expect(dismissDeclineReferral({
      suggestionId: SUGGESTION_ID,
      requestId: REQUEST_ID,
      referralVersion: 'legacy:Ada Lovelace',
    })).rejects.toMatchObject({ code: 'decline_referral_request_mismatch', status: 409 });
  });

  test('rejects structured rows and retries one ETag race with a fresh read', async () => {
    DynamicsService.getRecord.mockResolvedValueOnce({
      _etag: 'W/"9"',
      _wmkf_request_value: REQUEST_ID,
      wmkf_declined: true,
      wmkf_declinereferral: 'wmkf-referrals:v1:[{"n":"Ada Lovelace"}]',
    });
    await expect(dismissDeclineReferral({
      suggestionId: SUGGESTION_ID,
      requestId: REQUEST_ID,
      referralVersion: 'structured:[{"n":"Ada Lovelace"}]',
    })).rejects.toMatchObject({ code: 'structured_decline_referral_not_dismissible', status: 409 });

    DynamicsService.getRecord
      .mockResolvedValueOnce({
        _etag: 'W/"10"',
        _wmkf_request_value: REQUEST_ID,
        wmkf_declined: true,
        wmkf_declinereferral: 'Grace Hopper',
      })
      .mockResolvedValueOnce({
        _etag: 'W/"11"',
        _wmkf_request_value: REQUEST_ID,
        wmkf_declined: true,
        wmkf_declinereferral: 'Grace Hopper',
      });
    DynamicsService.updateRecord
      .mockRejectedValueOnce(Object.assign(new Error('race'), { status: 412 }))
      .mockResolvedValueOnce({});

    await expect(dismissDeclineReferral({
      suggestionId: SUGGESTION_ID,
      requestId: REQUEST_ID,
      referralVersion: 'legacy:Grace Hopper',
    })).resolves.toEqual({ dismissed: true, alreadyDismissed: false });
    expect(DynamicsService.updateRecord).toHaveBeenLastCalledWith(
      'wmkf_appreviewersuggestions',
      SUGGESTION_ID,
      { wmkf_declinereferral: 'wmkf-referral-resolved:v1:Grace Hopper' },
      { actingUserSystemId: undefined, ifMatch: 'W/"11"' },
    );
  });

  test('rejects a stale dismissal when the submitted referral content changes during an ETag retry', async () => {
    DynamicsService.getRecord
      .mockResolvedValueOnce({
        _etag: 'W/"20"',
        _wmkf_request_value: REQUEST_ID,
        wmkf_declined: true,
        wmkf_declinereferral: 'wmkf-referrals:v1:[{"n":"Ada Lovelace"},{"n":"Grace Hopper"}]',
      })
      .mockResolvedValueOnce({
        _etag: 'W/"21"',
        _wmkf_request_value: REQUEST_ID,
        wmkf_declined: true,
        wmkf_declinereferral: 'wmkf-referrals:v1:[{"n":"Grace Hopper"},{"n":"Ada Lovelace"}]',
      });
    DynamicsService.updateRecord.mockRejectedValueOnce(
      Object.assign(new Error('race'), { status: 412 }),
    );

    await expect(dismissDeclineReferral({
      suggestionId: SUGGESTION_ID,
      requestId: REQUEST_ID,
      referralIndex: 0,
      referralVersion: 'structured:[{"n":"Ada Lovelace"},{"n":"Grace Hopper"}]',
    })).rejects.toMatchObject({ code: 'decline_referral_changed', status: 409 });
    expect(DynamicsService.updateRecord).toHaveBeenCalledTimes(1);
  });

  test('merges a concurrent structured mask-only dismissal during an ETag retry', async () => {
    const payload = '[{"n":"Ada Lovelace"},{"n":"Grace Hopper"}]';
    DynamicsService.getRecord
      .mockResolvedValueOnce({
        _etag: 'W/"30"',
        _wmkf_request_value: REQUEST_ID,
        wmkf_declined: true,
        wmkf_declinereferral: `wmkf-referrals:v1:${payload}`,
      })
      .mockResolvedValueOnce({
        _etag: 'W/"31"',
        _wmkf_request_value: REQUEST_ID,
        wmkf_declined: true,
        wmkf_declinereferral: `wmkf-referrals:r1:${payload}`,
      });
    DynamicsService.updateRecord
      .mockRejectedValueOnce(Object.assign(new Error('race'), { status: 412 }))
      .mockResolvedValueOnce({});

    await expect(dismissDeclineReferral({
      suggestionId: SUGGESTION_ID,
      requestId: REQUEST_ID,
      referralIndex: 1,
      referralVersion: `structured:${payload}`,
    })).resolves.toEqual({ dismissed: true, alreadyDismissed: false });
    expect(DynamicsService.updateRecord).toHaveBeenLastCalledWith(
      'wmkf_appreviewersuggestions',
      SUGGESTION_ID,
      { wmkf_declinereferral: `wmkf-referrals:r3:${payload}` },
      { actingUserSystemId: undefined, ifMatch: 'W/"31"' },
    );
  });
});

// A never-invited, unanswered row: every field the outcome guards read is
// present (null), as a real Dataverse select returns them.
const NEVER_INVITED = Object.freeze({
  wmkf_invited: false, wmkf_emailsentat: null, wmkf_responsetype: null, wmkf_declined: false,
  wmkf_reviewstatus: null, wmkf_reviewreceivedat: null, wmkf_completedat: null,
});

describe('restore scope guard (Codex S285 review High)', () => {
  test('re-selects a genuinely removed row (selected=false, disposition=null), ETag-guarded', async () => {
    DynamicsService.getRecord.mockResolvedValue({
      ...NEVER_INVITED,
      wmkf_selected: false,
      wmkf_applicantdisposition: null,
      _etag: 'W/"42"',
    });
    await restore(SUGGESTION_ID, { actingUserSystemId: 'SYS-1' });
    const patched = DynamicsService.updateRecord.mock.calls.find((c) => c[2] && 'wmkf_selected' in c[2]);
    expect(patched).toBeTruthy();
    expect(patched[2].wmkf_selected).toBe(true);
    // S343 fresh start: the stale engagement stamps are cleared so the restored
    // row can be invited, reminded, reviewed, and thanked from a clean lifecycle.
    expect(patched[2]).toMatchObject(ENGAGEMENT_STAMP_RESET_PAYLOAD);
    // TOCTOU guard: the write is conditional on the row read by the scope check.
    expect(patched[3]).toMatchObject({ ifMatch: 'W/"42"' });
  });

  test('refuses to reset an auto-archived decline: the outcome is kept (decision D)', async () => {
    DynamicsService.getRecord.mockResolvedValue({
      ...NEVER_INVITED,
      wmkf_invited: true,
      wmkf_emailsentat: '2026-07-01T00:00:00Z',
      wmkf_selected: false,
      wmkf_applicantdisposition: APPLICANT_DISPOSITION_MAP.recommended,
      wmkf_declined: true,
      wmkf_responsetype: RESPONSE_TYPE_MAP.declined,
      wmkf_reviewstatus: REVIEW_STATUS_MAP.withdrew,
      _etag: 'W/"43"',
    });

    await expect(restore(SUGGESTION_ID, { actingUserSystemId: 'SYS-1' }))
      .rejects.toMatchObject({ code: 'reinvite_unavailable' });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  // Per-reminder history (reviewer_reminder_events) is scoped to one engagement
  // only because invited rows are never reset; keep these cases
  // (docs/plans/PER_REMINDER_HISTORY_PLAN_2026-11-03.md §3).
  test.each([
    ['invited, never answered (a legacy removal)', { wmkf_invited: true }],
    ['invitation sent stamp only', { wmkf_emailsentat: '2026-07-01T00:00:00Z' }],
    ['no response recorded', { wmkf_responsetype: RESPONSE_TYPE_MAP.no_response }],
    ['no longer needed', { wmkf_responsetype: RESPONSE_TYPE_MAP.withdrawn_sufficient }],
    ['released', { wmkf_reviewstatus: REVIEW_STATUS_MAP.released }],
    ['review received', { wmkf_reviewreceivedat: '2026-08-01T00:00:00Z' }],
  ])('refuses to reset a removed row that was %s', async (_name, change) => {
    DynamicsService.getRecord.mockResolvedValue({
      ...NEVER_INVITED, ...change, wmkf_selected: false, wmkf_applicantdisposition: null, _etag: 'W/"44"',
    });
    await expect(restore(SUGGESTION_ID, {})).rejects.toMatchObject({ code: 'reinvite_unavailable' });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('fails closed when the guard read is missing a field', async () => {
    const { wmkf_emailsentat, ...partial } = NEVER_INVITED;
    DynamicsService.getRecord.mockResolvedValue({ ...partial, wmkf_selected: false, wmkf_applicantdisposition: null, _etag: 'W/"45"' });
    await expect(restore(SUGGESTION_ID, {})).rejects.toThrow(/missing wmkf_emailsentat/);
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('refuses to restore an applicant-recommended row (must use promotion path)', async () => {
    DynamicsService.getRecord.mockResolvedValue({ ...NEVER_INVITED, wmkf_selected: false, wmkf_applicantdisposition: APPLICANT_DISPOSITION_MAP.recommended });
    await expect(restore(SUGGESTION_ID, { actingUserSystemId: 'SYS-1' })).rejects.toThrow(/non-removed|promotion/i);
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('no-op (no PATCH) when the row is already selected', async () => {
    DynamicsService.getRecord.mockResolvedValue({ wmkf_selected: true, wmkf_applicantdisposition: null });
    await restore(SUGGESTION_ID, { actingUserSystemId: 'SYS-1' });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });
});

describe('review due-date override adapter boundary', () => {
  test('rejects a past DateOnly value before any Dataverse read or write', async () => {
    await expect(updateLifecycle(SUGGESTION_ID, {
      reviewDueDateOverride: '2000-01-01',
    })).rejects.toThrow('reviewDueDateOverride must be today or later');
    expect(DynamicsService.getRecord).not.toHaveBeenCalled();
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });
});

describe('findById action chokepoint', () => {
  test('throws on an applicant-excluded row', async () => {
    DynamicsService.getRecord.mockResolvedValue({
      wmkf_appreviewersuggestionid: SUGGESTION_ID,
      wmkf_applicantdisposition: APPLICANT_DISPOSITION_EXCLUDED,
    });
    await expect(findById(SUGGESTION_ID)).rejects.toThrow(/excluded/i);
  });

  test('returns the row for a normal (null-disposition) suggestion', async () => {
    const row = { wmkf_appreviewersuggestionid: SUGGESTION_ID, wmkf_applicantdisposition: null };
    DynamicsService.getRecord.mockResolvedValue(row);
    await expect(findById(SUGGESTION_ID)).resolves.toBe(row);
  });

  test('returns a recommended row (not excluded) without throwing', async () => {
    const row = {
      wmkf_appreviewersuggestionid: SUGGESTION_ID,
      wmkf_applicantdisposition: APPLICANT_DISPOSITION_MAP.recommended,
    };
    DynamicsService.getRecord.mockResolvedValue(row);
    await expect(findById(SUGGESTION_ID)).resolves.toBe(row);
  });

  test('read-only email reconciliation lookup returns applicant-excluded rows for lifecycle handling', async () => {
    const row = {
      wmkf_appreviewersuggestionid: SUGGESTION_ID,
      wmkf_applicantdisposition: APPLICANT_DISPOSITION_EXCLUDED,
    };
    DynamicsService.getRecord.mockResolvedValue(row);
    await expect(getForEmailReconcile(SUGGESTION_ID)).resolves.toBe(row);
  });

  test('read-only email reconciliation lookup maps Dataverse 404 to suggestion-gone null', async () => {
    DynamicsService.getRecord.mockRejectedValue(Object.assign(new Error('not found'), {
      serviceName: 'dataverse',
      status: 404,
      dataverseCode: '0x80040217',
    }));
    await expect(getForEmailReconcile(SUGGESTION_ID)).resolves.toBeNull();
  });

  test('read-only email reconciliation lookup preserves a systemic Dataverse 404', async () => {
    const error = Object.assign(new Error('bad entity set'), {
      serviceName: 'dataverse',
      status: 404,
      dataverseCode: '0x8006088a',
    });
    DynamicsService.getRecord.mockRejectedValue(error);
    await expect(getForEmailReconcile(SUGGESTION_ID)).rejects.toBe(error);
  });

  test('read-only email reconciliation lookup preserves non-404 failures', async () => {
    const error = Object.assign(new Error('Dataverse unavailable'), { status: 503 });
    DynamicsService.getRecord.mockRejectedValue(error);
    await expect(getForEmailReconcile(SUGGESTION_ID)).rejects.toBe(error);
  });
});

describe('selectIfUnengaged compare-and-set', () => {
  test('an exact pilot retry skips the PATCH and changed bindings are rejected', async () => {
    const expectedPair = { requestId: 'request', personId: 'person' };
    const current = {
      ...NEVER_INVITED, wmkf_appreviewersuggestionid: SUGGESTION_ID,
      wmkf_applicantdisposition: APPLICANT_DISPOSITION_MAP.recommended,
      wmkf_selected: true, wmkf_invited: false, wmkf_accepted: false, wmkf_declined: false,
      _wmkf_request_value: 'request', _wmkf_potentialreviewer_value: 'person', _etag: 'v2',
    };
    DynamicsService.getRecord.mockResolvedValueOnce(current);
    await expect(selectIfUnengaged(SUGGESTION_ID, { expectedPair })).rejects.toMatchObject({ code: 'reviewer_engagement_changed' });
    DynamicsService.getRecord.mockResolvedValue({ ...current, wmkf_selected: false });
    for (const change of [{ personId: 'other' }, { requestId: 'other' }]) {
      await expect(selectIfUnengaged(SUGGESTION_ID, { expectedPair: { ...expectedPair, ...change } }))
        .rejects.toMatchObject({ code: 'reviewer_engagement_changed' });
    }
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });
  test('selects from a fresh unengaged read with that row ETag', async () => {
    DynamicsService.getRecord.mockResolvedValue({
      ...NEVER_INVITED, wmkf_appreviewersuggestionid: SUGGESTION_ID,
      wmkf_applicantdisposition: APPLICANT_DISPOSITION_MAP.recommended,
      wmkf_selected: false,
      wmkf_invited: false,
      wmkf_accepted: false,
      wmkf_declined: false,
      _etag: 'W/"51"',
    });

    await expect(selectIfUnengaged(SUGGESTION_ID, { actingUserSystemId: 'SYS-1' }))
      .resolves.toEqual({ selected: true });

    expect(DynamicsService.updateRecord).toHaveBeenCalledWith(
      'wmkf_appreviewersuggestions',
      SUGGESTION_ID,
      { wmkf_selected: true },
      { actingUserSystemId: 'SYS-1', ifMatch: 'W/"51"' },
    );
  });

  test('stamps the cycle code in the same ETag PATCH only when the fresh row has none', async () => {
    const fresh = {
      ...NEVER_INVITED, wmkf_appreviewersuggestionid: SUGGESTION_ID,
      wmkf_applicantdisposition: APPLICANT_DISPOSITION_MAP.recommended,
      wmkf_selected: false, wmkf_invited: false, wmkf_accepted: false, wmkf_declined: false,
      _etag: 'W/"52"',
    };
    DynamicsService.getRecord.mockResolvedValueOnce({ ...fresh, wmkf_grantcyclecode: null });
    await selectIfUnengaged(SUGGESTION_ID, { actingUserSystemId: 'SYS-1', grantCycleCode: 'J27' });
    expect(DynamicsService.updateRecord).toHaveBeenLastCalledWith(
      'wmkf_appreviewersuggestions',
      SUGGESTION_ID,
      { wmkf_selected: true, wmkf_grantcyclecode: 'J27' },
      { actingUserSystemId: 'SYS-1', ifMatch: 'W/"52"' },
    );

    DynamicsService.getRecord.mockResolvedValueOnce({ ...fresh, wmkf_grantcyclecode: 'D26' });
    await selectIfUnengaged(SUGGESTION_ID, { actingUserSystemId: 'SYS-1', grantCycleCode: 'J27' });
    expect(DynamicsService.updateRecord).toHaveBeenLastCalledWith(
      'wmkf_appreviewersuggestions',
      SUGGESTION_ID,
      { wmkf_selected: true },
      { actingUserSystemId: 'SYS-1', ifMatch: 'W/"52"' },
    );
  });

  test('refuses an already-declined row before any PATCH', async () => {
    DynamicsService.getRecord.mockResolvedValue({
      ...NEVER_INVITED, wmkf_appreviewersuggestionid: SUGGESTION_ID,
      wmkf_applicantdisposition: APPLICANT_DISPOSITION_MAP.recommended,
      wmkf_selected: false,
      wmkf_declined: true,
      _etag: 'W/"52"',
    });

    await expect(selectIfUnengaged(SUGGESTION_ID)).rejects.toMatchObject({
      code: 'reviewer_engagement_changed',
      status: 409,
    });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('turns an ETag race at the final PATCH into a reload-required conflict', async () => {
    DynamicsService.getRecord.mockResolvedValue({
      ...NEVER_INVITED, wmkf_appreviewersuggestionid: SUGGESTION_ID,
      wmkf_applicantdisposition: APPLICANT_DISPOSITION_MAP.recommended,
      wmkf_selected: false,
      wmkf_declined: false,
      _etag: 'W/"53"',
    });
    DynamicsService.updateRecord.mockRejectedValue(
      Object.assign(new Error('Precondition failed'), { status: 412 }),
    );

    await expect(selectIfUnengaged(SUGGESTION_ID)).rejects.toMatchObject({
      code: 'reviewer_engagement_changed',
      status: 409,
    });
  });

  test.each([
    ['a staff removal (disposition cleared)', { wmkf_applicantdisposition: null }, 'staff_removed'],
    ['a row that is no longer a recommendation', { wmkf_applicantdisposition: 100000099 }, null],
  ])('refuses %s on the final read before any PATCH', async (_name, change, stage) => {
    DynamicsService.getRecord.mockResolvedValue({
      ...NEVER_INVITED, wmkf_appreviewersuggestionid: SUGGESTION_ID,
      wmkf_selected: false,
      ...change,
      _etag: 'W/"54"',
    });

    await expect(selectIfUnengaged(SUGGESTION_ID)).rejects.toMatchObject({
      code: 'reviewer_engagement_changed',
      status: 409,
      details: { stage },
    });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });
});

describe('list readers carry the disposition guard', () => {
  test('findByRequest filter excludes applicant-excluded rows', async () => {
    await findByRequest(REQUEST_ID, { selectedOnly: true });
    const filter = DynamicsService.queryRecords.mock.calls[0][1].filter;
    expect(filter).toContain('wmkf_selected eq true');
    expect(filter).toContain(notExcludedFilter());
  });

  test('findApplicantRecommendedByRequest rejects non-GUID request ids', async () => {
    await expect(findApplicantRecommendedByRequest('not-a-guid')).rejects.toThrow(/requestId must be a GUID/);
    expect(DynamicsService.queryRecords).not.toHaveBeenCalled();
  });

  test('findRemovedByRequest includes staff-removed rows and declined recommendations only', async () => {
    await suggestionAdapter.findRemovedByRequest(REQUEST_ID);
    const query = DynamicsService.queryRecords.mock.calls[0][1];
    expect(query.filter).toContain('wmkf_selected eq false');
    expect(query.filter).toContain('(wmkf_applicantdisposition eq null or wmkf_declined eq true)');
    expect(query.filter).toContain(notExcludedFilter());
  });

  test('findApplicantRecommendedByRequest filters by recommended disposition without selected constraint', async () => {
    await findApplicantRecommendedByRequest(REQUEST_ID);
    const query = DynamicsService.queryRecords.mock.calls[0][1];
    expect(query.filter).toContain(`_wmkf_request_value eq ${REQUEST_ID}`);
    expect(query.filter).toContain('wmkf_applicantdisposition eq 100000000');
    expect(query.filter).toContain(notExcludedFilter());
    expect(query.filter).not.toContain('wmkf_selected');
    expect(query.select).toContain('wmkf_appreviewersuggestionid');
    expect(query.orderby).toBe('createdon desc');
    expect(query.top).toBe(200);
  });
});

// S369 residual 1. Terminality was a UI-only convention: StatusDropdown hides
// itself on terminal rows and the generic PATCH rejected a terminal TARGET, but
// nothing inspected the SOURCE. `{reviewStatus:'complete'}` on a withdrawn row
// therefore reached the close-out branch below and stamped
// wmkf_reviewreceivedat — re-creating the exact aggregateReviewHistory false
// positive the terminal status exists to eliminate. Guarded in the adapter so
// the unguarded batch PATCH path inherits it too.
describe('updateLifecycle refuses to reopen a terminal engagement', () => {
  test.each([
    ['complete', REVIEW_STATUS_MAP.withdrew],
    ['under_review', REVIEW_STATUS_MAP.withdrew],
    ['complete', REVIEW_STATUS_MAP.released],
  ])('refuses %s on a row already in terminal status %s', async (target, terminalValue) => {
    DynamicsService.getRecord.mockResolvedValue({
      wmkf_appreviewersuggestionid: SUGGESTION_ID,
      wmkf_completedat: null,
      wmkf_reviewreceivedat: null,
      wmkf_applicantdisposition: null,
      wmkf_reviewstatus: terminalValue,
    });

    await expect(updateLifecycle(SUGGESTION_ID, { reviewStatus: target }))
      .rejects.toThrow(/out of a closed review status/);
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('allows a non-status write (e.g. notes) on a terminal row', async () => {
    DynamicsService.getRecord.mockResolvedValue({
      wmkf_appreviewersuggestionid: SUGGESTION_ID,
      wmkf_completedat: null,
      wmkf_reviewreceivedat: null,
      wmkf_applicantdisposition: null,
      wmkf_reviewstatus: REVIEW_STATUS_MAP.withdrew,
    });

    await updateLifecycle(SUGGESTION_ID, { notes: 'declined by email' });

    expect(DynamicsService.updateRecord).toHaveBeenCalled();
  });

  test('allows the terminal transition itself (non-terminal source)', async () => {
    DynamicsService.getRecord.mockResolvedValue({
      wmkf_appreviewersuggestionid: SUGGESTION_ID,
      wmkf_completedat: null,
      wmkf_reviewreceivedat: null,
      wmkf_applicantdisposition: null,
      wmkf_reviewstatus: REVIEW_STATUS_MAP.under_review,
    });

    await updateLifecycle(SUGGESTION_ID, { reviewStatus: 'withdrew' });

    const payload = DynamicsService.updateRecord.mock.calls[0][2];
    expect(payload.wmkf_reviewstatus).toBe(REVIEW_STATUS_MAP.withdrew);
    // The close-out stamp branch is keyed strictly to `complete`, so a terminal
    // transition must NOT fabricate a received/completed timestamp.
    expect(payload.wmkf_reviewreceivedat).toBeUndefined();
    expect(payload.wmkf_completedat).toBeUndefined();
  });
});

describe('updateLifecycle enforces the dedicated reviewer closeout contract', () => {
  test('stamps completedAt and maps eligibility without fabricating receipt evidence', async () => {
    DynamicsService.getRecord.mockResolvedValue({
      wmkf_appreviewersuggestionid: SUGGESTION_ID,
      wmkf_completedat: null,
      wmkf_reviewreceivedat: '2026-09-04T12:00:00Z',
      wmkf_honorariumeligibility: null,
      wmkf_applicantdisposition: null,
    });

    await updateLifecycle(SUGGESTION_ID, {
      reviewStatus: 'complete',
      honorariumEligibility: 'eligible',
    });

    const payload = DynamicsService.updateRecord.mock.calls[0][2];
    expect(payload.wmkf_reviewstatus).toBe(REVIEW_STATUS_COMPLETE);
    expect(payload.wmkf_completedat).toEqual(expect.any(String));
    expect(payload.wmkf_honorariumeligibility).toBe(HONORARIUM_ELIGIBILITY_MAP.eligible);
    expect(payload.wmkf_reviewreceivedat).toBeUndefined();
  });

  test('preserves an existing close-out timestamp', async () => {
    DynamicsService.getRecord.mockResolvedValue({
      wmkf_appreviewersuggestionid: SUGGESTION_ID,
      wmkf_completedat: '2020-01-01T00:00:00Z',
      wmkf_reviewreceivedat: '2020-02-02T00:00:00Z',
      wmkf_honorariumeligibility: HONORARIUM_ELIGIBILITY_MAP.not_eligible,
      wmkf_applicantdisposition: null,
    });

    await updateLifecycle(SUGGESTION_ID, { reviewStatus: 'complete' });

    const payload = DynamicsService.updateRecord.mock.calls[0][2];
    expect(payload.wmkf_reviewstatus).toBe(REVIEW_STATUS_COMPLETE);
    expect(payload.wmkf_completedat).toBeUndefined();
    expect(payload.wmkf_reviewreceivedat).toBeUndefined();
  });

  test('does not override a caller-supplied completedAt', async () => {
    DynamicsService.getRecord.mockResolvedValue({
      wmkf_completedat: null,
      wmkf_reviewreceivedat: '2026-09-04T12:00:00Z',
      wmkf_honorariumeligibility: HONORARIUM_ELIGIBILITY_MAP.not_eligible,
      wmkf_applicantdisposition: null,
    });

    await updateLifecycle(SUGGESTION_ID, { reviewStatus: 'complete', completedAt: '2030-12-31T00:00:00Z' });

    const payload = DynamicsService.updateRecord.mock.calls[0][2];
    expect(payload.wmkf_completedat).toBe('2030-12-31T00:00:00Z');
  });

  test('refuses Complete without a pre-existing receipt or a valid disposition', async () => {
    DynamicsService.getRecord.mockResolvedValue({
      wmkf_completedat: null,
      wmkf_reviewreceivedat: null,
      wmkf_honorariumeligibility: null,
      wmkf_applicantdisposition: null,
    });
    await expect(updateLifecycle(SUGGESTION_ID, {
      reviewStatus: 'complete',
      honorariumEligibility: 'eligible',
    })).rejects.toThrow(/received-review timestamp/);

    DynamicsService.getRecord.mockResolvedValue({
      wmkf_completedat: null,
      wmkf_reviewreceivedat: '2026-09-04T12:00:00Z',
      wmkf_honorariumeligibility: null,
      wmkf_applicantdisposition: null,
    });
    await expect(updateLifecycle(SUGGESTION_ID, { reviewStatus: 'complete' }))
      .rejects.toThrow(/valid honorarium eligibility/);
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('refuses eligibility writes outside a Complete transition or correction', async () => {
    DynamicsService.getRecord.mockResolvedValue({
      wmkf_reviewstatus: REVIEW_STATUS_MAP.review_received,
      wmkf_reviewreceivedat: '2026-09-04T12:00:00Z',
      wmkf_applicantdisposition: null,
    });
    await expect(updateLifecycle(SUGGESTION_ID, { honorariumEligibility: 'eligible' }))
      .rejects.toThrow(/non-complete suggestion/);
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('refuses unknown numeric eligibility values', async () => {
    await expect(updateLifecycle(SUGGESTION_ID, { honorariumEligibility: 100000099 }))
      .rejects.toThrow(/unknown honorariumEligibility/);
    expect(DynamicsService.getRecord).not.toHaveBeenCalled();
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('a NON-complete update reads for the exclusion guard but does not stamp', async () => {
    DynamicsService.getRecord.mockResolvedValue({
      wmkf_applicantdisposition: null, wmkf_completedat: null, wmkf_reviewreceivedat: null,
    });
    await updateLifecycle(SUGGESTION_ID, { notes: 'x' });
    expect(DynamicsService.getRecord).toHaveBeenCalled();
    const payload = DynamicsService.updateRecord.mock.calls[0][2];
    expect(payload.wmkf_completedat).toBeUndefined();
    expect(payload.wmkf_reviewreceivedat).toBeUndefined();
  });

  test.each(['withdrew', 'released'])('%s transition stamps no completion timestamps', async (reviewStatus) => {
    DynamicsService.getRecord.mockResolvedValue({
      wmkf_applicantdisposition: null,
      wmkf_completedat: null,
      wmkf_reviewreceivedat: null,
    });
    await updateLifecycle(SUGGESTION_ID, { reviewStatus });
    const payload = DynamicsService.updateRecord.mock.calls[0][2];
    expect(payload.wmkf_reviewstatus).toBe(suggestionAdapter.REVIEW_STATUS_MAP[reviewStatus]);
    expect(payload.wmkf_completedat).toBeUndefined();
    expect(payload.wmkf_reviewreceivedat).toBeUndefined();
  });
});

describe('updateLifecycle fails closed on excluded rows for EVERY write', () => {
  test('refuses to complete an applicant-excluded row', async () => {
    DynamicsService.getRecord.mockResolvedValue({ wmkf_applicantdisposition: APPLICANT_DISPOSITION_EXCLUDED });
    await expect(updateLifecycle(SUGGESTION_ID, { reviewStatus: 'complete' })).rejects.toThrow(/excluded/i);
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('refuses a NON-complete lifecycle write on an excluded row too', async () => {
    DynamicsService.getRecord.mockResolvedValue({ wmkf_applicantdisposition: APPLICANT_DISPOSITION_EXCLUDED });
    await expect(updateLifecycle(SUGGESTION_ID, { invited: true })).rejects.toThrow(/excluded/i);
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });
});

describe('ensureApplicantRecommended (Phase 3 ingestion)', () => {
  beforeEach(setOrdinaryBindFixture);
  test('creates a recommended, unselected, applicant-sourced row when none exists', async () => {
    DynamicsService.queryRecords.mockResolvedValue({ records: [] });

    const result = await ensureApplicantRecommended({
      potentialReviewerId: PR_ID,
      requestId: REQUEST_ID,
      suggestionLabel: 'Title — Jane Doe',
      grantCycleCode: 'D26',
      programArea: 'Medical Research',
      matchReason: 'Recommended by applicant (legacy reviewer slot).',
    });

    expect(result).toEqual({
      id: SUGGESTION_ID,
      created: true,
      selected: false,
      engagement: expect.objectContaining({ handled: false, stage: null }),
    });
    const payload = DynamicsService.createRecord.mock.calls[0][1];
    expect(payload.wmkf_selected).toBe(false);
    expect(payload.wmkf_applicantdisposition).toBe(APPLICANT_DISPOSITION_MAP.recommended);
    expect(payload.wmkf_sources).toBe('applicant');
    expect(payload['wmkf_PotentialReviewer@odata.bind']).toContain(PR_ID);
    expect(payload['wmkf_Request@odata.bind']).toContain(REQUEST_ID);
  });

  test('merges applicant into existing sources without clobbering, and fills empty label only', async () => {
    DynamicsService.queryRecords.mockResolvedValue({
      records: [{
        wmkf_appreviewersuggestionid: SUGGESTION_ID,
        wmkf_applicantdisposition: null,
        wmkf_sources: 'claude,pubmed',
        wmkf_suggestionlabel: 'Existing label',
        wmkf_selected: true,
      }],
    });

    const result = await ensureApplicantRecommended({
      potentialReviewerId: PR_ID,
      requestId: REQUEST_ID,
      suggestionLabel: 'New label that must not overwrite',
      grantCycleCode: 'D26',
    });

    expect(result).toEqual({
      id: SUGGESTION_ID,
      created: false,
      selected: true,
      engagement: expect.objectContaining({ handled: true, stage: 'selected' }),
    });
    expect(DynamicsService.createRecord).not.toHaveBeenCalled();
    const payload = DynamicsService.updateRecord.mock.calls[0][2];
    expect(payload.wmkf_sources).toBe('claude,pubmed,applicant');
    expect(payload.wmkf_applicantdisposition).toBe(APPLICANT_DISPOSITION_MAP.recommended);
    // selected is NOT written on update — curation state is preserved, never resurrected
    expect(payload.wmkf_selected).toBeUndefined();
    // existing label preserved (not overwritten); empty cycle filled
    expect(payload.wmkf_suggestionlabel).toBeUndefined();
    expect(payload.wmkf_grantcyclecode).toBe('D26');
  });

  test('does NOT resurrect a staff-removed candidate (selected=false stays false)', async () => {
    DynamicsService.queryRecords.mockResolvedValue({
      records: [{
        wmkf_appreviewersuggestionid: SUGGESTION_ID,
        wmkf_applicantdisposition: APPLICANT_DISPOSITION_MAP.recommended,
        wmkf_sources: 'applicant',
        wmkf_suggestionlabel: 'Title — Jane Doe',
        wmkf_selected: false, // staff soft-deleted this candidate
      }],
    });

    const result = await ensureApplicantRecommended({ potentialReviewerId: PR_ID, requestId: REQUEST_ID });

    expect(result).toEqual({
      id: SUGGESTION_ID,
      created: false,
      selected: false,
      engagement: expect.objectContaining({ handled: false, stage: null }),
    });
    // Since increment D (S399) this converged row is a recognized no-op: NO
    // write is issued at all, which is the strongest possible non-resurrection
    // guarantee for a staff-removed candidate.
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('is idempotent — re-running with applicant already in sources issues NO write (no-op skip)', async () => {
    DynamicsService.queryRecords.mockResolvedValue({
      records: [{
        wmkf_appreviewersuggestionid: SUGGESTION_ID,
        wmkf_applicantdisposition: APPLICANT_DISPOSITION_MAP.recommended,
        wmkf_sources: 'applicant',
        wmkf_suggestionlabel: 'Title — Jane Doe',
        wmkf_selected: true,
      }],
    });

    const result = await ensureApplicantRecommended({ potentialReviewerId: PR_ID, requestId: REQUEST_ID });

    expect(DynamicsService.createRecord).not.toHaveBeenCalled();
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
    expect(result).toEqual({
      id: SUGGESTION_ID,
      created: false,
      selected: true,
      engagement: expect.objectContaining({ handled: true, stage: 'selected' }),
    });
  });

  test('no-op skip does NOT fire when sources lack applicant (PATCH still issued)', async () => {
    DynamicsService.queryRecords.mockResolvedValue({
      records: [{
        wmkf_appreviewersuggestionid: SUGGESTION_ID,
        wmkf_applicantdisposition: APPLICANT_DISPOSITION_MAP.recommended,
        wmkf_sources: 'claude',
        wmkf_suggestionlabel: 'Title — Jane Doe',
      }],
    });

    await ensureApplicantRecommended({ potentialReviewerId: PR_ID, requestId: REQUEST_ID });

    const payload = DynamicsService.updateRecord.mock.calls[0][2];
    expect(payload.wmkf_sources).toBe('claude,applicant');
  });

  test('no-op skip does NOT fire when disposition is not yet recommended (PATCH still issued)', async () => {
    DynamicsService.queryRecords.mockResolvedValue({
      records: [{
        wmkf_appreviewersuggestionid: SUGGESTION_ID,
        wmkf_applicantdisposition: null,
        wmkf_sources: 'applicant',
        wmkf_suggestionlabel: 'Title — Jane Doe',
      }],
    });

    await ensureApplicantRecommended({ potentialReviewerId: PR_ID, requestId: REQUEST_ID });

    const payload = DynamicsService.updateRecord.mock.calls[0][2];
    expect(payload.wmkf_applicantdisposition).toBe(APPLICANT_DISPOSITION_MAP.recommended);
  });

  test('no-op skip does NOT fire when an empty field would be filled (PATCH still issued)', async () => {
    DynamicsService.queryRecords.mockResolvedValue({
      records: [{
        wmkf_appreviewersuggestionid: SUGGESTION_ID,
        wmkf_applicantdisposition: APPLICANT_DISPOSITION_MAP.recommended,
        wmkf_sources: 'applicant',
        wmkf_suggestionlabel: null,
      }],
    });

    await ensureApplicantRecommended({
      potentialReviewerId: PR_ID,
      requestId: REQUEST_ID,
      suggestionLabel: 'Title — Jane Doe',
    });

    const payload = DynamicsService.updateRecord.mock.calls[0][2];
    expect(payload.wmkf_suggestionlabel).toBe('Title — Jane Doe');
  });

  test('requireEtag bypasses the no-op skip — the merge caller keeps its ETag-conditional write', async () => {
    DynamicsService.queryRecords.mockResolvedValue({
      records: [{
        wmkf_appreviewersuggestionid: SUGGESTION_ID,
        wmkf_applicantdisposition: APPLICANT_DISPOSITION_MAP.recommended,
        wmkf_sources: 'applicant',
        wmkf_suggestionlabel: 'Title — Jane Doe',
        _etag: 'W/"123"',
      }],
    });

    await ensureApplicantRecommended(
      { potentialReviewerId: PR_ID, requestId: REQUEST_ID },
      { requireEtag: true },
    );

    expect(DynamicsService.updateRecord).toHaveBeenCalledTimes(1);
    const opts = DynamicsService.updateRecord.mock.calls[0][3];
    expect(opts.ifMatch).toBe('W/"123"');
  });

  test.each([
    ['a changed row', [{ wmkf_appreviewersuggestionid: SUGGESTION_ID, wmkf_selected: false, _etag: 'W/"124"' }]],
    ['a missing row', []],
  ])('expectedEtag: %s since the merge planned is a 412 and nothing is written or created', async (_label, records) => {
    DynamicsService.queryRecords.mockResolvedValue({ records });
    await expect(ensureApplicantRecommended(
      { potentialReviewerId: PR_ID, requestId: REQUEST_ID },
      { requireEtag: true, expectedEtag: 'W/"123"' },
    )).rejects.toMatchObject({ status: 412, code: 'suggestion_changed_since_plan' });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
    expect(DynamicsService.createRecord).not.toHaveBeenCalled();
  });

  test('expectedEtag matching the planned row writes with that ETag', async () => {
    DynamicsService.queryRecords.mockResolvedValue({
      records: [{ wmkf_appreviewersuggestionid: SUGGESTION_ID, wmkf_sources: '', _etag: 'W/"123"' }],
    });
    await ensureApplicantRecommended(
      { potentialReviewerId: PR_ID, requestId: REQUEST_ID },
      { requireEtag: true, expectedEtag: 'W/"123"' },
    );
    expect(DynamicsService.updateRecord.mock.calls[0][3].ifMatch).toBe('W/"123"');
  });

  test('excluded wins — never flips an existing excluded row to recommended', async () => {
    DynamicsService.queryRecords.mockResolvedValue({
      records: [{
        wmkf_appreviewersuggestionid: SUGGESTION_ID,
        wmkf_applicantdisposition: APPLICANT_DISPOSITION_EXCLUDED,
        wmkf_sources: 'applicant',
      }],
    });

    const result = await ensureApplicantRecommended({ potentialReviewerId: PR_ID, requestId: REQUEST_ID });

    expect(result).toEqual({ id: SUGGESTION_ID, created: false, selected: false, skippedExcluded: true });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
    expect(DynamicsService.createRecord).not.toHaveBeenCalled();
  });

  test('race-safe — a lost create race re-fetches and converges to an update', async () => {
    // First find: no row. Create: throws (alternate-key conflict). Second find:
    // the row another concurrent run just created.
    DynamicsService.queryRecords
      .mockResolvedValueOnce({ records: [] })
      .mockResolvedValueOnce({ records: [{
        wmkf_appreviewersuggestionid: SUGGESTION_ID,
        wmkf_applicantdisposition: null,
        wmkf_sources: 'claude',
        wmkf_selected: true,
      }] });
    DynamicsService.createRecord.mockRejectedValue(Object.assign(new Error('Duplicate alternate key'), { status: 412 }));

    const result = await ensureApplicantRecommended({ potentialReviewerId: PR_ID, requestId: REQUEST_ID });

    expect(result).toEqual({
      id: SUGGESTION_ID,
      created: false,
      selected: true,
      engagement: expect.objectContaining({ handled: true, stage: 'selected' }),
    });
    const payload = DynamicsService.updateRecord.mock.calls[0][2];
    expect(payload.wmkf_sources).toBe('claude,applicant');
    expect(payload.wmkf_applicantdisposition).toBe(APPLICANT_DISPOSITION_MAP.recommended);
    expect(payload.wmkf_selected).toBeUndefined();
  });

  test('converges when the duplicate is signalled by message even without a conflict status', async () => {
    DynamicsService.queryRecords
      .mockResolvedValueOnce({ records: [] })
      .mockResolvedValueOnce({ records: [{
        wmkf_appreviewersuggestionid: SUGGESTION_ID,
        wmkf_applicantdisposition: null,
        wmkf_sources: 'applicant',
        wmkf_selected: true,
      }] });
    // No HTTP status, but the Dataverse duplicate-key message is present.
    DynamicsService.createRecord.mockRejectedValue(
      new Error('A record with matching key values already exists'),
    );

    const result = await ensureApplicantRecommended({ potentialReviewerId: PR_ID, requestId: REQUEST_ID });

    expect(result).toEqual({
      id: SUGGESTION_ID,
      created: false,
      selected: true,
      engagement: expect.objectContaining({ handled: true, stage: 'selected' }),
    });
    expect(DynamicsService.updateRecord).toHaveBeenCalled();
  });

  test('a NON-conflict create error is surfaced, not masked as success', async () => {
    DynamicsService.queryRecords.mockResolvedValue({ records: [] });
    DynamicsService.createRecord.mockRejectedValue(
      Object.assign(new Error('Insufficient privileges'), { status: 403 }),
    );

    await expect(
      ensureApplicantRecommended({ potentialReviewerId: PR_ID, requestId: REQUEST_ID }),
    ).rejects.toThrow(/privileges/i);
    // Must not refetch-and-converge on a non-conflict failure.
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test.each(CREATE_CONFLICT_ERRORS)('create conflict signal %s re-reads and converges', async (_label, error) => {
    DynamicsService.queryRecords
      .mockResolvedValueOnce({ records: [] })
      .mockResolvedValueOnce({ records: [{
        wmkf_appreviewersuggestionid: SUGGESTION_ID,
        wmkf_applicantdisposition: null,
        wmkf_sources: 'claude',
        wmkf_selected: true,
      }] });
    DynamicsService.createRecord.mockRejectedValue(error);

    const result = await ensureApplicantRecommended({ potentialReviewerId: PR_ID, requestId: REQUEST_ID });

    expect(result).toMatchObject({ id: SUGGESTION_ID, created: false, selected: true });
    expect(DynamicsService.queryRecords).toHaveBeenCalledTimes(2);
    expect(DynamicsService.updateRecord).toHaveBeenCalledTimes(1);
    expect(DynamicsService.updateRecord.mock.calls[0][2]).toMatchObject({
      wmkf_sources: 'claude,applicant',
      wmkf_applicantdisposition: APPLICANT_DISPOSITION_MAP.recommended,
    });
    expect(DynamicsService.updateRecord.mock.calls[0][2]).not.toHaveProperty('wmkf_selected');
  });

  test('a staff-removed row that won the create race is left untouched (skippedStaffRemoved)', async () => {
    DynamicsService.queryRecords
      .mockResolvedValueOnce({ records: [] })
      .mockResolvedValueOnce({ records: [{
        wmkf_appreviewersuggestionid: SUGGESTION_ID, wmkf_applicantdisposition: null,
        wmkf_sources: 'claude', wmkf_selected: false, wmkf_declined: false,
      }] });
    DynamicsService.createRecord.mockRejectedValue(CREATE_CONFLICT_ERRORS[0][1]);
    const result = await ensureApplicantRecommended({ potentialReviewerId: PR_ID, requestId: REQUEST_ID });
    expect(result).toEqual({ id: SUGGESTION_ID, created: false, selected: false, skippedStaffRemoved: true });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test.each([
    ['without a source', { wmkf_sources: null }],
    ['found by Find', { wmkf_sources: 'literature_retrieved' }],
  ])('a staff-removed existing row %s is left untouched, so it stays on the Removed list', async (_label, over) => {
    DynamicsService.queryRecords.mockResolvedValue({ records: [{
      wmkf_appreviewersuggestionid: SUGGESTION_ID, wmkf_applicantdisposition: null,
      wmkf_selected: false, wmkf_declined: false, _etag: 'W/"1"', ...over,
    }] });
    for (let i = 0; i < 2; i += 1) {
      const result = await ensureApplicantRecommended({ potentialReviewerId: PR_ID, requestId: REQUEST_ID, matchReason: 'Recommended by applicant.' });
      expect(result).toMatchObject({ id: SUGGESTION_ID, created: false, selected: false, skippedStaffRemoved: true });
    }
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
    expect(DynamicsService.createRecord).not.toHaveBeenCalled();
  });

  test.each([
    ['a selected candidate', { wmkf_selected: true, wmkf_applicantdisposition: null }],
    ['a declined reviewer', { wmkf_selected: false, wmkf_applicantdisposition: null, wmkf_declined: true }],
  ])('%s is still tagged recommended', async (_label, over) => {
    DynamicsService.queryRecords.mockResolvedValue({ records: [{
      wmkf_appreviewersuggestionid: SUGGESTION_ID, wmkf_sources: 'claude', _etag: 'W/"1"', ...over,
    }] });
    await ensureApplicantRecommended({ potentialReviewerId: PR_ID, requestId: REQUEST_ID });
    expect(DynamicsService.updateRecord.mock.calls[0][2]).toMatchObject({ wmkf_applicantdisposition: APPLICANT_DISPOSITION_MAP.recommended });
  });

  test.each(NON_CONFLICT_CREATE_ERRORS)('non-conflict create error %s preserves the original error and does not recover', async (_label, error) => {
    DynamicsService.queryRecords.mockResolvedValue({ records: [] });
    DynamicsService.createRecord.mockRejectedValue(error);

    await expect(ensureApplicantRecommended({ potentialReviewerId: PR_ID, requestId: REQUEST_ID }))
      .rejects.toBe(error);
    expect(DynamicsService.queryRecords).toHaveBeenCalledTimes(1);
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('recognized create conflict with no visible winner rethrows the same error after one recovery lookup', async () => {
    const error = createError('precondition from competing create', 412);
    DynamicsService.queryRecords.mockResolvedValue({ records: [] });
    DynamicsService.createRecord.mockRejectedValue(error);

    await expect(ensureApplicantRecommended({ potentialReviewerId: PR_ID, requestId: REQUEST_ID }))
      .rejects.toBe(error);
    expect(DynamicsService.queryRecords).toHaveBeenCalledTimes(2); // initial lookup + recovery lookup
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('create-conflict recovery still skips an excluded winner', async () => {
    DynamicsService.queryRecords
      .mockResolvedValueOnce({ records: [] })
      .mockResolvedValueOnce({ records: [{
        wmkf_appreviewersuggestionid: SUGGESTION_ID,
        wmkf_applicantdisposition: APPLICANT_DISPOSITION_EXCLUDED,
        wmkf_sources: 'applicant',
      }] });
    DynamicsService.createRecord.mockRejectedValue(createError('write conflict', 409));

    await expect(ensureApplicantRecommended({ potentialReviewerId: PR_ID, requestId: REQUEST_ID }))
      .resolves.toEqual({ id: SUGGESTION_ID, created: false, selected: false, skippedExcluded: true });
    expect(DynamicsService.queryRecords).toHaveBeenCalledTimes(2);
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('requireEtag create-conflict recovery patches the winner with its fresh ETag', async () => {
    DynamicsService.queryRecords
      .mockResolvedValueOnce({ records: [] })
      .mockResolvedValueOnce({ records: [{
        wmkf_appreviewersuggestionid: SUGGESTION_ID,
        _etag: 'W/"winner"',
        wmkf_applicantdisposition: null,
        wmkf_sources: 'claude',
        wmkf_selected: true,
      }] });
    DynamicsService.createRecord.mockRejectedValue(createError('write conflict', 412));

    await ensureApplicantRecommended(
      { potentialReviewerId: PR_ID, requestId: REQUEST_ID },
      { requireEtag: true, actingUserSystemId: 'user-1' },
    );
    expect(DynamicsService.queryRecords).toHaveBeenCalledTimes(2);
    expect(DynamicsService.updateRecord).toHaveBeenCalledWith(
      'wmkf_appreviewersuggestions',
      SUGGESTION_ID,
      expect.objectContaining({
        wmkf_sources: 'claude,applicant',
        wmkf_applicantdisposition: APPLICANT_DISPOSITION_MAP.recommended,
      }),
      { actingUserSystemId: 'user-1', ifMatch: 'W/"winner"' },
    );
  });
});

describe('upsert never converts an excluded row into a candidate', () => {
  beforeEach(setOrdinaryBindFixture);
  test.each([
    ['only an invitation-sent stamp', { wmkf_emailsentat: '2026-07-01T00:00:00Z' }],
    ['only a No Response answer', { wmkf_responsetype: RESPONSE_TYPE_MAP.no_response }],
    ['only a Released status', { wmkf_reviewstatus: REVIEW_STATUS_MAP.released }],
  ])('candidate save never reselects a removed row with %s', async (_name, change) => {
    DynamicsService.queryRecords.mockResolvedValue({
      records: [{ ...NEVER_INVITED, ...change, wmkf_appreviewersuggestionid: SUGGESTION_ID, wmkf_selected: false, wmkf_applicantdisposition: null, _etag: 'W/"u1"' }],
    });
    await expect(upsert({ potentialReviewerId: PR_ID, requestId: REQUEST_ID, sources: 'claude', selected: true }))
      .rejects.toMatchObject({ code: 'reviewer_engagement_changed' });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test.each([
    ['only an invitation-sent stamp', { wmkf_emailsentat: '2026-07-01T00:00:00Z' }],
    ['only a No Response answer', { wmkf_responsetype: RESPONSE_TYPE_MAP.no_response }],
  ])('applicant promotion never selects a removed row with %s', async (_name, change) => {
    DynamicsService.getRecord.mockResolvedValue({ ...NEVER_INVITED, ...change, wmkf_appreviewersuggestionid: SUGGESTION_ID, wmkf_selected: false, wmkf_applicantdisposition: APPLICANT_DISPOSITION_MAP.recommended, _etag: 'W/"p1"' });
    await expect(selectIfUnengaged(SUGGESTION_ID, {})).rejects.toMatchObject({ code: 'reviewer_engagement_changed' });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('skips mutation and flags skippedExcluded when an excluded row already exists', async () => {
    // findByPotentialReviewerAndRequest (queryRecords) returns the existing
    // excluded engagement row.
    DynamicsService.queryRecords.mockResolvedValue({
      records: [{
        ...NEVER_INVITED, wmkf_appreviewersuggestionid: SUGGESTION_ID,
        wmkf_applicantdisposition: APPLICANT_DISPOSITION_EXCLUDED,
      }],
    });

    const result = await upsert({
      potentialReviewerId: PR_ID,
      requestId: REQUEST_ID,
      relevanceScore: 90,
      sources: 'claude',
      selected: true,
    });

    expect(result).toEqual({ id: SUGGESTION_ID, created: false, skippedExcluded: true });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('concurrent alternate-key create converges to the winning suggestion', async () => {
    const winner = {
      ...NEVER_INVITED, wmkf_appreviewersuggestionid: SUGGESTION_ID,
      wmkf_applicantdisposition: null,
      wmkf_selected: false,
      _etag: 'W/"winner"',
    };
    DynamicsService.queryRecords
      .mockResolvedValueOnce({ records: [] })
      .mockResolvedValueOnce({ records: [winner] });
    DynamicsService.createRecord.mockRejectedValue(
      Object.assign(new Error('A record with matching key values already exists'), { status: 412 }),
    );

    await expect(upsert({
      potentialReviewerId: PR_ID,
      requestId: REQUEST_ID,
      relevanceScore: 90,
      sources: 'claude',
      selected: true,
    })).resolves.toEqual({ id: SUGGESTION_ID, created: false });

    expect(DynamicsService.updateRecord).toHaveBeenCalledWith(
      'wmkf_appreviewersuggestions',
      SUGGESTION_ID,
      expect.objectContaining({ wmkf_selected: true, wmkf_sources: 'claude' }),
      { actingUserSystemId: undefined, ifMatch: 'W/"winner"' },
    );
  });

  test('refuses to reselect an existing declined row', async () => {
    DynamicsService.queryRecords.mockResolvedValue({
      records: [{
        ...NEVER_INVITED, wmkf_appreviewersuggestionid: SUGGESTION_ID,
        wmkf_selected: false,
        wmkf_declined: true,
        _etag: 'W/"declined"',
      }],
    });

    await expect(upsert({
      potentialReviewerId: PR_ID,
      requestId: REQUEST_ID,
      sources: 'claude',
      selected: true,
    })).rejects.toMatchObject({ code: 'reviewer_engagement_changed', status: 409 });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('translates a concurrent lifecycle update into a typed selection conflict', async () => {
    DynamicsService.queryRecords.mockResolvedValue({
      records: [{
        ...NEVER_INVITED, wmkf_appreviewersuggestionid: SUGGESTION_ID,
        wmkf_selected: false,
        _etag: 'W/"before"',
      }],
    });
    DynamicsService.updateRecord.mockRejectedValue(Object.assign(new Error('precondition failed'), { status: 412 }));

    await expect(upsert({
      potentialReviewerId: PR_ID,
      requestId: REQUEST_ID,
      sources: 'claude',
      selected: true,
    })).rejects.toMatchObject({ code: 'reviewer_engagement_changed', status: 409 });
  });
});

describe('upsert relevance-score range guard', () => {
  beforeEach(setOrdinaryBindFixture);
  test('0-100 relevance scores reach Dataverse unchanged', async () => {
    DynamicsService.queryRecords.mockResolvedValue({ records: [] });

    await upsert({
      potentialReviewerId: PR_ID,
      requestId: REQUEST_ID,
      relevanceScore: 41,
      sources: 'claude',
      selected: true,
    });
    await upsert({
      potentialReviewerId: PR_ID,
      requestId: REQUEST_ID,
      relevanceScore: 87,
      sources: 'claude',
      selected: true,
    });

    expect(DynamicsService.createRecord.mock.calls[0][1].wmkf_relevancescore).toBe(41);
    expect(DynamicsService.createRecord.mock.calls[1][1].wmkf_relevancescore).toBe(87);
  });

  test('clamps out-of-range relevance scores to Dataverse [0,100]', async () => {
    DynamicsService.queryRecords.mockResolvedValue({ records: [] });

    await upsert({
      potentialReviewerId: PR_ID,
      requestId: REQUEST_ID,
      relevanceScore: 150,
      sources: 'claude',
      selected: true,
    });
    await upsert({
      potentialReviewerId: PR_ID,
      requestId: REQUEST_ID,
      relevanceScore: -5,
      sources: 'claude',
      selected: true,
    });

    expect(DynamicsService.createRecord.mock.calls[0][1].wmkf_relevancescore).toBe(100);
    expect(DynamicsService.createRecord.mock.calls[1][1].wmkf_relevancescore).toBe(0);
  });
});

// S369 adversarial findings (all confirmed against source before fixing).
describe('closed engagements survive the other write paths', () => {
  test('softDelete refuses a terminal row instead of erasing its status', async () => {
    DynamicsService.getRecord.mockResolvedValue({ ...NEVER_INVITED, wmkf_reviewstatus: REVIEW_STATUS_MAP.released, _etag: 'W/"9"' });
    await expect(suggestionAdapter.softDelete(SUGGESTION_ID))
      .rejects.toThrow(/closed review status|response stays on record/);
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('softDelete refuses a Complete row instead of leaving orphaned closeout fields', async () => {
    DynamicsService.getRecord.mockResolvedValue({ ...NEVER_INVITED, wmkf_reviewstatus: REVIEW_STATUS_MAP.complete, _etag: 'W/"10"' });
    await expect(suggestionAdapter.softDelete(SUGGESTION_ID))
      .rejects.toThrow(/closed review status|response stays on record/);
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('updateLifecycle refuses to reopen a Complete row', async () => {
    DynamicsService.getRecord.mockResolvedValue({ ...NEVER_INVITED,
      wmkf_applicantdisposition: null,
      wmkf_reviewstatus: REVIEW_STATUS_MAP.complete,
      wmkf_reviewreceivedat: '2026-09-04T12:00:00Z',
      wmkf_completedat: '2026-09-04T13:00:00Z',
      wmkf_honorariumeligibility: HONORARIUM_ELIGIBILITY_MAP.eligible,
      _etag: 'W/"11"',
    });
    await expect(updateLifecycle(SUGGESTION_ID, { reviewStatus: 'under_review' }))
      .rejects.toThrow(/closed review status|response stays on record/);
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('softDelete still removes a non-terminal row, bound to the fresh ETag', async () => {
    DynamicsService.getRecord.mockResolvedValue({ ...NEVER_INVITED, wmkf_reviewstatus: REVIEW_STATUS_MAP.accepted, _etag: 'W/"9"' });
    await suggestionAdapter.softDelete(SUGGESTION_ID);
    const [, , payload, opts] = DynamicsService.updateRecord.mock.calls[0];
    expect(payload.wmkf_reviewstatus).toBeNull();
    expect(opts.ifMatch).toBe('W/"9"');
  });

  // D0 (owner decision 2026-09-06, Stage 7 plan): the guard is row-aware. A
  // completion-stamped row whose status was never advanced to a closed value
  // (legacy / hand-edited data) is a closed engagement too. This fixture is
  // the one the Stage 2 review flagged as missing: the status alone passes
  // the old status-only guard, so only the completedat check can refuse it.
  test('D0: softDelete refuses a completion-stamped row even when its status is not closed', async () => {
    DynamicsService.getRecord.mockResolvedValue({ ...NEVER_INVITED,
      wmkf_reviewstatus: REVIEW_STATUS_MAP.accepted,
      wmkf_completedat: '2026-09-04T13:00:00Z',
      _etag: 'W/"12"',
    });
    await expect(suggestionAdapter.softDelete(SUGGESTION_ID))
      .rejects.toThrow(/closed review status|response stays on record/);
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('D0: the guard read selects wmkf_completedat alongside wmkf_reviewstatus', async () => {
    DynamicsService.getRecord.mockResolvedValue({ ...NEVER_INVITED, wmkf_reviewstatus: null, wmkf_completedat: null, _etag: 'W/"13"' });
    await suggestionAdapter.softDelete(SUGGESTION_ID);
    const [, , opts] = DynamicsService.getRecord.mock.calls[0];
    expect(opts.select.split(',')).toEqual(expect.arrayContaining(['wmkf_reviewstatus', 'wmkf_completedat']));
  });

  test('D0 inverse: a never-completed non-terminal row is still removed, bound to the fresh ETag', async () => {
    DynamicsService.getRecord.mockResolvedValue({ ...NEVER_INVITED, wmkf_reviewstatus: REVIEW_STATUS_MAP.accepted, wmkf_completedat: null, _etag: 'W/"14"' });
    await suggestionAdapter.softDelete(SUGGESTION_ID);
    expect(DynamicsService.updateRecord).toHaveBeenCalledTimes(1);
    expect(DynamicsService.updateRecord.mock.calls[0][3].ifMatch).toBe('W/"14"');
  });

  // Without the ETag fallback the terminal guard was pure TOCTOU: the generic
  // batch PATCH supplies no ifMatch, so it could read a non-terminal row, lose
  // the race to a concurrent transition, then overwrite the new terminal status.
  test.each([
    ['the invited flag', { wmkf_invited: true, wmkf_emailsentat: null }],
    ['an invitation sent time', { wmkf_invited: false, wmkf_emailsentat: '2026-07-01T00:00:00Z' }],
  ])('softDelete refuses an invited reviewer (%s) before any write', async (_name, invite) => {
    DynamicsService.getRecord.mockResolvedValue({ ...invite, wmkf_reviewstatus: null, wmkf_completedat: null, _etag: 'W/"15"' });
    await expect(suggestionAdapter.softDelete(SUGGESTION_ID, { alsoRevokeToken: true }))
      .rejects.toMatchObject({ code: 'invited_reviewer_not_removable' });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test.each([
    ['a legacy decline with no invite stamps', { wmkf_declined: true, wmkf_responsetype: RESPONSE_TYPE_MAP.declined }],
    ['a No Response answer', { wmkf_responsetype: RESPONSE_TYPE_MAP.no_response }],
    ['a review received', { wmkf_reviewreceivedat: '2026-08-01T00:00:00Z' }],
  ])('softDelete refuses %s, so a later Restore cannot pass on erased evidence', async (_name, change) => {
    DynamicsService.getRecord.mockResolvedValue({ ...NEVER_INVITED, ...change, _etag: 'W/"17"' });
    await expect(suggestionAdapter.softDelete(SUGGESTION_ID, { alsoRevokeToken: true }))
      .rejects.toMatchObject({ code: 'invited_reviewer_not_removable' });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('softDelete fails closed when the guard read omits the invite fields', async () => {
    DynamicsService.getRecord.mockResolvedValue({ wmkf_reviewstatus: null, wmkf_completedat: null, _etag: 'W/"16"' });
    await expect(suggestionAdapter.softDelete(SUGGESTION_ID)).rejects.toThrow(/missing wmkf_invited, wmkf_emailsentat/);
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });

  test('a status write with no caller ETag binds to the guard read', async () => {
    DynamicsService.getRecord.mockResolvedValue({
      wmkf_completedat: null,
      wmkf_applicantdisposition: null,
      wmkf_reviewstatus: REVIEW_STATUS_MAP.under_review,
      wmkf_reviewreceivedat: '2026-09-04T12:00:00Z',
      wmkf_honorariumeligibility: HONORARIUM_ELIGIBILITY_MAP.eligible,
      _etag: 'W/"33"',
    });
    await updateLifecycle(SUGGESTION_ID, { reviewStatus: 'complete' });
    const opts = DynamicsService.updateRecord.mock.calls[0][3];
    expect(opts.ifMatch).toBe('W/"33"');
  });

  test('a caller-supplied ETag still wins over the guard read', async () => {
    DynamicsService.getRecord.mockResolvedValue({
      wmkf_completedat: null,
      wmkf_applicantdisposition: null,
      wmkf_reviewstatus: REVIEW_STATUS_MAP.under_review,
      wmkf_reviewreceivedat: '2026-09-04T12:00:00Z',
      wmkf_honorariumeligibility: HONORARIUM_ELIGIBILITY_MAP.eligible,
      _etag: 'W/"33"',
    });
    await updateLifecycle(SUGGESTION_ID, { reviewStatus: 'complete' }, { ifMatch: 'W/"1"' });
    const opts = DynamicsService.updateRecord.mock.calls[0][3];
    expect(opts.ifMatch).toBe('W/"1"');
  });

});

describe('Stage 1D updateLifecycle invitation/response defense', () => {
  const fields = [
    ['invited', true], ['invited', false], ['invited', null],
    ['accepted', true], ['accepted', false], ['accepted', null],
    ['declined', true], ['declined', false], ['declined', null],
    ['emailSentAt', '2026-09-04T12:00:00Z'], ['emailSentAt', null],
    ['responseType', 'declined'], ['responseType', null],
    ['responseReceivedAt', '2026-09-04T12:00:00Z'], ['responseReceivedAt', null],
  ];
  const open = (overrides = {}) => ({
    wmkf_reviewstatus: null, wmkf_applicantdisposition: null,
    wmkf_completedat: null, _etag: 'W/"guard-2"', ...overrides,
  });
  describe.each(['complete', 'withdrew', 'released'])('closed source %s', (status) => {
    test.each(fields)('refuses defined %s=%s even with an explicit caller version', async (field, value) => {
      DynamicsService.getRecord.mockResolvedValue(open({ wmkf_reviewstatus: REVIEW_STATUS_MAP[status] }));
      await expect(updateLifecycle(SUGGESTION_ID, { [field]: value }, { ifMatch: 'W/"caller-1"' }))
        .rejects.toMatchObject({ status: 409, code: 'correction_closed' });
      expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
    });
  });
  test.each([undefined, '', '100000000', false, 123])('rejects unknown/missing source %s for protected fields', async (status) => {
    DynamicsService.getRecord.mockResolvedValue(open({ wmkf_reviewstatus: status }));
    await expect(updateLifecycle(SUGGESTION_ID, { responseReceivedAt: null }))
      .rejects.toMatchObject({ status: 409, code: 'correction_state_unavailable' });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });
  test('completion marker prevents rewrites despite open status', async () => {
    DynamicsService.getRecord.mockResolvedValue(open({ wmkf_completedat: '2026-09-04T12:00:00Z' }));
    await expect(updateLifecycle(SUGGESTION_ID, { invited: false }))
      .rejects.toMatchObject({ status: 409, code: 'correction_closed' });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });
  test.each([undefined, null, '', '*', 'unquoted', ' W/"2"', 'W/""', 123])('refuses missing/malformed guard ETag %s when caller omitted it', async (_etag) => {
    DynamicsService.getRecord.mockResolvedValue(open({ _etag }));
    await expect(updateLifecycle(SUGGESTION_ID, { invited: true }))
      .rejects.toMatchObject({ status: 409, code: 'correction_version_unavailable' });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });
  test.each([null, '', '*', 'unquoted', ' W/"1"', 'W/""', 123])('never replaces malformed caller ETag %s with the valid guard version', async (ifMatch) => {
    DynamicsService.getRecord.mockResolvedValue(open());
    await expect(updateLifecycle(SUGGESTION_ID, { accepted: true }, { ifMatch }))
      .rejects.toMatchObject({ status: 409, code: 'correction_version_unavailable' });
    expect(DynamicsService.updateRecord).not.toHaveBeenCalled();
  });
  test.each([null, ...['accepted', 'materials_sent', 'under_review', 'review_received'].map((key) => REVIEW_STATUS_MAP[key])])('open source %s uses the guard version when caller omitted it', async (status) => {
    DynamicsService.getRecord.mockResolvedValue(open({ wmkf_reviewstatus: status, wmkf_reviewreceivedat: '2026-09-03T12:00:00Z' }));
    await updateLifecycle(SUGGESTION_ID, { invited: false, emailSentAt: null, responseType: null }, { actingUserSystemId: PR_ID });
    expect(DynamicsService.updateRecord).toHaveBeenCalledWith('wmkf_appreviewersuggestions', SUGGESTION_ID,
      { wmkf_invited: false, wmkf_emailsentat: null, wmkf_responsetype: null },
      { actingUserSystemId: PR_ID, ifMatch: 'W/"guard-2"' });
  });
  test.each(['W/"caller-1"', '"strong-1"'])('preserves exact caller version %s instead of a newer read', async (ifMatch) => {
    DynamicsService.getRecord.mockResolvedValue(open());
    await updateLifecycle(SUGGESTION_ID, { accepted: true }, { ifMatch });
    expect(DynamicsService.updateRecord.mock.calls[0][3].ifMatch).toBe(ifMatch);
  });
  test('does not retry or suppress transport conflicts', async () => {
    DynamicsService.getRecord.mockResolvedValue(open());
    const error = Object.assign(new Error('precondition failed'), { status: 412 });
    DynamicsService.updateRecord.mockRejectedValue(error);
    await expect(updateLifecycle(SUGGESTION_ID, { accepted: true }, { ifMatch: 'W/"caller-1"' })).rejects.toBe(error);
    expect(DynamicsService.updateRecord).toHaveBeenCalledTimes(1);
    expect(DynamicsService.getRecord).toHaveBeenCalledTimes(1);
  });
  test('valid invitation and pending withdrawal command payloads retain their mappings', async () => {
    DynamicsService.getRecord.mockResolvedValue(open());
    await updateLifecycle(SUGGESTION_ID, { invited: true, emailSentAt: '2026-09-04T12:00:00Z', respondReminderSentAt: null });
    await updateLifecycle(SUGGESTION_ID, { responseType: 'withdrawn_sufficient', withdrawnSufficientAt: '2026-09-04T12:00:00Z', respondReminderSentAt: null }, { ifMatch: 'W/"pending-1"' });
    expect(DynamicsService.updateRecord.mock.calls[1]).toEqual(['wmkf_appreviewersuggestions', SUGGESTION_ID, {
      wmkf_responsetype: RESPONSE_TYPE_MAP.withdrawn_sufficient,
      wmkf_withdrawnsufficientat: '2026-09-04T12:00:00Z', wmkf_respondremindersentat: null,
    }, { actingUserSystemId: undefined, ifMatch: 'W/"pending-1"' }]);
  });
  test('a terminal target plus response fields remains valid from an open source', async () => {
    DynamicsService.getRecord.mockResolvedValue(open({ wmkf_reviewstatus: REVIEW_STATUS_MAP.accepted }));
    await updateLifecycle(SUGGESTION_ID, { reviewStatus: 'withdrew', accepted: false, declined: true, responseType: 'declined', externalTokenRevoked: true }, { ifMatch: 'W/"caller-1"' });
    expect(DynamicsService.updateRecord.mock.calls[0][2]).toMatchObject({
      wmkf_reviewstatus: REVIEW_STATUS_MAP.withdrew, wmkf_accepted: false,
      wmkf_declined: true, wmkf_responsetype: RESPONSE_TYPE_MAP.declined, wmkf_externaltokenrevoked: true,
    });
  });
  test.each([
    { notes: 'Correction' },
    { honorariumEligibility: 'not_eligible', notes: 'Reason' },
    { thankYouSentAt: '2026-09-04T12:00:00Z' },
    { reminderSentAt: '2026-09-04T12:00:00Z', reminderCount: 2 },
    { grantCycleCode: 'D26', programArea: 'Science and Engineering Research' },
    { selected: false },
  ])('unprotected payload %j keeps its existing closed-row contract', async (updates) => {
    DynamicsService.getRecord.mockResolvedValue(open({
      wmkf_reviewstatus: REVIEW_STATUS_MAP.complete,
      wmkf_completedat: '2026-09-03T12:00:00Z', _etag: undefined,
    }));
    await updateLifecycle(SUGGESTION_ID, updates);
    expect(DynamicsService.updateRecord).toHaveBeenCalledTimes(1);
    expect(DynamicsService.updateRecord.mock.calls[0][2]).not.toHaveProperty('wmkf_completedat');
    expect(DynamicsService.updateRecord.mock.calls[0][2]).not.toHaveProperty('wmkf_reviewreceivedat');
  });
  test('undefined protected fields are ignored and do not restrict a notes-only write', async () => {
    DynamicsService.getRecord.mockResolvedValue(open({ wmkf_reviewstatus: REVIEW_STATUS_MAP.complete, _etag: undefined }));
    await updateLifecycle(SUGGESTION_ID, { invited: undefined, accepted: undefined, notes: 'Correction' });
    expect(DynamicsService.updateRecord.mock.calls[0][2]).toEqual({ wmkf_notes: 'Correction' });
  });
});
