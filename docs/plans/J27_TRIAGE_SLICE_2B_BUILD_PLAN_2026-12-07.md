---
title: J27 triage meeting slice 2b build plan (about-50 and final closes)
domain: workbench
kind: plan
status: draft
summary: "Build plan for the about-50 close (Above the line → Scored), the final close (Chairs recommendation with integrity screens), the PD read-only line and Rationale needed. Draft; owner questions open; not built."
canonical: false
cataloged: 2026-12-07
last_verified: 2026-12-07
owner: product-engineering
related:
  - docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md
  - docs/plans/J27_CHAIRS_RECOMMENDATION_PRODUCTION_PLAN_2026-11-18.md
  - lib/services/workbench/triage-meeting-service.js
  - lib/services/workbench/scoring-service.js
  - lib/services/workbench/j27-integrity-jobs.js
---

# J27 triage meeting slice 2b: build plan (2026-12-07)

**Status: draft plan, nothing built; owner questions settled except Q10; contract-reconcile done (Session 716).** Author: Claude (Session 716). Owner: Justin.
Branch: `claude/triage-slice-2b-plan`. Next: owner answers to the questions in
section 3, then `/contract-reconcile` and a Codex plan review, then code on a build
branch. Deadline: in Production before the first late meeting (triage meetings begin
about 2027-01-06; decision 1 assumes both late meetings are done by end of January
2027).

Inputs: the six owner decisions in
`docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md` ("Slice 2b decisions");
D83 (6), (14), (17), (18a), (18b), (18e), (22) in
`docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md`; the slice 2a close as built
(`lib/services/workbench/triage-meeting-service.js`).

## 1. What the close writes (the core of this plan)

The driver picks the close kind when closing (D83 (21)). Slice 2a has one kind;
2b adds two. Each row is (close kind, band, current `wmkf_phaseistatus`) → the
single Dataverse write. **Q** marks a cell that needs an owner answer (section 3);
the cell shows the recommended default.

| Close | Band | Current status | Write | Basis |
|---|---|---|---|---|
| Ordinary | Below | unset / Pending | Not Scored + reason | 2a, built |
| Ordinary | Below | Scored | **Q1**: skip; stays Below and carries over | 2a marks it Not Scored; conflicts with decision 3 after the about-50 close |
| Ordinary | Above, Bubble | any | nothing; band stored | 2a, built |
| About-50 | Below | unset / Pending | Not Scored + reason | **Q2**: as ordinary |
| About-50 | Below | Scored | as Q1 | |
| About-50 | Above | unset / Pending | Scored | D83 (18a), decision 2 |
| About-50 | Above | Scored | skip (already Scored) | decision 6 |
| About-50 | Bubble | any | nothing; carries over | D83 (6), (17): earlier meetings close freely |
| Final | Bubble | any | close refused | D83 (17) |
| Final | any | no lead PD recommendation | close refused | D83 (18e) |
| Final | Above | Scored | Chairs Yes; starts the integrity screen | D83 (18a), decision 4 |
| Final | Above | unset / Pending | close refused, naming the proposal; the driver re-runs the about-50 close first | Q3 (owner): Scored before Chairs Yes |
| Final | Below | Scored | Chairs No + reason (+ Other text) | decision 3 |
| Final | Below | unset / Pending | **Q4**: Not Scored + reason | never reached the 50 |

Every close kind keeps the 2a guarantees: a recorded Not Scored is never overwritten,
and neither is a recorded Chairs Yes or No. The close works only through the frozen
confirmed list. A proposal changed since confirmation is skipped. Each proposal gets
exactly one outcome in the log. A re-run resumes the close.

Chairs Yes and No rows leave the meeting after the final close, because `isLivingRow`
admits only unset and Scored (`triage-meeting-service.js:62-67`, with
`deriveRecorded`, `j27-read-model.js:108-130`) [VERIFIED via source].

## 2. Prerequisite: Chairs on real proposals in Production

