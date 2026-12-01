---
name: project-j27-find-branch-divergence
description: "Parked branch codex/pre-j27-find-pdf-readiness (34 Find commits, Nov 23–30) diverged from main's Nov 26 J27 Find contact rollout; reconcile intent before merging."
metadata:
  node_type: memory
  type: project
  status: active
  scope: reviewer
  last_verified: 2026-12-01
---

## Recall Rule
Read before unparking the J27 Find contact pilot, merging or rebasing `codex/pre-j27-find-pdf-readiness`, or editing Find contact handling (`ContactLeads.js`, `contact-enrichment/tiers.js`, `reviewer-finder/analyze.js`, roster store/service).

## State (2026-12-01, Session 703)
- `codex/pre-j27-find-pdf-readiness` is pushed at `977de71f4`. It holds 34 unmerged commits (Nov 23–30, about 4,950 lines in 74 files), including runtime Find contact changes. It was parked when the Session 702 owner decision deferred the contact pilot until the first genuine J27 Research submission (GOApply opportunity 001024).
- Meanwhile `main` landed `ce85d56a4` "Prepare an enrolled, staff-confirmed J27 Find contact rollout" and `54ac79f92` "Enable staff-confirmed Find contacts on all J27 Research requests" (both 2026-11-26).
- A trial merge into `origin/main` `ea333be5d` conflicted in 13 files, including add/add conflicts on `docs/plans/J27_FIND_STAFF_CONTACT_PILOT.md` and `scripts/j27-contact-pilot/pilot.py`.

## Open question
Is "enable on all J27 Research requests" (main) the same decision as "park the pilot until first submission" (branch), or a contradiction? Ask the owner before merging. The answer decides between a careful merge and keeping only the branch's evaluation and scoring pieces.

## Hazard
The branch was cut from a local `main` that already carried its first 6 commits. On 2026-12-01 local `main` was reset to `origin/main`; those commits remain on the pushed branch. Never `git pull` this branch's history into `main` by accident (see [[feedback-verify-branch-before-git-action]]).
