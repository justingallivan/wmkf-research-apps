---
title: D26 evaluation of reviewer discovery and panel resilience
domain: reviewer-finder
kind: plan
status: historical
summary: "Historical evaluation proposal. Compare Claude defaults, PD edits and discussion separately from discovery strategies using blinded D26 review, invitation histories and replacement scenarios."
owner: product-engineering
related:
  - docs/plans/J27_PEER_REVIEW_PRINCIPLES_2027-01-01.md
  - docs/atlas/dataverse-wmkf-appreviewersuggestion.md
---

# Can a PD assemble a complementary panel that delivers on time?

**Historical research proposal · January 1, 2027.** The [revised Find plan](J27_FIND_IMPLEMENTATION_2027-01-01.md) governs implementation. The experiments and specialty measures below are preserved as originally proposed. They impose no release prerequisites and authorize no additional runs.

**Original research question.** Evaluate the [design principles](J27_PEER_REVIEW_PRINCIPLES_2027-01-01.md) before choosing architecture. The primary comparison asks whether broader discovery leaves more credible replacements for essential expertise after realistic losses, without increasing PD effort. No code, live searches, model runs, messages, production writes or rollout are part of this planning step.

## 1. Establish the baseline and its limits

[VERIFIED via local archives on January 1] The following are snapshots. They may differ from final engagement histories. Paths are relative to the repository in the original workspace. Keep identifiable files private and publish only aggregates.

| Local input | What it establishes |
|---|---|
| `outputs/d26-invitation-baseline/proposals.md` and `sources.md` | November 28 Research snapshot, 23 Phase II proposals, 224 distinct invited people within proposal, 84 initial acceptances (37.5%). Includes activity-based exceptions. |
| `outputs/d26-publications20/comparison.json` and `report.md` | 20 proposals, 291 proposal–candidate slots. Earlier publication-enriched rules covered two required areas on 15 proposals, model-assisted approaches on 19. Fixed lists and no independent PD assessment limit the comparison. |
| `outputs/d26-panel-audit/outcomes.csv`, `candidates.csv` and `audit.py` | Same 20 request numbers, 192 invitations, 74 initial acceptances, 66 recorded reviews (34.4% of invitations). Invitations per proposal ranged from 3 to 21, median 9.5. Only 40 mailbox matches and one name-only match to the historical candidate lists. Verify these links before relying on them. |

The 192 archived outcomes split into 66 received, 62 declined, 23 no response, 18 unknown, 15 withdrawn, 4 accepted only and 4 released. These are the archive's labels. Only 62/192 (32.3%) explicitly say declined. **126/192 (65.6%) had no recorded review at that snapshot.** Neither missing delivery nor a final decline follows from silence. Receipt alone does not establish timeliness.

### Reconstruct the actual sequence

- Inventory all 23 requests. Start with the 20 matched requests. Check document versions, source permissions, dates and the three excluded requests. Report missing inputs and exclusion reasons. Verify cycle membership for meeting-date-only records. If a snapshot is unavailable, recover an authorized read-only export or mark that comparison unavailable.
- Reconcile sent activities with [reviewer engagements](../atlas/dataverse-wmkf-appreviewersuggestion.md). Include removed and closed rows. Use request, engagement and verified person identifiers. Adjudicate aliases and conflicting addresses separately. Never join on name alone. Keep a source and timestamp for each event. Collapse reminders and resends for person-level rates while retaining distinct invitation attempts for workload.
- Reconstruct first invitation, reply and any reversal, materials, reminders, extensions, decline, release, withdrawal, closure without response, review receipt and deadline. Separate failed delivery, unknown and still-open cases. Do not infer invitation waves, replacements, deadlines or timing from row order or a final status. Where event dates are missing, report snapshot outcomes only.
- Reconcile totals against both snapshots. Report acceptance per invite, explicit decline, silence, receipt per invite and per acceptance, on-time receipt, days to response and days to target by proposal. Show source groups and small denominators. Use the actual historical target and deadline when documented. Otherwise show clearly labeled scenarios, including three and four reviews. Report unknowns with best/worst bounds.

## 2. Freeze a fair comparison