Decision 4 needs the Chairs recommendation and the automatic integrity screen to work
on real J27 requests in Production. Stages 1 and 3 of
`docs/plans/J27_CHAIRS_RECOMMENDATION_PRODUCTION_PLAN_2026-11-18.md` cover this, and
nothing there is built. Gates found [VERIFIED via source, 2026-12-07]:

1. `j27ChairsRecommendationEnabled()` (`lib/utils/j27-integrity-readiness.js:6-8`)
   requires `initialAssessmentRationaleEnabled()`, which is false on every Production
   deployment: it requires `classifyDeployment() !== 'production'` and a sandbox
   target (`lib/utils/initial-assessment-rationale-readiness.js:3-7`).
2. The Chairs save accepts only a ready **sandbox** Factory test request outside the
   Preview rehearsal ids (`scoring-service.js:63-77`).
3. The integrity worker re-checks eligibility the same way: sandbox Factory runs only
   (`j27-integrity-jobs.js:109-124`, via `isJ27SandboxFactoryRequest`, `:18-26`).
4. `j27IntegrityTarget()` returns null unless `j27ChairsRecommendationEnabled()` holds
   **and** `AUTOMATIC_INTEGRITY_SCREENING=on` (or the Preview simulation applies)
   (`j27-integrity-readiness.js:27-31`). Because of gate 1 it is null in Production
   even with screening on. When it is null, the save writes Chairs Yes **with no
   screen and no error** (`scoring-service.js:79-99`). Its callers are each a gate:
   the save (`scoring-service.js:81`), the worker (`j27-integrity-worker.js:12, 46`:
   a job whose target no longer matches is dropped as done), the request read model
   (`j27-read-model-inputs.js:107`, integrity states), the PD alerts and job reads
   (`j27-integrity-jobs.js:234, 247`), and the page flags (`pages/workbench.js:17`,
   `pages/workbench/[requestId].js:616`). `j27ChairsRecommendationEnabled()` is also
   read by `j27-read-model-inputs.js:153` and `[requestId].js:613`.
   [VERIFIED via `grep -rn` of the four helper names over lib, pages, shared,
   2026-12-07.]
5. Migration 096 (`j27_integrity_jobs`) is applied to the Production app database
   [VERIFIED via owner-run read of `schema_migrations` and `to_regclass`,
   2026-12-07: `096_j27_integrity_jobs.sql` applied 2026-11-14T00:10:54Z, and the
   table exists].
6. Paid provider calls: about 25 screens at one close, plus rehearsals. The 11-18 plan
   says screening turns on in Production only after the owner authorizes this.

What 2b builds for this:

- A **meeting-close write path** for Chairs Yes / No, separate from the per-request
  editor. It is gated by the same Production admission as the 2a close (phase
  admission re-read per write, `triage-meeting-service.js:524`), not by
  `j27ChairsRecommendationEnabled()`. The per-request Chairs editor keeps its current
  gate (**Q5**).
- Worker eligibility (gate 3) accepts a real J27 request in Chairs Yes. Close scope
  (real proposals only, or a test-only rehearsal): section 6.
- **A Production-capable screening target.** `j27IntegrityTarget()` stops depending
  on `j27ChairsRecommendationEnabled()`. Instead it needs the rationale field ready
  (`rationaleFieldReady()`, which already covers Production,
  `lib/utils/workbench-field-readiness.js:43-44`) and `AUTOMATIC_INTEGRITY_SCREENING=on`
  (or the simulation). Every caller listed in gate 4 follows it, so the worker runs
  in Production and PDs see the results and alerts. The per-request editor stays on
  `j27ChairsRecommendationEnabled()` (Q5).
- **Fail closed**: the final close refuses to write any Chairs Yes while that target
  is null, and says why. Decision 4 says a Yes starts a screen, so a silent Yes
  without one is not acceptable.
- Out of scope: stage 2 of the 11-18 plan (the test-request shortcut to Invited).

