---
title: Peer Review design decisions for discovery and panel depth
domain: reviewer-finder
kind: plan
status: active
summary: "A PD-approved search brief, optional Claude discussion and evidence-based reviewer discovery guide panel coverage and replacements in Find, Invite and Track."
owner: product-engineering
related:
  - docs/plans/J27_PEER_REVIEW_CONSOLIDATION_2026-12-31.md
  - docs/plans/D26_PEER_REVIEW_EVALUATION_2027-01-01.md
---

# Peer Review design principles

**Decision record · January 1, 2027 · [PLANNED]** The goal is a complementary, independent panel that delivers the reviews a program director (PD) needs by the deadline, with credible replacements when invitations fail.

The [December 31 walkthrough](J27_PEER_REVIEW_CONSOLIDATION_2026-12-31.md) remains the interaction reference. Its exclusion of AI ratings applied to that implementation. The manual calibration pilot is an interim arrangement. The intended experience includes automatic scientific assessment **before shortlisting**, including ordinary search results. This record authorizes no deployment, paid run, data collection or invitation.

## Decisions to preserve

1. **Discover broadly and assess specifically.** Identify broad fields and transferable methods. Keep the precise review question alongside each field to guide assessment. For 1000401, search for quantitative ecology and field sampling. Ask whether the researcher can judge detection bias in the proposed urban pollinator surveys. A bird ecologist may qualify. Avoid requiring the same organism, setting and method in a candidate's bibliography.
2. **Plan for complementary strengths and depth.** The panel collectively covers the essential questions. Show where several qualified people could contribute and where one person is the only credible option. A single cross-disciplinary reviewer still represents one invitation. Look for alternatives in vulnerable specialties, including adjacent fields.
3. **Design around declines and incomplete reviews.** Roughly two-thirds declining is the PD's planning concern. Measure explicit declines, silence, failed delivery and accepted reviews never returned separately. A starting pool of 20–30 suitable people and four reviews are examples to test. Let the proposal's needs and observed outcomes inform depth. Avoid fixed quotas or filling lists with weak matches.
4. **Give the PD their time back.** Run research in the background. The PD can leave, close the browser and return to saved progress. Overlap independent searches and candidate research within source limits. Respect dependencies, show stable results and retry failed work without repeating completed research. Starting automatically on assignment remains open.
5. **Separate finding facts from exercising judgment.** Software retrieves and checks identifiers and citations. A research model can locate evidence and sources. A capable reasoning model interprets the proposal, suggests people, judges expertise and resolves difficult evidence questions. Use extra calls when they improve outcomes. Test whether a lighter model retrieves equally reliable evidence. Model count, providers and routing remain open.
6. **Preserve useful evidence.** Keep permitted identifiers, authorship, affiliations over time, publications, abstracts where allowed, sources, retrieval dates, corrections and provenance. Reuse verified facts only for the same person with appropriate access and freshness checks. Keep past judgments for audit. Reassess fit and conflicts for each proposal. Keep private proposal material separate.
7. **Make scientific fit explainable and correctable.** Show Strong, Supporting, Insufficient evidence or No match for each assessed specialty with reasons and linked papers. Insufficient evidence is different from a negative judgment. Show a failed or unfinished lookup separately. Keep PD corrections across reloads, preserve the original and revisit affected judgments when the person, evidence, proposal or question changes.
8. **Separate authorship, contact and conflict.** Withhold credit for disputed papers. An email question alone should not obscure scientific fit. Show shared publications as an advisory warning with links. Preserve other eligibility and invitation safeguards. Give each problem a clear next action, such as choosing the right profile, rejecting a paper, correcting contact details or requesting further research.

## Start Find with a PD-approved search brief

**[PLANNED]** Claude opens Find with a short interpretation of what the panel needs to evaluate and why. Show the proposed specialties, priorities and review questions together, with supporting proposal passages available on demand. Ask one useful question where the answer would change the search.

> **Illustrative opening for 1000401**
> I’d look for expertise in insect ecology, thermal biology and field sampling. Which uncertainty most needs an independent judgment — the proposed biological mechanism or whether the field design can separate temperature effects from other causes?

Offer three paths to the same brief before any candidate exists.

- **Approve and start research** accepts the displayed draft and starts background work in one action.
- **Edit** lets the PD directly add, remove, promote or de-emphasize an area, refine a question or suggest transferable expertise.
- **Discuss with Claude** lets the PD challenge assumptions and explore alternatives. Claude should identify what the panel might miss and explain tradeoffs. On request, return proposed changes to Find without requiring transcription. Show previous and proposed values, including removals and guidance. Let the PD accept all, select individual changes, edit or discard. Returning suggestions never starts research or changes an approved brief.

For example, the PD might promote causal inference to Essential, move insect ecology to Complementary and welcome field researchers working on other organisms. A lower priority still allows relevant candidates. An explicit exclusion remains a separate decision.

### One brief throughout the workflow

Use the existing specialty records as the foundation for one versioned brief per proposal revision. Save the PD's approval independently of any reviewer. Keep the approved guidance visible and editable when the PD returns.

| Approved information | How it guides the work |
|---|---|
| Broad specialties, transferable expertise and search guidance | Direct nominations and literature research. Translate guidance into general scientific terms for external searches. Keep confidential proposal details and private questions out of those queries. |
| Essential, Important or Complementary priority | Allocate research effort, show panel coverage in Invite and identify gaps and reserve options in Track. |
| Precise review question | Assess each candidate against the scientific judgment needed, with supporting papers. |

Reuse the Initial Assessment discussion experience where available. Keep the reviewer discussion and its proposed changes separate from PD Notes and existing drafts. Only authorized PD-approved fields enter the shared brief. Exclude chat transcripts and private notes. Explain what Claude receives and that chat history may persist. Direct editing remains available if Desktop is unavailable or the discussion expires.

If a draft returns against an older brief or document, show the differences and require fresh approval. Keep existing candidates and PD decisions. A priority change updates coverage and may prompt additional discovery without erasing scientific judgments. Changed questions or evidence require reassessment only where affected. Tie each run to its approved revision and prevent older results from overwriting later decisions. A replacement proposal requires renewed review. Use in synthesis is deferred.

## What the PD should be able to do

- **Find** — Approve or refine the brief, then compare essential specialties in compact rows before saving. Inspect the reasons and papers in one expansion. See each person once, including applicant suggestions, and search for missing expertise without starting over.
- **Invite** — See the contribution of each proposed reviewer and the effect on coverage of moving someone between Invite and ranked Reserve. Distinguish prospective coverage from actual commitments. Preserve PD control of decisions and sending.
- **Track** — See the effect of a decline, nonresponse or overdue review on the panel. Offer reminders, suitable replacements or further discovery as appropriate. Count received reviews separately from promises. Move to synthesis when ready.

## Preventing another gap between design and implementation

The [D26 evaluation](D26_PEER_REVIEW_EVALUATION_2027-01-01.md) tests these choices. At the next product review, record which remain unproven, who owns the next decision and what evidence will reopen any deferral. A populated mockup alone cannot close it. Demonstrate an ordinary newly discovered reviewer with evidence before Save, through reload and Invite, followed by a decline and a replacement that preserves needed expertise.
