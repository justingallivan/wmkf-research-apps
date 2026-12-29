---
name: project-reviewer-verification-is-advise-only
description: Owner decision 2026-12-29 — Find, save, the pilot shortlist and the invitation window warn about unverified reviewers and addresses but never block; do not add proof requirements back
metadata:
  type: project
  status: active
---

On 2026-12-29 the owner decided that reviewer identity and address verification is
advice, not a gate. Find never stops a save, the pilot shortlist's Verify step is
optional, and the invitation window warns ("only warn") but sends. Nobody needs the
link-and-confirm record; it was built because it was a requirement, not because anyone
reads it. One rule applies to all PDs.

**Why:** D26 records (194 invitations, 20 proposals) showed at most two bounces and no
wrong-person replies, and no mistake the August 2026 gates are shown to have prevented.
From August about 7 in 10 saves needed manual proof. The owner's words: no one wants to
spend effort looking up email addresses, and we cannot control whether people respond.
The one documented wrong-address case is the June 2026 namesake Gmail on 1002794.

**How to apply:** Do not propose a new required confirmation, receipt, tick or evidence
link for reviewers. Show the source and a warning instead. Still refused, by the owner's
choice: an address conflict (two addresses for one person), same-institution conflict,
deceased, applicant exclusion. Unconfirmed saves must not write resolver profile fields
(ORCID, Scholar, metrics, affiliation, website) or a send-ready address source. As of
2026-12-29 the change is on branch `codex/j27-reviewer-maintenance` only, and it covers
applicant-suggested reviewers as well as Find-discovered ones. For an applicant-suggested
reviewer, the AkoyaGO record is not independent evidence: intake creates it from the
address the applicant typed [REPORTED by Connor 2026-11-20], so "the record matches the
applicant's address" proves nothing. Only the search finding the same address counts as
agreement. Two card-only "ready" rules built that day were reverted after a Codex
adversarial review: a readiness rule that exists only on the Find card disagrees with the
invitation window and hides namesake notes without replacing the conflict check. A narrower
"No profile matched" card (four commits, same day) was also reverted after an outside
review (Antigravity Neon) showed it reached at most 44 of 2,653 J27 applicant suggestions
and none without a paid re-search. Direction the owner agreed to plan on 2026-12-29: use
the applicant's details as given, search only when a PD asks, and show one plain status in
Find and Invite. Plan: `docs/plans/APPLICANT_REVIEWER_DIRECT_ADD_PLAN_2026-12-29.md`
(proposed, not approved to build). After Neon and Codex reviewed that plan the same day,
it was narrowed to the display change only; adding without a search and search-on-request
are deferred as a separate owner decision.
Owner, 2026-12-29, on an applicant listing a colleague at the PI's own institution as a
reviewer: "not a huge risk in practice. Everyone knows not to do that." Said after an
outside review ranked the missing same-institution check on applicant-suggested adds as
the top risk. My reading: do not build new same-institution screening for that path as a
priority, and do not present it as a blocker; the existing refusals stay as they are.
Related: [[feedback-prioritize-contact-recall-over-identity-precision]],
[[project-pds-not-yet-onboarded]].
