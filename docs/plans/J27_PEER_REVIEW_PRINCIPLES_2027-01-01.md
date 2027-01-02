---
title: Peer Review design decisions for discovery and panel depth
domain: reviewer-finder
kind: plan
status: active
summary: "Find a broad cohort with clear scientific reasons and reliable identity and contact evidence. Minimize PD effort."
owner: product-engineering
related:
  - docs/plans/J27_FIND_IMPLEMENTATION_2027-01-01.md
  - docs/plans/J27_PEER_REVIEW_CONSOLIDATION_2026-12-31.md
  - docs/plans/D26_PEER_REVIEW_EVALUATION_2027-01-01.md
---

# Peer Review design principles

**Decision record · January 1, 2027 · [PLANNED]** The goal is a complementary, independent panel that delivers the reviews a program director (PD) needs by the deadline, with credible replacements when invitations fail.

**Revised Find decision.** The [Find plan](J27_FIND_IMPLEMENTATION_2027-01-01.md) supersedes the earlier requirement for automatic or manual pre-shortlist specialty ratings. The [December walkthrough](J27_PEER_REVIEW_CONSOLIDATION_2026-12-31.md) still guides compact interactions. Preserve Invite and Track workflows with the contact handling below. No implementation, deployment or invitations are authorized here.

| PD decision | Find behavior |
|---|---|
| Assemble a reasonable cohort | Explain why each person could contribute. AI justifications are read-only. The PD can edit the search brief and correct evidence. |
| Reach the right person | Show one full recommended email. Let the PD inspect sources and correct it on expansion. |
| Scientific themes | Broad guidance in the brief only. Omit checkmarks, coverage columns and specialty assessment tasks. |
| Advanced controls | Keep useful controls under Settings. |
| Invite | Leave specialty ratings in Invite alone. Revisit only through a separate decision. |

## Clean-sheet Find decisions [PLANNED]

These decisions guide the redesign. The earlier Find implementation plan describes the pilot scope. The presentation, contact and conflict decisions below supersede earlier pilot scope for the redesign.

**Apply the same vetting to everyone.** Research applicant suggestions, AI suggestions, literature discoveries, referrals, manual additions and returning reviewers to the same standard. Preserve the origin and check supplied details. Scientific suitability is advisory. Explain weak support as plainly as strong support and leave the decision to the PD.

**Use the judgment of a competent research assistant.** Establish reasonable confidence that we have located the intended researcher. Let AI weigh the combined evidence and explain its judgment with sources. Investigate discrepancies automatically. Multiple appointments, career moves, alternate emails, name variants, fragmented profiles and a missing ORCID are ordinary findings. None alone warrants an identity warning.

Reserve an identity warning for a substantive remaining reason to suspect the wrong person, such as two plausible namesakes with competing publication histories. Show the distinguishing evidence and one way to resolve it. Let the PD inspect, correct or override the assessment. Keep incomplete research visible without claiming a mismatch. Do not attribute disputed work or addresses to a person based on a shared domain alone.

Keep identity, affiliation, address choice and conflicts separate. A researcher can be identified while their preferred email remains uncertain. Resolve the address question without repeating identity work. Preserve existing outreach safeguards without adding compensating identity checks downstream.

### Affiliation and applicant information [PLANNED]

**Use affiliation as context.** Establish current appointments to reasonable confidence for display, contact research, identity and conflict checks. Preserve concurrent affiliations and distinguish past roles using dated sources. Avoid a separate PD verification task or a mandatory primary appointment. Related institutions can corroborate a match. Their association alone does not establish a shared employer, a conflict or email ownership. Geography and institutional prestige never determine identity.

**Test the original suggestion.** Preserve its source and rationale as a hypothesis. The supplied institution or even the suggested name may be wrong. Compare scientific field, publications, coauthors, institutional pages and identifiers. Discard an unrelated namesake’s evidence and continue looking for the intended person while new leads remain. If no lead remains, distinguish incomplete research from competing plausible people. Ask the PD only for a useful distinguishing detail or choice.

**Use the four J27 inputs.** For applicant recommendations before engagement, start with the supplied name, institution, email and description of expertise. Supplement them with the linked reviewer’s history and ORCID. Have AI interpret the description in context alongside the research record. Avoid a literal keyword gate. Apply the same judgment to other sources with whatever evidence they supply.