## 3. Owner questions (each with a recommended default)

**Owner answers, 2026-12-07 (Session 716):** Q1 default accepted. Q2 yes. Q3: a
proposal must be Scored before it can get Chairs Yes; the alternative replaces the
default, and how such a proposal becomes Scored is still open. Q4 default accepted.
Q6 default accepted. Q8 yes: screening may be turned on in Production for the final
close; migration 096 was confirmed applied the same day (section 2, gate 5). Q10: the owner does not know; it
stays [UNKNOWN], and the owner will ask Connor. Q11 yes: the sandbox probe may run.
After explanations (same day): Q3 (b), the driver re-runs "Close as the about-50
meeting" to Score such proposals, and the final close refuses while any proposal Above
the line is not Scored. Q5, Q7 and Q9 defaults accepted. All questions are settled
except Q10.

- **Q1. A Scored proposal Below the line at an ordinary or about-50 close.** 2a marks
  it Not Scored (slice 2a plan, review finding 4). After the about-50 close, Scored
  means "in the 50", and decision 3 makes dropping one of the 50 Chairs No with a
  reason. *Default:* skip it with "Scored: decided at the final meeting". It stays
  Below the line and carries over. A superuser who set Scored by mistake fixes it in
  Dynamics.
- **Q2. Does the about-50 close also mark Below the line Not Scored?** *Default:* yes.
  It is an ordinary close plus Above → Scored. Decision 6's "skipped as already Not
  Scored" reads that way.
- **Q3. A proposal Above the line at the final close that is not Scored** (a Bubble
  proposal moved up after the about-50 close). The app's Chairs editor needs Scored
  first (`isChairsRecommendationEditable`, `shared/config/j27Scoring.js:14-16`).
  **Decided (owner):** the final close refuses while any proposal Above the line is not
  Scored, and names each one. The driver re-runs "Close as the about-50 meeting",
  which Scores everything Above the line (Q1 and Q2 still apply to Below the line).
  Then the final close runs.
- **Q4. A proposal Below the line at the final close that is not Scored.** *Default:*
  Not Scored with its reason (it never reached the 50). *Alternative:* Chairs No.
- **Q5. Lead PDs and the per-request Chairs editor.** The save lets the lead PD or a
  superuser set Chairs Yes / No on one request (`scoring-service.js:52-53`).
  *Default:* keep that editor closed in Production. Only the final close writes
  Chairs status in 2b.
- **Q6. Test requests and the close.** Today, showing test requests lists real rows
  too, and Close takes every row Below the line (section 6). *Default:* a real close
  never lists test requests, and a rehearsal close lists only test requests; the
  server enforces both. The final-close rules (empty Bubble, every proposal
  recommended) are checked within the close's own scope.
- **Q7. Editing a reason after the close.** The Not Scored reason editor saves only on
  Not Scored proposals (`not-scored-reason-service.js:46`). So a Chairs No reason
  (decision 3) cannot be corrected in the app. *Default:* keep Not Scored reason
  editing as today, and allow the same editor on Chairs No.
- **Q8. Screening authorization (owner only).** Turn on
  `AUTOMATIC_INTEGRITY_SCREENING=on` in Production for the final close (about 25 paid
  screens), and confirm migration 096 on Production. This plan turns nothing on.
- **Q9. Undoing a mistaken close.** The form loses the superuser select (decision 2),
  which is today's only in-app way to change Scored / Not Scored. A wrong close kind
  (about-50 pressed instead of ordinary) would set Scored on every proposal Above the
  line. *Default:* the close log lists each proposal the run wrote. A superuser
  reverses them in Dynamics, and the server path for the select is removed in the
  same build. *Alternative:* keep a superuser-only "Reverse this close" that restores
  the prior status per proposal from the log.
