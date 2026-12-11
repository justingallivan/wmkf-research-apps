---
title: J27 PD ask model — build plan
domain: workbench
kind: plan
status: approved
summary: "Build plan for the J27 PD ask model (J27_PD_ASK_MODEL_2026-12-08.md, owner answers D87), revision 2 after a Codex review; approved by the owner 2026-12-09 (alignment log D88). Initial Assessment ships in two PRs: PR 1 adds the obligations, the missing reads, the viewer and the capability rules with legacy-parity tests and no visible change; PR 2 switches the Initial Assessment list, its badge and filters, closed rows and the Initial Assessment request-page headline together; it ships as soon as it is built (D89; first planned between two triage meetings). Integrity, Peer Review, Deliberations, Final Assessment and the Overview keep today's behaviour until each has its own short plan; legacy fields retire only against a replacement-or-retention table. Approved. PR 1 built 2026-12-09 on branch claude/j27-ask-model-pr1 (merged 2026-12-09 as 180ccb1fe, PR #728; post-merge Production check passed, section 9); PR 2 merged 2026-12-09 as 019d1cfef (PR #729); owner's post-merge Production check passed 2026-12-09 (section 10)."
canonical: false
cataloged: 2026-12-09
last_verified: 2026-12-10
owner: product-engineering
related:
  - docs/plans/J27_PD_ASK_MODEL_2026-12-08.md
  - docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md
  - docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md
  - docs/plans/J27_READ_MODEL_AND_DISCOVERY_PLAN_2026-11-08.md
  - docs/CAMPAIGN_RELEASE_AND_DATAVERSE_TEST_STRATEGY.md
---

# J27 PD ask model — build plan