Use existing suggestion fields without adding a snapshot or new storage. [Intake](../POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md#suggested-reviewers-5-per-application--never-deleted-or-rebuilt) puts expertise in `wmkf_notes`, which staff can later edit. Use only attributable applicant text. If the origin is uncertain, omit that text from model input and any attribution to the applicant and continue with other evidence. Never treat later staff notes or reviewer updates as the original application.

**[VERIFIED via read-only J27 Dataverse audit, before invitations]** All 2,555 suggestions across 511 non-test Research applications had all four inputs. Of these, 2,540 had identical creation and modification timestamps. The 15 modified rows had only disposition updates in the audit history. This supports use during Find. It does not establish that these fields stay unchanged after engagement.

### Conflicts of interest [PLANNED]

Apply the same rules to every candidate. Exclude proposal investigators and honor explicit applicant exclusions.

- **Current appointments.** Exclude a reviewer who currently shares an institution with the PI or any co-investigator. Treat overlapping appointments within an affiliated system such as Harvard Medical School, Massachusetts General Hospital and Dana-Farber as a conflict. Investigate actual appointments before inferring overlap from a network relationship. A former shared institution alone does not disqualify. Retain the Broad Institute and HHMI exemptions when either is the sole shared affiliation. Another shared current appointment still counts.
- **Uncertainty.** Investigate possible institutional overlap automatically. If material doubt remains, show the investigator, institutions and evidence as advice. Only established overlap triggers institutional exclusion. Suspicion alone never blocks Save, planning or sending and requires no acknowledgment.
- **Shared work.** Check the identified reviewer against the PI and all co-investigators across disciplines. Keep coauthorship advisory. Show all available shared publications, newest first, with links, dates, author counts and the investigator involved. No date cutoff, top-three limit or possible/likely classification. Distinguish incomplete checks from no overlap found. Allow shortlisting when otherwise eligible.
- **Other relationships.** Rely on reviewer disclosure for personal ties, mentoring and unpublished collaborations. Avoid speculative AI warnings.

### Contact discovery and correction [PLANNED]

**Assemble a good panel with minimal PD effort.** Accept occasional delivery failures. Stop researching once there is a reasonable way to reach the intended person. Apply this standard to every source.

Find looks for a direct address in institutional, lab and personal pages or corresponding-author records. AI weighs those findings alongside supplied addresses and prior correspondence. Resolve aliases, moves and likely typos automatically. Keep a plausible supplied address when independent lookup draws a blank. Never invent an address or recommend one known to belong to someone else.

Show one editable recommendation. Keep alternatives and sources in the expansion. A difference or missing corroboration alone creates no warning, confirmation step or exception queue. If no usable address exists, offer Add email when needed. Keep substantive identity concerns and outreach holds separate.

**One invitation address.** An authorized PD can edit the address for this proposal in Find or directly in Invite. Carry it through Save and reload. Never ask where to store it. Omit verification badges. A PD correction does not create or alter a permanent AkoyaGO Contact.

**[VERIFIED via acceptance source]** The [reviewer form](../../shared/components/external/Stage2aView.js) lets the reviewer correct prefilled details. [Acceptance processing](../../lib/services/reviewer-acceptance-drain.js) [links or creates a Contact](../../lib/bill/honorarium-onboard-orchestrator.js) even without an honorarium. Use the reviewer’s correction first. An existing Contact’s differing primary email goes to [staff reconciliation](../../lib/services/alert-reviewer-email-mismatch.js) without automatic replacement. Sending and declining do not create Contacts.

**[VERIFIED via J27 comparison and independent review worksheets]** Of 500 suggestions, 429 matched the first independent result, 61 differed and 10 had no independent lead. Fable and Neon chose the same address in 59 of 61 differences. Neither requested PD intervention. The 2% measures lookup misses. Delivery was untested. This exercise creates no requirement for two models in production.

### Step 6 · Present the recommendation [PLANNED]

The PD’s main decision is whom to shortlist. Present one compact row per person as results arrive. Show name, institution, scientific reason, full permitted email and Save. Expand once for evidence and corrections. Omit a general confidence score, verification checklist and Needs review queue. This supersedes the December walkthrough’s F7 warning queue.

| Situation | What Find offers | When PD action matters |
|---|---|---|
| Research still leaves two plausible people | Compare distinguishing evidence, choose, correct or skip | Resolve identity before relying on disputed details for that person. Other candidates remain available. |
| Advisory conflicts | Show evidence of uncertain institutional overlap or link all shared papers, newest first | The PD weighs independence when shortlisting. No acknowledgment or override. |
| No usable email | Add email or choose another reviewer | Only when sending to that person. Save remains available. |

Explain hard exclusions and keep ineligible people out of the shortlist automatically. Use “No scientific explanation available” when no supported reason exists. Weak fit, missing papers and interrupted lookups create no PD tasks. Describe evidence limits honestly, retry interrupted work automatically and rerun only affected checks after a correction.

## Decisions to preserve

1. **Discover broadly.** Seek transferable scientific expertise. For example, a quantitative ecologist studying birds might offer useful judgment on a pollinator field study. Avoid requiring the same organism, setting and method.
2. **Allow for alternatives.** Give the PD enough credible people to exercise judgment and replace declines. Preserve referrals and their sources. Avoid forcing every candidate into a predefined slot.
3. **Design around declines and incomplete reviews.** Roughly two-thirds declining is the PD's planning concern. Measure explicit declines, silence, failed delivery and accepted reviews never returned separately. A starting pool of 20–30 suitable people and four reviews are examples to test. Let the proposal's needs and observed outcomes inform depth. Avoid fixed quotas or filling lists with weak matches.
4. **Give the PD their time back.** Run research in the background. The PD can leave, close the browser and return to saved progress. Overlap independent searches and candidate research within source limits. Respect dependencies, show stable results and retry failed work without repeating completed research. Assignment alone never starts discovery.
5. **Separate finding facts from exercising judgment.** Software retrieves and checks identifiers and citations. A research model can locate evidence and sources. A capable reasoning model interprets the proposal, suggests people, judges expertise and resolves difficult evidence questions. Use extra calls when they improve outcomes. Test whether a lighter model retrieves equally reliable evidence. Model count, providers and routing remain open.
6. **Preserve useful evidence.** Keep permitted identifiers, authorship, affiliations over time, publications, abstracts where allowed, sources, retrieval dates, corrections and provenance. Reuse verified facts only for the same person with appropriate access and freshness checks. Keep past judgments for audit. Reassess fit and conflicts for each proposal. Keep private proposal material separate.
7. **Explain each recommendation.** Give a concise scientific reason and link relevant papers where available. Keep the original rationale for audit. Correct underlying facts and revisit affected claims when evidence changes. Clearly distinguish incomplete research, disputed identity and insufficient evidence.
8. **Separate authorship, contact and conflict.** Withhold credit for disputed papers. An email question alone should not obscure scientific fit. Show shared publications as an advisory warning with links. Preserve other eligibility and invitation safeguards. Handle disputed papers and lookup retries automatically. Offer identity and invitation corrections inline.

## Start Find with a PD-approved search brief

**[PLANNED]** Claude offers a short interpretation of the scientific priorities and suggests broad directions for discovery. Ask one useful question if it would change the search.

> **Illustrative opening for 1000401**
> I’d look for expertise in insect ecology, thermal biology and field sampling. Which uncertainty most needs an independent judgment — the proposed biological mechanism or whether the field design can separate temperature effects from other causes?

Show applicant suggestions and retained candidates immediately. The brief controls new discovery only. Offer three paths even on an empty proposal.

- **Approve and start research** accepts the displayed draft and starts background work in one action.
- **Edit** lets the PD directly add, remove, promote or de-emphasize an area, refine a question or suggest transferable expertise.
- **Discuss with Claude** lets the PD challenge assumptions and explore alternatives. Claude should identify what the panel might miss and explain tradeoffs. On request, return proposed changes to Find without requiring transcription. Return one editable draft to accept or discard. Returning suggestions never starts research or changes an approved brief.

For example, a PD may emphasize evolutionary mechanisms, de-emphasize human health implications and welcome adjacent fields. Lower priority does not exclude a candidate.

### One approved brief per proposal revision

Approve guidance independently of any reviewer or Invite specialty record. Use it for nominations and literature research. Translate it into general scientific terms for public searches. Keep confidential details and private questions out of those queries.

Reuse the Initial Assessment discussion experience where available. Keep the reviewer discussion and its proposed changes separate from PD Notes and existing drafts. Only authorized PD-approved fields enter the shared brief. Exclude chat transcripts and private notes. Explain what Claude receives and that chat history may persist. Direct editing remains available if Desktop is unavailable or the discussion expires.

Require renewed approval for changed guidance or a replacement document. Prevent stale drafts from overwriting newer guidance. Preserve prior candidates and PD decisions. Keep results tied to the approved revision so older work cannot overwrite later decisions. Use in synthesis remains deferred.

## What the PD should be able to do

- **Find** — Compare reviewer, scientific reason, contact and shortlist action in one row. Inspect evidence and fix problems in one expansion. See each person once and search further without starting over.
- **Invite** — Show scientific reasons when choosing invitees and ranking reserves. Preserve existing specialty ratings where available. Omit coverage claims for unrated proposals. Distinguish prospective coverage from actual commitments. Preserve PD control of decisions and sending.
- **Track** — For a bounce or misdirected reply, offer to correct the address and resend with PD approval or replace the reviewer. Treat silence as nonresponse. See the effect of a decline, nonresponse or overdue review on the panel. Offer reminders, suitable replacements or further discovery as appropriate. Count received reviews separately from promises. Move to synthesis when ready.

## Preventing another gap between design and implementation

Use the [Find acceptance cases](J27_FIND_IMPLEMENTATION_2027-01-01.md#acceptance-before-release) for the next walkthrough. Demonstrate an ordinary discovery before Save, after reload and in Invite. The [earlier D26 experiment](D26_PEER_REVIEW_EVALUATION_2027-01-01.md) is historical context. Its coverage measures and experiments are outside Find acceptance.