- **Q10. Effects outside the app [UNKNOWN].** D83 (18d) says Not Scored triggers nothing
  outside the app. Nothing on record says the same for Scored, Chairs Yes or Chairs
  No on a real request (a Dynamics rule, Power Automate flow or email). Does any of
  them trigger something?
  Partial evidence, sandbox only: sandbox workflow definitions draft emails at
  Invited and Not Invited, and saving Recommended Invite / Do Not Invite on two
  sandbox test requests created no emails
  (`docs/atlas/postgres-j27-integrity-jobs.md`, last section). Production flows are
  not checked; the owner is asking Connor (2026-12-07).
- **Q11. Sandbox probe (owner OK needed).** Section 4's probe is a sandbox write.

## 4. Decision 3: reason with Chairs No

Write `wmkf_declinereason` (and `wmkf_denialnotes` for Other) in the same PATCH as
`wmkf_phaseistatus` = Chairs No (707510006, `shared/config/j27Scoring.js:8`). Whether
Dynamics keeps that combination was [UNKNOWN] before the probe below: a business rule or plug-in may clear or
reject the reason. Probe, with the owner's OK: write the combination on a sandbox
Factory request and read it back, before building this branch of the close.

**Probe result (2026-12-07, Session 716, owner OK)** [VERIFIED via sandbox probe]: on
sandbox test request 1000383 (J27, Scored), one ETag-conditional PATCH of Chairs No
(707510006) with decline reason 682090000 and a `wmkf_denialnotes` text was accepted
(204). It read back unchanged immediately and again after 60 seconds. The request was
then restored to Scored with no reason or notes, and that was read back too. Limits:
- The sandbox decline-reason option set has only 682090000-682090004. Other
  (682090007) and the other Production-added reasons are refused there ("outside the
  valid range"). So Other with Chairs No is untested, and sandbox rehearsal cannot use
  the Production reasons.
- Production may have flows or rules the sandbox lacks (Q10).

The fallback below is kept only in case Production behaves differently.

*Fallback if Dynamics refuses or clears it:* write Chairs No alone and keep the reason
in the close log (`triage_moves.reason` / `notes`, already stored per attempt).
Ask the owner whether that is enough.

## 5. Build

### 5a. Close kinds (server)

- `closeMeetingBatch` takes `kind` (`ordinary` | `about-50` | `final`). The first batch
  binds the run id to that kind, and a later batch with a different kind is refused.
  The kind is stored in the log, so a re-run cannot switch it.
- `closeKey` (`triage-meeting-service.js:99-102`) adds the target write (for example
  `scored`, `chairs-yes`, `chairs-no:<reason>`), so a proposal whose band or status
  changed since confirmation is skipped.
- `claimForClose` is hard-wired to Below the line (`triage-meeting-service.js:425-459`).
  It generalises to the confirmed band and keeps the one-statement driver check.
- Final close: the server checks empty Bubble, every proposal recommended, and every
  proposal Above the line Scored (Q3) on a fresh read when the run starts, and again on the last batch before storing bands.
- Re-run safety: a proposal already in its target status is skipped as done (Scored
  for about-50; Chairs Yes / No for final). This check comes before `stillInMeeting`,
  because Chairs rows are no longer living.
- Integrity dispatch per Chairs Yes keeps `savePhaseIDecision`'s order: queue → start
  workflow → ETag PATCH → confirm (`scoring-service.js:79-99`). The write is
  attributed to the driver (impersonated, as the 2a close does). Each proposal's
  screen outcome (`scheduled`, `existing`, `unconfirmed`) is logged.
- **Re-dispatch on a re-run** (contract-reconcile): a job's ETag is only its identity.
  Confirm, claim and attempt reads all match `expected_version`
  (`j27-integrity-jobs.js:56-85`). The queue upsert re-queues a `queued` or `failed`
  row under a different ETag (`:28-54`). A re-run therefore re-dispatches a Chairs Yes
  with the request's **current** ETag: queue → start → confirm, with no PATCH. It does
  this only when the screen never ran: no job row, or `queued` with `confirmed_at`
  null. A `failed` job is left alone. `screen_completion_unconfirmed` (`:87-97`) means
  a paid call may already have happened, and the existing design deliberately leaves
  that for staff instead of spending again.
  `queueJ27IntegrityScreen` needs the driver's `profileId`. The meeting route passes
  only `actor` and `actorName` today (`pages/api/workbench/triage-meeting.js:67`), so
  it adds `access.profileId`.
- Close log rows hard-code `from_band = 'below'` (`triage-meeting-service.js:398-399,
  492-493`), and the run's settled query covers only the three close actions
  (`:569-571`). Both take the confirmed band and the close kind. The only reader or
  writer of `triage_moves` is this service [VERIFIED via `grep -rn triage_moves` over
  lib, pages, shared, scripts]. The PD's read-only date (5c) becomes the second
  reader, scoped by `target_host` and request.
- Batch size: smaller than 20 for the final close if workflow starts make a batch
  slow; measure during rehearsal.
- Storage: a new migration (number reconciled at allocation; the highest today is
  120) adds the close kind and the written status to `triage_moves`, and widens the
  `action` CHECK (`lib/db/migrations/116_triage_meeting.sql:43`) if new actions are
  needed. New Postgres Atlas rows.

### 5b. Close confirmation (UI, decision 6)

- **About-50:** what becomes Scored, what becomes Not Scored (Q2), and what is skipped
  (already Not Scored; Scored and Below per Q1).
- **Final:** the Yes group and the No group, with "the integrity screen starts for
  each Yes". Not Scored rows (Q4) are listed separately. While the Bubble is not empty,
  a proposal has no recommendation, or a proposal Above the line is not Scored, Close
  is disabled and the blocking proposals
  are named.

### 5c. What a PD sees (decision 2)

`shared/components/workbench/AssessmentForm.js` replaces the Scoring select (about
lines 104-110) with one read-only line:

| Status | Line |
|---|---|
| unset / Pending | "Scored / Not Scored is set when a triage meeting confirms it." (existing text) |
| Scored | "Scored at the triage meeting, <date>"; "Scored" alone when there is no close log (set by hand) |
| Not Scored | "Not Scored: <reason>" (Other shows its text) |
| Chairs Yes / No | "Recommended to the Chairs, <date>" / "Not recommended to the Chairs: <reason>" |

- Date source: the request's `close-confirmed` entry in `triage_moves`.
- The Staff rationale editor shows when the status is Scored or past it, driven by
  the status rather than a select draft. Saving it already works after Chairs Yes:
  `decisionFor` maps Chairs statuses to `yes`, so the rationale saves with no status
  change (`assessment-service.js:25-28, 51-62`) [VERIFIED via source]. The route is
  gated on `rationaleFieldReady()` and Dynamics impersonation
  (`pages/api/workbench/initial-assessment-rationale.js:28, 55-57`).
- `AssessmentForm.js:111` tells non-superusers that a triage meeting sets Scored / Not
  Scored. That becomes true with the about-50 close; the sentence moves into the
  unset line above.

### 5d. Rationale needed (decision 5)

- A "Rationale needed" marker and filter on the lead PD's Initial Assessment list, for
  Chairs Yes proposals with an empty Staff rationale (D83 (18b): the about 25 need a
  written rationale; 26-50 get a reason instead).
- **Correction (contract-reconcile):** the list already reads the rationale.
  `withJ27ReadModelSelect` adds the provisioned memo columns to the list projection
  (`j27-read-model-inputs.js:56-59`; `proposalListQueryShape`,
  `dashboard-service.js:367-372`), and `j27MemoInputs` derives its presence (`:81-89`).
- **Existing task:** the read model already raises `record-rationale` for any Scored
  or later proposal with no rationale (`j27-read-model.js:265`). After the about-50
  close that is about 50 proposals. D83 (18b) says only the about 25 recommended to
  the Chairs need one. *Named change:* narrow `record-rationale` to Chairs Yes (and
  later, inferred-yes), and show it as "Rationale needed" with a standing filter. The
  marker reuses the task, with no new read. Chairs Yes proposals stay in the Initial
  Assessment phase until Invited (`j27-read-model.js:217-223`), so the marker shows on
  that list.

## 6. Tests, rehearsal, release

- Unit tests for each cell of section 1, the final-close refusals, kind binding,
  fail-closed screening, re-run and re-dispatch, and the read-only line.
- All startup gates; new API route matrix and Atlas rows.
- **Close scope (blocks rehearsal).** Showing test requests on the meeting screen
  lists real rows as well as test rows (`visibleRows`,
  `shared/components/workbench/TriageMeeting.js:394`). The close panel freezes every
  row Below the line (`:219`), and the server closes whatever the confirmed list
  names. A rehearsal about-50 close would therefore mark every real proposal Above
  the line Scored; Above is the default band. 2b adds a server-enforced scope per run
  (Q6): a real close refuses test requests, and a rehearsal close refuses anything
  that is not a test request.
- **The same hazard applies to slice 2a now** [VERIFIED via the same lines]: since
  real proposals started arriving on 2026-12-07, a 2a "rehearsal" close with test
  requests shown would mark real proposals Below the line Not Scored. Until 2b ships,
  do not rehearse the close in Production.
- Rehearsal, once scoped: the about-50 close first, on Production test requests. A
  final close on a test request needs worker eligibility for Production Factory
  requests (ledger read, 11-18 plan stage 1) or a Preview simulation. **Ask** which.
- Tier 2 (`docs/CAMPAIGN_RELEASE_AND_DATAVERSE_TEST_STRATEGY.md`): build branch, Codex
  branch review, owner go before deploy.

## 7. Readers of the statuses, and documents affected

Readers of the Phase I status, by
`grep -rlE "wmkf_phaseistatus|deriveRecorded|phaseIStatus" lib pages shared --include=*.js`
(2026-12-07: 24 files). Reviewed for 2b:
`assessment-service.js`, `scoring-service.js`, `triage-meeting-service.js`,
`not-scored-reason-service.js`, `triage-recommendation-service.js`,
`j27-integrity-jobs.js`, `j27-read-model.js`, `j27-read-model-inputs.js`,
`list-snapshot-service.js`, `pages/workbench/[requestId].js`, `ScoringCard.js`,
`J27Overview.js`, and `invitation-chairs-hold.js` (its header: needs Invited, not Chairs Yes, so 2b
does not release invitations). Not reviewed: `list-link-service.js`,
`resolve-request-service.js`, the Factory files (`status-change-runner.js`,
`status-transitions.js`, `readiness-finalizer.js`, `run-ledger.js`,
`testRequestFactory.js`), and the generic Dataverse files (`get-entity.js`,
`intake-fields.js`, `constants.js`, `dynamics-explorer.js`). Contract-reconcile
reads `list-link-service.js` and `resolve-request-service.js` before code.

Contract-reconcile read both: `list-link-service.js` reads the status for proposal
lists, and `resolve-request-service.js` passes it to the page context. Neither branches
on Chairs Yes or No beyond the shared derivation.

Documents to reconcile when built:
- the slice 2a plan (Slice 2b section) and the 11-18 Chairs plan (stages 1 and 3);
- the rollout plan's environment table, and `docs/CREDENTIALS_RUNBOOK.md`, which has
  no row for `AUTOMATIC_INTEGRITY_SCREENING` or `CHAIRS_RECOMMENDATION_ENABLED` today
  [VERIFIED via grep, 0 hits];
- D83;
- `docs/atlas/postgres-infra-tables.md` (the triage tables) and
  `docs/atlas/postgres-j27-integrity-jobs.md`;
- the `/api/workbench/triage-meeting` row of the API route security matrix (the close
  kinds and the Chairs writes).
