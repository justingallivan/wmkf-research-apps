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

**Status: draft plan, nothing built.** Author: Claude (Session 716). Owner: Justin.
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
| Final | Above | unset / Pending | **Q3**: Chairs Yes directly (no Scored step) | Bubble proposals moved up after the about-50 close land here |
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
4. `j27IntegrityTarget()` returns null unless `AUTOMATIC_INTEGRITY_SCREENING=on` or
   the Preview simulation applies (`j27-integrity-readiness.js:27-31`). The save then
   writes Chairs Yes **with no screen and no error** (`scoring-service.js:79-99`).
5. Whether migration 096 (`j27_integrity_jobs`) is applied to the Production app
   database is [UNKNOWN]. It needs an owner-run check.
6. Paid provider calls: about 25 screens at one close, plus rehearsals. The 11-18 plan
   says screening turns on in Production only after the owner authorizes this.

What 2b builds for this:

- A **meeting-close write path** for Chairs Yes / No, separate from the per-request
  editor. It is gated by the same Production admission as the 2a close (phase
  admission re-read per write, `triage-meeting-service.js:524`), not by
  `j27ChairsRecommendationEnabled()`. The per-request Chairs editor keeps its current
  gate (**Q5**).
- Worker eligibility (gate 3) accepts a real J27 request in Chairs Yes. Hidden test
  requests are never listed for Close (slice 2a plan, "Tests and checks"), so a
  Production close writes only the rows it lists. Rehearsal: section 6.
- **Fail closed on gate 4**: the final close refuses to write any Chairs Yes while
  `j27IntegrityTarget()` is null, and says why. Decision 4 says a Yes starts a screen,
  so a silent Yes without one is not acceptable.
- Out of scope: stage 2 of the 11-18 plan (the test-request shortcut to Invited).

## 3. Owner questions (each with a recommended default)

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
  *Default:* write Chairs Yes directly. Readers already treat a Chairs status as past
  Scoring: `deriveRecorded` returns `inferred-scored`, and the proposal-list snapshot
  accepts it (`isScoredRow`, `lib/services/proposal-lists/list-snapshot-service.js:108-111`).
  *Alternative:* refuse the close until a superuser Scores it.
- **Q4. A proposal Below the line at the final close that is not Scored.** *Default:*
  Not Scored with its reason (it never reached the 50). *Alternative:* Chairs No.
- **Q5. Lead PDs and the per-request Chairs editor.** The save lets the lead PD or a
  superuser set Chairs Yes / No on one request (`scoring-service.js:52-53`).
  *Default:* keep that editor closed in Production. Only the final close writes
  Chairs status in 2b.
- **Q6. Hidden test requests and the final-close rules.** *Default:* the empty-Bubble
  and every-proposal-recommended checks count only the rows the close lists. That
  follows the screen's test-request switch, as Close does today.
- **Q7. Editing a reason after the close.** The Not Scored reason editor saves only on
  Not Scored proposals (`not-scored-reason-service.js:46`). So a Chairs No reason
  (decision 3) cannot be corrected in the app. *Default:* keep Not Scored reason
  editing as today, and allow the same editor on Chairs No.
- **Q8. Screening authorization (owner only).** Turn on
  `AUTOMATIC_INTEGRITY_SCREENING=on` in Production for the final close (about 25 paid
  screens), and confirm migration 096 on Production. This plan turns nothing on.
- **Q9. Superuser Scored / Not Scored server path.** The form loses the select
  (decision 2). *Default:* remove the server path in the same build; mistakes are
  fixed in Dynamics.
- Carried open: the decline-reason probe (section 4) is a sandbox write and needs the
  owner's OK.

## 4. Decision 3: reason with Chairs No

Write `wmkf_declinereason` (and `wmkf_denialnotes` for Other) in the same PATCH as
`wmkf_phaseistatus` = Chairs No (707510006, `shared/config/j27Scoring.js:8`). Whether
Dynamics keeps that combination is [UNKNOWN]: a business rule or plug-in may clear or
reject the reason. Probe, with the owner's OK: write the combination on a sandbox
Factory request and read it back, before building this branch of the close.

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
- Final close: the server checks empty Bubble and every proposal recommended on a
  fresh read when the run starts, and again on the last batch before storing bands.
- Re-run safety: a proposal already in its target status is skipped as done (Scored
  for about-50; Chairs Yes / No for final). This check comes before `stillInMeeting`,
  because Chairs rows are no longer living.
- Integrity dispatch per Chairs Yes keeps `savePhaseIDecision`'s order: queue → start
  workflow → ETag PATCH → confirm (`scoring-service.js:79-99`). The write is
  attributed to the driver (impersonated, as the 2a close does). Each proposal's
  screen outcome (`scheduled`, `existing`, `unconfirmed`) is logged. A re-run finds a
  Chairs Yes whose screen is unconfirmed and dispatches it again. The job is keyed on
  (target_host, request_id) with the expected ETag (`j27-integrity-jobs.js:28-54`).
  How a re-dispatch matches the post-write ETag is open for contract-reconcile.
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
  each Yes". Not Scored rows (Q4) are listed separately. While the Bubble is not empty
  or a proposal has no recommendation, Close is disabled and the blocking proposals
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
- The list read does not select the rationale memo today (`REQUEST_FIELDS`,
  `j27-read-model-inputs.js:34-37`). Add a presence check gated on
  `rationaleFieldReady()`. Measure the list read cost; an OData `ne null` filter is
  the alternative.

## 6. Tests, rehearsal, release

- Unit tests for each cell of section 1, the final-close refusals, kind binding,
  fail-closed screening, re-run and re-dispatch, and the read-only line.
- All startup gates; new API route matrix and Atlas rows.
- Rehearsal on Production test requests (shown with the test-request switch), about-50
  close first. A final close on a test request needs worker eligibility for
  Production Factory requests (ledger read, 11-18 plan stage 1) or a Preview
  simulation. **Ask** which.
- Tier 2 (`docs/CAMPAIGN_RELEASE_AND_DATAVERSE_TEST_STRATEGY.md`): build branch, Codex
  branch review, owner go before deploy.

## 7. Readers of the statuses, and documents affected

Readers of the Scored and Chairs statuses, by
`grep -rlE "SCORING_STATUS|CHAIRS_RECOMMENDATION_STATUS|isChairsRecommendationEditable|hasChairsRecommendation|100000004|707510005|707510006" lib pages shared`
(2026-12-07): 20 files. The J27 ones: `assessment-service.js`, `scoring-service.js`,
`triage-meeting-service.js`, `not-scored-reason-service.js`, `j27-integrity-jobs.js`,
`j27-read-model.js`, `pages/workbench/[requestId].js`, `J27Overview.js`,
`ScoringCard.js`, `j27Scoring.js`. The proposal-list snapshot reads the statuses
through `deriveRecorded` (`list-snapshot-service.js:108-111`). The other ten hits
match the numeric literals in unrelated option sets and were not checked one by one
[ASSUMED unrelated].

Documents to reconcile when built: the slice 2a plan (Slice 2b section), the 11-18
Chairs plan (stages 1 and 3), the rollout plan's environment table, D83, the Postgres
and integrity Atlas pages, and the API route security matrix.
