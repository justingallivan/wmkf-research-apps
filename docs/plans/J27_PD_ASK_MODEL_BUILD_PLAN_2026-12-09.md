---
title: J27 PD ask model — build plan
domain: workbench
kind: plan
status: draft
summary: "Draft build plan for the J27 PD ask model (J27_PD_ASK_MODEL_2026-12-08.md, owner answers D87). Additive first: the obligations output is built beside today's task fields with characterization tests, then the Initial Assessment list, the badge and filters, closed rows, the request page, integrity, Deliberations and Peer Review switch over one slice at a time; the old task fields retire last. Folds in phase-list UI parts A, B and C. Not approved; nothing built."
canonical: false
cataloged: 2026-12-09
last_verified: 2026-12-09
owner: product-engineering
related:
  - docs/plans/J27_PD_ASK_MODEL_2026-12-08.md
  - docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md
  - docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md
  - docs/plans/J27_READ_MODEL_AND_DISCOVERY_PLAN_2026-11-08.md
  - docs/CAMPAIGN_RELEASE_AND_DATAVERSE_TEST_STRATEGY.md
---

# J27 PD ask model — build plan

Status: draft, 2026-12-09 (Session 720). Not approved; nothing here is built.
Source of the product rules: `docs/plans/J27_PD_ASK_MODEL_2026-12-08.md` (the "ask
model") and the owner's answers in alignment log D87. Where this plan and the ask
model differ, this plan says why.

## Owner summary

**The ask.** Each request on the Workbench should say what is owed, by whom, before
which event, and nothing should get lost across an open-ended series of triage
meetings (D86, D87). Today a row has one "Next:" line built from a task list that
cannot say who owes it or why.

**How it gets built.** Nine slices, each one PR that ships on its own:

1. The new obligations are computed beside today's tasks. Nothing on screen changes.
2. The list reads the facts it is missing: the meeting band, the drop reason, the
   integrity decision and the screen's job state. Nothing on screen changes.
3. Initial Assessment rows switch to the new display: standing and band, one headline,
   named tags, the recommendation with its date.
4. The badge counts only what you can act on here; "Needs a step" filter; your work
   amber, other people's muted (phase-list part A).
5. Closed rows: the six closed statuses, "cannot tell" for anything else, and a closed
   proposal without a drop reason stays listed.
6. The request page and Overview use the same function as the list.
7. Integrity: disposition, hold and "screen needed" as obligations.
8. Deliberations rows name open work before the presentation (D87 (6)).
9. Peer Review action contracts; then the old task fields are retired.

Slices 1, 2 and 6 change nothing staff see on the list. Slices 3–5 change the Initial
Assessment list that PDs are using between triage meetings now.

**Decisions needed before building** (section 6):

1. When may the Initial Assessment list change: between triage meetings now, or after
   the Final meeting in January? *Recommendation: slices 1–2 now; slices 3–5 together,
   between two meetings, with a note to PDs.*
2. "Waiting · triage meeting" now collides with "Triage" as the name of one meeting.
   *Recommendation: "Waiting for the next meeting".*
3. Questions 7–10 of the ask model wait for slices 7 and 9; none blocks slices 1–6.

---

## 1. Current state (read 2026-12-09, after PRs #724, #726, #727)

All `[VERIFIED via file:line]` labels are source on `main` at `a03b2cb57`.

**One pure function derives a stage.** `deriveJ27Stage` returns phase, basis,
recorded decisions, outcome, tasks, `taskKeys`, `primaryTask`, blockers and
`readOnly` [VERIFIED via `lib/services/workbench/j27-read-model.js:163-311`]. The task
catalogue is `J27_TASKS`, twelve keys with a coarse `owner`
(`editor | lead-pd | staff`) [VERIFIED via `j27-read-model.js:38-51`].

**Where it runs.**
- List: `dashboard-service.js` derives per row and sends the slim
  `j27DashboardDto` (phase, basis, tasks, blockers, recorded, outcome,
  `triageRecommendation`, timing, review) [VERIFIED via
  `lib/services/workbench/dashboard-service.js:411,458`,
  `lib/services/workbench/j27-read-model-inputs.js:196-201`].
- Request page: `resolve-request-service.js` sends the full stage with its input
  [VERIFIED via `lib/services/workbench/resolve-request-service.js:162,218`]; the page
  re-derives as its tabs load facts (`deriveJ27PageStage`,
  `shared/utils/j27PageStage.js:131-136`).
- Overview: `J27Overview.js` has its own `nextAction` built from Phase I status and
  saved memos, independent of the stage [VERIFIED via
  `shared/components/workbench/J27Overview.js:12-55`].

**Who reads the stage.** A repo grep for `deriveJ27Stage`, `deriveJ27ForRow`,
`j27DashboardDto`, `J27_TASKS`, `J27_BLOCKERS`, `taskKeys`, `primaryTask`,
`blockerKeys`, `rowLine` and `tabCounts` over `lib`, `pages/api` and `shared` finds
only display consumers: `j27CycleRows.js`, `J27RequestList.js`, `J27StageStrip.js`,
`WorkbenchShell.js`, `j27PageStage.js`, plus the two services above [VERIFIED via grep,
2026-12-09]. **No API route gates an action on a stage task or blocker**, so changing
them is a display change. Server guards live in each action's own service (examples in
section 4).

