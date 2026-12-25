/**
 * @jest-environment node
 *
 * J27 invitation hold (owner, 2026-12-05): a J27 Research request invites no
 * reviewer until Phase I Status is Invited and the request is Phase II
 * Pending. Other programs and earlier cycles are never held; a read that
 * cannot place the request is `unavailable` (callers refuse, never send).
 */
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle.js', () => ({
  linkedCycleExpand: () => 'wmkf_GrantCycle($select=wmkf_cyclecode)',
  linkedCycleCode: (row) => row?.wmkf_GrantCycle?.wmkf_cyclecode ?? null,
}));

import { panelInvitationState, invitationHoldForRequest, invitationHoldForRow, INVITATION_HOLD } from '../../lib/services/review-manager/invitation-chairs-hold';
import { PHASE_I_CHAIRS, PHASE_II_PENDING } from '../../lib/services/workbench/j27-read-model';

const RESEARCH = '94cab30b-958f-ee11-8179-000d3a341e8f';
const SOCAL = '11111111-2222-4333-8444-555555555555';
const catalog = { records: [{ wmkf_grantprogramid: RESEARCH, wmkf_name: 'Research' }, { wmkf_grantprogramid: SOCAL, wmkf_name: 'Southern California' }] };
const row = (over = {}) => ({
  akoya_requestid: 'r1', wmkf_GrantCycle: { wmkf_cyclecode: 'J27' }, _wmkf_grantprogram_value: RESEARCH,
  wmkf_phaseistatus: PHASE_I_CHAIRS.invited, akoya_requeststatus: PHASE_II_PENDING, ...over,
});
const deps = (request, programs = catalog) => ({
  releaseAdmitted: () => true,
  getRequestById: jest.fn(async () => (request instanceof Error ? Promise.reject(request) : request)),
  listPrograms: jest.fn(async () => (programs instanceof Error ? Promise.reject(programs) : programs)),
});

describe('invitationHoldForRow', () => {
  test.each([
    ['Invited and Phase II Pending', row(), [RESEARCH], 'allowed'],
    ['Invited, Phase II not yet Pending', row({ akoya_requeststatus: 'Phase I Pending' }), [RESEARCH], 'held'],
    ['Recommended to Chairs, outcome pending', row({ wmkf_phaseistatus: 100000000, akoya_requeststatus: 'Phase I Pending' }), [RESEARCH], 'held'],
    ['no Phase I Status', row({ wmkf_phaseistatus: null }), [RESEARCH], 'held'],
    ['Southern California J27', row({ _wmkf_grantprogram_value: SOCAL, wmkf_phaseistatus: null }), [RESEARCH], 'allowed'],
    ['a D26 request', row({ wmkf_GrantCycle: { wmkf_cyclecode: 'D26' }, wmkf_phaseistatus: null }), [RESEARCH], 'allowed'],
    ['J27 Research, scope unknown', row({ wmkf_phaseistatus: null }), null, 'unavailable'],
  ])('%s → %s', (_name, r, scope, expected) => {
    expect(invitationHoldForRow(r, scope)).toBe(expected);
  });
});

