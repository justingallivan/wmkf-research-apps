/** @jest-environment jsdom */
// Local rehearsal only. The private D26 bundle never travels with the source.
import fs from 'node:fs';
import { render, fireEvent, screen, within, cleanup } from '@testing-library/react';
import { withEvidenceDatabase } from '../fixtures/reviewer-evidence-database';
import { withFitArchive, verifyFitBundle } from '../../lib/services/workbench/reviewer-fit-archive';
import handler from '../../pages/api/reviewer-finder/scientific-evidence';
import Shortlist from '../../shared/components/reviewers/ShortlistComparison';
import { requestJson } from '../../shared/utils/api-request';
import { invitationHoldForRequest } from '../../lib/services/review-manager/invitation-chairs-hold';
import { requireAppAccess } from '../../lib/utils/auth';
import { getById, findByIds } from '../../lib/dataverse/adapters/grant-request';
import { findById, findByRequest } from '../../lib/dataverse/adapters/reviewer-suggestion';
import { resolveReviewerBindCapability } from '../../lib/services/test-requests/synthetic-reviewer-capability';

jest.mock('../../lib/services/review-manager/invitation-chairs-hold', () => ({
  INVITATION_HOLD: { allowed: 'allowed', held: 'held', unavailable: 'unavailable' }, invitationHoldForRequest: jest.fn(async () => 'allowed'),
}));
jest.mock('../../lib/dataverse/adapters/system-user', () => ({
  getByIdWithSelect: async () => ({ fullname: 'Test editor' }),
}));
jest.mock('@vercel/postgres', () => ({ sql: jest.fn() }));
jest.mock('../../shared/utils/api-request', () => ({ requestJson: jest.fn() }));
jest.mock('../../lib/utils/auth', () => ({ requireAppAccess: jest.fn(), getUserRole: async () => 'read_write' }));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ getById: jest.fn(), findByIds: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/reviewer-suggestion', () => ({
  findByRequest: jest.fn(), findById: jest.fn(), APPLICANT_DISPOSITION_MAP: { recommended: 100000000 },
}));
jest.mock('../../lib/services/test-requests/synthetic-reviewer-capability', () => ({ resolveReviewerBindCapability: jest.fn() }));
jest.mock('../../lib/services/reviewer-roster-store', () => ({ findCandidateBySuggestionAnchor: async () => null }));
jest.mock('../../lib/services/workbench/phase-admission', () => ({ loadPhaseAdmission: async () => () => true }));

const file = 'outputs/peer-review-comparison/stage2-reopened/cases.json';
const lead = '11111111-1111-4111-8111-111111111111';
const staff = '22222222-2222-4222-8222-222222222222';

async function call(method, input, expected = 200) {
  const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
  await handler({ method, query: input, body: input }, res);
  expect(res.code).toBe(expected);
  return res.body;
}

test('unknown bundles fail closed before target creation', () => {
  expect(() => verifyFitBundle('[]')).toThrow('differs');
});