**List display today.** `rowChip`, `rowLine` ("Next:", waiting, idle), `rowNotes`,
`standingKey`, `needsRationale`, `tabCounts` (rows whose line is "Next:") and the
filters are defined in `shared/utils/j27CycleRows.js` [VERIFIED via `:66-255`] and rendered by `J27RequestList.js`. After #726 a
failed recommendation read makes the basis `degraded` while a meeting still places the
request [VERIFIED via `j27-read-model.js:230-236`].

**Facts the list does not read yet** (ask model section 1.4, re-checked):
- Meeting band: `triage_placements` is read only by the meeting service
  (`triage-meeting-service.js:185`); the band rule is `deriveBand`
  [VERIFIED via `triage-meeting-service.js:94-110`].
- Recommendation date: `listRecommendationsByRequest` already selects `updated_at`
  [VERIFIED via `lib/services/workbench/triage-recommendation-service.js:241`]; the list
  input drops it (`j27-read-model-inputs.js:141-143`).
- Drop reason `wmkf_declinereason`: not read by the list [VERIFIED via grep of
  `j27-read-model-inputs.js` and `dashboard-service.js`, no match].
- Integrity: the list reads "flagged" and "any review exists"
  [VERIFIED via `lib/services/workbench/j27-integrity-jobs.js:306-331`]. A review row has
  `decision IN ('approved','hold')` [VERIFIED via `scripts/setup-database.js:152-163`];
  job `state IN ('queued','running','completed','failed','skipped')` [VERIFIED via
  `lib/db/migrations/096_j27_integrity_jobs.sql:7`]. So a hold reads as reviewed today.

**Closed statuses.** The six owner-approved values are 707510004 Incomplete,
100000001 " Ineligible", 707510001 Proposal Late, 707510002 Rescinded Grant,
707510003 Request Withdrawn, 682090001 Deferred [VERIFIED 2026-10-26 via owner-run
`scripts/probe-akoya-request-status-values.js`, recorded in
`docs/atlas/dataverse-akoya-request.md:267-271`]. No new probe is needed.

## 2. Approach

**Additive first, because `main` deploys to Production.** Slice 1 adds an
`obligations` output beside `tasks`. A characterization test pins today's row lines,
chips, notes and tab counts over the existing fixtures, so slices 1–2 prove "no visible
change". Each later slice switches one consumer and updates that test deliberately.
`J27_TASKS`, `taskKeys`, `primaryTask` and the blocker keys retire in slice 9, once
nothing reads them.

**One function, three layers.** `deriveJ27Obligations(input)` (pure, in
`lib/services/workbench/`) returns standing, obligations
(`key, accountable, permitted, gate, open, cannotTell, blockedHere`) and the waiting
state. The viewer projection (`owedByMe`, `owedByOther`, ...) is a second pure
function over the obligations plus a viewer.

**Where the viewer comes from.** The viewer is never taken from request input. The
dashboard and resolve services already know the caller from the authenticated
session (`callerSystemId`, superuser role) [VERIFIED via `dashboard-service.js:95-104,159,303`]. They add one `viewer` object to the response (system user id, superuser,
integrity-screener grant). The client projects with it. The projection only colours
and counts; every action is still decided by its own server guard.

**Per-obligation "cannot tell" replaces the basis rule.** Slice 3 moves #726's
"failed recommendation read degrades the basis" into the `recommend` obligation
(`cannotTell: true`), so one failed read no longer hides every other line.

**Depth by phase.** Initial Assessment (slices 1–5) is planned to file and test level.
Integrity, Deliberations and Peer Review (slices 7–9) are outlines with their open
questions named; each gets its own short plan before it is built.

## 3. Deliberate behaviour changes

Every visible change, its source, and its slice. Anything not listed here must not
change.

