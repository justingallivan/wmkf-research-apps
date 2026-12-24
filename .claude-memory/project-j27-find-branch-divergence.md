---
name: project-j27-find-branch-divergence
description: "J27 Research staff contact verification shipped. The optional comparison and divergent branch remain parked."
metadata:
  node_type: memory
  type: project
  status: active
  scope: reviewer
  last_verified: 2026-12-23
---

## Recall Rule
Read before unparking the J27 Find contact pilot, merging or rebasing `codex/pre-j27-find-pdf-readiness`, or editing Find contact handling (`ContactLeads.js`, `contact-enrichment/tiers.js`, `reviewer-finder/analyze.js`, roster store/service).

## Session 740 decision

Justin parked the optional comparison. A first submission does not restart it.
[VERIFIED via GitHub #685, staff-contact-scope.js and reviewer-roster-service.js]
Staff can already verify a held email on J27 Research requests without study enrollment.
The request-local receipt leaves invitation and CRM decisions separate. See
[staff workflow](../docs/plans/J27_STAFF_CONTACT_ROLLOUT.md). The staff release
worktree had no unmerged commits at this check.

## Branch review

[VERIFIED via Git comparison against `0211426e0`] `codex/pre-j27-find-pdf-readiness`
at `977de71f4` has 34 commits outside main. Keep it separate. Its contact handling
differs from current held-lead and revision checks. The PDF fix from `3924f7c73`
is already covered by #793. The independent candidate display change shipped in #688.

If Justin reopens the [comparison](../docs/plans/J27_FIND_STAFF_CONTACT_PILOT.md),
review the isolated scorecard change in `6c4912efb`. The offline reviewer replay
is a separate evaluation option. Neither change shipped with #793.

## Hazard
The branch was cut from a local `main` that already carried its first 6 commits. On 2026-12-01 local `main` was reset to `origin/main`; those commits remain on the pushed branch. Never `git pull` this branch's history into `main` by accident (see [[feedback-verify-branch-before-git-action]]).
