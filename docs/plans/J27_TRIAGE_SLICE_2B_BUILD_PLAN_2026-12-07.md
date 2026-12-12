---
title: J27 triage meeting slice 2b build plan (about-50 and final closes)
domain: workbench
kind: plan
status: draft
summary: "Build plan for the about-50 close (Above the line → Scored), the final close (Chairs recommendation with integrity screens), the PD read-only line and Rationale needed. Draft; owner questions settled (Q10 answered 2026-12-07 by Production probes); contract-reconcile and Codex plan review folded in. Items 1–4 on main; item 5 merged and deployed (#719, 2026-12-08); Rationale needed merged and deployed (#720, 2026-12-08); final-close rehearsal planned (section 6)."
canonical: false
cataloged: 2026-12-07
last_verified: 2026-12-08
owner: product-engineering
related:
  - docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md
  - docs/plans/J27_CHAIRS_RECOMMENDATION_PRODUCTION_PLAN_2026-11-18.md
  - lib/services/workbench/triage-meeting-service.js
  - lib/services/workbench/scoring-service.js
  - lib/services/workbench/j27-integrity-jobs.js
---

# J27 triage meeting slice 2b: build plan (2026-12-07)

**Status: being built.** Build order item 1 (close scope) is on `main` (#714) and in
Production. Item 2 (the manifest close: ordinary and about-50) is merged to `main`
(#715, `61425e03e`, 2026-12-07) and deployed (Vercel deploy succeeded; no Production close run yet); migration 122 was applied to Production 2026-12-07 by the owner via `scripts/apply-migrations.js` (section 8a).
Items 3 and 4 are merged to `main` 2026-12-07 (#717, `306fb412a`; #718, `cab2b4e54`) and deployed; migration 123 was applied to Production 2026-12-07 by the owner via `scripts/apply-migrations.js`. No Production final close has run. Items 5–6 are not built. Owner questions are settled (Q10 answered 2026-12-07; section 3); contract-reconcile and
a Codex plan review are folded in (section 8). Author: Claude (Session 716). Owner:
Justin. Deadline: in Production before the first late meeting (triage meetings begin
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
single Dataverse write. **Q** marks a cell settled by an owner answer (section 3).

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
the gates below describe the pre-item-3 baseline. Gates found [VERIFIED via source, 2026-12-07]:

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
except Q10. Later the same day, Q10 was answered by read-only Production probes
(Q10 below): no question remains open.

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
- **Q10. Effects outside the app. ANSWERED 2026-12-07 (Session 716), nothing to build.**
  D83 (18d) says Not Scored triggers nothing outside the app. Production probes,
  read-only, owner-run:
  - **Scored** [VERIFIED via a Production read of test request 1004070 after the
    about-50 rehearsal]: no background jobs, emails, GoApply tracking rows,
    payments, tasks or notes since the write; Request Status stayed `Phase I Pending`.
    No email workflow names Scored.
  - **Chairs Yes / Chairs No** [VERIFIED via the Production workflow definitions]:
    the background workflows `WMKF_Research Phase II Invite` and
    `WMKF_Research Phase II Not Invited Draft Email` run on a Phase I status change and
    act when all hold: grant program Research; Phase I status `In` (Invited,
    Recommended Invite) or (Not Invited, Recommended Do Not Invite) respectively;
    `wmkf_phaseidecisionsent` empty; `wmkf_type` not Special Projects,
    Discretionary, Miscellaneous, Special Grants, Office Visit or Site Visit;
    `wmkf_request_type` 100000001. Each then creates a **draft** invite or decline
    email (no send step) and stamps `wmkf_phaseidecisionsent` with the current time.
    The business rule `WMKF_Set Request Status Program Phase I` relabels Request
    Status for both Chairs values. No active cloud flow mentions a Phase I status
    field or value (0 of 29).
  - **Meaning (owner, 2026-12-07):** the final close's Chairs write leaves a draft
    on each Research proposal; Sarah sends it when she sets the final Invited or
    Not Invited by hand (already agreed). Her change creates no second draft,
    because the decision-sent date is already stamped. Expected behaviour.
  - **Edge cases:** the app writes each Chairs value once (one outcome per
    proposal in the close log; Chairs rows leave the meeting). A mistaken close is
    reversed by hand in Dynamics (Q9 default): the reverser also deletes the wrong
    draft, since no new one is created. A rehearsal on a test clone creates a
    draft (to test people, never sent) only the first time; re-rehearsing the same
    clone shows no draft, so use a fresh clone to see the draft step.
  - **Not covered:** code-based plug-ins (not readable this way) and the drafts'
    recipients. The sandbox lacks this behaviour (two sandbox test requests created
    no emails; `docs/atlas/postgres-j27-integrity-jobs.md`, last section).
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
- Production has request workflows the sandbox lacks: the Chairs value creates a draft email there (Q10).

The fallback below is kept only in case Production behaves differently.

*Fallback if Dynamics refuses or clears it:* write Chairs No alone and keep the reason
in the close log (`triage_moves.reason` / `notes`, already stored per attempt).
Ask the owner whether that is enough.

## 5. Build

### 5a. Close kinds (server)

- The close takes `kind` (`ordinary` | `about-50` | `final`; built as `startClose` on the slice 2 branch, without `final`). The first batch
  binds the run id to that kind, and a later batch with a different kind is refused.
  The kind is stored in the log, so a re-run cannot switch it.
- `closeKey` (`triage-meeting-service.js:99-102`) adds the target write (for example
  `scored`, `chairs-yes`, `chairs-no:<reason>`), so a proposal whose band or status
  changed since confirmation is skipped.
- The manifest item records the confirmed band. Acquiring the item checks the driver under a shared row lock before the close reads Dataverse.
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
| unset / Pending | "Scored / Not Scored is set when a triage meeting confirms it." (existing text; since 2026-12-11, branch `claude/ia-panel-clarity`, the J27 Assessment panel hides the card in this state) |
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
  requests (ledger read, 11-18 plan stage 1) or a Preview simulation. **Decided
  (owner, 2026-12-07): Production test requests.** Worker eligibility adds the
  Production Factory ledger check, and each test Yes runs a real paid screen.
- Tier 2 (`docs/CAMPAIGN_RELEASE_AND_DATAVERSE_TEST_STRATEGY.md`): build branch, Codex
  branch review, owner go before deploy.

### Final-close rehearsal plan (owner decisions, 2026-12-08, Session 717)

**Run 2026-12-08 (owner drove; Claude read Production). Results:**
- About-50 rehearsal: 1004090 marked Scored; 1004070 skipped (already Scored);
  1004091 carried over in the Bubble; hand-made tests untouched [VERIFIED via the probe].
- Refusals, each with the button disabled [observed by the owner, screenshots] and no
  change to the three requests' Phase I status, reason, notes or modified time
  [VERIFIED via the probe; Postgres close tables not read]:
  Bubble not empty; no recommendation (names the proposal); Above but not Scored
  (names it and says to close as the about-50 meeting first); screening off.
- `AUTOMATIC_INTEGRITY_SCREENING=on` added to Vercel Production (it did not exist)
  and Production redeployed (stored as a hidden Secret by the project default).
- Final rehearsal, about 10 seconds: "1 marked Recommended Invite, 1 marked
  Recommended Do Not Invite, 1 marked Not Scored, 0 skipped, 0 failed". Production:
  1004070 707510005; 1004090 707510006 with reason Other (682090007) and its notes,
  unchanged two minutes later (**Other with Chairs No works in Production**); 1004091
  100000005 with its reason.
- The screen on 1004070 ran 36 seconds after the write, screened only the cast test
  PI, no concerns; staff review pending. The one paid screen.
- Rationale needed: 1004070 listed under Rationale needed (1) alongside Recommended
  to Chairs (1); after a Staff rationale was saved, Rationale needed (0) with the
  standing unchanged.
- **Draft emails not tested.** Factory clones carry no `wmkf_request_type` or
  `wmkf_type` (deliberately not copied, `lib/services/test-requests/intake-fields.js:7-12`), and the
  workflows require request type 100000001. On 1004090 four background workflows ran
  and succeeded with no effect (Phase II Not Invited Draft Email, Phase II Invite,
  Create SoCal Phase II Decision, Create Draft Ineligible Email); no decision-sent
  date on either request. The last two were not in the Q10 probe. The drafts and their
  recipients remain unverified until a request with request type 100000001 is closed.
  Connor (via the owner, 2026-12-08): Dynamics only creates draft emails and never
  sends one itself; a person reviews and sends each.
- **Email rehearsal, same day (owner asked for it, 2026-12-08).** Two fresh clones of
  1003546: 1004092 and 1004093. A one-off owner-authorized script (local, interlock
  prod-write ack) set only `wmkf_request_type` = Request (100000001) and `wmkf_type` =
  Program (the source's values) on each, then read them back. Lead PD recommendation
  Save for now on both. About-50 rehearsal close: both Scored. 1004093 moved Below
  (Limited impact or incremental). Final rehearsal close: "1 marked Recommended Invite,
  1 marked Recommended Do Not Invite". Then [VERIFIED via the probe `--check` and an
  `asyncoperations` read, 2026-12-08]:
  - 1004092: Phase I 707510005, decision-sent date set (21:31:24Z), one **Draft**
    "W. M. Keck Foundation - Invitation to Submit a Phase II Proposal": To the org
    leader contact; Cc the Factory Liaison, Factory PI and research leader contact.
  - 1004093: Phase I 707510006, reason 682090000, decision-sent date set (21:31:23Z),
    one **Draft** "W. M. Keck Foundation - Phase I Status": To the Factory Liaison;
    Cc the Factory PI.
  - Every recipient is a contact whose address is on icloud.com (the owner's own);
    each recipient list read complete. Both drafts unsent; request status still
    Phase I Pending.
  - Workflows on each: Phase II Not Invited Draft Email, Phase II Invite, Create SoCal
    Phase II Decision (twice), Create Draft Ineligible Email, Research Advance to
    Phase II; all Succeeded.
  - Integrity screen on 1004092 ran at 1:31:43 PM (Pacific), screened the TEST Factory
    PI only, no concerns [observed in the request's Integrity tab].
  - Not checked: the drafts' body text, and whether a re-close creates a second draft.
  The draft step is rehearsed; at the first real final close, staff still review each
  draft before sending.
- Confusing for the driver (owner): band counts omit shown test cards; "could not be
  read" for hand-made test requests; the close defaults to Ordinary; several labels
  for one action; a drag snaps back silently while the close panel is open; a move
  Below waits for a separate button and locks the board. The first is fixed on
  branch `claude/rehearsal-probe`, as is the owner's choice to show Dynamics' names
  (Recommended Invite / Recommended Do Not Invite) on the list chips.
  **2026-12-09 (Session 720, owner decisions):** "could not be read" now names test
  requests without a matching Factory run (such as those made by hand) separately; the
  close preselects no kind; the board says why moves are paused (close panel open,
  saving); a card waiting Below for its reason no longer locks the board, and several
  may wait at once; the meetings are named Triage, Semifinal and Final (owner wording
  for ordinary, about-50 and final); "rehearse" became "test" (Close test requests,
  Resume the test close, a Test mode line on the board). The start button counts what it
  writes ("Close: mark 12 Scored and 4 Not Scored"), and the reason picker's button reads
  "Save reason". PR #727, merged 2026-12-09 (`32f1d7a0b`). The owner drives the meeting screen; Claude runs the read-only checks
with `scripts/probe-j27-final-close-rehearsal.mjs` (owner authorized Production reads
for this rehearsal). Owner decisions: one paid screen (1004070); two fresh Factory
clones, X and Y; `AUTOMATIC_INTEGRITY_SCREENING` stays on after the rehearsal for the
January final close; the owner presses Close.

**Hard stop at every Close:** with test requests shown, the panel must read
"Rehearse the close (test requests only)" (since 2026-12-09: "Close test requests",
under an amber "Test mode" line). "Close this meeting" is the real close
(`TriageMeeting.js` passes `rehearsal={showTestRequests && rehearsable}`): stop.

**Inventory (step 0) [VERIFIED via the probe, 2026-12-08T19:18Z]:** 24 J27 Research
test requests. Only 1004070 is in rehearsal scope (Factory run, ready for review,
Scored, no decline reason, no decision-sent date, no emails). Factory requests that
are not ready for review (1003429, 1003430, 1003515, 1003516, 1003680) are not on the
meeting (`isDiscoverableRequestRow`, `shared/config/workbenchVisibility.js:104-108`).
Test requests made by hand (marked, no Factory run; three are Scored) classify as
anomalies and are in neither close's scope (`inCloseScope`,
`triage-meeting-service.js:163-166`; `planClose` checks only in-scope rows, `:511-512`).
The screen searches the Project Leader and PI/Co-PI rows
(`integrity-service.js:52-90`); on a Factory clone the Project Leader is the cast test
PI (`basic-clone-steps.js:1674`).

| Request | About-50 rehearsal | Final rehearsal | Tests |
|---|---|---|---|
| 1004070 (Scored) | Above (skipped, already Scored) | Above → Recommended Invite | the one paid screen, invite draft, Rationale needed |
| Clone X | Above → Scored | Below → Recommended Do Not Invite, Other + notes | Other with Chairs No, never tested in Production |
| Clone Y | Bubble (nothing written) | refusals, then Below → Not Scored + reason | Q3 refusal and Q4 |

Steps:
1. Make clones X and Y with the Test Request form; both must be ready for
   review. **Done 2026-12-08:** X = 1004090, Y = 1004091 (both cloned from 1003546,
   as 1004070 was; lead PD the owner; marked ready at their landing phase, Phase I
   unset) [VERIFIED via the probe]. Give X a lead PD recommendation; leave Y without one.
2. About-50 rehearsal with the bands above: X Scored, 1004070 skipped.
3. Refusals, screening still off (each refuses and writes nothing): Y in Bubble →
   Bubble not empty; Y Above with no recommendation → names Y; Y with a
   recommendation, still Above → not Scored; Y Below → screening off.
4. Owner: `AUTOMATIC_INTEGRITY_SCREENING=on` in Vercel Production, then redeploy
   (env changes take effect only on a new deployment).
5. Final rehearsal: 1004070 Recommended Invite with its screen, X Recommended Do Not
   Invite, Y Not Scored. Record how long it takes (batch-size note, section 5a).
6. Signed-in checks: status lines on all three; 1004070 under "Rationale needed (1)",
   then save a rationale and the count drops to 0; X's reason editable; all three off
   the meeting; the screen result on 1004070's page.
7. Probe `--check 1004070 <X> <Y>`: statuses 707510005 / 707510006 / 100000005; X's
   Other notes (again after a minute); draft invite and decline emails, recipients
   test people only, not sent; decision-sent date stamped on 1004070 and X.
8. Cleanup: none; these are marked test requests, and draft emails on them may stay.

## 7. Readers of the statuses, and documents affected

Readers of the Phase I status, by
`grep -rlE "wmkf_phaseistatus|deriveRecorded|phaseIStatus" lib pages shared --include=*.js`
(2026-12-07: 24 files). Reviewed for 2b:
`assessment-service.js`, `scoring-service.js`, `triage-meeting-service.js`,
`not-scored-reason-service.js`, `triage-recommendation-service.js`,
`j27-integrity-jobs.js`, `j27-read-model.js`, `j27-read-model-inputs.js`,
`list-snapshot-service.js`, `pages/workbench/[requestId].js`, `ScoringCard.js`,
`J27Overview.js`, `invitation-chairs-hold.js` (its header: needs Invited, not Chairs
Yes, so 2b does not release invitations), `list-link-service.js` (reads the status
for proposal lists) and `resolve-request-service.js` (passes it to the page context).
The last two do not branch on Chairs Yes or No beyond the shared derivation. Not
reviewed: the Factory files (`status-change-runner.js`, `status-transitions.js`,
`readiness-finalizer.js`, `run-ledger.js`, `testRequestFactory.js`) and the generic
Dataverse files (`get-entity.js`, `intake-fields.js`, `constants.js`,
`dynamics-explorer.js`).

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

## 8a. Build order (owner, 2026-12-07)

Storage: a new close-run table and a per-proposal item table (unique per run and
request) hold the manifest and every outcome (section 8, items 1, 7 and 10).
`triage_moves` and the deployed 2a close are left as they are, and the migration is
additive only.

1. **Close scope on the existing 2a close**: real only or test only, enforced by the
   server, including `storeSurvivors`. Unclassifiable rows fail closed. **Ships to
   Production on its own, ahead of the rest** (owner), so the 2a close can be
   rehearsed safely before January. Built on branch `claude/triage-close-scope`
   (Session 716); merged in #714 (`db3377ba6`) and deployed to Production 2026-12-07. After Codex's branch review it also adds the first close-run table,
   `triage_close_runs` (migration 121). It binds each run to its scope and
   confirmed-list hash, so a continuation cannot switch a rehearsal to a real close.
   The migration must be applied before that code deploys. Slice 2 extends the table
   into the full manifest.
2. Close engine on the new tables: the ordinary close ported, then the about-50 close.
   **Merged to `main` 2026-12-07 (#715, `61425e03e`; Session 716), deploy succeeded;
   migration 122 applied to Production 2026-12-07 by the owner via `scripts/apply-migrations.js`.** Recorded in "Slice 2 build" below.
3. Integrity for real requests: target helper, worker eligibility (real requests
   and Production Factory test requests), alerts, atomic reservation. **Merged to `main`
   2026-12-07 (#717, `306fb412a`).**
4. The final close, joining 2 and 3. **Merged to `main` 2026-12-07 (#718, `cab2b4e54`); migration 123 applied to Production** ("Final close build" below).
5. Retire both Scored / Not Scored writers, add the PD line and the Chairs No reason
   save. Planned to wait for the about-50 close; **the owner cleared it to deploy
   earlier (2026-12-08)**. Merged to `main` as #719 (`886f00439`) and deployed to
   Production 2026-12-08 ("Item 5 build" below).
6. Rationale needed. **Merged to `main` as #720 (`ad3b65d28`) and deployed to Production 2026-12-08** ("Rationale needed build" below).

### Slice 2 build (Session 716; merged to `main` 2026-12-07 as #715)

Owner decisions made during the build (2026-12-07):
- The about-50 close is refused while any proposal Above the line in its scope has no
  lead PD recommendation, and names each one, as the final close does. Above the line
  by default is not a decision.
- An interrupted close offers Resume, which continues exactly the confirmed list.
  A fresh close can replace the unfinished one once the screen has shown that run and it has no attempting proposals.
  Until then the driver must wait or Resume. Replacement is limited to the same scope (a
  rehearsal never replaces a real close, nor the reverse): its unprocessed
  proposals are recorded as not processed, and nothing is written for them.

Q1 now applies to the ordinary close too: a Scored proposal Below the line is never
written, where the slice 2a and #714 close marked it Not Scored. Rolling back to #714
restores that behaviour.

Invariants (contract-reconcile, Mode B) and the tests that check them
(`tests/unit/triage-meeting-service.test.js`, `tests/unit/workbench-triage-meeting.test.js`,
`tests/unit/workbench-triage-meeting-route.test.js`, `tests/unit/triage-recommendation-service.test.js` and `tests/integration/triage-close.pg.test.js`):

| Invariant | Where | Verification |
|---|---|---|
| The close starts only if the server's fresh plan equals the confirmed list | `startClose`, `planClose` | missing, extra and changed-key lists → 409, no run |
| A resume uses only the stored manifest | `resumeClose`; route rejects extra keys | a proposal joining after the start is not written; resume with `kind`, `scope`, `replacesRunId` or `confirmed` → 400 |
| One outcome per proposal; a repeat delivery writes nothing | `closeItem` acquire and settle conditional on `attempts` | the finished run resumed → no PATCH |
| A live attempt is never passed over | `processRun` breaks on it | stopped, remaining 2, no survivors stored |
| A lapsed attempt whose write landed is not written twice | target-status check before `stillInMeeting` | one PATCH, outcome confirmed |
| Take-over and acquisition serialize on the driver row | Take-over locks the driver and checks for live attempts across both scopes | A live attempt refuses take-over (409). If take-over wins, the former driver cannot acquire the item. |
| "Closed" only when every item is settled and nothing failed | `processRun` `finished`; `CloseFlow` | "Closed with failures." on a failure |
| Scope covers the manifest, each write and the survivors | `planClose`, `closeItem`, `storeSurvivors` | a rehearsal manifest has only test requests |
| About-50 preserves Above and removes the placement for a confirmed Below proposal | `closeItem` confirms under the request lock | Scored retains the placement or inserts Above. Not Scored deletes the placement. Bubble and previously Scored proposals receive no PATCH. |
| About-50 refused while an Above proposal has no recommendation | `planClose`; `CloseFlow` button disabled | 409 naming 1001 |
| Runs from #714 or superseded runs cannot be resumed | `resumeClose` | 409 |
| Rollback cannot reach an older handler | `close-run` action name | `close-scoped-batch` → 400 |
| A rehearsal never supersedes a real close, nor the reverse | same-scope open-run lookup; `readOpenRuns` per scope | real Postgres: the real run stays open after a rehearsal |
| The confirmed recommendation remains valid through the write | Acquisition and recommendation saves serialize per request. The close compares the key after acquiring the lease. | Changing a pinned Above proposal's recommendation before acquisition skips it. A save during admission for the PATCH returns 409. |
| One open manifest per host, cycle and scope | Partial unique index and locked comparison with the required `replacesRunId` (GUID or null) | Concurrent starts conflict. After manifest commit and before acquisition, replacement requires its exact id. |
| Supersession preserves the outcome log | Start locks prior items in position order and then skips and logs every pending item in a fresh statement. | An attempting item blocks replacement even after expiry. A concurrent release to pending produces one close-skipped log. |
| A live foreign attempt or #714 claim is retryable | Acquisition checks the host and request before taking the item | The item stays pending. Resume can acquire it after expiry. |
| Only the current attempt may settle or change a placement | Settlement matches the run, request, attempt number and attempting state. Confirmation changes the placement and logs the outcome in that transaction. | A stale delivery stops on the first failed fence, without touching the next item. Recovery can confirm an earlier write exactly once. |
| A PATCH requires fresh ownership | Immediately before dispatch, refresh the unexpired lease on the open run. Hold the request lock and driver row lock until the refresh commits. | A lease that lapses during admission prevents dispatch. A move or take-over racing the refresh sees the committed lease. |
| Ambiguous writes remain recoverable | 408, 5xx and transport uncertainty preserve the attempt. An initial 429 releases it to pending. Recovery preserves the earlier uncertainty on 429. | Resume identifies the request by its stored proposal number, even after it disappears from the meeting list. |
| A 412 never attributes an external write to a fresh attempt | Re-read the exact target, cycle and scope. Confirm a matching target only when recovering. | A fresh match is skipped. A mismatch fails. An unreadable result fails on a fresh attempt and remains uncertain on recovery. |
| A save checks the decision across its Dataverse re-read | Check for a live close before the read. Under the request lock, check again for a live close or a confirmed Not Scored settlement since that first check. | A Not Scored close that finishes during the re-read refuses the save (409). Scored still permits a later save. |
| Only the active run stores survivors and finishes | Acquire the survivor request locks in key order, check the driver and locked run, and insert missing placements from current lead recommendations. | Replacement stops the stale finalizer. Concurrent finishers both report finished. A prior Save → Triage stores Below. A later save flags the existing placement as changed. |
| Dataverse and admission calls run outside database checkouts | Each transaction commits or rolls back and releases its client before a remote call | The unit and Postgres suites track checked-out clients at external call boundaries. |
| A slow batch yields between proposals | A 25-second soft budget is checked after the first item, with up to 20 items per call and a 300-second route maximum | Resume processes the remaining items when the budget expires. |
| Polling sees runs start and finish, even without a move | The meeting version includes the latest run start and finish | Changing either timestamp changes the version. |
| Recovery compares Other notes | `meetingRequestQueryShape` selects `wmkf_denialnotes`. Target matching normalizes line endings. | Equivalent line endings confirm an earlier write. Different text skips the proposal. |

The start, acquire, release, settle and supersede statements run against real Postgres
in `tests/integration/triage-close.pg.test.js` (migrations 114–116, 121 and two passes of 122; skipped
unless `TEST_REQUEST_LEDGER_TEST_URL` names a loopback database).

Release: migration 122 must be applied to Production before the merge (as with 121); it was applied to Production 2026-12-07 by the owner via `scripts/apply-migrations.js`.
The about-50 close writes Scored on real requests. The owner merged before Q10 was
answered (2026-12-07). The about-50 close was then rehearsed on test request 1004070
the same day ("1 marked Scored, 0 skipped, 0 failed"), and a Production read found no
downstream effects (Q10, section 3).

### Rationale needed build (Session 717; merged to `main` as #720, `ad3b65d28`; deployed to Production 2026-12-08)

- `record-rationale` now fires only for a non-terminal proposal recommended to the
  Chairs (Recommended Invite, or Invited) whose Staff rationale is positively absent
  (`j27-read-model.js`). A Scored proposal no longer owes one.
- A "Rationale needed (n)" chip joins the Initial Assessment standing chips, with
  URL value `standing=rationale-needed`. It overlaps Recommended to Chairs:
  `needsRationale` (`shared/utils/j27CycleRows.js`) reads `taskKeys`, and
  `standingKey` is unchanged. An Invited proposal that still owes it is on Peer
  Review, where it keeps the "Staff rationale missing" note.
- **The marker is the row's existing line**, "Next: Record the staff rationale",
  which leads for these rows; no separate badge was added.

### Item 5 build (Session 717; merged to `main` as #719, `886f00439`; deployed to Production 2026-12-08)

**Release (owner, 2026-12-08): deploy without waiting for the about-50 close.** The
wait was to keep the superuser select as the in-app way to correct a status or set
Scored if the about-50 close misbehaved. The owner accepted correcting statuses in
Dynamics instead (Q9 default).

- **Writers retired.** `saveScoring` is removed. `/api/workbench/scoring` refuses a
  missing or `scoring` stage (400) before any read. `saveAssessment` never writes
  `wmkf_phaseistatus` and refuses any posted `decision` (400). Both entry points are
  tested with superuser POSTs across unset, Scored, Not Scored, Recommended Invite and
  Recommended Do Not Invite. The two fallback `ScoringCard` mounts are removed;
  `ScoringCard` is now the Recommendation to Chairs editor only.
- **What saves follows the recorded status.** Staff rationale: Scored or past it
  (as before). Reason and Other notes: Not Scored and Recommended Do Not Invite (Q7),
  in `mode=assessment` and in the `not-scored` mode. Recommended Do Not Invite keeps
  its rationale editor too, since it already saved one; both may save in one PATCH.
  A field the status does not carry returns 409 with no write.
- **The PD line (5c)** uses the Dynamics labels the owner sees: "Scored at the triage
  meeting, <date>", "Not Scored: <reason>", "Recommended Invite at the triage meeting,
  <date>", "Recommended Do Not Invite: <reason>", and "Invited" / "Not Invited". The
  date is that of the latest `triage_close_items` row on this host that wrote the
  request, shown in Pacific time, and only if what it wrote is the current status
  (Codex review: an earlier close must not claim a status restored by hand after a
  later close). With no such row or an unreadable close log, the line has no date.
- **The form follows the page's status.** A Recommendation to Chairs saved on the same
  page reloads a clean form; a form with unsaved drafts keeps them and asks for an
  explicit reload (Codex review). The old version is retired before the reload, so a
  failed reload offers Reload instead of an obsolete form.
- **The default `rationale` mode follows the same rule** (Codex re-review): it refuses
  a rationale save unless the status is Scored or later (409, no write).
- **Not changed (Codex re-review, declined):** a close that recovers an uncertain write
  and finds its target already set records it as written (`triage-meeting-service.js`,
  `confirm(true)`), so the line dates it to that meeting. Usually the close's own
  earlier write landed; the alternative, a matching hand edit inside the few-minute
  recovery window, is far less likely than losing the date in the common case.
  Closes before migration 122 could only write Not Scored, which carries no date.
- **Not replaced:** where the Initial Assessment form is not shown (the legacy layout,
  or the phase layout with the rationale editor off), the request page no longer shows
  a Scored / Not Scored card.
- `AssessmentForm.js:111`'s sentence moved into the unset line.

### Final close build (Session 716; merged to `main` as #718, `cab2b4e54`)

The final close writes Phase I status **Recommended Invite** (707510005; plan shorthand "Chairs Yes") and
**Recommended Do Not Invite** (707510006; "Chairs No"). Migration 123 adds the `final` kind, the two targets and
each item's screen outcome and job version.

Owner decisions during the build (2026-12-07):
- **A screen job that timed out before any worker claimed it may be retried.** A queued job that expires unclaimed
  is marked `screen_never_claimed` (nothing was paid); the close's reservation recovers it. Applying the same rule
  (retry what was never paid for), it also recovers a job the worker skipped as ineligible before any search (owner confirmed this extension, 2026-12-07). A job
  that was claimed and then lapsed keeps `screen_completion_unconfirmed` and stays for staff. A completed screen
  counts as existing: the close writes Recommended Invite and starts no new screen.
- **Proposals that join or change after the final close starts are named, not blocking.** The close finishes its
  confirmed list and returns the proposals in its scope still undecided; the driver runs the final close again.

Invariants (contract-reconcile, Mode B) and their tests (`tests/unit/triage-meeting-service.test.js` "the final
close", `tests/unit/workbench-triage-meeting.test.js`, `tests/unit/workbench-triage-meeting-route.test.js`,
`tests/integration/triage-close.pg.test.js`, `tests/integration/j27-integrity-reservation.pg.test.js`):

| Invariant | Where | Verification |
|---|---|---|
| Every proposal in scope is decided before the final close starts | `planClose` (`final`); `planFinalRows` mirrors it | Bubble, no recommendation, never-Scored Above → 409 naming each; the button is disabled with the same reasons |
| No Recommended Invite without a screen that can run | `finalScreenBlockers` at start; `closeItem` re-checks the target and `isJ27IntegrityScreenable` per item | screening off → 409; an unscreenable proposal → 409; Preview simulation admits only its first id |
| Reserve and start come before the PATCH; confirm after | `closeItem` | call order reserve → start → PATCH → confirm; real job row queued and confirmed at the item's ETag |
| Cleanup releases only this reservation | Migration 123 gives each insert or recovery a fresh UUID required by release | Same ETag on Resume: the stale token leaves the row intact and the current token releases it |
| Recommended Invite requires admission after dispatch | Recheck Initial Assessment before refreshing the lease | Admission changes during start → release, failed item, no PATCH |
| An in-flight screen is checked after the PATCH | Re-dispatch at the new ETag for a previously running or confirmed queued job | Running → skipped → recovered: start and confirm after PATCH |
| A screen that may have been paid for is never restarted | `reserveJ27IntegrityScreen` returns failed (claimed, or a screen error) / unknown | item failed, no PATCH; a claimed-then-lapsed job is not recovered |
| A never-claimed timeout or a skipped job is retried, and an older version's workflow cannot touch the retry | `expireJ27IntegrityClaim` code split; reservation recovery adopts the new version | real Postgres: recovered; old-version confirm and expiry are no-ops |
| A written Recommended Invite always reports its screen | `confirm` stores `screen_outcome`; the panel flags `unconfirmed` / `not-started` | confirmation false → confirmed with `unconfirmed` and a message |
| An ambiguous Recommended Invite write is recovered with a screen, never written twice | recovery: `sameTarget` → `reconcileScreen` with the current ETag | lost response → Resume: one PATCH total, reserve at the new ETag, start, confirm |
| A cleared decline reason is a failure, not a success | read-back after Recommended Do Not Invite | reason cleared → failed with written status 707510006 |
| A recorded Recommended Invite or Do Not Invite is never overwritten | skip before the expected-status check | the other value set after confirmation → skipped, no reservation, no PATCH |
| Placements survive a reversal in Dynamics | `confirm`: only Not Scored deletes | Recommended Invite pins Above; Do Not Invite keeps Below |
| Profile identity comes from the session | route passes `access.profileId`; the service refuses without one | a body `profileId` is ignored; missing → 403 |
| Late arrivals and reversed confirmations are visible | `finishedResult` excludes only skipped and failed outcomes from living proposals | Added and reversed proposals appear in `undecided`. An unreadable list triggers a refresh warning. |
| A recovered Do Not Invite with a cleared reason is named | recovery checks Recommended Do Not Invite before the never-overwrite skip | lost read-back → Resume → failed, did not keep its reason |
| A save cannot slip in while the final close decides | `saveTriageRecommendation`'s locked recheck counts confirmed terminal targets and failed items with a written terminal status | Real Postgres: failed Recommended Do Not Invite with written status 707510006 → 409. Failed with NULL status or confirmed Scored → saved |

Rollback: #715/#717 code cannot resume a `final` run (the server refuses it, and that code's Resume panel fails to
render it), so finish or replace any final run before rolling back. Migration 123 (applied to Production 2026-12-07) had to be applied before this code
deploys. CI now runs `triage-close.pg.test.js` in the Postgres job.

## 8. Codex plan review (Session 716): build requirements

Codex thread `01a25129-e97e-7192-b4da-0cd1750fac55` reviewed the plan read-only at
`93355f9d5` and returned "needs rework" with 12 findings. Claude re-checked the main
ones against source: the alert filter (`j27-integrity-jobs.js:274-276`), the second
scoring writer (`pages/api/workbench/scoring.js:26-29`; `ScoringCard` at
`pages/workbench/[requestId].js:468, 559, 583`), the exclusive standing key
(`shared/utils/j27CycleRows.js:65-71`), and the queue upsert resetting `failed` rows
(`j27-integrity-jobs.js:41-43`). All 12 are accepted. They change how the close is
built, not what it writes (section 1 stands). Each is a requirement of the build.

1. **Freeze the confirmation on the server.** Today every batch POST sends its own
   `confirmed` list, and any well-formed run id is accepted
   (`triage-meeting-service.js:353-365, 557-578`). The first call stores a run
   manifest before any write: host, cycle, kind, scope, and per proposal the band,
   expected status, target write, reason and key. Later calls resume that manifest
   only. Unknown runs, duplicate ids and changed confirmations are refused. The new
   migration adds this table.
2. **Atomic screen reservation.** Do not reuse `queueJ27IntegrityScreen` for
   recovery: it resets `failed` and confirmed `queued` rows on a new ETag. One
   conditional statement inserts a missing job or recovers only the exact unconfirmed
   `queued` attempt. It returns explicit outcomes (confirmed queued, running,
   completed, skipped, failed, unknown). States that may have been paid for stay for
   staff. Start and confirm use the reserved version. Tests cover concurrent
   recovery against confirm, claim and failure.
3. **No Yes without a verified dispatch.** Unlike `savePhaseIDecision`, which writes
   Yes even when dispatch is `unconfirmed` (`scoring-service.js:79-99`):
   - Before the final close starts, check the request-specific target and
     eligibility for every planned Yes.
   - At each Yes, require a started dispatch, or a compatible existing screen,
     before the PATCH.
   - A PATCH that succeeds followed by a failed confirmation is recorded as "Yes
     written, screen unconfirmed", with the attempt identity, for recovery.
   - The Preview simulation keeps its designated Yes / No ids.
4. **Alerts for real requests.** `listJ27IntegrityAlerts` drops every non-test request
   after the query (`j27-integrity-jobs.js:274-276`). Update that predicate together
   with worker eligibility, keeping lead-PD ownership and latest/unreviewed
   selection. Test one real flagged request through the alerts and the read model.
5. **Scope covers every side effect.** Classify each row from fresh server fields with
   the isolation classifier (`lib/services/test-requests/isolation.js`). A real close
   admits only positively ordinary rows; a rehearsal close admits only positively
   synthetic rows. Unclassifiable rows are refused. The scope applies to the
   confirmation, the final-close blockers, each write or recovery, and
   `storeSurvivors`, which today stores every unplaced living proposal in the cycle
   (`triage-meeting-service.js:618-640`).
6. **Above-the-line claims and placements.**
   - Above rows get a close key.
   - Both branches of the claim SQL handle Above with a null reason as well as
     Below with a reason (`triage-meeting-service.js:435-451`; the placement CHECK
     is at `116_triage_meeting.sql:34`).
   - Reason metadata is validated only for writes that carry a reason.
   - After Scored, the Above placement is kept: deleting it would re-derive the
     band from a Triage recommendation and drop the proposal Below
     (`deriveBand`, `:74-90`).
7. **One outcome per proposal.**
   - Track the attempt, the Dataverse outcome and the screen outcome separately.
   - Make acquisition serial, with one log row per run and request.
   - A repeat delivery returns the stored result.
   - The current driver can resume a run after a lost response or a take-over.
   - The panel says "Closed" only when every item is accounted for. Today it says
     so when `remaining` reaches 0, even with failures
     (`TriageMeeting.js:288-300`).
   - Each Q3 re-run of the about-50 close is a new confirmation.
8. **Stale checks before a delayed write.**
   - Bind the lead PD and the recommendation into the confirmation.
   - Re-check ownership, admission and the live claim immediately before a PATCH
     that follows an awaited workflow start. A take-over stops further work.
   - A Yes already written finishes reconciling its screen.
9. **Retire both Scored / Not Scored writers** (Q9). That means the `saveAssessment`
   status branch, `saveScoring` in `/api/workbench/scoring`, and the two fallback
   `ScoringCard` scoring mounts. The rationale and reason saves stay, and so does
   the separately gated Chairs editor (Q5). Test direct superuser POSTs to both
   entry points.
10. **Assessment read for the PD line and Chairs No reasons.** `getAssessment`
    collapses both Chairs statuses to `yes`. It returns the recorded Phase I status
    and the matching close event (host, request, confirmed action, written status),
    with a neutral fallback when no close event matches. A Chairs No reason is
    corrected through a reason-only save (Q7). `AssessmentForm` shows reason fields
    only for `no` (`AssessmentForm.js:128-133`).
11. **Rationale needed is an overlapping filter.** Standing is a single key, and open
    Chairs Yes rows are already `recommended`. Derive the marker, count and filter
    from `taskKeys.includes('record-rationale')`, keep the Recommended standing, and
    add the URL value (`workbench-location.js:53`). The narrowed task fires only for
    a non-terminal Chairs Yes (or inferred Yes) with a positively absent rationale.
12. **A cleared reason is a failure, not a log note.** After a Chairs No write, read
    the fields back. If Production rejects or clears the reason, the outcome is a
    named failure. Writing Chairs No alone needs an owner decision (section 4).

Corrections from the same review:
- **Section 5b:** a newly opened meeting has no "already Not Scored" rows (they are
  not living). They appear only as retry outcomes of an earlier run.
- **Section 2, gate 4:** the silent Yes happens only after the editor's own gates
  pass, as in rehearsal. In Production the editor refuses earlier.
