import { randomUUID } from 'node:crypto';
import { sql } from '@vercel/postgres';
import { actorRefFromSession } from '../../utils/actor-ref';
import { withDalContext } from '../../dataverse/core/context';
import { pilotHost } from '../workbench/peer-review-pilot';
import { authorizeReviewerRequestMutation } from '../reviewer-request-authorization';
import { loadReviewerRequestContext, mergeRequestContextIntoAnalysisResult } from '../reviewer-request-context';
import { pilotRevision } from './analyze-pilot-service';
import { readFindProposal } from './load-proposal-service';
import { loadModelOverrides } from '../model-override-loader';
import { ClaudeReviewerService } from '../claude-reviewer-service';
import { readPanelExpertise } from '../reviewer-discovery-brief';
import { recordReviewerRosterCandidates } from '../workbench/reviewer-roster-service';
import { dedupeReviewerCandidates, filterExcluded, mergeEnrichment, withReviewerCandidateKey,
  pruneCandidateForRoster, parseReferredSeeds } from '../../../shared/components/reviewers/reviewer-search-logic';

async function admit(access, requestId, blobUrl) {
  const actor = actorRefFromSession(access.session);
  const host = pilotHost(actor, requestId);
  if (!host) return null;
  return withDalContext('reviewer-find-run', async () => {
    await authorizeReviewerRequestMutation({ profileId: access.profileId, callerSystemId: actor, requestIds: [requestId] });
    const context = await loadReviewerRequestContext(requestId);
    const revision = await pilotRevision(access, requestId, context.cycleCode, blobUrl);
    return revision ? { host, actor, context, revision } : null;
  });
}

export async function latestFindRun(access, requestId) {
  const actor = actorRefFromSession(access.session);
  const host = pilotHost(actor, requestId);
  if (!host) return null;
  const [run] = (await sql`SELECT id, revision, brief, leads, warnings,
    CASE WHEN state IN ('searching','contacts') AND started_at < now()-interval '14 minutes'
      THEN 'failed' ELSE state END AS state
    FROM reviewer_find_runs WHERE host=${host} AND request_id=${requestId} AND actor=${actor}
    ORDER BY started_at DESC LIMIT 1`).rows;
  if (!run) return null;
  const current = await admit(access, requestId);
  return current?.revision === run.revision ? run : null;
}

