/**
 * Ownership: operation hook: owns discovery/search command; controller owns state and view modules render.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { readSseStream } from '../sse';
import {
  mergeEnrichment,
  parseExcludeList,
  parseReferredSeeds,
  filterExcluded,
  pruneCandidateForRoster,
  withReviewerCandidateKey,
} from '../reviewer-search-logic';
import { rankByRelevance } from '../../../../lib/utils/relevance-score';
import { withReviewerProvenance } from '../../../../lib/utils/reviewer-provenance';
import { reviewerIdentityMatchKeys } from '../../../utils/reviewer-rediscovery';
import { normalizeReviewerName } from '../../../../lib/utils/reviewer-name-match';
import { dedupeByName } from './candidateKeys';
import { readRosterSaveReceipt } from './rosterSaveReceipt';
import { requestEnvelope } from '../../../utils/api-request';

// Only relax automatic suppression when every occurrence is accounted for.
// Explicit exclusions and opaque roster entries always stay blocked.
export function discoveryExclusions(explicit, rosterNames, savedNames, active, saved) {
  const names = [...rosterNames, ...savedNames];
  const retained = new Map();
  for (const row of [...active, ...saved]) {
    const name = normalizeReviewerName(row.name);
    const ids = reviewerIdentityMatchKeys(row).filter(k => !k.startsWith('name:'));
    if (!name || !ids.length) continue;
    if (!retained.has(name)) retained.set(name, []);
    retained.get(name).push(ids);
  }
  const counts = new Map();
  for (const name of names.map(normalizeReviewerName)) counts.set(name, (counts.get(name) || 0) + 1);
  const blocked = new Set(explicit.map(normalizeReviewerName));
  for (const [name, rows] of retained) {
    if (counts.get(name) !== rows.length || blocked.has(name)) retained.delete(name);
  }
  const excluded = [...new Set([...explicit, ...names.filter(name => !retained.has(normalizeReviewerName(name)))])];
  function filter(list) {
    const result = filterExcluded(list, excluded);
    const kept = result.kept.filter(row => {
      const prior = retained.get(normalizeReviewerName(row.name));
      if (!prior) return true;
      const keys = reviewerIdentityMatchKeys(row);
      return prior.every(ids => !ids.some(id => keys.includes(id)) &&
        ids.some(id => keys.some(k => k.split(':')[0] === id.split(':')[0])));
    });
    return { kept, removed: [...result.removed, ...result.kept.filter(row => !kept.includes(row))] };
  }
  return { excluded, filter };
}

export default function useReviewerDiscovery({
  blobUrl, pilot = false, briefRevision, setAdditionalNotes, setBriefRevision,
  requestId,
  excludeText,
  rosterNames,
  rosterActive,
  savedPool,
  savedPoolNames,
  rosterLoaded,
  removingPrevious,
  searchSources,
  noSourcesSelected,
  reviewerCount,
  additionalNotes,
  referredSeedsText,
  referredBy,
  runningRef,
  genRef,
  pushProgress,
  setPhase,
  setError,
  setErrorMeta,
  setProgress,
  setCandidates,
  setUnverified,
  setIdentityComparison,
  setSelected,
  setPromotionNotice,
  setEnrichNote,
  setAnalysis,
  setExcludedRemoved,
  setExportError,
  setBlockedReferredSeeds,
  setRosterIneligible,
  setRosterNote,
  reloadRoster,
  setRosterLoaded,
  setRosterLoadFailed,
}) {
  const reading = useRef(null);
  useEffect(() => () => reading.current?.abort(), [requestId, blobUrl, pilot]);
  const [chat, setChat] = useState({});
  const discuss = useCallback(async (feedback = '', draft = '', revision = null, history = []) => {
    const generation = genRef.current;
    const scope = JSON.stringify([requestId, blobUrl]);
    setChat(previous => ({ ...(feedback ? previous : {}), scope, pending: true, error: null }));
    try {
      reading.current?.abort();
      const request = new AbortController();
      reading.current = request;
      const { signal } = request;
      if (!pilot || !blobUrl || !requestId) throw new Error('Load the current proposal first.');
      // eslint-disable-next-line no-restricted-syntax -- raw fetch: SSE stream via reviewers/sse.js
      const response = await fetch('/api/reviewer-finder/analyze', {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, blobUrl, pilot, analysisMode: 'brief', additionalNotes: draft, feedback, briefRevision: revision,
          history: history.slice(-4).map(({ message, reply }, index, turns) => ({
            message, reply: index === turns.length - 1 ? undefined : reply,
          })),
        }),
      });
      let result;
      let failure;
      await readSseStream(response, ({ event, data }) => {
        if (event === 'result') result = data;
        if (event === 'error') failure = data?.message;
      });
      if (signal.aborted || generation !== genRef.current) return;
      if (failure || !result?.draft || !result.revision) throw new Error(failure || 'Unable to prepare a brief. Please try again.');
      setAdditionalNotes(result.draft);
      setBriefRevision(result.revision);
      setChat({ scope, message: result.message, history });
      return true;
    } catch (error) {
      if (generation === genRef.current && error.name !== 'AbortError') {
        setChat(previous => ({ ...previous, pending: false, error: error.message }));
      }
    }
  }, [requestId, blobUrl, pilot, genRef, setAdditionalNotes, setBriefRevision]);

  const [pendingRun, setPendingRun] = useState(null);
  useEffect(() => {
    if (!pilot || !requestId || !blobUrl || !rosterLoaded) return;
    const generation = genRef.current;
    let closed = false;
    let timer;
    async function refresh() {
      try {
        const result = await requestEnvelope('/api/workbench/reviewer-roster?requestId=' + requestId + '&view=run');
        if (closed || generation !== genRef.current) return;
        if (!result.ok) throw new Error();
        const run = result.data?.run;
        if (!run || (pendingRun?.requestId === requestId && pendingRun.id !== run.id)) {
          if (pendingRun?.requestId === requestId) throw new Error();
          if (result.data?.run === null) await discuss();
          return;
        }
        setAdditionalNotes(previous => previous || run.brief || '');
        setBriefRevision(run.revision);
        if (run.state === 'searching' || run.state === 'contacts') {
          setPhase('running');
          setProgress([run.state === 'contacts' ? 'Finding contact details…' : 'Searching for reviewers…',
            'You can leave this page and return later.']);
          timer = setTimeout(refresh, 10000);
          return;
        }
        if (run.state === 'failed') {
          setError('The search stopped before it finished. Your brief is saved. Select Approve and search to retry.');
          setPhase('error');
          return;
        }
        const snapshot = await reloadRoster(generation);
        if (!snapshot) throw new Error();
        if (closed || generation !== genRef.current) return;
        setAnalysis({ pilotDocumentRevision: run.revision, searchWarnings: run.warnings });
        setUnverified((run.leads || []).map(c => withReviewerCandidateKey(withReviewerProvenance(c))));
        setPhase('results');
        if (run.state === 'partial') setEnrichNote('Some sources or contact details were unavailable. Showing retained results.');
      } catch {
        if (!closed && generation === genRef.current) {
          setError('Search status unavailable. Reload Find before starting another search.');
          setPhase('error');
        }
      }
    }
    refresh();
    return () => { closed = true; clearTimeout(timer); };
  }, [discuss, pilot, requestId, blobUrl, rosterLoaded, pendingRun, genRef, reloadRoster, setPhase, setProgress,
    setError, setUnverified, setEnrichNote, setAnalysis, setAdditionalNotes, setBriefRevision]);

  const runSearch = useCallback(async (requestedMode) => {
    const mode = typeof requestedMode === 'string' ? requestedMode : 'standard';
    let models = {};
    let analyzing = true;
    const myGen = genRef.current;
    if (!blobUrl || runningRef.current !== null || removingPrevious || noSourcesSelected || !rosterLoaded) return;
    runningRef.current = myGen;
    // Exclude set = the manual/applicant box + everything already surfaced for
    // this request (roster, every status) + names already in the saved pool. The
    // union is what makes a re-run find NEW people instead of re-surfacing the
    // same set (S224).
    const effectiveExcluded = Array.from(new Set([
      ...parseExcludeList(excludeText),
      ...rosterNames,
      ...(savedPoolNames || []),
    ]));
    const policy = pilot ? discoveryExclusions(parseExcludeList(excludeText), rosterNames, savedPoolNames || [],
      rosterActive || [], savedPool || []) : null;
    const referredSeeds = parseReferredSeeds(referredSeedsText, referredBy);
    setPhase('running');
    setError(null); setErrorMeta(null); setProgress([]); setCandidates([]); setUnverified([]); setIdentityComparison(null); setSelected(new Set());
    setPromotionNotice(null); setEnrichNote(null); setAnalysis(null); setExcludedRemoved(0); setExportError(null); setBlockedReferredSeeds([]);
    try {
      if (pilot && mode === 'standard') {
        const response = await requestEnvelope('/api/workbench/reviewer-roster', { method: 'POST', body: {
          action: 'approveSearch', requestId, blobUrl, briefRevision, brief: additionalNotes,
          excludedNames: effectiveExcluded, sources: searchSources, reviewerCount, referredSeedsText, referredBy,
        } });
        if (!response.ok || !response.data?.run?.id) throw new Error('Reload Find to check whether the search started.');
        if (genRef.current === myGen) setPendingRun({ requestId, id: response.data.run.id });
        return;
      }
      // 1. Analyze the proposal (Claude). excludedNames soft-blocks Claude's own
      //    suggestions; we still hard-filter discovery results below.
      // eslint-disable-next-line no-restricted-syntax -- raw fetch: SSE stream via reviewers/sse.js; allowlisted per CLIENT_REQUEST_LAYER_PLAN §2.6
      const aRes = await fetch('/api/reviewer-finder/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blobUrl,
          analysisMode: mode,
          ...(pilot && { pilot: true, briefRevision: mode === 'expertise' ? undefined : briefRevision }),
          ...(['expertise', 'staff'].includes(mode) ? { excludeText, referredSeedsText, referredBy, searchSources } : {}),
          requestId: requestId || null,
          excludedNames: effectiveExcluded,
          reviewerCount,
          additionalNotes: additionalNotes.trim() || undefined,
        }),
      });
      let analysisResult = null;
      let streamError = null;
      let analysisTransportError = null;
      try {
        await readSseStream(aRes, ({ event, data }) => {
          if (data?.status === 'model_resolved') models = { ...models, ...data.data };
          if (data?.data?.model && ['fallback', 'analysis_refused'].includes(data.status)) {
            models = { ...models, model: data.data.model };
          }
          if (event === 'error') { streamError = data || { message: 'Analysis failed' }; return; }
          if (data?.error) { streamError = { message: data.error, status: data.status, retryable: data.retryable }; return; }
          if (data?.message) pushProgress(data.message, myGen);
          if (data?.proposalInfo) analysisResult = data;
        });
      } catch (transportError) {
        analysisTransportError = transportError;
      }
      if (streamError) {
        const err = new Error(streamError.message || 'Analysis failed');
        err.status = streamError.status;
        err.caseId = streamError.caseId;
        err.retryable = !!streamError.retryable;
        throw err;
      }
      if (analysisTransportError && !analysisResult) {
        throw new Error('The proposal analysis connection was interrupted before results arrived. Please run the search again.');
      }
      if (analysisTransportError) pushProgress('Analysis results received; continuing after the connection closed.', myGen);
      // Stream ended cleanly but no result frame arrived — almost always a
      // timed-out or dropped connection during the long Claude analysis, not a
      // content problem. Name the likely cause so the user knows to just retry.
      if (!analysisResult) throw new Error("The proposal analysis didn't finish — the connection timed out or dropped before results came back. Please run the search again.");
      if (genRef.current !== myGen) return; // context changed — abort
      analyzing = false;
      setAnalysis(analysisResult);

      // 2. Discover + verify + rank across databases.
      pushProgress('Searching databases for candidates…', myGen);
      // eslint-disable-next-line no-restricted-syntax -- raw fetch: SSE stream via reviewers/sse.js; allowlisted per CLIENT_REQUEST_LAYER_PLAN §2.6
      const dRes = await fetch('/api/reviewer-finder/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          analysisResult,
          // S240: let the server resolve the structured PI identity (Project Leader
          // contact → wmkf_orcid → exact OpenAlex author) for exclusion + COI.
          // Optional; absent/malformed → server falls back to proposal-text identity.
          requestId: requestId || null,
          // Server-side dedup: filter already-surfaced/excluded/saved names out of
          // the database results BEFORE the per-candidate Claude reasoning call, so
          // a re-run doesn't re-spend reasoning tokens (S224). Client filterExcluded
          // below stays as defense-in-depth.
          excludedNames: policy?.excluded || effectiveExcluded,
          referredSeeds,
          options: {
            searchPubmed: searchSources.pubmed,
            searchArxiv: searchSources.arxiv,
            searchBiorxiv: searchSources.biorxiv,
            searchChemrxiv: searchSources.chemrxiv,
            generateReasoning: true,
          },
        }),
      });
      let ranked = null;
      let unverifiedRaw = null;
      let blockedReferredRaw = [];
      let identityComparisonRaw = null;
      streamError = null;
      let discoveryTransportError = null;
      try {
        await readSseStream(dRes, ({ event, data }) => {
          if (event === 'error') { streamError = data?.message || 'Discovery failed'; return; }
          if (data?.error) { streamError = data.error; return; }
          if (data?.message) pushProgress(data.message, myGen);
          if (data?.ranked) ranked = data.ranked;
          if (data?.unverified) unverifiedRaw = data.unverified;
          if (Array.isArray(data?.blockedReferredSeeds)) blockedReferredRaw = data.blockedReferredSeeds;
          if (data?.identityComparison) identityComparisonRaw = data.identityComparison;
        });
      } catch (transportError) {
        discoveryTransportError = transportError;
      }
      if (streamError) throw new Error(streamError);
      if (discoveryTransportError && !ranked) {
        throw new Error('The candidate discovery connection was interrupted before results arrived. Please run the search again.');
      }
      if (discoveryTransportError) pushProgress('Candidate results received; continuing after the connection closed.', myGen);
      if (!ranked) throw new Error('Discovery returned no candidates.');
      if (genRef.current !== myGen) return; // context changed — abort
      setIdentityComparison(identityComparisonRaw);

      // 3. Hard-filter excluded names from the database results — /discover does
      //    NOT honor the soft-block, so without this the panel's "excluded names
      //    are blocked" claim would be false (Codex S210, Finding 3). The same
      //    filter applies to the unverified list so excluded names leak nowhere.
      const filter = policy?.filter || (rows => filterExcluded(rows, effectiveExcluded));
      const { kept, removed } = filter(ranked);
      if (mode === 'expertise' && !kept.length) {
        throw new Error('No new eligible reviewer was found. Adjust the sources or assign a staff search.');
      }
      setExcludedRemoved(removed.length);
      const unverifiedKept = filter(Array.isArray(unverifiedRaw) ? unverifiedRaw : []).kept;

      // 4. Enrich ALL kept candidates now, with every tier (SerpAPI is ~free), so
      //    email + bibliometrics + ORCID/Scholar show on the cards BEFORE the user
      //    selects. Best-effort: a failure leaves un-enriched cards + a note and
      //    still reaches results — it must never fail the search (Finding 10).
      const keyedKept = kept.map(withReviewerCandidateKey);
      let enriched = keyedKept;
      let enrichFailed = false;
      if (keyedKept.length > 0) {
        try {
          pushProgress(`Finding contact info & citation metrics for ${keyedKept.length} reviewer(s)…`, myGen);
          // eslint-disable-next-line no-restricted-syntax -- raw fetch: SSE stream via reviewers/sse.js; allowlisted per CLIENT_REQUEST_LAYER_PLAN §2.6
          const eRes = await fetch('/api/reviewer-finder/enrich-contacts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              candidates: keyedKept,
              options: { usePubmed: true, useOrcid: true, useSerpSearch: true, useClaudeSearch: true },
              // Lets the route re-evaluate institution COI on the post-enrichment
              // affiliation so the badge stays accurate after an affiliation-evidence
              // promotion (Codex P2#1). requestId lets the server use the structured
              // PI-institution union, matching discover's hard drop (S240).
              authorInstitution: analysisResult?.proposalInfo?.authorInstitution || null,
              requestId: requestId || null,
            }),
          });
          let enrichmentResults = null;
          let enrichStreamError = null;
          try {
            await readSseStream(eRes, ({ event, data }) => {
              if (event === 'error' || data?.type === 'error') { enrichStreamError = data?.message || 'enrichment failed'; return; }
              if (data?.type === 'progress' && data.overall) pushProgress(`Enriching ${data.overall.current}/${data.overall.total}…`, myGen);
              if (data?.type === 'complete') enrichmentResults = data.results;
            });
          } catch (transportError) {
            if (!enrichmentResults) throw transportError;
            pushProgress('Contact results received; continuing after the connection closed.', myGen);
          }
          if (enrichStreamError || !enrichmentResults) enrichFailed = true;
          else enriched = mergeEnrichment(kept, enrichmentResults);
        } catch {
          enrichFailed = true;
        }
      }
      if (genRef.current !== myGen) return; // context changed mid-enrich — abort

      // Re-rank with the SAME shared scorer /discover used, now that enrichment
      // has populated real h-index/citations — /discover ranks BEFORE enrichment,
      // so without this re-rank the bibliometrics would never affect ordering
      // (Codex S211 catch). Mirrors discover.js's keyword derivation.
      const proposalKeywords = (analysisResult.proposalInfo?.keywords || '')
        .split(',').map((k) => k.trim()).filter(Boolean);
      enriched = rankByRelevance(enriched.map((c) => withReviewerProvenance(c)), proposalKeywords);
      // Preserve the server's "AI-flagged-off-topic sorts last" guarantee (S238) — the
      // shared scorer orders by relevance score only and would otherwise promote a flagged
      // candidate back to the top after enrichment.
      const offTopic = enriched.filter((c) => c.aiFlaggedNotRelevant);
      if (offTopic.length > 0) {
        enriched = [...enriched.filter((c) => !c.aiFlaggedNotRelevant), ...offTopic];
      }
      const dedupedEnriched = dedupeByName(enriched);
      const deceasedCandidates = dedupedEnriched.filter((candidate) => (
        (candidate.eligibilityStatus || candidate.contactEnrichment?.eligibilityStatus) === 'deceased'
      ));
      const eligibleCandidates = dedupedEnriched.filter((candidate) => (
        (candidate.eligibilityStatus || candidate.contactEnrichment?.eligibilityStatus) !== 'deceased'
      ));

      setCandidates(eligibleCandidates);
      if (!requestId) {
        setRosterIneligible((prev) => dedupeByName([
          ...deceasedCandidates.map(pruneCandidateForRoster),
          ...prev,
        ]));
      }
      // Stamp the stable candidate key NOW (like keyedKept above): the rescue
      // flow records the row on the roster and then confirms identity with
      // possibly-edited contact fields, and only a carried stamp keeps both
      // requests (and local state) on one key.
      setUnverified(unverifiedKept.map((c) => withReviewerCandidateKey(withReviewerProvenance(c))));
      setBlockedReferredSeeds(blockedReferredRaw);
      if (enrichFailed) {
        setEnrichNote('Contact lookup was incomplete — some cards may be missing emails or citation metrics.');
      }

      // Record verified discoveries, then reload the retained roster. Indexed
      // acknowledgments correlate inputs; only GET determines durable buckets
      // and future search exclusions. Unverified suggestions stay ephemeral.
      // Both awaits are generation-guarded so an older run cannot replace a new
      // proposal's state; uncertain outcomes use read recovery, never POST replay.
      let confirmedRecoveryRow = false;
      if (dedupedEnriched.length > 0 && requestId) {
        const pruned = dedupedEnriched.map(pruneCandidateForRoster);
        let postResponse = null;
        try {
          postResponse = await requestEnvelope('/api/workbench/reviewer-roster', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: { requestId, candidates: pruned },
            tolerantBody: true,
            fallbackMessage: 'reviewer-roster save failed',
          });
        } catch { /* a transport failure has an unknown write outcome; reconcile below */ }
        if (genRef.current !== myGen) return;

        const receipt = postResponse?.ok === true
          ? readRosterSaveReceipt(postResponse.data, pruned.length)
          : null;
        let rosterSnapshot = null;
        try {
          rosterSnapshot = await reloadRoster(myGen);
        } catch { /* stale/failed read is reported below */ }
        if (genRef.current !== myGen) return;

        if (!rosterSnapshot) {
          setRosterLoaded(false);
          setRosterLoadFailed(true);
          setCandidates([]);
          setSelected(new Set());
          setRosterNote('Could not confirm all search saves because reviewer state could not be reloaded. Retry reviewer state before searching.');
        } else {
          setRosterLoaded(true);
          setRosterLoadFailed(false);
          const rowsByKey = new Map();
          const rowsInOtherBuckets = new Set();
          for (const bucket of ['active', 'excluded', 'ineligible', 'blocked', 'handled']) {
            for (const row of Array.isArray(rosterSnapshot[bucket]) ? rosterSnapshot[bucket] : []) {
              const key = row?.candidateKey;
              if (typeof key !== 'string' || !key) continue;
              if (bucket === 'active') rowsByKey.set(key, row);
              else rowsInOtherBuckets.add(key);
            }
          }
          for (const key of Array.isArray(rosterSnapshot.savedKeys) ? rosterSnapshot.savedKeys : []) {
            if (typeof key === 'string' && key) rowsInOtherBuckets.add(key);
          }
          const allNames = new Set((Array.isArray(rosterSnapshot.allNames) ? rosterSnapshot.allNames : [])
            .map(normalizeReviewerName).filter(Boolean));
          const candidatesForCurrentRun = [];
          const warnings = new Set();

          if (!receipt) {
            // No trustworthy input-to-key mapping exists. The authoritative GET
            // still replaces saved state, but no fresh card can shadow it.
            setCandidates([]);
            setSelected(new Set());
            setRosterNote('Could not confirm all search saves. Reviewer state was reloaded; run a new search to continue.');
          } else {
            for (let inputIndex = 0; inputIndex < dedupedEnriched.length; inputIndex += 1) {
              const candidate = dedupedEnriched[inputIndex];
              const outcome = receipt.outcomes[inputIndex];
              const key = outcome.candidateKey;
              const isDeceased = deceasedCandidates.includes(candidate);
              if (outcome.status === 'failed' || outcome.status === 'invalid') warnings.add(inputIndex);
              const activeRow = key ? rowsByKey.get(key) : null;
              if (activeRow) {
                if (!isDeceased) {
                  candidatesForCurrentRun.push(activeRow);
                  confirmedRecoveryRow = true;
                }
                else warnings.add(inputIndex);
                continue;
              }
              if (key && rowsInOtherBuckets.has(key)) continue;

              const normalizedName = normalizeReviewerName(candidate?.name);
              const nameAlreadySurfaced = normalizedName && allNames.has(normalizedName);
              if (nameAlreadySurfaced) {
                if (outcome.status === 'recorded' || outcome.status === 'unchanged') warnings.add(inputIndex);
                continue;
              }

              if (outcome.status === 'failed' && !isDeceased && key) {
                // Keep a new failed row as an ephemeral card. The key is the
                // server's correlation key, while saved state remains GET-only.
                candidatesForCurrentRun.push({ ...candidate, candidateKey: key });
                warnings.add(inputIndex);
                continue;
              }
              if (isDeceased || outcome.status === 'recorded' || outcome.status === 'unchanged') {
                warnings.add(inputIndex);
              }
            }
            setCandidates(candidatesForCurrentRun);
            if (warnings.size > 0) {
              setRosterNote(`${warnings.size} search result${warnings.size === 1 ? '' : 's'} could not be confirmed in the request roster. Run another search to rediscover unsaved candidates.`);
            } else {
              setRosterNote(null);
            }
          }
        }
      }
      // Keep `phase` busy until the roster write and readback settle. Otherwise a user can
      // remove prior results while this POST is still in flight, and the two
      // operations can replace client roster state with competing snapshots.
      if (genRef.current !== myGen) return;
      if (mode === 'expertise' && !confirmedRecoveryRow) {
        throw new Error('No new reviewer could be confirmed in the roster. Check reviewer state or assign a staff search.');
      }
      setPhase('results');
    } catch (e) {
      if (genRef.current === myGen) {
        const rawMessage = e?.message || 'Reviewer search failed.';
        const message = /^(load failed|failed to fetch|networkerror when attempting to fetch resource\.?)$/i.test(rawMessage)
          ? 'The reviewer search connection was interrupted before results arrived. Please run the search again.'
          : rawMessage;
        setError(message);
        setErrorMeta({ status: e?.status, caseId: e?.caseId, retryable: !!e?.retryable, mode, models, analyzing });
        setPhase('error');
      }
    } finally {
      if (runningRef.current === myGen) runningRef.current = null;
    }
  }, [blobUrl, pilot, briefRevision, requestId, excludeText, rosterNames, rosterActive, savedPool, savedPoolNames, rosterLoaded, removingPrevious, searchSources, noSourcesSelected, reviewerCount, additionalNotes, referredSeedsText, referredBy, runningRef, genRef, pushProgress, setPhase, setError, setErrorMeta, setProgress, setCandidates, setUnverified, setIdentityComparison, setSelected, setPromotionNotice, setEnrichNote, setAnalysis, setExcludedRemoved, setExportError, setBlockedReferredSeeds, setRosterIneligible, setRosterNote, setRosterLoaded, setRosterLoadFailed, reloadRoster]);

  return { runSearch, chat: chat.scope === JSON.stringify([requestId, blobUrl]) ? chat : {}, proposeBrief: (reply, history) => discuss(reply, additionalNotes, briefRevision, history) };
}
