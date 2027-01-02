---
title: J27 Find implementation plan
domain: reviewer-finder
kind: plan
status: active
summary: "Help a PD assemble a credible cohort, understand each recommendation and reach reviewers with minimal manual work."
owner: product-engineering
related:
  - docs/plans/J27_PEER_REVIEW_PRINCIPLES_2027-01-01.md
  - docs/plans/J27_PEER_REVIEW_CONSOLIDATION_2026-12-31.md
---

# Find reviewers

**[PLANNED] January 1, 2027.** This governs pilot Find. The [decisions](J27_PEER_REVIEW_PRINCIPLES_2027-01-01.md) supersede earlier Find specialty requirements. No implementation or release is authorized here.

Find should answer two questions for the PD.

1. Who could give us a useful scientific review, and why?
2. Is this the right person, and how can we reach them?

## What the PD sees

**Step 6 · Present the recommendation.** The first five checks feed one row. No general confidence score, checklist or Needs review queue. This replaces the warning queue in December F7. Show competing identities side by side only when genuinely ambiguous. Let the PD choose, correct or skip. Link shared papers newest first without requiring acknowledgment. Establish actual shared appointments before excluding for institutional overlap. A network tie alone is insufficient. Show unresolved suspicion as advisory evidence alongside any shared papers. Neither advisory blocks Save, planning or outreach. Explain automatic exclusions. Missing evidence or interrupted work creates no PD task.

Show existing results immediately. Assignment never starts discovery. Keep existing candidates usable without brief approval. Above them, keep the approved brief compact with Edit, Discuss with Claude and an explicit search action. On first use, show Claude’s editable draft. Approval starts research. Existing reviewers remain usable while research runs. Keep source selection, exclusions and advanced search refinements under Settings. Keep adding referrals and their referrer easy to find. Preserve staff handoff and recovery when relevant.

| Reviewer | Why this person | Contact | Shortlist |
|---|---|---|---|
| Name and institution | A short scientific reason or proposed contribution | Full recommended email, editable on expansion | Save or Saved |

**Walkthrough decision · January 1, 2027.** State each problem once. Use the warning as the action. Keep origin and email evidence in the expansion. A provisional role can say “Could evaluate the experimental design” without claiming authorship. Use “No scientific explanation available” when there is no supported reason. Keep eligibility and coauthor warnings with the person. Leave the shortlist cell empty when Save is unavailable. Never put a second contact instruction there.

- Keep All, Applicant, Search and Saved filters, counts, scoped selection and bulk save. Count people once within each view. Preserve multiple origins and referral history. Match by supported identity links. Never merge namesakes on name alone.
- Read-only justification. Use broad scientific judgment. No specialty editor, confirmation, ratings, pending columns, theme checkmarks or PD editing of AI text. No requirement to assign a reviewer to a question.
- Show the complete permitted address on every collapsed row, with evidence on expansion only. Wrap on narrow screens. Never expose quarantined leads or a possible namesake’s address. If no displayable address exists, show the reason and next action instead.
- Expand once for supporting papers, profile, affiliation, contact evidence and corrections. Use one presentation per person. Keep coauthorship advisory with shared paper links. The corner × closes only the paper window and never dismisses the advisory. Distinguish an incomplete check from a clean result. Preserve eligibility blocks and invitation safeguards.
- Offer one Edit email action for this proposal’s invitation. Show Add email inline in Invite if missing. Preserve write permissions and read-only help. No destination picker, Verified badge or permanent Contact edits. Save never sends email.

## Implementation order

Source observations below are **[VERIFIED via branch source at 316861c4d]**. Use two independently testable stages. Walk through steps 1–2 with existing search first. Steps 3–4 require a separate technical check before implementation. Keep existing search available until the complete brief and background flow works. Neither stage implies promotion. No live deployment or data assumptions.

### 1. Simplify the pilot comparison

