---
title: Peer Review design decisions for discovery and panel depth
domain: reviewer-finder
kind: plan
status: active
summary: "January 1 product direction for Find, Invite and Track. Defines the intended experience and distinguishes it from pilot restrictions and experimental choices."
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

## What the PD should be able to do

- **Find** — Compare essential specialties in compact rows before saving. Inspect the reasons and papers in one expansion. See each person once, including applicant suggestions, and search for missing expertise without starting over.
- **Invite** — See the contribution of each proposed reviewer and the effect on coverage of moving someone between Invite and ranked Reserve. Distinguish prospective coverage from actual commitments. Preserve PD control of decisions and sending.
- **Track** — See the effect of a decline, nonresponse or overdue review on the panel. Offer reminders, suitable replacements or further discovery as appropriate. Count received reviews separately from promises. Move to synthesis when ready.

## Preventing another gap between design and implementation

The [D26 evaluation](D26_PEER_REVIEW_EVALUATION_2027-01-01.md) tests these choices. At the next product review, record which remain unproven, who owns the next decision and what evidence will reopen any deferral. A populated mockup alone cannot close it. Demonstrate an ordinary newly discovered reviewer with evidence before Save, through reload and Invite, followed by a decline and a replacement that preserves needed expertise.
