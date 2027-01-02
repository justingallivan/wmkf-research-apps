/** @jest-environment node */
import fs from 'node:fs';
import { withEvidenceDatabase } from '../fixtures/reviewer-evidence-database';
import { latestFindRun, startFindRun } from '../../lib/services/reviewer-finder/find-run';
import { pilotRevision } from '../../lib/services/reviewer-finder/analyze-pilot-service';
import { recordReviewerRosterCandidates } from '../../lib/services/workbench/reviewer-roster-service';
import { ClaudeReviewerService } from '../../lib/services/claude-reviewer-service';

jest.mock('@vercel/postgres', () => ({ sql: jest.fn() }));

jest.mock('../../lib/services/reviewer-request-authorization', () => ({ authorizeReviewerRequestMutation: jest.fn() }));
jest.mock('../../lib/services/workbench/peer-review-pilot', () => ({ pilotHost: actor => actor && 'sandbox' }));
jest.mock('../../lib/services/reviewer-finder/analyze-pilot-service', () => ({ pilotRevision: jest.fn() }));
jest.mock('../../lib/services/reviewer-finder/load-proposal-service', () => ({ readFindProposal: async () => {
    require('../../lib/services/dynamics/restrictions').checkRestriction('akoya_request');
    return 'private proposal';
  } }));
jest.mock('../../lib/services/reviewer-request-context', () => ({
  loadReviewerRequestContext: async () => ({ cycleCode: 'J27' }), mergeRequestContextIntoAnalysisResult: result => result,
}));
jest.mock('../../lib/services/model-override-loader', () => ({ loadModelOverrides: jest.fn() }));
jest.mock('../../lib/services/claude-reviewer-service', () => ({ ClaudeReviewerService: {
  analyzeProposal: jest.fn(), _callLLM: async () => ({ text: '[{"specialty":"Ecology","source":1,"anchor":"Urban ecology"}]' }),
} }));
jest.mock('../../lib/services/workbench/reviewer-roster-service', () => ({
  recordReviewerRosterCandidates: jest.fn(async () => ({ success: true })),
}));

test('approval survives disconnect, rejects duplicates, keeps the surviving source and fences stale results', async () => {
  await withEvidenceDatabase(async query => {
    await query(fs.readFileSync('lib/db/migrations/140_reviewer_find_runs.sql', 'utf8'), null);
    const actor = '00000000-1234-4123-8123-111111111111';
    const access = { profileId: 2, session: { user: { dynamicsSystemuserId: actor } } };
    const body = { requestId: actor, brief: 'Urban ecology', blobUrl: 'url', sources: { pubmed: true }, excludedNames: [] };
    let task;
    let release;
    pilotRevision.mockResolvedValue('v1');
    ClaudeReviewerService.analyzeProposal.mockImplementation(() => new Promise(resolve => { release = resolve; }));
    const pipeline = {
      waitUntil: promise => { task = promise; },
      runDiscovery: jest.fn(async ({ analysisResult }, _, send) => {
        expect(analysisResult.panelExpertise[0].specialty).toBe('Ecology');
        send('result', { ranked: [{ name: 'Pat Lee' }], unverified: [{ name: 'Other Lead' }] });
      }),
      runContacts: async () => { throw new Error('interrupted'); },
    };
    expect(await startFindRun({}, body, pipeline)).toBeNull();
    expect(await startFindRun(access, { ...body, brief: '' }, pipeline)).toBeNull();
    expect(() => require('../../lib/services/dynamics/restrictions').checkRestriction('akoya_request'))
      .toThrow(/Restrictions not initialized/);
    const run = await startFindRun(access, body, pipeline);
    expect(await startFindRun(access, body, pipeline)).toBeNull();
    expect(pipeline.runDiscovery).toHaveBeenCalledTimes(1);
    expect(await latestFindRun(access, actor)).toMatchObject({ id: run.id, state: 'searching' });
    release({ success: false });
    await task;
    expect(await latestFindRun(access, actor)).toMatchObject({ state: 'partial', leads: [{ name: 'Other Lead' }] });
    expect(recordReviewerRosterCandidates).toHaveBeenCalledTimes(1);
    await startFindRun(access, body, pipeline);
    await latestFindRun(access, actor);
    pilotRevision.mockResolvedValue('v2');
    release({ success: false });
    await task;
    expect(await latestFindRun(access, actor)).toBeNull();
    expect(recordReviewerRosterCandidates).toHaveBeenCalledTimes(1);
    expect((await query('SELECT state FROM reviewer_find_runs ORDER BY started_at DESC')).rows[0].state).toBe('failed');
  });
});