Status: approved by the owner, 2026-12-09 (Session 720; alignment log D88). Revision 2,
after one Codex review (section 8). PR 1 merged 2026-12-09 (#728; build record section 9).
PR 2 merged 2026-12-09 (#729; build record section 10); the owner's post-merge Production
check passed 2026-12-09. Source of the product rules:
`docs/plans/J27_PD_ASK_MODEL_2026-12-08.md` (the "ask model") and the owner's answers in
alignment log D87. Where this plan departs from the ask model, it says so.

## Owner summary

**The ask.** Each request on the Workbench should say what is owed, by whom, before
which event, and nothing should get lost across an open-ended series of triage
meetings (D86, D87). Today a row has one "Next:" line built from a task list that
cannot say who owes it or why.

**How it gets built: Initial Assessment first, in two PRs.**

1. **PR 1, invisible (Tier 2: cross-layer, writes nothing).** The new "who owes what" logic, the facts the list is missing
   (meeting band, drop reason, integrity decision, screen job state), who is looking,
   and what each person may do on this site. Tests prove every screen looks exactly as
   it does today, including when a read fails.
2. **PR 2, the switch.** The Initial Assessment list changes in one go: band and
   recommendation date on each row, one headline, named tags, "Waiting for the next
   meeting", a badge that counts only what you can act on, a "Needs a step" filter,
   your work amber and other people's muted, and the closed-row rules. The request
   page's headline for an Initial Assessment request changes with it. Ships as soon as it
   is built (D89): no PD but the owner uses the app yet.

**Everything else stays as it is for now:** integrity steps, Peer Review, Deliberations
(including D87 (6)), Final Assessment, the Overview panel and the triage meeting cards.
Each gets its own short plan once its open questions are answered. Today's task list is
removed only when every screen that uses it has a replacement.

**Owner decisions, 2026-12-09 (plan approved, D88):**

1. Timing: PR 1 ships any time; PR 2 ships during the triage season, between two
   meetings, with a short note to PDs. *Superseded by D89 (2026-12-09): PR 2 ships when
   built.*
2. The waiting phrase is "Waiting for the next meeting".

3. Every request has a lead PD set in AkoyaGO; the Workbench does not track who
   assigns one, and "assign a lead PD" counts in no one's badge.
4. An integrity hold does not re-enter the integrity inbox (for the integrity plan).

---

## 1. Current state (read 2026-12-09 at `9241a46b3`, after PRs #724, #726, #727)

**One pure function derives a stage.** `deriveJ27Stage` returns phase, basis,
recorded decisions, outcome, tasks, `taskKeys`, `primaryTask`, blockers and
`readOnly` [VERIFIED via `lib/services/workbench/j27-read-model.js:163-311`]. The task
catalogue `J27_TASKS` has twelve keys with a coarse `owner` [VERIFIED via `:38-51`].

**Where it runs.**
- List: `dashboard-service.js` derives per row and sends the slim `j27DashboardDto`
  (phase, basis, `primaryTask`, `taskKeys`, `blockerKeys`, recorded, outcome,
  `triageRecommendation`, timing, review) [VERIFIED via
  `lib/services/workbench/dashboard-service.js:411,458`,
  `lib/services/workbench/j27-read-model-inputs.js:196-201`]. The client validates the
  response and keeps `body.proposals` [VERIFIED via
  `shared/components/workbench/useJ27CycleRows.js:39-46`].
- Request page: the resolve route passes only the request id and number to the service
  [VERIFIED via `pages/api/workbench/resolve-request.js:49`]; the service sends the
  full stage with its input [VERIFIED via
  `lib/services/workbench/resolve-request-service.js:162,218`]. The page re-derives with
  `deriveJ27PageStage`, which returns `deriveJ27Stage` plus list standing [VERIFIED via
  `shared/utils/j27PageStage.js:131-136`], so a field added only in `deriveJ27ForRow`
  would not reach the page. The page already has the viewer's superuser flag and app
  access from `useAppAccess` [VERIFIED via `pages/workbench/[requestId].js:83`].
- Overview: `J27Overview.js` has its own `nextAction`, and also feeds the page's
  re-derivation and the Open Reports button [VERIFIED via
  `shared/components/workbench/J27Overview.js:12-55,97-104,123-131`].

**Who reads the stage.** A repo grep for `deriveJ27Stage`, `deriveJ27ForRow`,
`j27DashboardDto`, `J27_TASKS`, `J27_BLOCKERS`, `taskKeys`, `primaryTask`,
`blockerKeys`, `rowLine` and `tabCounts` over `lib`, `pages/api` and `shared` found
display consumers only [VERIFIED via grep, 2026-12-09; the Codex review found no API
action gate on them either]. Each action's server guard lives in its own route and
service (section 2).

**Facts the list does not read yet.**
- Meeting band: `triage_placements` is read by the meeting service
  (`triage-meeting-service.js:185`) and by the recommendation writer's close check
  (`triage-recommendation-service.js:186-190`), not by the list. The band rule is
  `deriveBand` [VERIFIED via `triage-meeting-service.js:94-110`].
- Recommendation history: `listRecommendationsByRequest` returns PD rows with
  `updated_at` [VERIFIED via `triage-recommendation-service.js:235-251`]; the list
  input keeps the current lead's value only [VERIFIED via
  `j27-read-model-inputs.js:140-143`].
- Drop reason `wmkf_declinereason`: not read by the list [VERIFIED via grep of
  `j27-read-model-inputs.js` and `dashboard-service.js`, no match].
- Integrity: the list query starts from `integrity_screenings`, so a queued job with no
  screening does not appear, and it returns "flagged" and "any review exists"
  [VERIFIED via `lib/services/workbench/j27-integrity-jobs.js:306-331`]. Review rows
  carry `decision IN ('approved','hold')` [VERIFIED via `scripts/setup-database.js:152-163`];
  the run route's job reader counts an expired lease or an overdue queue as failed
  [VERIFIED via `j27-integrity-jobs.js:339-340`].

**Closed statuses.** The six owner-approved values are 707510004 Incomplete,
100000001 " Ineligible", 707510001 Proposal Late, 707510002 Rescinded Grant,
707510003 Request Withdrawn, 682090001 Deferred [VERIFIED 2026-10-26 via owner-run
`scripts/probe-akoya-request-status-values.js`, recorded in
`docs/atlas/dataverse-akoya-request.md:267-271`]. Today `isClosedRow` treats a request
as closed if it has an outcome (award, withdrawal, offramp, Not Scored, Recommended Do
Not Invite, Not Invited) **or** any unmapped Phase I status [VERIFIED via
`shared/utils/j27CycleRows.js:57-63` and `j27-read-model.js:133-142`]. The slim DTO does not carry the raw Phase I value.

## 2. Approach

**Additive, then one switch.** PR 1 adds everything beside today's fields and proves
with tests that nothing visible changes. PR 2 switches the Initial Assessment surfaces
together, so PDs see one coherent change and the owner does one acceptance pass.

**One function, used by the list and the page.** `deriveJ27Obligations(input)` (pure,
new file `lib/services/workbench/j27-obligations.js`) returns standing, obligations
(`key, accountable, gate, open, cannotTell`) and the waiting state. It is called in
`deriveJ27ForRow` **and** in `deriveJ27PageStage` after the page merges its facts, so
the page never loses it.

**The viewer, computed on the server.** Identity comes only from the authenticated
session, never from request input, and the browser is never sent a system user id.
- Per row, the server adds `viewerIsLead`, as it already computes `canManage` (lead or
  superuser) from the session's `callerSystemId` [VERIFIED via
  `dashboard-service.js:414-419`]. Rows already carry the lead PD's name
  (`programDirector`) for "others' muted with their name" [VERIFIED via
  `dashboard-service.js:437`].
