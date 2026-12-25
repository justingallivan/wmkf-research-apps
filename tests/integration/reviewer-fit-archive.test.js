/** @jest-environment jsdom */
// Local rehearsal only. The private D26 bundle never travels with the source.
import fs from 'node:fs';
import { render, fireEvent, screen, within, cleanup } from '@testing-library/react';
import { withEvidenceDatabase } from '../fixtures/reviewer-evidence-database';
import { withFitArchive, verifyFitBundle } from '../../lib/services/workbench/reviewer-fit-archive';
import handler from '../../pages/api/reviewer-finder/scientific-evidence';
import Shortlist from '../../shared/components/reviewers/ShortlistComparison';
import { requestJson } from '../../shared/utils/api-request';
import { requireAppAccess } from '../../lib/utils/auth';
import { getById, findByIds } from '../../lib/dataverse/adapters/grant-request';
import { findById } from '../../lib/dataverse/adapters/reviewer-suggestion';
import { resolveReviewerBindCapability } from '../../lib/services/test-requests/synthetic-reviewer-capability';

jest.mock('@vercel/postgres', () => ({ sql: jest.fn() }));
jest.mock('../../shared/utils/api-request', () => ({ requestJson: jest.fn() }));
jest.mock('../../lib/utils/auth', () => ({ requireAppAccess: jest.fn(), getUserRole: async () => 'read_write' }));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ getById: jest.fn(), findByIds: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/reviewer-suggestion', () => ({
  findById: jest.fn(), APPLICANT_DISPOSITION_MAP: { recommended: 100000000 },
}));
jest.mock('../../lib/services/test-requests/synthetic-reviewer-capability', () => ({ resolveReviewerBindCapability: jest.fn() }));
jest.mock('../../lib/services/reviewer-roster-store', () => ({ findCandidateBySuggestionAnchor: async () => null }));
jest.mock('../../lib/services/workbench/phase-admission', () => ({ resolvePhaseAdmission: async () => true }));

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
          return { kind: 'synthetic', person: { wmkf_name: t.reviewerName, statecode: 0, _etag: 'p' + version },
            requestState: { kind: 'synthetic', runId: t.run } };
        });
        findById.mockImplementation(async id => {
          const t = targets.find(x => x.suggestionId === id);
          return { wmkf_appreviewersuggestionid: id, _wmkf_request_value: t.requestId, _wmkf_potentialreviewer_value: t.reviewerId,
            wmkf_selected: true, wmkf_applicantdisposition: null, wmkf_invited: version > 1, _etag: 'v' + version };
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
          cleanup();
        }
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
        await call('POST', post);
        const edited = await read();
        version++;
        expect((await read()).cells[0].override.reason).toBe('Rehearsal');
        await call('POST', { ...post, inputHash: edited.inputHash, expectedRevision: edited.revision }, 409);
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
