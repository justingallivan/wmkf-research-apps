---
title: J27 reviewer verification trial and November comparison
summary: "Public contact research and immediate Save measure different outcomes. One incorrect contact passed the initial screen."
canonical: false
owner: product-engineering
last_verified: 2026-12-28
---

# Where did the 84.5% go?

**Justin's concern is the amount of research a PD still has to repeat.** I conflated our ability to independently find a contact with what Find could do unaided. The records below do not establish an 80% automatic Save rate or a subsequent collapse. They do show a substantial manual burden and a wrong contact presented as confirmed. Pause feature work and establish why before proposing more safeguards or relaxing existing ones.

## What we actually measured

[VERIFIED via November 25 D26 contact audit and frozen Preview replay] Across 20 proposals, researchers could publicly attribute a professional contact for 246 of 291 suggestions (84.5%). Only 149 matched the recorded primary. Research filled 82 blanks and found 15 different addresses. The automated replay classified 36 addresses ready and 22 cards selectable (7.6%). Public attribution alone says nothing about delivery, conflicts or eligibility.

[VERIFIED via archived after-final records and December 28 authenticated Preview trial at ba71f3468] Same six proposals, different candidate lists. Counts are suggestion slots. Each pair below is November / December.

| D26 | J27 test | Suggested | November ready email | Selectable or Save offered | Independently supported |
|---|---|---:|---:|---:|---:|
| 1002821 | 1000402 | 15 / 15 | 0 | 0 / 2 | 9 / 11 |
| 1002835 | 1000403 | 15 / 15 | 1 | 0 / 2 | 14 / 15 |
| 1002916 | 1000404 | 15 / 15 | 0 | 0 / 0 | 13 / 11 |
| 1002959 | 1000405 | 15 / 15 | 4 | 3 / 5 | 13 / 13 |
| 1002988 | 1000406 | 14 / 15 | 2 | 2 / 1 | 8 / 12 |
| 1003024 | 1000407 | 15 / 15 | 1 | 1 / 1 | 11 / 10 |
| Total | | 89 / 90 | 8 | 6 / 11 | 68 / 72 |

November sought any independently verified current address. December checked the displayed address or lead against public records and prior D26 adjudications. One unblinded assessor, some overlapping sources. November enriched 75 of 89. December screened 85 of 90. Report 72/85 (84.7% screened) or 72/90 (80% suggested) with the denominator. Neither proves improvement. One sampled publication per screened row yielded 79 consistent bylines, four contradictions and two uncertain cases. A name match does not prove ownership.

## What the PD faced in December

| First action | Rows | Supported | Contradicted | Unknown or unavailable |
|---|---:|---:|---:|---:|
| Identity | 51 | 44 | 3 | 4 |
| Check email | 6 | 5 | 1 | 0 |
| Verify lead | 3 | 2 | 1 | 0 |
| Resolve email conflict | 3 | 0 | 0 | 3 |
| Other conflict | 11 | 11 | 0 | 0 |
| Save | 11 | 10 | 1 | 0 |
| Total | 85 | 72 | 6 | 7 |

Contact status was a separate count of the same 85 rows. There were 32 ready, 26 needing verification, 21 retained leads (19 supported), three contested, two page-only and one discarded. No retained lead carried the dedicated institution-page label. We cannot infer its accuracy here. The 44 supported identity holds are a group to investigate. Independent checks may have used evidence unavailable to the app.

**20 of 26 saved reviewers needed manual verification.** Six plans contained 19 provisional Invite choices and seven reserves. One other immediate Save failed on ambiguous Dataverse identity. Median elapsed time to third save was 11:41 across concurrent searches, including a rate-limit retry. Active PD minutes were not measured. Radar instrumentation and experimental viroid expertise remained thin.

## Start here if Justin resumes the investigation

1. **False confirmation.** On #1000406 the only immediate Save combined the [Cambridge geneticist Daniel St Johnston](https://www.gen.cam.ac.uk/people/daniel-st-johnston) and [his paper](https://pubmed.ncbi.nlm.nih.gov/36670034/) with an ORCID-labelled address and affiliation for [Daniel Johnston at BTO](https://www.bto.org/about/who/staff/daniel-johnston). Never saved. Trace which identity supplied each field before assuming name parsing, ORCID or a threshold caused it. Test whether the wrong contact survives the final save check using synthetic records.
2. **Selection after a warning.** On #1000404 and #1000407 manual verification automatically selected two rows while showing possible coauthorship. Both were deselected before saving. Reproduce separately from identity matching.
3. **Measure avoidable work.** Compare frozen cases at the point of decision. Separate missing evidence, evidence found but discarded, evidence linked to the wrong person, and justified holds. Ask which of November's 82 recoveries and 15 alternatives depended on research Find never performed. Keep the same candidates and sources when comparing policies. Count wrong automatic approvals as well as correct ones. Do not assume all 44 should pass.
4. **Decision deferred.** No new verification layer, threshold change, paid rerun or rollout authorized. If staff burden matters after the evidence review, time one or two actual PD sessions.

## Reproduction boundary

[VERIFIED via authenticated reloads, Track and Dataverse readback] Six ordinary test requests remain in the Dataverse sandbox. Assistant confirmations under the signed-in account were test actions. No invitations, email flags, acceptances or external tokens on the 26 selections. The temporary Preview supplied encrypted archived proposal text in place of document retrieval. It did not test PDF parsing. The shared alias was restored and the temporary deployment removed. Do not recreate the requests or assume the temporary document source is available.

Original Mac only, excluded from Git for confidentiality. November sources are `outputs/d26-email-audit/contact-audit.json` and `outputs/d26-contact-preview/after-final/` with `report.py`. December sources under `outputs/six-verify/` are `trial.md`, `candidate-audit.csv`, `manifest.json` and `delivery.log`. This summary travels with the branch. Row-level comparisons require approved access to the original evidence. Do not substitute new model results for frozen inputs.