[SearchResults](../../shared/components/reviewers/search/SearchResults.js) uses the comparison context to select the pilot table. [FindScience](../../shared/components/reviewers/FindScience.js) supplies that context and loads evidence for linked rows. Ordinary discoveries without those links get Pending. [Invite](../../shared/components/reviewers/ReviewerPanelPlan.js) also consumes specialty data.

Select the table independently of specialty data. Retain linkage, saved state, changed-record guards and evidence access, including saved-only rows. Hide the editor and nested ReviewerFit controls only in pilot Find. Keep the existing find-fit read initially. It supplies edit permission, evidence version parity and document freshness. Retire it from this path only after equivalent server checks exist. A failed or mixed rating read must leave the list usable with affected evidence edits disabled. Test alternate documents and missing comparison context without leaking evidence across documents. Preserve the expertise retry and staff handoff on analysis refusal. Preserve historical data and shared services. Preserve Invite ratings, ordering and Reserve. Apply the contact decision below through Track. Carry scientific reasons into Invite. Omit coverage claims when ratings are absent. No automatic write of a brief into their specialty records. Test a new proposal with no linked reviewer and existing panels with ratings.

**PD-approved wording change.** ReviewerPanelPlan.js:280 tells the PD to confirm specialties in Find. For unconfirmed pilot proposals only, replace this sentence with “No specialty ratings are available for this proposal.” No editor under Settings, new ratings or change to panel logic. Walk a fresh proposal through shortlist, Invite now and Reserve with no confirmed specialties. If any action requires confirmation, stop and surface that dependency before removing the editor.

### 2. Make reasons and contact reliable

[Discovery](../../pages/api/reviewer-finder/discover.js) requests reasons. The [roster projection](../../shared/utils/reviewer-roster-projection.js) retains reasoning, which can also describe an identity failure. [CandidateCard](../../shared/components/reviewers/search/CandidateCard.js) can show a reason after expansion. [Contact actions](../../shared/components/reviewers/search/useReviewerContactActions.js) have different persistence targets.