(fs.existsSync(file) ? test : test.skip)('rehearse all pinned D26 assessments through Invite and isolated SQL', async () => {
  const env = process.env;
  process.env = { ...env, VERCEL_ENV: 'development', J27_REVIEWER_EVIDENCE: 'on',
    DYNAMICS_URL: 'https://orgd9e66399.crm.dynamics.com' };
  const text = fs.readFileSync(file, 'utf8');
  const original = JSON.parse(text);
  const altered = JSON.parse(text);
  altered[0].ratings = altered[2].ratings;
  expect(() => verifyFitBundle(JSON.stringify(altered))).toThrow('differs');
  try {
    await withEvidenceDatabase(async query => {
      await query(fs.readFileSync('lib/db/migrations/135_reviewer_fit_history.sql', 'utf8'), null);
      await query(fs.readFileSync('lib/db/migrations/136_reviewer_panel_history.sql', 'utf8'), null);
      await query(fs.readFileSync('lib/db/migrations/137_reviewer_panel_invalidations.sql', 'utf8'), null);
      await query(fs.readFileSync('lib/db/migrations/139_reviewer_panel_observer.sql', 'utf8'), null);
      const events = new Map();
      const scenarios = [];
      await withFitArchive(text, async targets => {
        expect(targets).toHaveLength(40);
        const groupIds = [...new Set(targets.map(t => t.requestId))];
        expect(groupIds).toHaveLength(12);
        let actor = lead;
        let version = 1;
        requireAppAccess.mockImplementation(async () => ({ profileId: 7, session: { user: { profileId: 7, dynamicsSystemuserId: actor } } }));
        // Synthetic local copies use the pilot's admitted J27 shell. No real
        // request IDs, provider keys, network calls or persisted staff records.
        getById.mockImplementation(async id => ({ akoya_requestid: id, wmkf_GrantCycle: { wmkf_cyclecode: 'J27' } }));
        findByIds.mockImplementation(async ids => ({ records: ids.map(id => ({ akoya_requestid: id, _wmkf_programdirector_value: lead })) }));
        resolveReviewerBindCapability.mockImplementation(async ({ requestId, personId }) => {
          const t = targets.find(x => x.requestId === requestId && x.reviewerId === personId);
          return { kind: 'synthetic', person: { wmkf_emailaddress: personId + '@example.invalid',
            wmkf_emailsource: 'orcid', wmkf_name: t.reviewerName, statecode: 0, _etag: 'p' + version },
            requestState: { kind: 'synthetic', runId: t.run } };
        });
        findByRequest.mockImplementation(async request => Promise.all(
          targets.filter(t => t.requestId === request).map(t => findById(t.suggestionId))));
        findById.mockImplementation(async id => {
          const t = targets.find(x => x.suggestionId === id);
          return { wmkf_appreviewersuggestionid: id, _wmkf_request_value: t.requestId, _wmkf_potentialreviewer_value: t.reviewerId,
            wmkf_selected: true, wmkf_applicantdisposition: null, wmkf_invited: version > 1, _etag: 'v' + version,
            wmkf_accepted: false, wmkf_declined: false, wmkf_externaltokenrevoked: false,
            wmkf_reviewstatus: null, wmkf_responsetype: null, wmkf_emailsentat: null,
            wmkf_responsereceivedat: null, wmkf_materialssentat: null, wmkf_reviewreceivedat: null,
            wmkf_completedat: null, wmkf_endedat: null, wmkf_withdrawnsufficientat: null,
            wmkf_externaltokenexpires: null, ...events.get(id) };
        });
        requestJson.mockImplementation(async (url, options) => call(options?.method || 'GET',
          options?.body || Object.fromEntries(new URL(url, 'http://localhost').searchParams)));
        const output = [];
        for (const requestId of groupIds) {
          const group = targets.filter(t => t.requestId === requestId);
          const saved = group.map(t => ({ name: t.reviewerName, potentialReviewerId: t.reviewerId,
            suggestionId: t.suggestionId, isSyntheticReviewer: true, showScientificEvidence: true }));
          render(<Shortlist requestId={requestId} groups={{ saved, contact: [], pending: [], active: [] }}
            receivedCandidates={[]} batch={[]} />);
          fireEvent.click(screen.getByText('Compare expertise and sources'));
          for (const [i, t] of group.entries()) {
            const ui = within(screen.getByText(t.reviewerName).parentElement);
            fireEvent.click(ui.getByText(/Scientific evidence/));
            fireEvent.click(await ui.findByText('Review D26 assessment'));
            if (!i) fireEvent.click(await ui.findByText('Confirm specialties'));
            fireEvent.click(await ui.findByText('Assess all specialties'));
            await ui.findByText('Assessment history (1)');
            const target = { requestId, suggestionId: t.suggestionId, reviewerId: t.reviewerId, view: 'fit' };
            const state = await call('GET', target);
            expect(state.receipt.version).toBe(`${t.request}-${t.slot}-${t.model}`);
            const source = original.find(x => x.receipt.version === state.receipt.version);
            expect(source.name).toBe(t.reviewerName.slice(7));
            expect(state.receipt).toEqual(source.receipt);
            expect(state.packet).toEqual(source.packet);
            expect(state.cells).toEqual(source.ratings.map(c => ({ ...c, effective: c.fit })));
            for (const c of state.cells) expect(ui.getByText(c.reason)).toBeInTheDocument();
            output.push({ request: t.request, slot: t.slot, reviewer: source.name, model: t.model,
              packet: state.packet, receipt: state.receipt, areas: state.proposal.areas, cells: state.cells });
          }
          const first = group[0];
          const panel = { requestId, suggestionId: first.suggestionId, reviewerId: first.reviewerId, view: 'panel' };
          const readPanel = () => call('GET', panel);
          let plan = await readPanel();
          const change = (id, decision, move) => ({ ...panel, id, decision, move,
            expectedRevision: plan.revision, inputHash: plan.inputHash });
          async function edit(...args) {
            await call('POST', change(...args));
            plan = await readPanel();
          }
          const people = group.map(t => plan.members.find(m => m.id === t.suggestionId));
          expect(people.every(m => m.eligible && m.decision === 'Undecided')).toBe(true);
          const strong = people.find(m => m.cells.some(c => c.effective === 'Strong'));
          const primary = strong || people.find(m => m.cells.some(c => c.effective === 'Supporting')) || people[0];
          const role = (primary.cells.find(c => c.effective === (strong ? 'Strong' : 'Supporting')) || primary.cells[0]).role;
          const others = people.filter(m => m !== primary);
          const id = primary.id;
          if (!scenarios.length) {
            actor = staff;
            expect((await readPanel()).canEdit).toBe(false);
            await call('POST', change(id, 'Reserve'), 403);
            actor = lead;
            const stale = change(id, 'Not a fit');
            await edit(id, 'Not a fit');
            await call('POST', stale, 409);
            await edit(id, 'Undecided');
          }
          await edit(id, 'Invite now');
          const person = group.find(t => t.suggestionId === id);
          const recipient = { suggestionId: id, potentialReviewerId: person.reviewerId,
            name: person.reviewerName, email: person.reviewerId + '@example.invalid' };
          const drafts = { ...panel, action: 'drafts', expectedRevision: plan.revision,
            inputHash: plan.inputHash, recipients: [recipient] };
          expect(await call('POST', drafts)).toEqual({ revision: plan.revision, draftIds: [id] });
          if (!scenarios.length) {
            process.env.J27_REVIEWER_EVIDENCE = 'off';
            await call('GET', panel, 403);
            await call('POST', drafts, 403);
            await call('POST', change(id, 'Reserve'), 403);
            process.env.J27_REVIEWER_EVIDENCE = 'on';
            expect((await readPanel()).inputHash).toBe(drafts.inputHash);
          }
          await call('POST', { ...drafts, recipients: [{ ...recipient, email: 'stale@example.invalid' }] }, 409);
          await call('POST', { ...drafts, recipients: [recipient, recipient] }, 409);
          actor = staff;
          await call('POST', drafts, 403);
          actor = lead;
          // Observe a request hold without changing either member ETag.
          const preHold = change(id, 'Reserve');
          invitationHoldForRequest.mockResolvedValue('held');
          actor = staff;
          const blocked = await readPanel();
          expect(blocked.canEdit).toBe(false);
          expect(blocked.members.find(m => m.id === id).eligible).toBe(false);
          invitationHoldForRequest.mockResolvedValue('allowed');
          actor = lead;
          plan = await readPanel();
          expect(plan.revision).toBe(preHold.expectedRevision);
          expect(plan.members.find(m => m.id === id)).toMatchObject({ stale: true, decision: 'Undecided' });
          const cleared = plan;
          await call('POST', preHold, 409);
          await call('POST', drafts, 409);
          await edit(id, 'Invite now');
          for (const m of others) await edit(m.id, 'Reserve');
          if (others.length) {
            const inactive = group.find(t => t.suggestionId === others[0].id);
            const reserve = { suggestionId: inactive.suggestionId, potentialReviewerId: inactive.reviewerId,
              name: inactive.reviewerName, email: inactive.reviewerId + '@example.invalid' };
            const current = { ...drafts, inputHash: plan.inputHash, expectedRevision: plan.revision };
            await call('POST', { ...current, recipients: [reserve] }, 409);
            await call('POST', { ...current, recipients: [recipient, reserve] }, 409);
            expect(await call('POST', current)).toEqual({ revision: plan.revision, draftIds: [id] });
            const originalBind = resolveReviewerBindCapability.getMockImplementation();
            resolveReviewerBindCapability.mockImplementation(async args => {
              if (args.personId === inactive.reviewerId) throw Object.assign(new Error('inactive'), { code: 'reviewer_person_inactive' });
              return originalBind(args);
            });
            const partial = await readPanel();
            expect(partial.members.find(m => m.id === inactive.suggestionId)).toMatchObject({
              name: 'Unverified reviewer', stage: 'Needs review', eligible: false, cells: [],
            });
            expect(partial.members.find(m => m.id === id).decision).toBe('Invite now');
            resolveReviewerBindCapability.mockImplementation(originalBind);
            plan = await readPanel();
            expect(plan.members.find(m => m.id === inactive.suggestionId).stale).toBe(true);
            await edit(inactive.suggestionId, 'Reserve');
            for (let n = 1; n < others.length; n++) await edit(inactive.suggestionId, undefined, -1);
          }
          if (others.length > 1) {
            await edit(others[1].id, undefined, -1);
            expect(plan.members.find(m => m.id === others[1].id).rank).toBe(1);
            await edit(others[1].id, undefined, 1);
          }
          // Keep a second commitment where the pool still permits a reserve.
          const retained = others.length > 1 && others.at(-1);
          if (retained) {
            await edit(retained.id, 'Invite now');
            events.set(retained.id, { wmkf_invited: true, wmkf_accepted: true, wmkf_responsetype: 100000000,
              wmkf_reviewstatus: 100000000, _etag: 'retained' });
            plan = await readPanel();
          }
          const steps = [];
          const checks = [];
          function record(label, state = plan, destination = steps) {
            const name = key => state.members.find(m => m.id === key).name.slice(7);
            const names = counts => Object.fromEntries(Object.entries(counts).map(([k, ids]) => [k, ids.map(name)]));
            destination.push({ label, members: state.members.map(m => ({ name: name(m.id), stage: m.stage,
              decision: m.decision, stale: m.stale, accessIssue: m.accessIssue, rank: m.rank, cells: m.cells })), areas: state.areas.map(a => ({
              question: a.question, planned: names(a.planned), confirmed: names(a.confirmed),
              suggestion: a.suggestion && name(a.suggestion), options: names(a.alternatives) })) });
          }
          record('Hold cleared', cleared, checks);
          record('Planned');
          const before = change(id, 'Reserve');
          for (const [stage, flags] of [['Awaiting', {}], ['Accepted', { wmkf_accepted: true }],
            ['Declined', { wmkf_selected: false, wmkf_declined: true,
              wmkf_responsetype: 100000001, wmkf_responsereceivedat: '2025-10-06T12:00:00Z',
              wmkf_endedat: '2025-10-06T12:00:00Z', wmkf_externaltokenrevoked: true }]]) {
            events.set(id, { wmkf_invited: true, ...flags, _etag: stage });
            plan = await readPanel();
            expect(plan.members.find(m => m.id === id).stage).toBe(stage);
            for (const a of plan.areas) {
              const covered = ['Strong', 'Supporting'].includes(primary.cells.find(c => c.role === a.role).effective);
              expect([...a.planned.direct, ...a.planned.supporting].includes(id)).toBe(covered && stage !== 'Declined');
              expect([...a.confirmed.direct, ...a.confirmed.supporting].includes(id)).toBe(covered && stage === 'Accepted');
            }
            record(stage);
            if (stage === 'Accepted') {
              for (const [accessIssue, issue] of [['Expired', { wmkf_externaltokenexpires: '2025-01-01' }],
                ['Revoked', { wmkf_externaltokenrevoked: true }]]) {
                events.set(id, { wmkf_invited: true, wmkf_accepted: true, ...issue, _etag: accessIssue });
                const interrupted = await readPanel();
                expect(interrupted.members.find(m => m.id === id)).toMatchObject({ stage, accessIssue });
                expect(interrupted.areas).toEqual(plan.areas);
                record(accessIssue, interrupted, checks);
              }
              events.set(id, { wmkf_invited: true, wmkf_responsetype: 100000004, _etag: 'held' });
              const held = await readPanel();
              expect(held.members.find(m => m.id === id).stage).toBe('Held');
              events.set(id, { wmkf_selected: false, wmkf_declined: true,
                wmkf_reviewreceivedat: '2025-10-05', _etag: 'contradiction' });
              const conflict = await readPanel();
              expect(conflict.members.find(m => m.id === id)).toMatchObject({ stage: 'Needs review', cells: [] });
              record('Held', held, checks);
              record('Needs review', conflict, checks);
              for (const result of [held, conflict]) {
                for (const area of result.areas) {
                  expect([...area.planned.direct, ...area.planned.supporting, ...area.confirmed.direct,
                    ...area.confirmed.supporting]).not.toContain(id);
                }
              }
            }
          }
          await call('POST', before, 409);
          expect(plan.members.filter(m => m.rank)).toHaveLength(others.length - Number(!!retained));
          if (others.length) {
            const remaining = group.find(t => t.suggestionId === others[0].id);
            expect((await call('GET', { ...panel, suggestionId: remaining.suggestionId,
              reviewerId: remaining.reviewerId })).inputHash).toBe(plan.inputHash);
          }
          if (retained) expect(plan.members.find(m => m.id === retained.id).stage).toBe('Accepted');
          expect(plan.members.find(m => m.id === id).cells).toEqual([]);
          await call('GET', { ...panel, view: 'fit', suggestionId: id,
            reviewerId: group.find(t => t.suggestionId === id).reviewerId }, 403);
          const focus = plan.areas.find(a => a.role === role);
          const replacement = focus.suggestion || focus.alternatives.supporting[0];
          fireEvent.click(screen.getByText('Plan panel and reserves'));
          await screen.findByText('Plan revision ' + plan.revision);
          if (replacement) {
            const next = plan.members.find(m => m.id === replacement);
            fireEvent.change(screen.getByLabelText('Plan for ' + next.name), { target: { value: 'Invite now' } });
            await screen.findByText('Plan revision ' + (plan.revision + 1));
            plan = await readPanel();
            const updated = plan.areas.find(a => a.role === role);
            expect(updated.planned.direct.length).toBe(focus.suggestion ? 1 : 0);
            expect(updated.confirmed.direct).toEqual([]);
            record('Manual replacement');
          }
          scenarios.push({ request: first.request, model: first.model, role, primary: primary.name.slice(7), steps, checks });
          cleanup();
        }
        expect(scenarios.filter(s => s.steps[3].areas[s.role - 1].suggestion)).toHaveLength(1);
        const fallbacks = scenarios.map(s => s.steps[3].areas[s.role - 1]);
        expect(fallbacks.filter(a => !a.suggestion && a.options.supporting.length)).toHaveLength(8);
        expect(fallbacks.filter(a => !a.suggestion && !a.options.supporting.length)).toHaveLength(3);
        if (process.env.REVIEWER_PANEL_REPORT === 'yes') {
          fs.writeFileSync('outputs/peer-review-comparison/stage3/results.json', JSON.stringify(scenarios), { mode: 0o600 });
        }
        events.clear();
        const t = targets[0];
        const target = { requestId: t.requestId, suggestionId: t.suggestionId, reviewerId: t.reviewerId, view: 'fit' };
        const read = () => call('GET', target);
        const first = await read();
        const post = { ...target, inputHash: first.inputHash, expectedRevision: first.revision,
          action: 'override', role: 1, fit: 'Supporting', citations: [first.packet[0].id], reason: 'Rehearsal' };
        actor = staff;
        expect((await read()).canEdit).toBe(false);
        await call('POST', post, 403);
        actor = lead;
        const panelTarget = { ...target, view: 'panel' };
        const beforeOverride = await call('GET', panelTarget);
        const decision = { ...panelTarget, id: t.suggestionId, decision: 'Invite now',
          expectedRevision: beforeOverride.revision, inputHash: beforeOverride.inputHash };
        await call('POST', decision);
        await call('POST', post);
        const afterOverride = await call('GET', panelTarget);
        expect(afterOverride.areas[0].planned.supporting).toContain(t.suggestionId);
        expect(afterOverride.members.find(m => m.id === t.suggestionId).cells[0].override).toBe(true);
        const edited = await read();
        version++;
        expect((await read()).cells[0].override.reason).toBe('Rehearsal');
        await call('POST', { ...post, inputHash: edited.inputHash, expectedRevision: edited.revision }, 409);
        const latest = await read();
        await call('POST', { ...post, action: 'reset', expectedRevision: latest.revision, inputHash: latest.inputHash });
        const reset = await call('GET', panelTarget);
        expect(reset.members.find(m => m.id === t.suggestionId).cells[0]).toMatchObject({
          effective: first.cells[0].fit, override: false,
        });
        expect((await query("SELECT * FROM reviewer_fit_history WHERE action='assess'")).rows).toHaveLength(40);
        if (process.env.REVIEWER_FIT_REPORT === 'yes') {
          fs.writeFileSync(file.replace('cases.json', 'results.json'), JSON.stringify(output), { mode: 0o600 });
        }
      });
    });
  } finally {
    process.env = env;
    cleanup();
  }
}, 60000);