export async function startFindRun(access, body, pipeline) {
  const { requestId, blobUrl, briefRevision, excludedNames, sources } = body;
  const brief = typeof body.brief === 'string' && body.brief.trim();
  if (!brief || brief.length > 2000 || !blobUrl || !Array.isArray(excludedNames)
    || !excludedNames.every(n => typeof n === 'string') || !sources) return null;
  const current = await admit(access, requestId, blobUrl);
  if (!current || (briefRevision && current.revision !== briefRevision)) return null;
  const { host, actor, revision } = current;
  const id = randomUUID();
  await sql`UPDATE reviewer_find_runs SET state='failed' WHERE host=${host} AND request_id=${requestId}
    AND state IN ('searching','contacts') AND started_at < now()-interval '14 minutes'`;
  const result = await sql`INSERT INTO reviewer_find_runs (id,host,request_id,actor,revision,brief,state)
    VALUES (${id},${host},${requestId},${actor},${revision},${brief},'searching') ON CONFLICT DO NOTHING RETURNING id`;
  if (!result.rows.length) return null;
  let warnings = [];
  async function update(state, leads = []) {
    return (await sql`UPDATE reviewer_find_runs SET state=${state}, leads=${JSON.stringify(leads)}::jsonb, warnings=${JSON.stringify(warnings)}::jsonb
      WHERE id=${id} AND state IN ('searching','contacts') RETURNING id`).rows.length;
  }
  let stage = 'proposal';
  async function work() {
    // admit() has returned, so its request-scoped Dataverse context has ended.
    const text = await withDalContext('reviewer-find-proposal', () => readFindProposal(requestId, revision));
    stage = 'discovery';
    await loadModelOverrides();
    const apiKey = process.env.CLAUDE_API_KEY;
    const userProfileId = access.profileId;
    const reviewerCount = Math.max(1, Math.min(25, Number(body.reviewerCount) || 15));
    const options = { searchPubmed: !!sources.pubmed, searchArxiv: !!sources.arxiv,
      searchBiorxiv: !!sources.biorxiv, searchChemrxiv: !!sources.chemrxiv, generateReasoning: true };
    async function search(analysisResult, referredSeeds = []) {
      let result;
      await pipeline.runDiscovery({ requestId, analysisResult, options, excludedNames, referredSeeds },
        userProfileId, (event, data) => { if (event === 'result') result = data; });
      if (!Array.isArray(result?.ranked)) throw new Error('Source unavailable');
      return result;
    }
    async function recommendations() {
      const analysis = await ClaudeReviewerService.analyzeProposal(text, apiKey, {
        additionalNotes: brief, excludedNames, reviewerCount, userProfileId, requestContext: current.context, pilot: true,
      });
      if (!analysis.success) throw new Error('Analysis unavailable');
      warnings = analysis.searchWarnings || [];
      return search(analysis, parseReferredSeeds(body.referredSeedsText || '', body.referredBy || ''));
    }
    async function literature() {
      const result = await readPanelExpertise({ pages: [brief], complete: prompt =>
        ClaudeReviewerService._callLLM({ prompt, apiKey, maxTokens: 1000, temperature: 0, userProfileId }) });
      const panelExpertise = result.topics?.filter(t => /^[\p{L} -]{3,55}$/u.test(t.specialty)
        && t.specialty.split(/\s+/).length <= 5).slice(0, 3);
      if (!panelExpertise?.length) throw new Error('No broad fields');
      const keywords = panelExpertise.map(t => t.specialty).join(', ');
      const analysis = mergeRequestContextIntoAnalysisResult({ success: true, reviewerSuggestions: [],
        proposalInfo: { keywords, primaryResearchArea: panelExpertise[0].specialty } }, current.context);
      return search({ ...analysis, panelExpertise, reviewerCount });
    }
    const results = await Promise.allSettled([recommendations(), literature()]);
    const available = results.filter(r => r.status === 'fulfilled').map(r => r.value);
    if (!available.length) throw new Error('Search unavailable');
    let partial = available.length !== 2;
    const collect = key => dedupeReviewerCandidates(filterExcluded(available.flatMap(r => r[key] || []), excludedNames).kept);
    const candidates = collect('ranked').map(withReviewerCandidateKey);
    stage = 'contacts';
    if (!await update('contacts')) return;
    let enriched = candidates;
    if (candidates.length) {
      let received = false;
      try {
        await pipeline.runContacts({ requestId, candidates, options: { usePubmed: true, useOrcid: true,
          useSerpSearch: true, useClaudeSearch: true } }, actor, event => {
          if (event.type !== 'complete') return;
          enriched = mergeEnrichment(candidates, event.results);
          received = true;
          partial ||= !!event.partial;
        });
      } catch { partial = true; }
      partial ||= !received;
    }
    stage = 'revision';
    if ((await admit(access, requestId))?.revision !== revision) throw new Error('Proposal changed');
    stage = 'roster';
    if (enriched.length) {
      const saved = await recordReviewerRosterCandidates({ requestId, candidates: enriched.map(pruneCandidateForRoster) });
      partial ||= !saved.success;
    }
    await update(partial ? 'partial' : 'complete', collect('unverified'));
  }
  pipeline.waitUntil(work().catch(() => {
    // Provider messages may include confidential text. Log only the run and phase.
    console.error('[reviewer-find] background search failed', { id, stage });
    return update('failed');
  }));
  return { id, state: 'searching' };
}