- Trace each origin through discovery, enrichment, roster readback and shortlist. Separate scientific explanation from referral credit, identity messages and lookup failures. Reuse a supported explanation first. In this stage classify and display existing reasons only. Defer new generation to step 4. Cite only attributable work. Retry interrupted research automatically without assigning paper review or lookup tasks. Distinguish pending, failed and no evidence. Never transform failure text into an endorsement.
- Follow the [contact decision](J27_PEER_REVIEW_PRINCIPLES_2027-01-01.md#contact-discovery-and-correction-planned) across all origins and saved rows. Research independently in the background. Have AI choose one reasonable direct address and stop. Keep a plausible supplied address if lookup finds nothing better. Preserve source and evidence separately from the recommendation. Enforce permissions, holds and recipient checks.
- Carry the recommendation through Save, reload, Invite and Reserve. Differences, aliases and missing corroboration alone never require verification clicks or restrict planning. If genuinely missing, allow shortlisting and offer Add email before sending. Keep wrong-person evidence separate. Never bypass a hold or claim verification without proof.
- In Track, offer correction and PD-approved resend or replacement after a bounce or wrong-recipient reply. Preserve invitation history. Silence follows ordinary reminder and replacement options.
- Recheck after corrections, clear stale claims on identity change, reload authoritative state and show partial failures beside affected people. Read back the proposal-specific invitation address across Find, Invite and Track. Preserve confirmed identity and any reasonable address through interrupted research. Never allow a late lookup to undo a correction or revive a rejected candidate.

During a new search keep retained people visible. Test canceled or refused searches and the staff fallback. Before display, distinguish explicit name exclusions from automatic suppression of previously seen people. The [deduplication helper](../../shared/components/reviewers/reviewer-search-logic.js) prefers exact identity keys. Trace candidate-key fallback and normalized-name filtering on both client and server. Keep explicit exclusions effective, preserve distinct identified namesakes and flag unresolved collisions. Do not silently transfer evidence between people.

### 3. Give the PD control of the search

First verify storage, edit permissions, concurrency and the durable proposal reference. Exercise the brief independently before enabling its search action. Only the discussion is optional. Bind the draft and approved brief to the proposal and document revision independently of any candidate. Allow direct approval, editing or optional discussion using the Initial Assessment interaction. Return one editable discussion draft to accept or discard. Only explicit search approval starts discovery. Keep transcripts and private notes out of shared guidance. Pass only general scientific search terms to public sources. If discussion fails, direct editing works. Preserve older results with their origin when guidance changes. Flag stale reasons and require fresh approval on proposal replacement.

### 4. Let research finish after the PD leaves

[Discovery today](../../shared/components/reviewers/search/useReviewerDiscovery.js) chains browser requests and retains unverified suggestions temporarily. The [operational roster](../atlas/postgres-reviewer-find-roster.md) remains the source for retained results.

Before implementation, verify the existing authorized job runner, storage, retention and request access against the Atlas and live target. Document any required migration separately. Reuse existing facilities where suitable. Do not treat an open browser stream as a background worker.

Verify durable access to the exact authorized proposal revision without relying on a temporary browser URL. Establish where unresolved leads can safely persist, who can see them, when they expire and how they remain separate from confirmed identities. Validate identity reconciliation across retries and reloads. Confirm the job survives process loss before promising background completion.

Start one durable run per approved search action. Capture request, revision and authorized actor. Deduplicate retries. Overlap AI nominations and literature work after shared inputs are ready. Enrich people as available. Generate missing or stale explanations from attributed evidence and the approved guidance. Bind each to the person, evidence, document and brief revisions. Use capable judgment for recommendations and simpler retrieval where reliable. Keep partial results and unresolved leads recoverable in their appropriate states without promoting them to verified records. Reconcile against current roster and exclusions before publishing. Reject stale writes. Show progress, source failures and retry for unfinished work on return. A second search must preserve prior decisions. No automatic invitations.

## Acceptance before release

**Recommendation walkthrough.** From the approved brief through parallel discovery, Save, reload and Invite, verify that a routine candidate needs only a shortlist decision in Find. Open a namesake comparison and skip it without blocking other rows. Save a coauthor without acknowledgment. Verify automatic exclusion, background recovery and no review queue after reload.

**Contact walkthrough across stages.** Try departmental aliases, a likely typo and a plausible supplied address with no independent hit. Expect one editable address and no routine verification task through Save, reload, Invite and Reserve. Confirm an edit survives late lookup. Try a missing address, a known wrong recipient and a hold separately. Simulate a bounce, a misdirected reply and silence in Track. Only the first two call for contact correction. No automatic resend.

- Open existing suggestions before brief approval. Confirm assignment and discussion alone start no search. Try one revised draft and discard it. Compare an established shared appointment with an uncertain one. Only the established conflict excludes. Closing shared papers leaves the advisory visible.
- On an unrated proposal, check scientific reasons and no coverage claim in Invite. Add or correct email there without returning to Find. Verify the proposal address survives reload without changing another proposal or creating a Contact. Simulate decline and acceptance with a corrected email, including honorarium opt-out. Preserve the existing acceptance workflow for Contact creation or linking and staff reconciliation of differing primary addresses.

### Stage 1 · compact Find with existing search

- First prove Invite now and Reserve work for an eligible reviewer on an unconfirmed fresh proposal. Scope the approved wording to pilot and unconfirmed together. Verify unchanged nonpilot text and existing ratings.
- Simulate one failed find-fit read, mixed revisions, refresh and an alternate document. Keep the roster and authoritative saved state visible without requiring the comparison provider. Show only current, authorized evidence for the matching person and document. Disable affected edits until checks succeed. Ensure no specialty columns, summaries or rating controls appear anywhere in pilot Find.
- Require positive evidence that text is a scientific reason. For ambiguous legacy text show “No scientific explanation available” without a lookup action. Test unknown failure wording after reload. Treat manual entry as provenance only. Verify no badge or manual verification prompt appears on retry.
- Test distinct namesakes across repeated searches. Separate explicit exclusions from automatic name suppression at discovery and readback. Confirm a new run keeps retained rows visible.

- Exercise an ordinary 20-person list and an empty request. Check a supported recommendation, uncertain identity, coauthor overlap and no papers. Include applicant, search, staff and referral origins, overlapping sources and distinct namesakes. Check readable full addresses, narrow screens, keyboard use and one expansion.
- Test permission boundaries, suppressed contact details, unchecked applicant address, missing address, wrong-person evidence, conflict repair, Save versus Invite, bulk partial failure and reload. Verify saved-only rows and restored existing panels. Include interrupted lookup after identity confirmation, a read-only PD, stale evidence version, and contact readback after reload. Prove Invite and Track behavior still works without opening Find’s former editor.

### Stage 2 · preflight and acceptance

Before coding steps 3–4, record verified support or gaps for authorized worker execution, durable document revision access, brief storage and unresolved lead persistence. Resolve gaps before relying on those facilities. Stage 1 can proceed independently.

- Test approval without a candidate, rejected chat changes, document replacement, tab closure, worker interruption, duplicate starts, late completions after correction, exclusion and one source failing. Verify actual stored results after reopening. Check no private text reaches external search.

### Both stages

- Run affected unit, integration, authorization, migration if applicable, lint and build gates. Use protected Preview with sandbox data and the documented Preview URI configuration. Walk through 1000401 and 1003534 where available or use equivalent fixtures. No live invitations. Production requires separate approval.

## Independent review record

Historical pilot reviews below predate the clean-sheet decisions. The acceptance cases above govern the revised design.

Both Neon and Fable reviewed the same initial draft and numbered source excerpts independently. Both supported the PD-facing design and requested revision before implementation. The second review is recorded below.

- **Both** identified the Invite instruction, evidence permissions coupled to ratings, name-based suppression and the need to separate the two stages. Addressed above, with the Invite wording exception approved by the PD.
- **Neon** requested retention of visible results, staff fallback and contact readback. Included in steps 1–2.
- **Fable** requested safe saved-only email display, partial verification recovery, delayed generation, durable document access and explicit unresolved-lead storage checks. Included in steps 2–4.
- **Source check** — the name of dedupeByName is misleading. It delegates to dedupeReviewerCandidates, which uses identity keys before fallback. The real remaining question is how name filtering affects distinct people. Also, saveFindContact issues a roster PATCH. The concern is confirming state after the write.

### Second independent review · PD-approved Invite wording

Neon and Fable each found Stage 1 ready to begin. Both flagged mixed evidence reads and unreliable inference of scientific reasons. Fable proposed a safe fallback for unclassified text. Adopt that fallback without adding a storage field in Stage 1. Neon requested separate acceptance gates, explicit checks on name filtering and a partial email verification test. Those checks are included above.

Source checks found that [panel eligibility](../../lib/services/workbench/reviewer-panel.js) is separate from specialty confirmation. [Contact actions](../../shared/components/reviewers/search/useReviewerContactActions.js) record manual origin before verification. This alone does not establish a false Verified label. Test the displayed result. Keep identity-aware deduplication and check the separate exclusion paths.

Neon considers missing durability evidence a Stage 2 blocker. Fable sees no blocker to starting Stage 1 and asked for a reason classification decision before Stage 2. Neither review establishes live infrastructure readiness. No implementation authorization follows from the reviews.

### Background search preflight

[VERIFIED via analyze-pilot-service, load-proposal-service, useReviewerDiscovery and migrations through 139] The authenticated request can check pilot admission and bind the canonical SharePoint item and eTag. The existing browser owns the three sequential calls. The roster alone cannot recover an approved brief or unresolved results. Use the authenticated invocation's remaining lifetime for work after the response, recheck authority and revision before publication and persist progress in isolated Postgres. Expired work requires an explicit retry. Never store session credentials, proposal bytes or discussion in the run record.
