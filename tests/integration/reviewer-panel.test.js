/** @jest-environment node */
import fs from 'node:fs';
import { withEvidenceDatabase } from '../fixtures/reviewer-evidence-database';
import { panelMember } from '../../lib/services/workbench/reviewer-fit';
import { readPanel, changePanel } from '../../lib/services/workbench/reviewer-panel';
import { findByRequest } from '../../lib/dataverse/adapters/reviewer-suggestion';
import { invitationHoldForRequest } from '../../lib/services/review-manager/invitation-chairs-hold';

jest.mock('@vercel/postgres', () => ({ sql: jest.fn() }));
jest.mock('../../lib/services/workbench/reviewer-fit', () => ({ panelMember: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/reviewer-suggestion', () => ({ findByRequest: jest.fn() }));
jest.mock('../../lib/services/reviewer-request-authorization', () => ({ authorizeReviewerRequestMutation: async () => {} }));
jest.mock('../../lib/services/review-manager/invitation-chairs-hold', () => ({
  INVITATION_HOLD: { allowed: 'allowed' }, invitationHoldForRequest: jest.fn(),
}));
jest.mock('../../lib/services/reviewer-first-manual-invitation-coi', () => ({
  isFirstManualInvitation: row => row.manual, screenFirstManualInvitationInstitutionCOI: async () => { throw Error(); },
}));

const alice = '11111111-1111-4111-8111-111111111111';
const bob = '22222222-2222-4222-8222-222222222222';
const target = { suggestionId: alice };
test('two editors contend for one revision, then eligibility and science change independently', async () => {
  await withEvidenceDatabase(async query => {
    await query(fs.readFileSync('lib/db/migrations/136_reviewer_panel_history.sql', 'utf8'), null);
    const roster = [alice, bob].map(id => ({
      wmkf_appreviewersuggestionid: id, _wmkf_potentialreviewer_value: id,
      wmkf_selected: true, wmkf_invited: false, wmkf_accepted: false, wmkf_declined: false,
      wmkf_reviewstatus: null, wmkf_responsetype: null, wmkf_emailsentat: null, wmkf_endedat: null,
      wmkf_externaltokenrevoked: false, wmkf_externaltokenexpires: null, wmkf_completedat: null,
      wmkf_responsereceivedat: null, wmkf_materialssentat: null, wmkf_reviewreceivedat: null, wmkf_withdrawnsufficientat: null,
    }));
    findByRequest.mockResolvedValue(roster);
    invitationHoldForRequest.mockResolvedValue('allowed');
    let revision = 1;
    const addresses = ['a@example.invalid', 'b@example.invalid'];
    panelMember.mockImplementation(async ({ actor }, { suggestionId: id }) => {
      const i = id === alice ? 0 : 1;
      return { host: 'sandbox', run: alice, request: alice, actor, suggestion: id, reviewer: id,
        reviewerName: id, proposalHash: 'a'.repeat(64), proposal: { areas: [{ role: 1 }] }, confirmed: true,
        saved: roster[i], revision, cells: [{ role: 1, effective: revision === 1 ? 'Strong' : 'Supporting' }],
        person: { wmkf_emailaddress: addresses[i], wmkf_emailsource: 'orcid' } };
    });
    const read = () => readPanel({ actor: alice }, target);
    const initial = await read();
    const post = { ...target, inputHash: initial.inputHash, expectedRevision: 0, decision: 'Invite now' };
    const race = await Promise.allSettled([alice, bob].map(actor => changePanel({ actor }, { ...post, id: actor })));
    expect(race.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(race.find(r => r.status === 'rejected').reason.httpStatus).toBe(409);
    const winner = (await read()).editedBy;
    expect((await read()).areas[0].planned.direct).toEqual([winner]);
    revision++;
    const updated = await read();
    expect(updated.areas[0].planned.supporting).toEqual([winner]);
    addresses[0] = addresses[1];
    expect((await read()).members.every(m => !m.eligible)).toBe(true);
    addresses[0] = 'new@example.invalid';
    await expect(changePanel({ actor: alice }, { ...post, id: winner, decision: 'Reserve',
      expectedRevision: 1, inputHash: updated.inputHash })).rejects.toMatchObject({ httpStatus: 409 });
    invitationHoldForRequest.mockResolvedValue('held');
    expect((await read()).areas[0].planned.supporting).toEqual([]);
    invitationHoldForRequest.mockResolvedValue('allowed');
    roster[0].manual = true;
    expect((await read()).members[0].eligible).toBe(false);
    roster.push(roster[0]);
    await expect(read()).rejects.toMatchObject({ httpStatus: 409 });
  });
}, 15000);