| # | Change | Source | Slice |
|---|---|---|---|
| B1 | "Next:" and "Nothing is waiting on staff right now" are replaced by a headline, named tags or a waiting state | Ask model 1.5 | 3 |
| B2 | The row shows the meeting band and the recommendation with its date | Ask model 1.1, D87 (1) | 3 |
| B3 | `recommend` stays open where the rationale field is not provisioned; shown as "cannot be recorded on this site" and not counted | Ask model 1.2 | 3 |
| B4 | A failed recommendation read marks only `recommend` as "cannot tell" | Ask model 1.2; replaces #726's basis rule | 3 |
| B5 | `record-chairs-recommendation` is retired as a PD step (the Final close writes both Chairs values) | Ask model section 6 | 3 |
| B6 | The badge counts requests the viewer is accountable for and can act on here | D87 (2) | 4 |
| B7 | Other people's work is muted and names them; "No lead PD" rows show `assign-lead` | Ask model 1.3 | 4 |
| B8 | Only the six statuses are closed; any other Phase I value shows "cannot tell" in the open list | D87 (5) | 5 |
| B9 | A closed proposal with no drop reason stays listed and owes `record-drop-reason` (lead PD) | D87 (3) | 5 |
| B10 | The request page and Overview show the same headline as the list | Ask model 1 | 6 |
| B11 | An integrity hold is not "reviewed": it stays named as "Integrity on hold" | Ask model 2.2 | 7 |
| B12 | `screen-needed` (lead PD) for a Recommended Invite with no screen and no job | D87 (3) | 7 |
| B13 | A Deliberations row before its presentation names open work | D87 (6) | 8 |
| B14 | Peer Review tags from the rollup buckets; "Read the reviewer reports" retired | Ask model 5.1 | 9 |

B11 touches the display only. Whether a hold also blocks new invitations on the
server is question 7 and a separate Tier 2 change.

## 4. Slices

Release tiers are from `docs/CAMPAIGN_RELEASE_AND_DATAVERSE_TEST_STRATEGY.md`
sections Tier 1 and Tier 2. Every slice: a branch, the full `npm run` set from
`.github/workflows/test.yml` before the PR, CI green, owner go before merge.

**Viewing on a Preview.** A Preview reading Production shows no `recommend` step:
`rationaleFieldReady()` is false there, so the rationale is `not-provisioned`
[from the Session 720 handoff; re-check in slice 3]. After B3 the step shows as
"cannot be recorded on this site" instead of vanishing. Otherwise the owner checks
on Production after merge, or locally.

### Slice 1 — obligations beside tasks (Tier 1, invisible)

- `lib/services/workbench/j27-obligations.js` (new, pure): standing, the Initial
  Assessment obligations (`assign-lead`, `recommend`, `write-rationale`,
  `record-drop-reason`, the three integrity keys), waiting states, "cannot tell".
  Facts it does not have yet (band, drop reason, disposition, job state) are
  `not-loaded`, so those obligations are `cannotTell` until slice 2.
- `j27-read-model-inputs.js`: `deriveJ27ForRow` and `j27DashboardDto` carry
  `obligations` beside today's fields.
- Tests: a new unit file for the function (each row of ask model 2.1–2.3, the
  complement of each condition, a failed read of each fact); a characterization test
  over `tests/unit/j27-cycle-rows.test.js` fixtures pinning `rowChip`, `rowLine`,
  `rowNotes` and `tabCounts`.
- Gates: `check:status-enum-parity` (new keys and their labels).

### Slice 2 — the missing list reads (Tier 1, invisible)

- Band: one batched `triage_placements` read for the page's request ids, with
  `deriveBand` reused (not copied).
- Recommendation date: keep `updated_at` in the list input.
- Drop reason: add `wmkf_declinereason` to the list's request select through the
  existing select helper; `check:dataverse-access-layer` must stay green.
- Integrity: extend `queryLatestIntegrityRows` to return the latest review's
  `decision` and the request's latest job `state`.
- Each new read fails to `unavailable` for its own key only, as today's batch reads do
  (`j27-read-model-inputs.js:93-110`).
- Atlas: add the list as a reader of `triage_placements`, `triage_recommendations`,
  `integrity_screening_reviews` and `j27_integrity_jobs` where the Atlas lists readers;
  `check:atlas`.
- Cost: one more Postgres read per list load [ASSUMED small; measure with the existing
  `measureWorkbenchLoad` timings].

### Slice 3 — Initial Assessment rows on obligations (Tier 1; visible)

- `j27CycleRows.js`: for Initial Assessment rows, chip = standing + band; headline =
  the viewer's own open obligation, else the ask model 1.2 order; tags for every other
  open obligation; recommendation line with its date (D87 (1)); waiting state.
- `j27Labels.js`: new phrases from ask model 1.5; the waiting phrase per question 2.
- `J27StageStrip.js`: the same headline for an Initial Assessment request (the full
  request page switch is slice 6).
- Behaviour changes B1–B5. #726's basis rule moves to per-obligation "cannot tell".
- Phase-list part C (one labelled PI/PD line) lands here.
- Tests: update the characterization test for Initial Assessment rows only; Peer
  Review and later rows must not change.