- Per response, a small `viewer` object carries only response-wide facts: superuser,
  integrity-screener access, rationale field ready. `useJ27CycleRows` keeps it in the
  same snapshot as the rows. If it is missing or malformed (for example during a
  deploy), rows still show and the badge shows "not current"; it never fails the
  snapshot match.
- Request page: the resolve route passes the caller's mapped identity from its
  `requireAppAccess` session (`actorRefFromSession`, as the rationale route does at
  `initial-assessment-rationale.js:43,53`) to the service, which adds the same flags. Today
  the route passes only the request id and number [VERIFIED via
  `resolve-request.js:49`], so the route changes.

**What you may do here: one capability rule per action, mirroring the server guard.**
The projection only colours and counts; every write keeps its own server checks
(feedback rule: UI gates mirror server guards). PR 1 writes each rule and tests its
negative cases.

| Action | The capability rule must include | Server guard |
|---|---|---|
| Recommend | current lead, mapped; no decision recorded; field ready; request admitted. No impersonation (Postgres only) | `pages/api/workbench/initial-assessment-rationale.js:26-36,43-46`; `triage-recommendation-service.js:96,155-160` |
| Write rationale | lead or superuser (to change it); Scored or past it; mapped actor; impersonation on; field ready; admitted | `initial-assessment-rationale.js:53-57`; `assessment-service.js:37,86-96` |
| Record drop reason | staff; status Not Scored or Recommended Do Not Invite; mapped actor; impersonation on; field ready; admitted | `initial-assessment-rationale.js:53-57`; `assessment-service.js:38,90` |
| Integrity run, disposition | `reviewers` and `integrity-screener` access, not a simulation request; disposition also lead or superuser on the latest screen. Integrity keeps today's tag in PR 2; full rules go in the integrity plan | `pages/api/workbench/integrity/[requestId]/review.js:19-29`, `run.js:22-34`; `integrity-service.js:205-210` |

Not read for display, by choice: **a running close.** A close takes seconds; the
recommend write already refuses with "This proposal is being closed. Wait before
changing its recommendation." [VERIFIED via `triage-recommendation-service.js:155`]. The
badge may count a request during those seconds. Accepted, not hidden.

**Admission.** `loadPhaseAdmission` already runs on every list load [VERIFIED via
`phase-admission.js:123-127`], but a failed rollout read is treated as off
[VERIFIED via `phase-admission.js:86-97`]. PR 1 adds a diagnostic beside it (admitted,
off, could not check), so a timeout shows "cannot tell" instead of "not on this site";
writes stay fail-closed. **Field readiness** (`rationaleFieldReady()`) is one value per
response, carried on `viewer`.

**New reads fail on their own.** Each new fact is a separate batch read keyed by the
page's request ids, failing to `unavailable` for its own key only:
- band: a `triage_placements` read; a failed read leaves the band unknown and never
  falls through `deriveBand` to a made-up Above or Below;
- drop reason: a separate Dataverse batch read, **not** added to the base request
  select, whose failure would empty the list or turn the request page into "not found"
  (`dashboard-service.js:369`, `resolve-request-service.js:119`);
- integrity: a new query driven by request ids that returns the effective job state
  (the run route's rule) and `latestDecision`, beside the existing `reviewed` bit, which
  keeps its meaning until the integrity plan.

**"Cannot tell" per obligation.** PR 2 moves #726's rule (a failed recommendation read
degrades the basis) into the `recommend` obligation, so one failed read no longer hides
every other line.

## 3. PR 1 — foundation, no visible change (Tier 2)

Tier 2, not Tier 1: it is a cross-layer change (a new Dataverse read, new Postgres
queries, a route change, and a DTO across service, hook and page), which the release
strategy lists as Tier 2. It writes nothing. Before merge: the characterization and
integration parity tests below, a Preview check that the list and request page look
unchanged, the last good Production deployment recorded for rollback, and the owner's
go.

Files:
- `lib/services/workbench/j27-obligations.js` (new): the function, the capability
  rules, and the viewer projection (`owedByMe`, `owedByMeNeedsHelp`, `canActForOther`,
  `owedByOther`, `unassigned`, `blockedHere`).
- `j27-read-model-inputs.js`: the three new batch reads; the recommendation history
  (current lead record with date and reason; the most recent other-PD row for the
  "Previous lead" line); `obligations` and the raw Phase I value and label on the DTO.
- `j27-integrity-jobs.js`: the new request-id-driven integrity query.
- `dashboard-service.js`: `viewerIsLead` per row; the `viewer` object.
- `pages/api/workbench/resolve-request.js` and `resolve-request-service.js`: pass the
  caller's mapped identity; the same flags on the page.
- `phase-admission.js`: the admission diagnostic beside today's predicate.
- `useJ27CycleRows.js`: keep `viewer` in the snapshot; tolerate it missing.
- `j27PageStage.js`: call the obligations function after the merge.

Tests:
- Unit tests for every row of ask model sections 2.1–2.3, the complement of each
  condition, and a failed read of each fact.
