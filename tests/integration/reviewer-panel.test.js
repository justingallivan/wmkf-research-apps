/** @jest-environment node */
import fs from 'node:fs';
import { withEvidenceDatabase } from '../fixtures/reviewer-evidence-database';
import { panelMember, currentProposalRevision } from '../../lib/services/workbench/reviewer-fit';
import { readPanel, changePanel } from '../../lib/services/workbench/reviewer-panel';
import { findByRequest } from '../../lib/dataverse/adapters/reviewer-suggestion';
import { screenPanelInstitution, screenFirstManualInvitationInstitutionCOI as screen } from '../../lib/services/reviewer-first-manual-invitation-coi';
import { panelInvitationState } from '../../lib/services/review-manager/invitation-chairs-hold';

jest.mock('../../lib/services/workbench/reviewer-fit-fixture', () => ({
  fixtureProposal: { areas: [{ role: 1, label: 'Film' }] },
  fixtureBinding: require('node:crypto').createHash('sha256')
    .update(JSON.stringify(Array(4).fill('11111111-1111-4111-8111-111111111111'))).digest('hex'),
}));
jest.mock('../../lib/services/workbench/reviewer-scientific-evidence', () => ({
  panelAdmission: async ({ actor, staff }, { suggestionId }) => ({ staff, host: 'sandbox', request: alice, actor, suggestion: suggestionId, reviewer: suggestionId }),
}));
jest.mock('../../lib/dataverse/adapters/system-user', () => ({
  getByIdWithSelect: async () => ({ fullname: 'Test editor' }),
}));
jest.mock('@vercel/postgres', () => ({ sql: jest.fn() }));
jest.mock('../../lib/services/workbench/reviewer-fit', () => ({ panelMember: jest.fn(), currentProposalRevision: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/reviewer-suggestion', () => ({ findByRequest: jest.fn() }));
jest.mock('../../lib/services/reviewer-request-authorization', () => ({ authorizeReviewerRequestMutation: async () => {} }));
jest.mock('../../lib/services/review-manager/invitation-chairs-hold', () => ({
  INVITATION_HOLD: { allowed: 'allowed', held: 'held', unavailable: 'unavailable' }, panelInvitationState: jest.fn(),
}));
jest.mock('../../lib/services/reviewer-first-manual-invitation-coi', () => ({
  isFirstManualInvitation: row => row.manual || jest.requireActual('../../lib/services/reviewer-first-manual-invitation-coi').isFirstManualInvitation(row),
  screenPanelInstitution: jest.fn(async () => ({ applicable: true, screened: true })),
  screenFirstManualInvitationInstitutionCOI: jest.fn(async () => ({ applicable: true, screened: true })),
}));

const alice = '11111111-1111-4111-8111-111111111111';
const bob = '22222222-2222-4222-8222-222222222222';
const target = { suggestionId: alice };
test('two editors contend for one revision, then eligibility and science change independently', async () => {
  await withEvidenceDatabase(async query => {
    await query(fs.readFileSync('lib/db/migrations/135_reviewer_fit_history.sql', 'utf8'), null);
    await query(fs.readFileSync('lib/db/migrations/136_reviewer_panel_history.sql', 'utf8'), null);
    await query(fs.readFileSync('lib/db/migrations/137_reviewer_panel_invalidations.sql', 'utf8'), null);
    await query(fs.readFileSync('lib/db/migrations/140_reviewer_find_runs.sql', 'utf8'), null);
    await query(fs.readFileSync('lib/db/migrations/139_reviewer_panel_observer.sql', 'utf8'), null);
    const roster = [alice, bob].map(id => ({
      wmkf_appreviewersuggestionid: id, _wmkf_potentialreviewer_value: id,
      wmkf_selected: true, wmkf_invited: false, wmkf_accepted: false, wmkf_declined: false,
      wmkf_reviewstatus: null, wmkf_responsetype: null, wmkf_emailsentat: null, wmkf_endedat: null,
      wmkf_externaltokenrevoked: false, wmkf_externaltokenexpires: null, wmkf_completedat: null,
      wmkf_responsereceivedat: null, wmkf_materialssentat: null, wmkf_reviewreceivedat: null, wmkf_withdrawnsufficientat: null,
    }));
    findByRequest.mockResolvedValue(roster);
    panelInvitationState.mockResolvedValue('allowed');
    let revision = 1;
    const sources = ['orcid', 'orcid'];
    const addresses = ['a@example.invalid', 'b@example.invalid'];
    panelMember.mockImplementation(async ({ actor }, { suggestionId: id }) => {
      const i = id === alice ? 0 : 1;
      return { host: 'sandbox', run: alice, request: alice, actor, suggestion: id, reviewer: id,
        reviewerName: id, proposalHash: 'a'.repeat(64), proposal: { areas: [{ role: 1 }] }, confirmed: true,
        saved: roster[i], hash: roster[i]._etag, identity: id, revision, cells: [{ role: 1, effective: revision === 1 ? 'Strong' : 'Supporting' }],
        person: { wmkf_emailaddress: addresses[i], wmkf_emailsource: sources[i] } };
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
    async function choose(id, decision) {
      const state = await read();
      const saved = await changePanel({ actor: alice }, { ...target, id, decision,
        inputHash: state.inputHash, expectedRevision: state.revision });
      expect(saved.panel).toEqual(await read());
      expect(saved.panel.members[0]).not.toHaveProperty('token');
    }
    const other = winner === alice ? bob : alice;
    const index = winner === alice ? 0 : 1;
    const member = async id => (await read()).members.find(m => m.id === id);
    const paused = { stale: true, decision: 'Undecided', eligible: true };
    const previous = await read();
    roster[index]._etag = 'notes changed';
    const refreshed = await read();
    expect(refreshed.inputHash).toBe(previous.inputHash);
    expect(refreshed.members.find(m => m.id === winner).evidenceKey)
      .not.toBe(previous.members.find(m => m.id === winner).evidenceKey);
    expect((await readPanel({ actor: other }, target)).editorName).toBe('Test editor');
    const email = addresses[index];
    addresses[index] = '  ' + email.toUpperCase() + '  ';
    const mixed = await read();
    const recipients = [{ suggestionId: winner, potentialReviewerId: winner, name: winner, email: addresses[index] }];
    const check = { ...target, action: 'drafts', recipients, expectedRevision: mixed.revision, inputHash: mixed.inputHash };
    expect((await changePanel({ actor: alice }, check)).draftIds).toEqual([winner]);
    await expect(changePanel({ actor: alice }, { ...check, recipients: [{ ...recipients[0], email }] }))
      .rejects.toMatchObject({ httpStatus: 409 });
    addresses[index] = email;
    await expect(changePanel({ actor: alice }, check)).rejects.toMatchObject({ httpStatus: 409 });
    expect(await member(winner)).toMatchObject({ decision: 'Invite now', stale: false });
    const reserveIndex = 1 - index;
    Object.assign(roster[reserveIndex], { wmkf_applicantdisposition: 100000000, wmkf_revieweremail: addresses[reserveIndex] });
    sources[reserveIndex] = 'search_contested';
    expect((await member(other)).eligible).toBe(false);
    sources[reserveIndex] = null;
    expect(await member(other)).toMatchObject({ listedAddress: true, eligible: true });
    await choose(other, 'Reserve');
    sources[reserveIndex] = 'orcid';
    expect(await member(other)).toMatchObject({ stale: false, rank: 1 });
    const active = await read();
    const guard = { ...check, expectedRevision: active.revision, inputHash: active.inputHash,
      recipients: [{ ...recipients[0], email }] };
    const invalidations = async () => (await query('SELECT * FROM reviewer_panel_invalidations')).rows.length;
    const originalCount = await invalidations();
    const staff = { actor: alice, staff: true };
    const doc = 'a'.repeat(64);
    currentProposalRevision.mockResolvedValue(doc);
    const staffSave = { ...post, id: winner, decision: 'Reserve', expectedRevision: active.revision, inputHash: active.inputHash };
    currentProposalRevision.mockResolvedValueOnce(doc).mockResolvedValueOnce('b'.repeat(64));
    await expect(changePanel(staff, staffSave)).rejects.toMatchObject({ httpStatus: 409 });
    currentProposalRevision.mockResolvedValueOnce(doc).mockResolvedValueOnce(doc).mockResolvedValueOnce('b'.repeat(64));
    await expect(changePanel(staff, staffSave)).rejects.toMatchObject({ httpStatus: 409 });
    currentProposalRevision.mockRejectedValueOnce(Object.assign(Error(), { httpStatus: 503 }));
    await expect(changePanel(staff, staffSave)).rejects.toMatchObject({ httpStatus: 503 });
    expect((await read()).revision).toBe(active.revision);
    expect(await invalidations()).toBe(originalCount);
    for (const issue of ['unavailable', 'unexpected']) {
      panelInvitationState.mockResolvedValue(issue);
      await expect(read()).rejects.toMatchObject({ httpStatus: 503 });
      await expect(changePanel({ actor: alice }, guard)).rejects.toMatchObject({ httpStatus: 503 });
      panelInvitationState.mockResolvedValue('allowed');
      expect((await read()).inputHash).toBe(active.inputHash);
    }
    roster[index].manual = true;
    screen.mockClear();
    screenPanelInstitution.mockClear();
    expect((await changePanel(staff, guard)).draftIds).toEqual([winner]);
    expect(screen).toHaveBeenCalledWith({ suggestionId: winner, expectedRequestId: alice, expectedPersonId: winner });
    expect(screenPanelInstitution).not.toHaveBeenCalled();
    await query('BEGIN');
    const address = { ...staffSave, action: 'address', reviewerId: winner, email: 'corrected@example.invalid' };
    await changePanel(staff, address);
    const changed = await readPanel(staff, target);
    expect(changed.members.find(m => m.id === winner)).toMatchObject({ invitationEmail: address.email, addressVersion: 1 });
    await expect(changePanel(staff, address)).rejects.toMatchObject({ httpStatus: 409 });
    expect((await read()).members.find(m => m.id === winner)).not.toHaveProperty('invitationEmail');
    await query('ROLLBACK');

    for (const code of ['manual_institution_coi_unavailable', 'unexpected']) {
      screen.mockRejectedValueOnce(Object.assign(Error(), { code }));
      await expect(changePanel({ actor: alice }, guard)).rejects.toMatchObject({ httpStatus: 503 });
      expect((await read()).inputHash).toBe(active.inputHash);
    }
    expect(await invalidations()).toBe(originalCount);
    expect((await changePanel({ actor: alice }, guard)).draftIds).toEqual([winner]);
    expect((await member(other)).rank).toBe(1);
    roster[index].manual = false;
    {
      panelInvitationState.mockResolvedValue('provisional');
      const pending = await read();
      expect(pending.provisional).toBe(true);
      expect(pending.inputHash).not.toBe(active.inputHash);
      expect(pending.areas[0].planned.supporting).toEqual([winner]);
      expect((await member(other)).rank).toBe(1);
      await expect(changePanel(staff, { ...guard, provisional: false, inputHash: pending.inputHash }))
        .rejects.toMatchObject({ httpStatus: 403 });
      await choose(winner, 'Reserve');
      await choose(winner, 'Invite now');
      const beforeApproval = await read();
      panelInvitationState.mockResolvedValue('allowed');
      await expect(changePanel(staff, { ...guard, expectedRevision: beforeApproval.revision,
        inputHash: beforeApproval.inputHash })).rejects.toMatchObject({ httpStatus: 409 });
      const open = await read();
      expect(open.provisional).toBe(false);
      expect((await member(other)).rank).toBe(1);
      expect(await invalidations()).toBe(originalCount);
      expect((await changePanel(staff, { ...guard, expectedRevision: open.revision, inputHash: open.inputHash })).draftIds).toEqual([winner]);
      panelInvitationState.mockResolvedValueOnce('provisional').mockResolvedValueOnce('allowed');
      await expect(changePanel(staff, { ...target, expectedRevision: beforeApproval.revision,
        inputHash: beforeApproval.inputHash, id: winner, decision: 'Reserve' })).rejects.toMatchObject({ httpStatus: 409 });
      panelInvitationState.mockResolvedValue('held');
      await expect(changePanel(staff, guard)).rejects.toMatchObject({ httpStatus: 403 });
      expect(await invalidations()).toBeGreaterThan(originalCount);
      expect((await read()).areas[0].planned.supporting).toEqual([]);
      expect((await query('SELECT observed_by FROM reviewer_panel_invalidations')).rows[0].observed_by).toBe(alice);
      panelInvitationState.mockResolvedValue('allowed');
      expect(await member(winner)).toMatchObject(paused);
      expect((await read()).areas[0].alternatives.supporting).not.toContain(winner);
      await choose(winner, 'Invite now');
      expect((await read()).areas[0].planned.supporting).toEqual([winner]);
    }
    // A confirmed conflict, unlike a failed check, must require a new choice.
    roster[index].manual = true;
    screen.mockRejectedValueOnce(Object.assign(Error(), { code: 'manual_institution_coi' }));
    expect((await member(winner)).eligible).toBe(false);
    await choose(other, 'Reserve');
    roster[index].manual = false;
    expect(await member(winner)).toMatchObject(paused);
    await choose(winner, 'Reserve');
    expect(await member(winner)).toMatchObject({ rank: 2, stale: false });
    expect((await member(other)).rank).toBe(1);
    const snapshots = async () => (await query('SELECT revision FROM reviewer_panel_history')).rows.length;
    const count = await snapshots();
    const original = addresses[0];
    sources.fill(null);
    roster.forEach(r => Object.assign(r, { wmkf_applicantdisposition: 100000000, wmkf_revieweremail: addresses[1] }));
    addresses[0] = addresses[1];
    expect((await read()).unavailableReserves).toEqual([
      { rank: 1, name: other, reason: 'Duplicate address' },
      { rank: 2, name: winner, reason: 'Duplicate address' },
    ]);
    sources.fill('orcid');
    expect((await read()).members.every(m => !m.eligible)).toBe(true);
    addresses[0] = original;
    expect((await read()).members.every(m => m.stale && !m.rank)).toBe(true);
    expect(await snapshots()).toBe(count);
    await choose(winner, 'Undecided');
    expect((await member(winner)).stale).toBe(false);

    for (const flags of [{ wmkf_accepted: true }, { wmkf_invited: true },
      { wmkf_declined: true, wmkf_reviewreceivedat: '2025-10-01' }]) {
      const originalRow = roster[1];
      roster[1] = { ...originalRow, wmkf_selected: false, ...flags };
      expect(await member(bob)).toMatchObject({ stage: 'Needs review', eligible: false, cells: [] });
      roster[1] = originalRow;
    }
    const before = roster[1];
    roster[1] = { ...before, wmkf_selected: false };
    expect(await member(bob)).toBeUndefined();
    roster[1] = { ...before, _wmkf_potentialreviewer_value: null };
    expect(await member(bob)).toMatchObject({ stage: 'Needs review', name: 'Unverified reviewer', cells: [] });
    roster[1] = before;
    panelMember.mockRejectedValueOnce(Object.assign(new Error('private'), { code: 'reviewer_person_inactive' }));
    const partial = await read();
    expect(partial.members.find(m => m.id === alice)).toMatchObject({ name: 'Unverified reviewer', eligible: false, cells: [] });
    expect(partial.members.find(m => m.id === bob).eligible).toBe(true);
    panelMember.mockRejectedValueOnce(new Error('service unavailable'));
    await expect(read()).rejects.toThrow('service unavailable');
    findByRequest.mockResolvedValueOnce([{ ...roster[0], wmkf_invited: true }, roster[1]]);
    await expect(read()).rejects.toMatchObject({ httpStatus: 409 });
    const valid = panelMember.getMockImplementation();
    panelMember.mockImplementationOnce(async () => null).mockImplementationOnce(async (...args) => ({
      ...await valid(...args), proposalHash: undefined, cells: [],
    }));
    const fallback = await read();
    expect(fallback.areas[0].label).toBe('Film');
    expect(fallback.members.find(m => m.id === bob).eligible).toBe(true);
    expect(fallback.members.find(m => m.id === alice).cells).toEqual([]);
    const missingRequest = Object.assign(new Error('missing request'), {
      serviceName: 'dataverse', status: 404, dataverseCode: '0x80040217',
    });
    panelMember.mockRejectedValueOnce(missingRequest);
    await expect(read()).rejects.toBe(missingRequest);
    const beforeAddressChange = await read();
    addresses[0] = 'new@example.invalid';
    expect((await read()).revision).toBe(beforeAddressChange.revision);
    await expect(changePanel({ actor: alice }, { ...post, id: alice, decision: 'Reserve',
      expectedRevision: beforeAddressChange.revision, inputHash: beforeAddressChange.inputHash })).rejects.toMatchObject({ httpStatus: 409 });
    // No intermediate read observed either removal. Prior decisions cannot
    // return just because the same person and address were restored.
    await choose(winner, 'Invite now');
    roster[index] = { ...roster[index], wmkf_externaltokenrevoked: true, wmkf_sources: 'staff_manual',
      wmkf_externaltokenhash: null, wmkf_externaltokenissued: null, _etag: 'restore-1' };
    expect(await member(winner)).toMatchObject(paused);
    await choose(winner, 'Invite now');
    expect(await member(winner)).toMatchObject({ decision: 'Invite now', stale: false });
    roster[index]._etag = 'restore-2';
    expect(await member(winner)).toMatchObject(paused);
    screenPanelInstitution.mockRejectedValueOnce(Object.assign(Error(), { code: 'manual_institution_coi' }));
    expect((await readPanel(staff, target)).members.find(m => m.id === winner))
      .toMatchObject({ eligible: false, blocker: 'Check institution conflict' });
    roster[index].wmkf_selected = false;
    expect((await readPanel(staff, { suggestionId: other })).members.map(m => m.id)).toEqual([other]);
    roster[index].wmkf_selected = true;
    await choose(winner, 'Reserve');
    if ((await member(other)).decision !== 'Reserve') await choose(other, 'Reserve');
    const plan = await readPanel(staff, target);
    currentProposalRevision.mockClear();
    const moved = await changePanel(staff, { ...target, expectedRevision: plan.revision, inputHash: plan.inputHash,
      id: plan.members.find(m => m.rank === 2).id, move: -1 });
    expect(currentProposalRevision).toHaveBeenCalledTimes(3);
    expect(moved.panel).toEqual(await readPanel(staff, target));
    expect(moved.panel.members.find(m => m.rank === 1).id).toBe(plan.members.find(m => m.rank === 2).id);
    const ranked = moved.panel.members.filter(m => m.rank).sort((a, b) => a.rank - b.rank);
    const ids = ranked.map(m => m.id);
    const drop = reserveIds => changePanel(staff, { ...target, action: 'reorder', reserveIds,
      suggestionId: ranked[0].id, reviewerId: ranked[0].reviewerId,
      expectedRevision: moved.revision, inputHash: moved.panel.inputHash });
    for (const invalid of [ids, [], null, ids.join(','), { length: 2 }, [[ids[1]], ids[0]],
      [ids[0], ids[0]], [ids[1], 'foreign']]) {
      await expect(drop(invalid)).rejects.toMatchObject({ httpStatus: 400 });
    }
    const reordered = await drop([...ids].reverse());
    expect(reordered.revision).toBe(moved.revision + 1);
    expect(reordered.panel.members.find(m => m.rank === 1).id).toBe(ids[1]);
    expect(reordered.panel).toEqual(await readPanel(staff, target));
    await expect(drop([...ids].reverse())).rejects.toMatchObject({ httpStatus: 409 });
    roster.push(roster[0]);
    await expect(read()).rejects.toMatchObject({ httpStatus: 409 });
  });
}, 15000);
