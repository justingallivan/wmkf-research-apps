/**
 * API Route: /api/reviewer-finder/discover
 *
 * Stage 2 of Expert Reviewer Finder - Database Discovery
 *
 * Accepts analysis results from Stage 1 and:
 * - Track A: Verifies Claude's suggestions via PubMed
 * - Track B: Discovers new candidates from database searches — ARCHIVED OFF S248
 *   (DiscoveryService.TRACK_B_ENABLED=false; gated, dormant). Produces no candidates today.
 * - Generates reasoning for discovered candidates (second Claude call)
 *
 * Uses streaming SSE for real-time progress updates.
 */

import { getUserRole, requireAppAccess } from '../../../lib/utils/auth';
import { nextRateLimiter } from '../../../shared/api/middleware/rateLimiter';
import { BASE_CONFIG } from '../../../shared/config/baseConfig';
import { ClaudeReviewerService } from '../../../lib/services/claude-reviewer-service';
import { loadModelOverrides } from '../../../lib/services/model-override-loader';
import { deriveProposalAuthorNames } from '../../../lib/utils/proposal-authors';
import { getReviewerTimeBudgetSeconds } from '../../../lib/services/reviewer-time-budget';
import { withReviewerProvenance } from '../../../lib/utils/reviewer-provenance';
import { sanitizeReferredSeeds, buildReferredSeedCandidate, blockReferredSeed } from '../../../lib/utils/reviewer-referral-seeds';
import { partitionByExcluded } from '../../../lib/utils/reviewer-name-match';
import { lookupReviewerIdentity } from '../../../lib/services/reviewer-identity-lookup';
import { withDalContext } from '../../../lib/dataverse/core/context';
import { resolveProposalPI, excludePiIdentity, appendPiName, piInstitutions } from '../../../lib/services/proposal-pi-identity';
import { recordCoiDropped } from '../../../lib/services/reviewer-roster-store';
import { pruneCandidateForRoster } from '../../../shared/utils/reviewer-roster-projection';
import { reviewerCandidateKey } from '../../../lib/utils/reviewer-candidate-key';
import {
  institutionEvidenceProjection,
  mintInstitutionEvidenceAttestation,
  reviewerInstitutionPhase2Enabled,
} from '../../../lib/services/reviewer-institution-evidence-attestation';
import { evaluateServerCandidateIndependentIdentity } from '../../../lib/services/reviewer-independent-identity-runtime';

import { findDeceasedEvidence } from '../../../lib/services/contact-enrichment/find-deceased';
import { applyOwnedFindProfile } from '../../../lib/services/contact-enrichment/find-profile-ownership';
import { lookupFindProfile } from '../../../lib/services/contact-enrichment/find-mailbox';

const limiter = nextRateLimiter({ max: 10 });
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Enable verbose logging only in development with DEBUG_REVIEWER_FINDER env var
const DEBUG = process.env.DEBUG_REVIEWER_FINDER === 'true';

function withProvenanceList(candidates) {
  return (Array.isArray(candidates) ? candidates : []).map((candidate) => withReviewerProvenance(candidate));
}

function stripDormantInstitutionEvidence(candidate) {
  if (!candidate || typeof candidate !== 'object') return candidate;
  const {
    independentIdentity: _independentIdentity,
    affiliationAssertions: _affiliationAssertions,
    affiliationAssertionsComplete: _affiliationAssertionsComplete,
    institutionEvidenceAttestation: _institutionEvidenceAttestation,
    serverInstitutionEvidenceReceipt: _serverInstitutionEvidenceReceipt,
    ...incumbentCandidate
  } = candidate;
  return incumbentCandidate;
}