- Capability negatives: a superuser who is not the lead cannot recommend; a non-lead
  cannot write the rationale; nobody owes a drop reason on Incomplete; a running close
  makes recommend "try again shortly"; an admission timeout is "cannot tell".
- Integrity query: no screen + queued job, expired lease, failed and skipped jobs,
  Invited, a held latest screen; the existing `reviewed` bit unchanged in each.
- **Integration parity:** run the real dashboard and resolve paths with each new read
  failing (placement, drop reason, integrity) and compare row chips, lines, notes, the
  degraded banner, tab counts and the request strip with today's output.

Gates: `check:status-enum-parity`, `check:dataverse-access-layer`, `check:atlas` (add
the list as a reader of `triage_placements`, `triage_recommendations`,
`integrity_screening_reviews`, `j27_integrity_jobs` and `wmkf_declinereason` where the
Atlas records readers), plus the full CI set.

## 4. PR 2 — the Initial Assessment switch (Tier 1; visible; ships when built, D89)

**Timing (D89, 2026-12-09).** No PD but the owner uses the app yet, so PR 2 ships as soon
as it is built rather than between two meetings. The note to PDs is dropped (owner,
2026-12-09, D89).

Every visible change, by screen. Anything not listed must not change.

**Initial Assessment list rows** (`j27CycleRows.js`, `J27RequestList.js`,
`j27Labels.js`):

| # | Change | Source |
|---|---|---|
| B1 | "Next:" and "Nothing is waiting on staff right now" give way to one headline, named tags and a waiting state; "Waiting for the next meeting" | Ask model 1.5; owner 2026-12-09 |
| B2 | Chip shows standing and band; the lead's recommendation with its date; "Recommendation changed since placed"; "Previous lead: Triage, Dec 12" (no name) | Ask model 1.1, 2.5; D87 (1) |
| B3 | `recommend` stays named where the site cannot record it ("cannot be recorded on this site"), not counted | Ask model 1.2 |
| B4 | A failed read marks only the obligation that depends on it as "cannot tell" | Ask model 1.2; replaces #726 |
| B5 | `record-chairs-recommendation` is no longer shown as a PD step | Ask model 6 |
| B6 | Headline is your own open obligation first; your work amber, others' muted with their name | Ask model 1.2, 1.3 |
| B7 | Integrity keeps today's single tag until the integrity plan. It counts in the badge only for the lead with integrity-screener access (the review route's guard); today it counts for anyone | Deferral; `review.js:19-22` |
| B8 | Phase-list part C: one labelled PI/PD line | Phase-list plan |

**Badge and filters** (`WorkbenchShell.js`, `WorkbenchViewsNav.js`, `J27RequestList.js`):

| # | Change | Source |
|---|---|---|
| B9 | The Initial Assessment badge counts requests where you are accountable and can act here; text "N need you". Other tabs keep today's "N need a staff step" count | D87 (2) |
| B10 | "Needs a step" filter on Initial Assessment, same rule as the badge, same snapshot | Phase-list F2; owner 2026-12-09 |
| B11 | "Needs attention" filter: rows with no lead PD, closed rows owing a drop reason, "cannot tell" rows | Ask model 2.2 |
| B12 | Badge freshness: the list reloads when the window regains focus; a kept snapshot after a failed refresh marks the badge "not current"; zero shows only after a successful read; test requests count only while shown | Ask model 1.4 |
| B13 | Phase-list part A, as approved: the control band is cut, zero-count chips hidden, closed and test controls moved | Phase-list plan |

**Closed rows** (one "listed by default" predicate for the phase tab, All requests,
"closed hidden" and the scope counts):

| # | Change | Source |
|---|---|---|
| B14 | Precedence: an outcome (award, withdrawal, offramp, Not Scored, Recommended Do Not Invite, Not Invited) is closed as today; otherwise the six statuses are closed; any other Phase I value, or a request status the classifier cannot place, is "cannot tell" and stays in the open list | D87 (5) |
| B15 | Not Scored or Recommended Do Not Invite with no drop reason stays listed and owes `record-drop-reason` (lead PD accountable, staff permitted). Incomplete and the other four never owe one, as ask model 2.2 already says | D87 (3); ask model 2.2; `assessment-service.js:38` |

**All requests tab.** It shares the row renderer, so B1–B6 and B14–B15 apply to its
Initial Assessment rows; its other rows keep today's lines.

**Request page** (`J27StageStrip.js`): for a request in Initial Assessment, the strip
shows the same headline and tags as the list. Its basis note, earlier-phase notes and
blocker notes stay as today. The Overview panel, its Open Reports button and its saved
work section are unchanged in PR 2.

Tests: update the characterization test for Initial Assessment rows and the strip
only; every other phase's rows, chips, counts and the Overview must not change.