Begin with a small walkthrough using 1002916 (overlapping prior experiments), 1003034 (historical structural expertise gap), 1002959 (exclusion and identity checks) and a contrasting field selected before results are seen. Reserve the remaining proposals for a locked comparison. Treat results as exploratory given the small cohort. Use 1000401 for interface rehearsal only.

1. Freeze the proposal, eligible applicant suggestions, exclusions, available bibliography and evidence as of first outreach. Hide invitation history, later publications, staff choices, outcomes and previous ratings from discovery and assessment. Flag any present-day model knowledge or identity data that cannot be time-limited. Report contemporary enrichment separately.
2. Before seeing Claude's suggestions or reviewer names, have an independent PD record the scientific questions, acceptable transferable expertise and intended panel. Keep this reference hidden from brief authors. Allow blind adjudicators to recognize valid needs the reference missed.
3. Reconstruct the historical shortlist and actual invitation sequence as references. Freeze candidate decisions before revealing outcomes.

### Does discussion improve the search brief?

Use the [approved interaction](J27_PEER_REVIEW_PRINCIPLES_2027-01-01.md#start-find-with-a-pd-approved-search-brief). Begin with the same proposal and the same Claude draft in each condition. Keep experimental copies separate from operational records.

| Brief condition | PD task |
|---|---|
| Defaults | Review the untouched draft. Record willingness to approve it and any reason to decline. Keep the unedited version as an offline benchmark. |
| Direct edit | Refine the draft inline without discussion and approve the resulting brief. |
| Discussion | Discuss priorities with Claude, review returned changes, accept or reject individual suggestions, edit as needed and approve the brief. |

The main comparison is **discussion versus direct edit**. Rotate PDs across conditions on different proposals. Where possible, assign different PDs to the same proposal to prevent one conversation influencing a later edit. Record prior familiarity and any missing comparisons. Count active minutes including launch, return, corrections and abandoned attempts. Keep only approved fields, change categories and timing for evaluation. Do not collect private transcripts.

1. **Brief quality and existing candidates.** Present briefs in the same format and randomized order to an independent PD blinded to origin. Judge missed needs, excessive specificity, useful changes in priority and readiness to search. Apply each brief to the same archived candidate evidence. Evaluate resulting shortlists against the same independently adjudicated needs, including replacement depth in section 3. Dropping an essential need cannot earn a coverage gain. This stage cannot establish whether new reviewers would be found.
2. **New candidates.** After separate authorization, rerun discovery for each brief with one prespecified strategy, the same sources, model, effort limits and evidence cutoff. Pool and deduplicate results before blind review. Measure unique PD-qualified additions, lost candidates, shortlist changes and replacement options after historical losses. Report run-to-run variability where repeats are available. Flag unavailable historical inputs and separate present-day searches from frozen replay.

### Which discovery strategy works best?

Hold one agreed brief and revision fixed per proposal across A, B and C. Choose it before seeing search results. Always research papers for candidates in every arm. The difference is how **new names** enter the pool.

| Arm | Discovery |
|---|---|
| A | AI nominations plus applicant suggestions. |
| B | A plus independent literature and citation searches for each broad specialty, run concurrently where inputs allow. Preserve source and overlap before merging. |
| C | A followed by targeted literature searches only where independent alternatives are scarce. Freeze the trigger before evaluation, for example fewer than two qualified options for an essential area. |

Use the same eligibility, authorship, conflict and screening rules. Count one person once per proposal. Evaluate equal-size lists at 10, 15, 20, 25 and 30 where available, plus each full pool. Record exhausted searches. Never pad. Assess each unique person once against all specialties using the same evidence and reasoning model across arms. Distinguish missing evidence, ambiguity, failure and no match. Check the identity and substance of cited papers. Preserve legitimate contact warnings separately.

## 3. Judge scientific quality and replacement depth

**Blind review.** Randomize the pooled candidates. Hide discovery source, prior invitations, outcomes and AI judgments. Show the same evidence for each candidate. Have PDs independently mark whom they would invite, reserve or pass over, which questions they could answer, and why. Collect a second judgment on disputed cases. Blind-rate 30–50 sampled specialty judgments across fields, strengths, thin evidence and namesakes, including ordinary cases. Track false Strong ratings, missed experts and unsupported citations. Then reveal the recommendations and record corrections and time to decide.

**Primary measure.** For each arm and proposal, count how many essential areas retain a PD-qualified replacement after removing each proposed invitee in turn. Report the fraction of proposals where every single loss can be covered. Reassign distinct people across the panel after each loss. A reviewer can cover several areas but cannot fill two seats. Report shared dependencies, viable alternatives per specialty, contact-ready depth and scientific depth separately.

**Historical replay.** Reveal outcomes only after decisions are frozen. Replay actual sends and replies chronologically. At each documented loss, ask whether the proposed pool contained a suitable alternative available at that point. Record when the actual replacement or a completed reviewer was missed and whether another qualified person was found. Preserve the distinction between an available candidate and a known acceptance. Historical invitees are a useful reference, never the sole answer key.

**Stress test.** Use the same observed timing and loss patterns across arms, including clustered declines and accepted reviewers who never submit. Hold target, outreach cadence and replacement policy constant. Sample whole proposal histories where feasible and vary assumptions for unknowns. Use other proposals to estimate scenarios for unobserved outcomes. Never impute individual willingness from another person's response. Report simulated completion by deadline, coverage, invitations, exhausted reserves and PD interventions separately from observed totals. Include a two-thirds explicit-decline scenario as a sensitivity test only.

## 4. Isolate engineering choices

- **Brief approval and revision.** Rehearse 1000401 with no linked reviewer. Promote causal inference, de-emphasize insect ecology and broaden the eligible fields. Test one-click approval, selective acceptance, cancellation, expired discussion, concurrent edits and a replaced proposal. Check that private notes and Initial Assessment drafts remain untouched, external queries omit confidential questions and only approved revisions drive research. After reload, trace priorities through Invite and a Track replacement. Confirm priority-only changes preserve ratings and stale runs cannot overwrite decisions.

- **Research versus judgment.** Start with a capable model for all judgments. On identical research assignments, compare a lighter research model with the capable model for identity errors, relevant works missed, citation accuracy and completeness. Hold the final assessor fixed. Adopt lighter research only if the PD decisions and evidence quality hold up. Test second opinions separately on ambiguous or sole-specialist cases.
- **Background and parallel work.** Replay identical tasks serially and with bounded concurrency. Measure time to first usable comparison, full completion, PD active minutes, retries, source throttling, usage and cost. Separate recorded-source timings from live latency. Check closing and reopening, interrupted work, duplicate results, changed proposals and stale corrections. Background continuity is required even if parallelism saves little time.
- **Reuse.** Compare fresh research with authorized reuse for the same verified person. Record stale affiliations and new papers. Verify a specialty edit changes only affected judgments, a rejected paper loses credit and previous proposal judgments never leak into a new assessment.

## 5. Decision and deliverables

Before unblinding, the PD lead and evaluation owner agree on acceptable scientific error, minimum useful gain in replacement depth and maximum extra PD effort. Compare paired differences per proposal and show exceptions, especially narrow fields. Avoid treating repeated ratings as independent proposals.

- Report discussion versus direct editing separately from defaults and discovery A/B/C. Agree in advance what gain in scientific coverage or replacement depth justifies the additional PD minutes. Identify cases where conversation reveals an overlooked need. If it only improves wording, favor direct edits. Show one anonymized before-and-after brief and its effect on the shortlist.
- Prefer A if additional searches provide no meaningful gain. Prefer C if it provides comparable resilience to B with less PD work. Choose B if it consistently finds otherwise missed, independently qualified reviewers worth the effort.
- Stop reliance on affected results for wrong-person evidence, invented citations, overlooked hard exclusions or stale overrides. Investigate and repeat the affected checks. If automatic fit falls short, retain useful research and revisit assessment. Record an owner and retest condition for any deferral.
- Return a cohort reconciliation, anonymized per-proposal comparison, invitation timeline and replacement examples, model and timing comparison, and a compact Find → Invite → Track walkthrough. Recommend a pool-depth strategy by coverage and observed losses. Report uncertainty if the archive cannot distinguish strategies.

**Next decision.** Review the protocol and incorporate further PD guidance before execution. Separately authorize any paid models or external research and their data scope. Use offline copies and simulated actions throughout. No reviewer contact.