describe('invitationHoldForRequest', () => {
  test('reads the request with the hold fields and the linked cycle', async () => {
    const d = deps(row({ wmkf_phaseistatus: null }));
    expect(await invitationHoldForRequest('r1', d)).toBe(INVITATION_HOLD.held);
    expect(d.getRequestById).toHaveBeenCalledWith('r1', {
      select: 'akoya_requestid,wmkf_phaseistatus,akoya_requeststatus,_wmkf_grantprogram_value',
      expand: 'wmkf_GrantCycle($select=wmkf_cyclecode)',
    });
  });
  test('an earlier cycle is allowed without reading the program catalog', async () => {
    const d = deps(row({ wmkf_GrantCycle: { wmkf_cyclecode: 'D26' }, wmkf_phaseistatus: null }));
    expect(await invitationHoldForRequest('r1', d)).toBe('allowed');
    expect(d.listPrograms).not.toHaveBeenCalled();
  });
  test('a failed request read is unavailable', async () => {
    expect(await invitationHoldForRequest('r1', deps(new Error('503')))).toBe('unavailable');
    expect(await invitationHoldForRequest('r1', deps(null))).toBe('unavailable');
  });
  test('a failed or ambiguous catalog read is unavailable for a J27 request, never allowed', async () => {
    expect(await invitationHoldForRequest('r1', deps(row({ wmkf_phaseistatus: null }), new Error('503')))).toBe('unavailable');
    const twoResearch = { records: [{ wmkf_grantprogramid: RESEARCH, wmkf_name: 'Research' }, { wmkf_grantprogramid: SOCAL, wmkf_name: 'Research' }] };
    expect(await invitationHoldForRequest('r1', deps(row({ wmkf_phaseistatus: null }), twoResearch))).toBe('unavailable');
  });
  test('an invited request is allowed without reading the program catalog, even when it would fail', async () => {
    const d = deps(row(), new Error('503'));
    expect(await invitationHoldForRequest('r1', d)).toBe('allowed');
    expect(d.listPrograms).not.toHaveBeenCalled();
  });
  test('where the J27 release is not admitted nothing is held and nothing is read', async () => {
    const d = { ...deps(row({ wmkf_phaseistatus: null })), releaseAdmitted: () => false };
    expect(await invitationHoldForRequest('r1', d)).toBe('allowed');
    expect(d.getRequestById).not.toHaveBeenCalled();
  });
  test('Invited and Phase II Pending is allowed', async () => {
    expect(await invitationHoldForRequest('r1', deps(row()))).toBe('allowed');
  });
});

describe('J27 provisional panel planning has no delivery authority', () => {
  const pending = over => row({ statecode: 0, wmkf_phaseiistatus: null, wmkf_phaseistatus: null,
    akoya_requeststatus: 'Phase I Pending', ...over });
  test.each([null, 100000000, 100000004, 707510005, PHASE_I_CHAIRS.invited])('phase I %s allows planning only', async status => {
    const d = deps(pending({ wmkf_phaseistatus: status }));
    expect(await panelInvitationState('r1', d)).toBe('provisional');
    expect(await invitationHoldForRequest('r1', d)).toBe('held');
  });
  test.each([
    ['Proposal Invited', PHASE_I_CHAIRS.invited], [PHASE_II_PENDING, 707510005],
  ])('intermediate %s preserves the plan without releasing invitations', async (status, phase) => {
    const d = deps(pending({ akoya_requeststatus: status, wmkf_phaseistatus: phase }));
    expect(await panelInvitationState('r1', d)).toBe('provisional');
    expect(await invitationHoldForRequest('r1', d)).toBe('held');
  });
  test.each([{ wmkf_phaseistatus: PHASE_I_CHAIRS.notInvited }, { wmkf_phaseistatus: 100000005 },
    { wmkf_phaseistatus: 707510006 }, { wmkf_phaseiistatus: 682090001 }, { akoya_requeststatus: 'Withdrawn' }])(
    'terminal %j is never provisional', async fields => {
      expect(await panelInvitationState('r1', deps(pending(fields)))).toBe('held');
    });
  test.each([{ statecode: 1 }, { wmkf_phaseistatus: undefined }, { wmkf_phaseistatus: 999 },
    { wmkf_GrantCycle: null }, { _wmkf_grantprogram_value: null }, { wmkf_phaseiistatus: undefined }])(
    'incomplete or unknown %j fails closed', async fields => {
      expect(await panelInvitationState('r1', deps(pending(fields)))).toBe('unavailable');
    });
  test('normalizes request IDs and preserves non-Research behavior', async () => {
    expect(await panelInvitationState('r1', deps(pending({ akoya_requestid: 'R1' })))).toBe('provisional');
    expect(await panelInvitationState('r1', deps(pending({ akoya_requestid: 'other' })))).toBe('unavailable');
    expect(await panelInvitationState('r1', deps(pending({ _wmkf_grantprogram_value: SOCAL })))).toBe('allowed');
    const off = { ...deps(pending({})), releaseAdmitted: () => false };
    expect(await panelInvitationState('r1', off)).toBe('unavailable');
    expect(off.getRequestById).not.toHaveBeenCalled();
  });
  test('both approval fields are required and a failed catalog read blocks planning', async () => {
    expect(await panelInvitationState('r1', deps(pending({}), new Error('down')))).toBe('unavailable');
    expect(await panelInvitationState('r1', deps(pending({ wmkf_phaseistatus: PHASE_I_CHAIRS.invited,
      akoya_requeststatus: PHASE_II_PENDING })))).toBe('allowed');
  });
});
