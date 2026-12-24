---
title: J27 Peer Review workspace pilot
summary: "The standard workflow is live. The redesigned workspace and queue require development or test builds. No production staff cohort is enabled."
canonical: false
owner: product-engineering
last_verified: 2026-12-23
---

# J27 Peer Review workspace pilot

Point-in-time audit of [PR #771](https://github.com/justingallivan/wmkf-research-apps/pull/771) at main `de77fa762`. This report records evidence and recommendations only. No invitation, enrollment or release change was made.

## Release evidence

[VERIFIED via Git, GitHub commit status and Vercel inspect] The merge `d56ee4352` is an ancestor of `de77fa762`. GitHub and the Production alias applications.wmkeck.org identified the same READY deployment, `dpl_7RYsufhfGwn5mHa8WGiG8Qpkj5Xg`. A read-only check of Production returned `on` for WORKBENCH_REQUEST_LAYOUT, WORKBENCH_PHASE_RELEASE and WORKBENCH_PRODUCTION_SCHEMA_READY. The show-only command `node scripts/set-workbench-phase-rollout.mjs --target=prod` returned mode on at revision 108896833. These are general Workbench settings.

## Evidence matrix

| Claim | Entry and producer | Persistence or source | Consumer and countercheck | Status |
|---|---|---|---|---|
| Standard phase workflow available | Workbench request shell and lib/services/workbench/phase-admission.js | Dataverse workbench.phase_rollout and linked cycle | ReviewersTab exposes Find, Invite, Track and Roster for admitted requests. The general pilot mode accepts request IDs only | VERIFIED |
| Navigation and report ordering shipped | shared/components/reviewers/reviewer-modes.js and ReviewersTab.js | Reviewer responses and candidate counts, no new storage | Pending invitations default to Track. Explicit destinations override. ReviewsTab.js leads with submitted reports when phase layout is enabled and reports exist | VERIFIED |
| Enhanced Find, shortlist and follow-up are restricted | CandidateEvaluationContext.js, ReviewerFindPanel.js and ReviewersTab.js | Matching request context, J27, phase layout and test marker | CandidateCard, ReviewerInvitePanel and ReviewerManagePanel require the rehearsal path. A Production build fails the environment check even for test records | VERIFIED |
| Enhanced progress is restricted independently | dashboard-service.js and j27-review-signals.js | Selected Dataverse suggestions and request dates, computed on read | J27RequestList.js uses ReviewerStatusIndicator in Production. Both the server query and client display require development or test. Changing the request view alone would miss the queue | VERIFIED |
| Invitation rehearsal has real operational boundaries | ReviewerInvitePanel passes shortlist to InviteEmailModal as reviewEveryDraft | Temporary selection, browser delivery markers in invitation-delivery.js and Dataverse invitation state | Both paths use /api/review-manager/send-emails. send-emails-service.js rejects capture in Vercel Production. Delivery can succeed before recording fails. Check inviteRecorded before any retry | VERIFIED |
| Live use of the redesigned flow | Prior rehearsal recorded in git show c3064e4af:SESSION_PROMPT.md | Five synthetic recipients, simulated verification and blocked delivery | No evidence from that rehearsal of real attestations, external usability or live delivery | PARTIAL |

[VERIFIED via Node 22 Jest] All 590 tests passed in the 26 unit suites changed by #771. This covers local behavior with test dependencies. No authenticated production walkthrough, user-specific access audit or outbound delivery test was performed. No evidence of an existing production staff switch was found in the request, queue, dashboard or invitation paths.

## Decisions

1. Decide whether to evaluate the redesigned workspace now or continue with the standard workflow. A sandbox walkthrough with synthetic requests and blocked delivery is the smallest next step.
2. If proceeding beyond rehearsal, choose named staff and eligible requests, then decide whether the first release stops before sending. Keep the standard workflow available. A limited release needs server-side admission shared by the request and queue, with a rollback path. Changing the broad phase setting would affect the existing workflow.
3. Treat the PD task list, contact comparison and Reviewer Coordinator as separate decisions. The Coordinator remains parked. Its proposed recruitment targets are outside this review.

## Scope and reconciliation

Mode B covered the workspace and queue release, their invitation boundary and operational readiness. The Session 740 handoff correctly leaves cohort selection open. The Session 731 handoff is historical rehearsal evidence. The Coordinator plan describes a separate proposed workflow. The PD ask model plan concerns task presentation. Source and test searches found no conflicting live rollout instruction. No data model, credential, staff permission, automation or runtime change was in scope.