async function recordInstitutionCoiDrops(requestId, candidates, { dropStage, matchSource }) {
  if (!requestId || !GUID_RE.test(String(requestId)) || !Array.isArray(candidates) || candidates.length === 0) return 0;
  try {
    const phase2Enabled = reviewerInstitutionPhase2Enabled();
    const pruned = candidates
      .map((candidate) => {
        const candidateForPersistence = phase2Enabled
          ? candidate
          : stripDormantInstitutionEvidence(candidate);
        return pruneCandidateForRoster({
          ...candidateForPersistence,
          institutionCOIDetails: {
            ...(candidateForPersistence.institutionCOIDetails || {}),
            dropStage,
            matchSource,
          },
        });
      })
      .filter((candidate) => candidate && candidate.name);
    return await recordCoiDropped(requestId, pruned, { dropStage, matchSource });
  } catch (error) {
    console.error('[Discover API] institution COI drop ledger write failed (non-fatal):', error.message);
    return 0;
  }
}

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '2mb',
    },
  },
  // Pinned at the Vercel Pro/Enterprise Fluid-Compute cap (800s) — the platform
  // hard wall. The live search budget is the admin-editable
  // `reviewer.time_budget_seconds` (default 600), enforced below via an
  // AbortSignal deadline (maxDuration is build-time-static, not runtime
  // configurable). See docs/REVIEWER_TIMEOUT_BUDGET_PLAN.md.
  maxDuration: 800,
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Require authentication + app access (before setting up SSE)
  const access = await requireAppAccess(req, res, 'reviewer-finder', 'reviewers');
  if (!access) return;

  const allowed = await limiter(req, res);
  if (allowed !== true) return;

  // Named resolver comparisons are deliberately more restricted than the
  // reviewer-finder app itself. Re-check the uncached server-owned role and
  // fail closed on a lookup miss/error (`getUserRole` returns read_only).
  const canViewIdentityComparison = access.session?.authBypassed === true
    || await getUserRole(access.profileId) === 'superuser';
  const identityComparisons = [];

  await loadModelOverrides();

  // Set up SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const sendEvent = (event, data) => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  // Admin-configurable wall-clock budget for the whole discovery run (default
  // 600s, clamped [120,800]). External DB searches are best-effort (they don't
  // observe the signal), but a fired deadline aborts the Claude reasoning call
  // and the per-batch loop, so an over-budget search surfaces a clear timeout.
  const deadlineController = new AbortController();
  let deadlineTimer = null;
  let budgetSeconds = null;

  try {
    const {
      analysisResult,
      options = {},
      // Cross-run dedup + applicant/staff exclusions (S224). Names already
      // surfaced/excluded/saved for this request are filtered out of the
      // database results SERVER-SIDE, immediately after discovery and BEFORE the
      // per-candidate Claude reasoning call — so a re-run doesn't re-spend tokens
      // reasoning over people we already have. The client also hard-filters
      // (defense-in-depth); this is the token-saver.
      excludedNames = [],
      // Structured-PI identity (S240): the akoya_request GUID lets the SERVER
      // resolve the proposal PI from Dataverse (Project Leader → contact wmkf_orcid
      // → exact OpenAlex author) instead of trusting the LLM-extracted name. Optional
      // — absent or malformed → the route behaves exactly as before (fail-open).
      requestId = null,
      referredSeeds = []
    } = req.body;

    const apiKey = process.env.CLAUDE_API_KEY;
    if (!apiKey) {
      sendEvent('error', { message: 'Claude API key not configured on server' });
      return res.end();
    }

    const userProfileId = access.profileId;

    if (!analysisResult) {
      sendEvent('error', { message: 'Analysis result from Stage 1 is required' });
      return res.end();
    }

    const {
      searchPubmed = true,
      searchArxiv = true,
      searchBiorxiv = true,
      searchChemrxiv = true,
      generateReasoning = true
    } = options;
    const cleanReferredSeeds = sanitizeReferredSeeds(referredSeeds);
    const blockedReferredSeeds = [];

    if (DEBUG) {
      console.log('[Discover API] Received analysisResult:', {
        proposalTitle: analysisResult.proposalInfo?.title,
        authorInstitution: analysisResult.proposalInfo?.authorInstitution,
        proposalAuthors: analysisResult.proposalInfo?.proposalAuthors,
        suggestionCount: analysisResult.reviewerSuggestions?.length,
        suggestions: analysisResult.reviewerSuggestions?.map(s => ({ name: s.name, expertise: s.expertiseAreas }))
      });
    }

    // Always log COI-relevant info for debugging
    console.log('[Discover API] COI check info:', {
      authorInstitution: analysisResult.proposalInfo?.authorInstitution || '(NOT SET)',
      proposalAuthors: analysisResult.proposalInfo?.proposalAuthors || '(NOT SET)'
    });

    // Start the search budget clock (covers DB searches + reasoning).
    budgetSeconds = await getReviewerTimeBudgetSeconds();
    const deadlineAt = Date.now() + budgetSeconds * 1000;
    deadlineTimer = setTimeout(() => {
      const e = new Error('reviewer_time_budget_exceeded');
      e.code = 'reviewer_time_budget_exceeded';
      deadlineController.abort(e);
    }, budgetSeconds * 1000);

    // Structured-PI identity resolution (S240). Runs under the budget deadline that
    // just started (Codex #6) and inside a Dynamics bypass (this route has none
    // otherwise). Fail-OPEN: any non-abort failure leaves piIdentity unresolved and
    // the pipeline behaves exactly as before; an abort/budget signal is RETHROWN so
    // the timeout surfaces (Codex #13).
    let piIdentity = null;
    if (requestId) {
      try {
        piIdentity = await withDalContext(
          'reviewer-discover-pi-identity',
          () => resolveProposalPI(requestId, { signal: deadlineController.signal })
        );
      } catch (err) {
        if (deadlineController.signal.aborted
          || err?.name === 'AbortError'
          || err?.code === 'openalex_timeout'
          || err?.code === 'reviewer_time_budget_exceeded') {
          throw err;
        }
        console.error('[Discover API] PI identity resolution failed (fail-open):', err.message);
        piIdentity = { resolved: false, reason: 'resolution_error' };
      }
      sendEvent('progress', {
        stage: 'pi_identity',
        status: piIdentity?.resolved ? 'resolved' : 'inert',
        message: piIdentity?.resolved
          ? `PI identity resolved via ORCID: ${piIdentity.canonicalName}${piIdentity.institution ? ` (${piIdentity.institution})` : ''}`
          : `Structured PI identity unavailable (${piIdentity?.reason || 'unknown'}) — using proposal-text identity`,
      });
    }

    sendEvent('progress', {
      stage: 'discovery',
      message: 'Starting database discovery...',
      options: { searchPubmed, searchArxiv, searchBiorxiv, searchChemrxiv }
    });

    // Import discovery service
    const { DiscoveryService } = require('../../../lib/services/discovery-service');

    // Run discovery
    // PI-institution UNION for the institution hard drop (S240 Chunk 2a): structured
    // ORCID-current + OpenAlex last-known + LLM authorInstitution. Empty → discover()
    // falls back to the LLM authorInstitution (today's behavior).
    const piInsts = piInstitutions(piIdentity, analysisResult.proposalInfo?.authorInstitution);

    const discoveryResults = await DiscoveryService.discover(analysisResult, {
      searchPubmed,
      searchArxiv,
      searchBiorxiv,
      searchChemrxiv,
      piInstitutions: piInsts,
      signal: deadlineController.signal,
      onIdentityComparison: canViewIdentityComparison
        ? (comparison) => { identityComparisons.push(comparison); }
        : null,
      onProgress: (progress) => {
        sendEvent('progress', progress);
      }
    });

    await recordInstitutionCoiDrops(requestId, discoveryResults.coiDropped, {
      dropStage: 'track_b_discovery',
      matchSource: 'discovery-service.partitionConflicts',
    });

    // Cross-run dedup + applicant/staff exclusions (S224) — EXACT normalized-name
    // filter applied to verified + unverified + discovered NOW, before the
    // per-candidate `generateDiscoveredReasoning` Claude call below, so already-
    // surfaced/excluded names don't re-spend reasoning tokens. This is a SEPARATE
    // pass from the fuzzy `DeduplicationService.filterProposalAuthors` author COI
    // filter (which still runs below) — exact here, fuzzy there, by design.
    if (Array.isArray(excludedNames) && excludedNames.length > 0) {
      const before = discoveryResults.verified.length + discoveryResults.unverified.length + discoveryResults.discovered.length;
      discoveryResults.verified = partitionByExcluded(discoveryResults.verified, excludedNames).kept;
      discoveryResults.unverified = partitionByExcluded(discoveryResults.unverified, excludedNames).kept;
      discoveryResults.discovered = partitionByExcluded(discoveryResults.discovered, excludedNames).kept;
      const removed = before - (discoveryResults.verified.length + discoveryResults.unverified.length + discoveryResults.discovered.length);
      if (removed > 0) {
        sendEvent('progress', {
          stage: 'discovery',
          status: 'deduped',
          message: `Skipped ${removed} already-surfaced or excluded candidate(s) — searching for new reviewers only`
        });
      }
    }

    // IDENTITY-level PI exclusion (S240, Codex #5): if a candidate resolves to the
    // PI's exact identity (shared ORCID / same OpenAlex author id) it is the PI under
    // a name variant the fuzzy author filter could miss. Gated on confirmed/probable.
    if (piIdentity?.resolved) {
      const before = discoveryResults.verified.length + discoveryResults.unverified.length + discoveryResults.discovered.length;
      const v = excludePiIdentity(discoveryResults.verified, piIdentity);
      const u = excludePiIdentity(discoveryResults.unverified, piIdentity);
      const d = excludePiIdentity(discoveryResults.discovered, piIdentity);
      discoveryResults.verified = v.kept;
      discoveryResults.unverified = u.kept;
      discoveryResults.discovered = d.kept;
      const removed = before - (v.kept.length + u.kept.length + d.kept.length);
      if (removed > 0) {
        const names = [...v.removed, ...u.removed, ...d.removed].map((c) => c.name).filter(Boolean);
        sendEvent('progress', {
          stage: 'author_filter',
          status: 'excluded_pi_identity',
          message: `Excluded ${removed} candidate(s) matching the PI's resolved identity (ORCID/OpenAlex): ${names.join(', ')}`
        });
      }
    }

    sendEvent('progress', {
      stage: 'discovery',
      status: 'verified',
      message: `Verified ${discoveryResults.verified.length} Claude suggestions`,
      data: {
        verified: discoveryResults.verified.length,
        unverified: discoveryResults.unverified.length
      }
    });

    const { DeduplicationService } = require('../../../lib/services/deduplication-service');
    const { createInstitutionIdentityResolver } = require('../../../lib/services/institution-identity-resolver');
    const institutionIdentityResolver = createInstitutionIdentityResolver();

    // Filter out proposal authors (PI AND co-investigators) — they should never
    // be reviewers. Derived via the shared helper so this matches the COI set
    // used by enrich-recommended.js (S213 parity — co-PIs were previously
    // dropped here, so a co-PI could slip through as a candidate/coauthor-clean).
    // APPEND the canonical PI name from the structured identity (S240, Codex #15) so
    // the name-fuzzy author filter + coauthor-COI check use the authoritative name
    // even when the LLM extracted it wrong/missing. appendPiName appends-and-dedupes —
    // never replaces the LLM-derived PI + co-investigators (a co-PI dropped here is a
    // COI hole). No-op when the PI is unresolved.
    const proposalAuthors = appendPiName(deriveProposalAuthorNames(analysisResult.proposalInfo), piIdentity);
    let verifiedCandidates = withProvenanceList(discoveryResults.verified);

    {
      if (proposalAuthors.length > 0) {
        const authorFilterResult = DeduplicationService.filterProposalAuthors(
          verifiedCandidates,
          proposalAuthors
        );

        if (authorFilterResult.excluded.length > 0) {
          console.log('[Discover API] Excluded proposal authors:',
            authorFilterResult.excluded.map(c => c.name));

          sendEvent('progress', {
            stage: 'author_filter',
            status: 'excluded',
            message: `Excluded ${authorFilterResult.excluded.length} candidate(s) who are proposal authors`,
            excluded: authorFilterResult.excluded.map(c => ({
              name: c.name,
              reason: c.excludedReason
            }))
          });
        }

        verifiedCandidates = authorFilterResult.filtered;

        // Unverified suggestions are now rescuable through staff identity
        // confirmation, so they must cross the same PI/co-investigator boundary
        // as verified candidates before any response list can expose them.
        const unverifiedAuthorFilterResult = DeduplicationService.filterProposalAuthors(
          discoveryResults.unverified,
          proposalAuthors
        );
        discoveryResults.unverified = unverifiedAuthorFilterResult.filtered;
      }
    }

    // Institution COI = default hard drop with the approved Phase-C read-only
    // flag exception. Current same-institution remains a foundation policy conflict;
    // partitionConflicts only flags when a single low-trust match is contradicted by
    // current-affiliation evidence. Track B already ran the same partition inside
    // DiscoveryService.discover(). A PD-facing excluded summary is emitted for hard drops.
    const authorInstitution = analysisResult.proposalInfo?.authorInstitution;
    const coiInstitutions = (Array.isArray(piInsts) && piInsts.length) ? piInsts : authorInstitution;
    let verifiedWithCOI = verifiedCandidates;

    if (coiInstitutions && (Array.isArray(coiInstitutions) ? coiInstitutions.length : true)) {
      const beforeInst = verifiedWithCOI.length;
      const instPartition = await DeduplicationService.partitionConflictsResolved(
        verifiedWithCOI,
        coiInstitutions,
        [],
        { resolver: institutionIdentityResolver, signal: deadlineController.signal },
      );
      const keptInst = instPartition.filtered;
      const droppedInst = beforeInst - keptInst.length;
      if (droppedInst > 0) {
        const droppedNames = instPartition.institutionConflicts
          .map(c => c.name)
          .filter(Boolean);
        await recordInstitutionCoiDrops(requestId, instPartition.institutionConflicts, {
          dropStage: 'track_a_verified',
          matchSource: 'discover.partitionConflicts',
        });
        sendEvent('progress', {
          stage: 'coi_check',
          status: 'institution_coi_excluded',
          message: `Excluded ${droppedInst} Claude-suggested candidate(s) at the PI's institution: ${droppedNames.join(', ')}`
        });
      }
      if (instPartition.institutionFlagged.length > 0) {
        sendEvent('progress', {
          stage: 'coi_check',
          status: 'institution_coi_flagged',
          message: `${instPartition.institutionFlagged.length} Claude-suggested candidate(s) have low-trust institution COI evidence contradicted by current-affiliation evidence — surfaced read-only`
        });
      }
      verifiedWithCOI = keptInst;
    }

    // Check for coauthor COI if we have proposal authors (reuse the shared array)
    {
      const pubmedVerificationContract = DiscoveryService.pubMedVerificationContract({ searchPubmed, proposalInfo: analysisResult.proposalInfo });
      if (pubmedVerificationContract.enabled && proposalAuthors.length > 0 && verifiedWithCOI.length > 0) {
        sendEvent('progress', {
          stage: 'coi_check',
          status: 'starting',
          message: `Checking coauthorship history with ${proposalAuthors.length} proposal author(s)...`
        });

        verifiedWithCOI = await DiscoveryService.checkCoauthorshipsForCandidates(
          verifiedWithCOI,
          proposalAuthors,
          (progress) => sendEvent('progress', progress),
          { signal: deadlineController.signal }
        );

      } else if (!pubmedVerificationContract.enabled && proposalAuthors.length > 0 && verifiedWithCOI.length > 0) {
        sendEvent('progress', {
          stage: 'coi_check',
          status: 'skipped',
          message: 'Skipped PubMed coauthorship check because PubMed verification is off'
        });
      }
    }

    if (cleanReferredSeeds.length > 0) {
      let seedsForLookup = cleanReferredSeeds;
      if (Array.isArray(excludedNames) && excludedNames.length > 0) {
        const partitioned = partitionByExcluded(seedsForLookup, excludedNames);
        for (const seed of partitioned.removed) {
          blockedReferredSeeds.push(blockReferredSeed(seed, 'already_surfaced_or_excluded'));
        }
        seedsForLookup = partitioned.kept;
      }

      let referredCandidates = [];
      if (seedsForLookup.length > 0) {
        referredCandidates = await withDalContext(
          'reviewer-discover-referred-seeds',
          async () => {
            const built = [];
            for (const seed of seedsForLookup) {
              let lookup = null;
              try {
                lookup = await lookupReviewerIdentity({
                  name: seed.name,
                  email: seed.email || null,
                  orcid: null,
                });
              } catch (lookupErr) {
                console.warn('[Discover API] referred seed identity lookup failed (non-fatal):', lookupErr?.message || lookupErr);
                lookup = { outcome: 'none' };
              }
              built.push(buildReferredSeedCandidate(seed, lookup));
            }
            return built;
          }
        );
      }

      if (proposalAuthors.length > 0 && referredCandidates.length > 0) {
        const seedAuthorFilter = DeduplicationService.filterProposalAuthors(referredCandidates, proposalAuthors);
        for (const seed of seedAuthorFilter.excluded) {
          blockedReferredSeeds.push(blockReferredSeed(seed, 'proposal_author', seed.excludedReason || null));
        }
        referredCandidates = seedAuthorFilter.filtered;
      }

      if (coiInstitutions && (Array.isArray(coiInstitutions) ? coiInstitutions.length : true) && referredCandidates.length > 0) {
        const instPartition = await DeduplicationService.partitionConflictsResolved(
          referredCandidates,
          coiInstitutions,
          [],
          { resolver: institutionIdentityResolver, signal: deadlineController.signal },
        );
        const keptInst = instPartition.filtered;
        const keptNames = new Set(keptInst.map((candidate) => String(candidate.name || '').toLowerCase()));
        for (const seed of referredCandidates) {
          if (!keptNames.has(String(seed.name || '').toLowerCase())) blockedReferredSeeds.push(blockReferredSeed(seed, 'institution_coi'));
        }
        await recordInstitutionCoiDrops(requestId, instPartition.institutionConflicts, {
          dropStage: 'referred_seed',
          matchSource: 'discover.referred.partitionConflicts',
        });
        referredCandidates = keptInst;
      }

      const pubmedVerificationContract = DiscoveryService.pubMedVerificationContract({ searchPubmed, proposalInfo: analysisResult.proposalInfo });
      if (pubmedVerificationContract.enabled && proposalAuthors.length > 0 && referredCandidates.length > 0) {
        referredCandidates = await DiscoveryService.checkCoauthorshipsForCandidates(
          referredCandidates,
          proposalAuthors,
          (progress) => sendEvent('progress', progress),
          { signal: deadlineController.signal }
        );
      }

      if (referredCandidates.length > 0 || blockedReferredSeeds.length > 0) {
        sendEvent('progress', {
          stage: 'referred_seeds',
          status: 'complete',
          message: `Processed ${cleanReferredSeeds.length} externally referred reviewer seed(s): ${referredCandidates.length} surfaced, ${blockedReferredSeeds.length} blocked`
        });
      }
      verifiedWithCOI = [...referredCandidates, ...verifiedWithCOI];
    }

    // Reconcile once after every PubMed-eligible Track-A candidate (including
    // referred seeds) has settled. This avoids an early clean-negative message
    // that a later referred-seed failure would invalidate.
    {
      const pubmedVerificationContract = DiscoveryService.pubMedVerificationContract({
        searchPubmed,
        proposalInfo: analysisResult.proposalInfo,
      });
      const checkedCandidates = verifiedWithCOI.filter(
        (candidate) => candidate.coauthorCheckStatus === 'complete'
          || candidate.coauthorCheckStatus === 'incomplete'
      );
      if (pubmedVerificationContract.enabled && checkedCandidates.length > 0) {
        const coiSummary = DiscoveryService.summarizeCoauthorChecks(checkedCandidates);
        sendEvent('progress', {
          stage: 'coi_check',
          status: coiSummary.status,
          message: coiSummary.message,
        });
      }
    }

    sendEvent('progress', {
      stage: 'discovery',
      status: 'discovered',
      message: `Discovered ${discoveryResults.discovered.length} new candidates`,
      data: {
        discovered: discoveryResults.discovered.length,
        stats: discoveryResults.stats
      }
    });

    // Generate reasoning for discovered candidates (second Claude call)
    let enhancedDiscovered = discoveryResults.discovered;

    if (generateReasoning && discoveryResults.discovered.length > 0) {
      sendEvent('progress', {
        stage: 'reasoning',
        message: `Generating reasoning for ${discoveryResults.discovered.length} discovered candidates...`
      });

      enhancedDiscovered = await ClaudeReviewerService.generateDiscoveredReasoning(
        analysisResult.proposalInfo,
        discoveryResults.discovered,
        apiKey,
        (progress) => {
          sendEvent('progress', progress);
        },
        userProfileId,
        { signal: deadlineController.signal, deadlineAt }
      );

      // SURFACE (do NOT silently drop) candidates the reasoning pass marked off-topic
      // (S238). This gate culled GROUNDED, retrieval-originated real people on a
      // parametric Claude judgment with count-only visibility — the exact LLM-gatekeeping
      // the redesign exists to remove. Keep them, tag them so the UI warns and the ranker
      // sinks them to the bottom, and report the NAMES instead of a bare count.
      const aiFlaggedNames = enhancedDiscovered.filter(c => c.isRelevant === false).map(c => c.name);
      if (aiFlaggedNames.length > 0) {
        enhancedDiscovered = enhancedDiscovered.map(c =>
          c.isRelevant === false ? { ...c, aiFlaggedNotRelevant: true } : c
        );
        sendEvent('progress', {
          stage: 'filtering',
          status: 'ai_flagged_not_relevant',
          message: `${aiFlaggedNames.length} database candidate(s) flagged by AI as possibly off-topic — surfaced (ranked last), not dropped: ${aiFlaggedNames.join(', ')}`
        });
      }
    }

    // Filter out proposal authors from discovered candidates too (same shared set)
    if (enhancedDiscovered.length > 0) {
      if (proposalAuthors.length > 0) {
        const discoveredFilterResult = DeduplicationService.filterProposalAuthors(
          enhancedDiscovered,
          proposalAuthors
        );

        if (discoveredFilterResult.excluded.length > 0) {
          console.log('[Discover API] Excluded proposal authors from discovered:',
            discoveredFilterResult.excluded.map(c => c.name));

          sendEvent('progress', {
            stage: 'author_filter',
            status: 'excluded_discovered',
            message: `Excluded ${discoveredFilterResult.excluded.length} discovered candidate(s) who are proposal authors`
          });
        }

        enhancedDiscovered = discoveredFilterResult.filtered;
      }
    }

    // Discovered (Track B) candidates already ran the PI-institution policy partition
    // inside DiscoveryService.discover(), so no second institution-COI pass is needed here.

    // Combine and rank all candidates
    const proposalKeywords = analysisResult.proposalInfo?.keywords?.split(',').map(k => k.trim()) || [];

    const combinedResults = {
      verified: verifiedWithCOI,
      unverified: withProvenanceList(discoveryResults.unverified),
      discovered: withProvenanceList(enhancedDiscovered),
      stats: discoveryResults.stats
    };

    const rankedCandidates = DiscoveryService.rankAllCandidates(
      combinedResults,
      proposalKeywords
    );

    // Close the boundary race: if the deadline fired while the final LLM call /
    // ranking was resolving, surface the timeout instead of a success result.
    if (deadlineController.signal.aborted) {
      throw deadlineController.signal.reason || new Error('reviewer_time_budget_exceeded');
    }

    // Durable observability for the fail-open PI resolution (Codex #18): a progress
    // event is transient, so stamp a non-sensitive status onto the final stats so
    // "no structured-PI coverage" is visible after the stream closes.
    discoveryResults.stats.piIdentity = requestId
      ? { resolved: !!piIdentity?.resolved, reason: piIdentity?.resolved ? null : (piIdentity?.reason || 'unknown') }
      : { resolved: false, reason: 'no_request_id' };

    verifiedWithCOI = withProvenanceList(verifiedWithCOI);
    if (options.useSerpSearch === true && process.env.SERP_API_KEY) {
      // Leave time to emit the discovery result even when faculty sites respond slowly.
      const lookupDeadline = deadlineAt - 5000;
      const unverified = discoveryResults.unverified;
      for (let start = 0; start < unverified.length && Date.now() < lookupDeadline; start += 3) {
        await Promise.all(unverified.slice(start, start + 3).map(async candidate => {
          const notice = await findDeceasedEvidence(candidate, { useSerpSearch: true,
            credentials: { serpApiKey: process.env.SERP_API_KEY }, signal: deadlineController.signal, deadlineAt: lookupDeadline });
          if (notice) {
            Object.assign(candidate, { eligibilityStatus: notice.status, eligibilityReason: notice.reason, eligibilityEvidence: notice.evidence });
            return;
          }
          const review = await lookupFindProfile(candidate, {
            credentials: { serpApiKey: process.env.SERP_API_KEY },
            signal: deadlineController.signal,
            deadlineAt: lookupDeadline,
          });
          const contact = { ...candidate.contactEnrichment, tierResults: { ...candidate.contactEnrichment?.tierResults } };
          if (applyOwnedFindProfile(candidate, contact, review)) {
            candidate.email = contact.email;
            candidate.emailSource = contact.emailSource;
            candidate.contactEnrichment = contact;
          } else if (review.profile) candidate.findProfileReview = { ...review, reason: 'missing_address' };
        }));
      }
      deadlineController.signal.throwIfAborted();
    }
    let unverifiedWithProvenance = withProvenanceList(discoveryResults.unverified);
    enhancedDiscovered = withProvenanceList(enhancedDiscovered);
    let rankedWithProvenance = withProvenanceList(rankedCandidates);

    // Phase 2 is server-only, exact-on, and dormant. Build the independent
    // identity result at the last server-owned discovery point, then sign the
    // bounded identity + dated-affiliation projection before it crosses the
    // browser. Candidates without proposal-citation lineage explicitly remain
    // not evaluable; no selection or write predicate reads this result yet.
    const institutionPhase2Enabled = reviewerInstitutionPhase2Enabled();
    if (institutionPhase2Enabled && requestId && GUID_RE.test(String(requestId))) {
      const evidenceByCandidateKey = new Map();
      for (const candidate of rankedWithProvenance) {
        const independentIdentity = await evaluateServerCandidateIndependentIdentity({
          requestId,
          candidate,
          authority: 'server_discovery',
          signal: deadlineController.signal,
        });
        const withEvidence = independentIdentity
          ? { ...candidate, independentIdentity }
          : candidate;
        const institutionEvidenceAttestation = await mintInstitutionEvidenceAttestation({
          requestId,
          candidate: withEvidence,
        });
        evidenceByCandidateKey.set(reviewerCandidateKey(withEvidence), {
          independentIdentity: withEvidence.independentIdentity || null,
          affiliationAssertions: withEvidence.affiliationAssertions || [],
          affiliationAssertionsComplete: institutionEvidenceProjection(withEvidence)
            .affiliationAssertionsComplete,
          institutionEvidenceAttestation,
        });
      }
      const attachEvidence = (candidate) => {
        const evidence = evidenceByCandidateKey.get(reviewerCandidateKey(candidate));
        return evidence ? { ...candidate, ...evidence } : candidate;
      };
      verifiedWithCOI = verifiedWithCOI.map(attachEvidence);
      unverifiedWithProvenance = unverifiedWithProvenance.map(attachEvidence);
      enhancedDiscovered = enhancedDiscovered.map(attachEvidence);
      rankedWithProvenance = rankedWithProvenance.map(attachEvidence);
    } else if (!institutionPhase2Enabled) {
      // Producers may collect typed evidence internally, but exact-off keeps
      // the incumbent SSE DTO byte-for-byte compatible at this boundary.
      verifiedWithCOI = verifiedWithCOI.map(stripDormantInstitutionEvidence);
      unverifiedWithProvenance = unverifiedWithProvenance.map(stripDormantInstitutionEvidence);
      enhancedDiscovered = enhancedDiscovered.map(stripDormantInstitutionEvidence);
      rankedWithProvenance = rankedWithProvenance.map(stripDormantInstitutionEvidence);
    }

    // [S266 TEMP DEBUG — REMOVE after the generation-exclusion review] Names only
    // (no proposal content). Audits which Claude-GENERATED Track-A suggestions
    // survived to the UI (verified / needs-review) vs were dropped by the
    // verification + COI + proposal-author + relevance/dedup filters. The dropped
    // set is generated-minus-surfaced (honorifics stripped for the comparison,
    // since normalizeSuggestionSource strips them before verification).
    try {
      const { normalizeReviewerName } = require('../../../lib/utils/reviewer-name-match');
      const norm = (n) => normalizeReviewerName(String(n || ''));
      const generated = (analysisResult.reviewerSuggestions || []).map((s) => s.name).filter(Boolean);
      const verifiedNames = verifiedWithCOI.map((c) => c.name).filter(Boolean);
      const needsReviewNames = unverifiedWithProvenance.map((c) => c.name).filter(Boolean);
      const surfaced = new Set([...verifiedNames, ...needsReviewNames].map(norm));
      const droppedNames = generated.filter((n) => !surfaced.has(norm(n)));
      console.log('[Discover API] S266 generation audit:', JSON.stringify({
        generatedCount: generated.length,
        generated,
        verified: verifiedNames,
        needsReview: needsReviewNames,
        droppedByFilters: droppedNames,
      }));
    } catch (auditErr) {
      console.error('[Discover API] S266 generation audit failed (non-fatal):', auditErr.message);
    }

    const identityComparison = canViewIdentityComparison && identityComparisons.length > 0
      ? {
        runId: identityComparisons.every((row) => row.runId === identityComparisons[0].runId)
          ? identityComparisons[0].runId
          : null,
        resolverMode: identityComparisons.every((row) => row.resolverMode === identityComparisons[0].resolverMode)
          ? identityComparisons[0].resolverMode
          : 'mixed',
        ...(identityComparisons.every((row) => row.baselineKind === identityComparisons[0].baselineKind)
          && identityComparisons[0].baselineKind
          ? { baselineKind: identityComparisons[0].baselineKind }
          : {}),
        // Explicit response allowlist: a future runtime observer field cannot
        // silently expand this privileged SSE contract.
        candidates: identityComparisons.map((row) => ({
          candidateKey: row.candidateKey,
          reviewerName: row.reviewerName,
          claimedInstitution: row.claimedInstitution,
          baselineKind: row.baselineKind,
          baselineDecision: row.baselineDecision,
          legacyDecision: row.legacyDecision,
          worksDecision: row.worksDecision,
          combinedDecision: row.combinedDecision,
          combinedReason: row.combinedReason,
          anchorsAgree: row.anchorsAgree === true,
          comparisonStatus: row.comparisonStatus,
          differenceReason: row.differenceReason,
        })),
      }
      : null;

    sendEvent('result', {
      verified: verifiedWithCOI,
      unverified: unverifiedWithProvenance,
      discovered: enhancedDiscovered,
      ranked: rankedWithProvenance,
      blockedReferredSeeds,
      stats: discoveryResults.stats,
      ...(identityComparison ? { identityComparison } : {}),
    });

    sendEvent('complete', {
      message: 'Discovery complete',
      totalCandidates: rankedWithProvenance.length,
      verifiedCount: verifiedWithCOI.length,
      discoveredCount: enhancedDiscovered.length
    });

  } catch (error) {
    console.error('Discover API error:', error);
    if (deadlineController.signal.aborted) {
      const mins = budgetSeconds ? Math.round(budgetSeconds / 60) : null;
      sendEvent('error', {
        message: `Discovery stopped after exceeding the configured ${mins ? `${mins}-minute ` : ''}time budget. An admin can raise it (up to 13 minutes) under Settings at /admin.`,
        timeout: true,
      });
    } else {
      sendEvent('error', {
        message: BASE_CONFIG.ERROR_MESSAGES.PROCESSING_FAILED,
        details: process.env.NODE_ENV === 'development' ? error.message : undefined
      });
    }
  } finally {
    clearTimeout(deadlineTimer);
  }

  res.end();
}