### Slice 4 — personal badge, filters, viewer colours (Tier 1; visible)

- Services add the `viewer` object (section 2). `WorkbenchViewsNav.js` badge = requests
  where the viewer is accountable and permitted here (B6); its text becomes "N need you".
- `J27RequestList.js`: "Needs a step" filter = same predicate; amber for the viewer's
  own work, muted for others with their name (B7).
- Permitted rules, from the server guards:
  - `recommend`: lead PD only (`triage-recommendation-service.js:96`, `canRecommend`).
  - Integrity disposition: needs the integrity-screener grant (the integrity routes call
    `requireAppAccess(..., 'integrity-screener')`, e.g.
    `pages/api/workbench/integrity-alerts.js:12`) [the review route's own guard to be
    re-read in this slice].
  - `write-rationale`: lead PD or superuser [ASSUMED from the ask model's
    `assessment-service.js:24,97`; re-read in this slice].
- Phase-list part A (list rework) lands here.

### Slice 5 — closed rows (Tier 1; visible)

- `isClosedRow` narrows to the six statuses (B8); other values render "cannot tell"
  with the raw label and stay in the open list.
- `record-drop-reason` keeps a closed row listed under "Show closed" off (B9).
- "Needs attention" filter: `assign-lead`, `screen-needed`, `record-drop-reason`, and
  "cannot tell" rows.

### Slice 6 — request page and Overview (Tier 1; visible on the request page)

- `J27StageStrip.js` and `J27Overview.js` use the obligations and the same headline
  (B10). `J27Overview`'s `nextAction` is retired. The page keeps its page-only facts
  (staff summary staleness, integrity remediation) as extra tags, never "cannot tell"
  (ask model 1.4).

### Slice 7 — integrity obligations (outline; Tier 1 display, Tier 2 if question 7 is yes)

- `integrity-disposition` (flagged only, D87 (4)), `integrity-hold` (B11),
  `screen-needed` (B12, lead PD accountable, grant holder permitted).
- Before building: re-read the run and review endpoints in full (the ask model read
  them only in part), and the integrity alert list's own rule
  (`listJ27IntegrityAlerts`, `j27-integrity-jobs.js:347`), so both use one rule.
- Question 7 decides whether a hold also blocks invitations on the server.

### Slice 8 — Deliberations before the presentation (outline; Tier 1)

- Remove the D65 "no line until the presentation has ended" branches
  (`j27CycleRows.js:45` in `earlierTaskKeys` and `:132-135` in `rowLine`); a Deliberations row names its open obligations with the
  timing chip (D87 (6)).
- Which obligations exist before the presentation needs the ask model 5.2 contracts
  (who schedules, PD questions per D68). Until those exist, only obligations carried
  from earlier phases (rationale, integrity) are named.

### Slice 9 — Peer Review, then retirement (outline; Tier 1)

- Peer Review tags and actions from the rollup buckets (ask model 5.1); `completed < 3`
  and "Read the reviewer reports" retired (B14). Needs questions 8 and 9.
- Retire `J27_TASKS`, `taskKeys`, `primaryTask`, `OPTIONAL_TASKS`,
  `earlierTaskKeys`, `rowLine` and the stage-blocker display once no consumer reads
  them (grep gate in the PR). Phase-list part B lands here or is dropped if the new rows
  already cover it.

## 5. What this plan does not do

- No server-side change to who may act, except question 7 if the owner says yes.
- No change to the triage meeting screen (its close checks stay there).
- No new Dataverse field or migration. Slice 2 adds reads only.
- No "ask to read" (D83 (7)); when it ships, the recommendation table must tell a
  reader's row from a previous lead's (ask model 2.5).

## 6. Owner questions

1. **Timing.** PDs are using the Initial Assessment list between triage meetings, and
   the Final meeting is in January. May slices 3–5 ship during the season?
   *Recommendation: yes, together, between two meetings, with a short note to PDs;
   slices 1–2 ship any time because nothing on screen changes.*
2. **Waiting wording.** The meetings are now named Triage, Semifinal and Final, so
   "Waiting · triage meeting" reads like one of them. *Recommendation: "Waiting for the
   next meeting".*
3. **Ask model question 7** (slice 7): should an integrity hold block new reviewer
   invitations on the server? Recommendation in the ask model: yes, beside D85.
4. **Questions 8 and 9** (slice 9): when Peer Review follow-up becomes owed; who owns
   the staff review summary.
5. **Question 10** (not scheduled): a received / ready / on the agenda / closed
   reconciliation line on the cycle page.

## 7. Review record

None yet. Planned: `/contract-reconcile` Mode A on this draft, then one Codex review;
dispositions recorded here.