Before merge: the owner's go. No note to PDs (dropped by the owner, 2026-12-09, D89).

**Viewing it.** A Preview reading Production shows "cannot be recorded on this site"
for recommend, because the rationale field is not ready there [ASSUMED from the
Session 720 handoff; re-check in PR 2]. The full check is on Production after merge,
between meetings.

## 5. Later, each with its own short plan

| Area | Waits for | Notes from the review |
|---|---|---|
| Integrity obligations (disposition, hold, screen needed) | Answered (D93, question 7; D88, new question 2); needs its own short plan | Keep the integrity inbox's population (completed, flagged, automated, unreviewed, current lead, eligible); `screen-needed` covers Recommended Invite **and** Invited, and only a queued or running job suppresses it; test manual flagged, held automated, superseded and reassigned cases |
| Overview and the rest of the request page | The integrity and later-phase contracts | Keep Open Reports and the saved-work section; add the page's integrity remediation facts, which the page merge does not carry today |
| Deliberations before the presentation (D87 (6)) | Ask model 5.2 contracts (who schedules; PD questions, D68) | Remove the D65 branches at `j27CycleRows.js:45` and `:132-135` |
| Peer Review | Answered (D93); needs its own short plan | Rollup buckets; retire "Read the reviewer reports" (`completed < 3` for Identify reviewers was replaced by D94's shortfall rule) |
| Triage meeting cards | Owner choice | The ask model asks for obligations on the meeting cards; deferred, the meeting screen keeps its own checks |
| Retiring `J27_TASKS`, `taskKeys`, `primaryTask`, the blocker display, `rowLine` | A replacement-or-retention table for every legacy key, blocker, filter and destination, including Final Assessment's `write-board-draft` and `start-group-review`, and a cross-phase "Rationale needed" | Not scheduled |
| Phase-list part B | Built 2026-12-10 (branch `claude/j27-phase-list-part-b`, PR #738) | Phase-list plan section 10 |

## 6. What this plan does not do

- No change to who may act on the server. Ask model question 7 (answered yes, D93) lands
  in the integrity plan.
- No change to the triage meeting screen.
- No new Dataverse field or migration; reads only.
- No "ask to read" (D83 (7)); when it ships, the recommendation table must tell a
  reader's row from a previous lead's.

## 7. Owner questions

Answered 2026-12-09: timing (PR 2 during the season, between meetings, with a note to
PDs); waiting phrase ("Waiting for the next meeting").

Answered 2026-12-09 (D88):
1. **Assign a lead PD.** Every request has a lead PD set in AkoyaGO, so the Workbench
   does not need to know who assigns one. `assign-lead` counts in no one's badge; a
   request with no lead shows "No lead PD" under "Needs attention" as a data problem.
   Departs from ask model 1.3, which counted it for the assigner.
2. **Integrity hold.** It does not re-enter the integrity inbox; it stays named on the
   row as "Integrity on hold". For the integrity plan.

Answered 2026-12-10 (D93), for the later plans in section 5: ask model question 7, the
server pauses new invitations while an integrity issue is unresolved (reviewers already
invited are unaffected); 8, follow-up is owed once a report is past its due date, no grace
period; 9, the lead PD owns the staff review summary, owed once at least three reports are
in; 10, the cycle page shows a line only when received and ready differ.

## 8. Review record

**Codex, 2026-12-09, read-only, at `9241a46b3`** (revision 1). Verdict: needs rework
before the first visible slice. Findings and disposition:

| # | Finding | Disposition |
|---|---|---|
| 1 | Slice 3 needed the viewer (slice 4) and the page re-derivation (slice 6); the list drops a top-level `viewer`; the resolve service does not know the caller | Accepted: PR 1 builds viewer, snapshot and page re-derivation; section 1 corrected |
| 2 | "Permitted" rules gave false positives against the real guards (close lease, field readiness, admission, status, impersonation, integrity access) | Accepted: capability table and negative tests (section 2) |
| 3 | The integrity query misses queued jobs with no screening and ignores effective job state; changing `reviewed` would change today's display | Accepted: new request-id query, `latestDecision` beside `reviewed` |
| 4 | The closed rule could reopen terminal requests or ask for an impossible drop reason | Accepted: B14 precedence, B15 limits, raw Phase I on the DTO, one listing predicate |
| 5 | Adding the drop reason to the base select, or extending the integrity query, could break existing screens on failure | Accepted: separate batch reads; integration parity tests |
| 6 | Badge could change early, go stale, or claim later phases | Accepted: badge, filter and rows switch together; other tabs unchanged; B12 freshness |
| 7 | Band citation incomplete; failed reads could make up a band; history displays missing; meeting cards | Accepted: section 1 corrected, B2, band unknown on failure, cards deferred (section 5) |
| 8 | Integrity inbox population differs | Accepted for the integrity plan; owner question 2 |
| 9 | Visible changes missing from the register (parts A and C, filters, All requests, Overview's Reports button, strip notes) | Accepted: section 4 register by screen; Overview untouched in PR 2 |
| 10 | Integrity keys shown before their slice; retirement without replacements | Accepted: integrity keeps today's tag in PR 2; retirement needs a replacement table (section 5) |
| — | Simpler delivery: two PRs for Initial Assessment, later phases on today's contracts | Adopted as this revision's structure |

The author read every line the review cited before accepting it.

**Author's second pass, 2026-12-09** (with an advisor review; this stands in for
`/contract-reconcile` Mode A, which was not run separately):

| Gap | Fix |
|---|---|
| Who is the lead, as seen by the page and the list, was unsupplied | Per-row flags computed on the server; resolve route passes the caller's mapped identity (section 2) |
| The capability table named facts PR 1 never read | Admission diagnostic and field readiness added; a running close accepted as a brief over-count |
| The integrity tag's place in the new badge was unstated | B7: counted for the lead with integrity-screener access |
| Some citations rested on the review's report | All re-read; one corrected (`phase-admission.js:86-97`) |
| PR 1 was called Tier 1 | Tier 2 (cross-layer) |
| B15 might narrow the owner's rule | It matches ask model 2.2; no new question |

Owner approval: 2026-12-09 (D88).

## 9. PR 1 build record (Session 721, 2026-12-09)

Branch `claude/j27-ask-model-pr1`, draft PR, not merged. Nothing renders the new fields.

**Owner decision, 2026-12-09 (Session 721).** PR 1's function produces only `assign-lead`,
`recommend`, `write-rationale` and `record-drop-reason`, plus today's single integrity tag
(`review-integrity`, flagged and unreviewed). Screen-needed, disposition and hold wait for
the integrity plan. This resolves section 3's "every row of 2.1–2.3" against section 5.

**Departures from sections 2–3, as built.**
- `viewer` carries `mapped` and `impersonation` as well as superuser, integrity-screener
  access and field readiness: the rationale and drop-reason guards need them.
- The admission diagnostic and lead presence ride the read-model input as `admission` and
  `lead` keys (per request), not on `viewer`.
- A running close: `j27Capability` returns "being closed" when given `closing`, tested at
  function level only; nothing reads a running close (section 2: accepted, not hidden).
- `record-drop-reason` has no gate (ask model 2.2): a closed request with no lead still owes
  it, with no one accountable.
- A held integrity screen still reads "waiting on the Chairs", as today's `reviewed` bit
  does; `latestDecision` is read beside it for the integrity plan.
- A write-rationale need whose column was not read for the row (not admitted, or the field
  not provisioned) is "cannot tell", never "owed".
- `viewerIsLead` requires a mapped (GUID) identity, as the recommend guard does.
- The grant read is not cached (`requireAppAccess` caches for two minutes): one extra
  Dataverse read per list load. For PR 2's reload-on-focus.

**Codex review, 2026-12-09, read-only, at `16539fbd2`.** Verdict: required changes. The
author re-read every cited line; all eight findings were accepted and fixed:

| # | Finding | Fix |
|---|---|---|
| 1 (P1) | Resolve sent the latest integrity disposition (hold, approved) to callers without the integrity-screener grant, which the Integrity GET requires | The resolve service replaces it with `withheld` unless the viewer is known to hold the grant |
| 2 | A new read that never answers could hold up the whole response | Each optional read, and the grant lookup, has a 3000 ms deadline; past it the fact is unavailable (the whole fact, not completed chunks) |
| 3 | The integrity capability said yes for an unmapped superuser and on a designated rehearsal request | Requires a mapped identity; a per-request `integrityRehearsal` input key makes a rehearsal request `blockedHere` |
| 4 | A failed job read named a definite waiting state | The waiting reason is `cannot-tell` when the job read failed |
| 5 | A missing request status gave a confident standing and could raise `recommend` | No status class is "not recognised", after the outcome and closed-value rules |
| 6 | A throwing simulation connection failed ordinary requests' integrity details too | Each partition opens its connection inside its own `try` (the existing `readLatestIntegrityStates` has the same shape; not changed here) |
| 7 | The parity test stripped the new fields before the display helpers | The helpers now get the full response; a request page after the page's own merge was added, its baseline recorded on unchanged `main` (the 90 earlier snapshots regenerated identically there) |
| 8 | The hook accepted malformed viewers | `validJ27Viewer` checks each field's type; anything else is `null` |

Codex also noted that the resolve body already sends `programDirectorId` (an existing field
the request page uses), so section 2's "the browser is never sent a system user id" holds for
what PR 1 adds, not for the response as a whole.

**Invariant table (`/contract-reconcile` Mode B).**

| Invariant | Files | Proof |
|---|---|---|
| Every screen looks as before, with each new read succeeding, failing or never answering | read-model inputs, dashboard, resolve, page stage | `tests/unit/j27-ask-model-parity.test.js`: 90 snapshots recorded at `44b66e779` before the change, plus 40 for the page after its merge recorded on `main`; the display helpers get the full response |
| The integrity disposition reaches only a caller with the grant | `resolve-request-service.js` | parity "Codex review fixes" block |
| `deriveJ27Stage` output is unchanged; new facts are new keys it never reads | `j27-read-model-inputs.js` | parity snapshots (page stage and list body) |
| A failed new read marks only its own key, including a synchronous throw | `loadJ27Facts` | parity "new fields carry the facts"; `j27-read-model-inputs.test.js` |
| The band is never made up | `bandInput` | `j27-obligations.test.js` band section: parity with `deriveBand`, failure cases |
| No ids in new input keys or `viewer` | inputs, `j27-viewer.js` | id-pattern assertions in both test files |
| `j27-obligations.js` is browser-safe | new module | imported by `shared/utils/j27PageStage.js`; build passes |
| The integrity detail read picks the same latest screening; `reviewed` unchanged | `j27-integrity-jobs.js` | `tests/integration/j27-integrity-details.pg.test.js` (real Postgres; added to CI) |
| Admission predicate unchanged; diagnostic costs no extra read | `phase-admission.js` | `workbench-phase-admission.test.js` diagnostic block |
| A new viewer read never fails a response | `j27-viewer.js` | `j27-ask-model-viewer.test.js`; parity "app access read fails" scenario |
| The hook keeps `viewer` with its rows and tolerates it missing | `useJ27CycleRows.js` | `j27-ask-model-viewer.test.js` hook block |
| Capability mirrors each server guard, negatives included | `j27Capability` | `j27-obligations.test.js` capability block |

**Tier 2 Preview check (done 2026-12-09, owner signed in).** Deployment
`dpl_HcBj5FFJ7BZiWS4aPrE2jr9GyZpb`, a redeploy of commit `f6207922d`. Data mode: Production
Dataverse, read-only, through `DATAVERSE_ALLOW_PROD_READS=yes` scoped to Preview and this
branch (the interlock still refuses writes). Served on the stable alias per
`docs/AUTHENTICATION_SETUP.md` Step 2.4. Afterwards the alias went back to
`dpl_8C5J3QpUy5uaPA1VLPAk12FprrRX` (verified) and the branch variable was removed (verified).

- **New reads, J27 Research list, 520 rows (about 5.7 s), all present:**
  - 515 rows carry `ask`; the other 5 are past Initial Assessment.
  - Band known on every row (506 Above, 1 Bubble, 1 Below, 7 not placed); none `unknown`.
  - The 5 closed rows read their drop reason, so the `wmkf_declinereason` batch select works.
  - `ask.recommendation` agrees with `triageRecommendation` on all 515.
  - `viewer` present, with no ids.
- **Request page, four requests (unscored, Scored, Recommended Invite, Not Scored):**
  - All seven new input keys present.
  - `viewer` returned, about 0.6–0.9 s each.
- **Logs:** no `read failed` lines, interlock denials or errors.
- **Not covered:**
  - The non-superuser grant lookup. Only a superuser loaded the pages, and a superuser skips that lookup.
  - The rendered layout, compared by eye.
- **Production and the Preview, same list, compared by field:** every existing field matched except three differences, each from an environment setting set only on Production:
  - test-request isolation: Production flags 18 test requests and its rollup counts 502;
  - the later-phase settings: Production places one request in Deliberations;
  - the rationale-field readiness: Production adds `record-scoring` and `record-rationale` tasks.

  So this check cannot reproduce Production's screens exactly. The parity tests cover the wave on and off.
- **Planned after merge:** compare the same per-field fingerprints of Production's list before and after the deploy (same site, same settings).

**Merged 2026-12-09** as `180ccb1fe` (PR #728), with the owner's go. Last good Production
deployment before merge: `wmkfresearchapps-fdwqylzn1`; the merge deployed as
`wmkfresearchapps-7wctjr62u`.

**Post-merge check on Production (same site, same settings).** Per-field fingerprints of the
J27 Research list, taken just before merge, were compared after the deploy:
- **New request:** one request (`1003974`, Initial Assessment, not a test) had been added in between; it was set aside.
- **The other 520 rows:** every field matched except `triageRecommendation`, `taskKeys` and `primaryTask`. Counts trace those to one row whose lead PD recorded a Triage recommendation in between: recommendations went from 6 to 7, and `record-scoring` from 508 to 507. Dropping that task is today's rule, so this is a data change.
- **Four request pages:** stage, tasks, blockers, primary task and recorded facts are unchanged.
- **New fields:** present, and the viewer reads Production's settings (rationale field ready, saves in the PD's name on).
- **Logs:** no read failures or errors.

PR 1 changed nothing visible. Still not run on real data: a non-superuser's grant lookup.

## 10. PR 2 build record (Session 721, 2026-12-09; #729, merged 2026-12-09 as `019d1cfef`)

Branch `claude/j27-ask-model-pr2`. Commits `e40884e94` (switch), `068ac0612` (layout), and a
follow-up with the review fixes.

**Built:**
- **B1–B15:** as section 4 lists.
- **One view per row:** one pure function, `shared/utils/j27AskView.js` `j27AskRowView`, is read by:
  - the row;
  - the Initial Assessment badge (`needYouCount`);
  - the "Needs a step" and "Needs attention" filters;
  - the request page strip.
- **`ask` additions:** `dropReason` and `capabilityInput` (admission, integrity rehearsal), so the list projects without `input`.

**Departures and choices:**
- **No viewer in the response** (an older server, or a malformed viewer): nothing is amber or counted, and the Initial Assessment badge is not shown. It is not shown as "not current", because no count can be computed.
- **Unreadable capability fact:** the row says "cannot tell whether it can be recorded here", not a definite "no".
- **Layout:** the closed toggle follows the test toggle's wording (phase-list plan section 8).
- **Site-level block:** said once above the list when every listed row that owes something is blocked.
- **Wording not in the ask model:**
  - "Record the drop reason";
  - "Write the Staff rationale";
  - "Status not recognised: <label>";
  - "Band unavailable".
- **Not run:** `/contract-reconcile` as a skill. The DTO change was traced instead:
  - producer: `deriveJ27Obligations`;
  - consumers: the list, through `j27AskView`, and the page, through `deriveJ27PageStage`;
  - the parity snapshots record each consumer's output.

**Verified:**
- All 47 `test.yml` npm steps pass, along with the gates for the changed surfaces.
- New tests:
  - `j27-ask-view.test.js`;
  - `j27-ask-list.test.js`;
  - an end-to-end block in `workbench-shell-j27-layout.test.js`: badge, no viewer, focus reload, "not current".
- **Parity snapshots:** regenerated. Only Initial Assessment entries and their counts changed; Peer Review and the later tabs are identical.

**Not yet seen in a browser.** A Preview reading Production shows recommend as blocked (field, impersonation and admission are off there). The amber, counted rows can be checked only on Production after merge.

**Codex review, 2026-12-09, read-only, at `33f7a7610`.** Verdict: request changes (one
blocker, six should-fix, one nit). Each finding was checked against the code.

| Finding | Severity | Outcome |
|---|---|---|
| A closed request with no lead lost its drop reason: every `unassigned` obligation rendered as "No lead PD" | Blocker | Fixed: an unassigned obligation keeps its own name, "Record the drop reason (no lead PD)" |
| "Needs attention" left out rows that show "Cannot tell" (an obligation, a capability or the waiting state) | Should-fix | Fixed: all three now count |
| With no viewer, a saved "Needs a step" view said "(0)" and "Nothing … needs a step from you" | Should-fix | Fixed: the count is unavailable (`null`); the chip shows no count; the empty state says the steps cannot be worked out |
| A known zero had no badge, so a kept zero could not be marked "not current" (B12) | Should-fix | Fixed: the personal badge shows a muted "0 need you"; no count still shows nothing |
| The site-wide note could name the wrong actions (a rehearsal request's integrity block was folded into it) | Should-fix | Fixed: only site-wide reasons (field not ready, not admitted, no impersonation) are said once; the note reads "The steps below cannot be recorded on this site." |
| The request strip kept an Overview memo read after a save on the page | Should-fix | Fixed for saves: `refreshPhaseIStatus` drops the Overview's memo facts before reloading the context. An integrity decision made in the Integrity tab did not refresh the strip until the page reloaded; fixed 2026-12-10 on branch `claude/j27-phase-list-part-b`: a recorded decision calls the page's `refreshPhaseIStatus`. Running a screen still does not refresh the strip |
| The degraded note could sit above healthy Initial Assessment rows | Should-fix | Fixed: computed over the tab's own rows, and never over ask rows |
| Two focus events before a render could start two reads | Nit | Fixed: an in-flight ref set at load entry, cleared by the current generation |

**Provenance, corrected:** the list projects the server's `ask`; the request page derives
`ask` in the browser (`deriveJ27PageStage`) after merging page facts, as section 4 says.
The parity snapshots cover the list only; the strip is covered by
`workbench-request-page-j27-strip.test.js`.

**Post-merge Production check (owner, 2026-12-09).** The owner worked in Initial Assessment on
Production and found it good. Group by discipline (#731, #733) and first visit opening
Overview (#732) also work. The other J27 tabs' chip colours (#730) could not be checked: no
request sits in those phases yet. Recheck them when the first requests reach Peer Review.
