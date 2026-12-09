# J27 triage meeting screen (slice 2a) — plan (2026-12-02)

Status: **built**, merged to `main` 2026-12-02 (`f9b60882b`), Vercel deploy succeeded; Production rehearsal in part: the owner reports test request 1003528 was marked Not Scored with "Unclear basic science question" by the meeting close (2026-12-02); the close re-run was not reported (Session 708). Owner: Justin. Author: Claude (Session 707).
Branch when built: `claude/j27-triage-meeting`. Decisions: D83 in
`docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md`, especially (4)–(6), (13)–(15),
(17)–(19), and (21) below.

## Scope

Owner decisions, Session 707 (recorded as D83 (21)):

1. **Early close first.** By about Jan 6: the meeting screen, bands, driver,
   move log and the early-meeting close (Below the line → Not Scored with its
   reason). The about-50 close (Above the line → Scored) and the about-25 close
   (Chairs recommendation yes/no, which also starts the automatic integrity
   screen) ship in slice 2b, before those meetings.
2. **The driver picks the meeting kind at close.** Slice 2a offers one choice,
   "Close this meeting". Slice 2b adds "Close as the about-50 meeting" and
   "Close as the final meeting". There is no meeting setup step.
3. **Anyone with Workbench access can drive.** A click takes over; the server
   rejects moves from anyone who is not the current driver.

Not in 2a: the about-50 and about-25 closes; the empty-Bubble and
every-proposal-recommended rules for the final close; Staff rationale
reminders; reasons for proposals 26–50; disagreement flags (they need
ask-to-read, D83 (7), deferred); Previous / Next on the recommendation block.

## The screen

`/workbench/triage-meeting`, linked from the Initial Assessment list; the cycle
comes from the Workbench cycle picker, never a code literal.
Modelled on Proposal Ranking's look only (that app's rounds, snapshots and
facilitator machinery are not reused; D83 (19) asks for simple).

- Three bands: **Above the line**, **Bubble**, **Below the line**. Above the
  line starts collapsed to its counts.
- Group by primary field or lead PD, or no groups in request number order
  (owner, Session 709). Filter "Bubble and Below only".
- Row: request number, primary field, title, institution, lead PD, triage
  reason (Below the line), "No recommendation yet" marker, "Recommendation
  changed since placed" marker; the number opens the request Overview in a new
  window.
- Live counts per band, with breakdowns by primary field and by institution.
- Moves: the driver slides a card into another band (revised Session 709 from
  the first build's ↑ / ↓ buttons; see "Moves: smooth sliding cards" below), or
  uses the card's "Move to" menu. Moving a row to Below the line asks for a
  reason from the five-reason dropdown (Other opens text), prefilled with the
  lead PD's reason when they recommended Triage; the driver may change it.
  **Revised 2026-12-09 (owner, after the 2026-12-08 rehearsal):** the close panel
  preselects no kind: the driver chooses Ordinary, About-50 or Final before Close is
  enabled. A card waiting Below for its reason no longer locks the board: other cards
  keep moving and several cards may wait at once; Close, Resume and the test switch
  wait until every open reason is saved or cancelled.
  **Meeting names (owner, 2026-12-09):** the screen calls the three closes Triage
  (the ordinary close), Semifinal (the about-50 close) and Final. Code keys and these
  plans keep `ordinary`, `about-50` and `final`. A close of test requests only (scope
  `rehearsal` in code) is called a test close: "Close test requests", "Resume the test
  close". The start button counts what one click writes ("Close: mark 12 Scored and
  4 Not Scored"), and the reason picker's button reads "Save reason".
- Driver banner: "Driving: <name> · Take over". Non-drivers see no move
  buttons. Every screen refreshes by polling about every 5 seconds (no live
  socket; Proposal Ranking has no periodic refresh either [VERIFIED via grep
  of `shared/components/proposal-ranking/`: its only `setTimeout` is a retry
  delay, `client.js:36`]).

## Which proposals, and where they start

Rows are the living J27 Research proposals: to be built on the same Dataverse
selection as the Initial Assessment list (`selectProposalRecords`,
`dashboard-service.js:346`; reused through `selectTriageMeetingRecords`) (cycle, Research program scope, readiness), excluding
`wmkf_phaseistatus` Not Scored. Withdrawn, ineligible, late and lead-PD changes
therefore follow Dataverse on every read; nothing is copied.

A row's band:

1. its stored placement, if one exists; otherwise
2. from the lead PD recommendation: Triage → Below the line (with that reason);
   Save for now or none → Above the line (none shows the marker).

Each close stores a placement for every surviving row in its scope (real or rehearsal,
below), so each proposal starts
the next meeting where the last ended (D83 (14)), and a recommendation saved
after that shows "changed since" instead of moving the row (D83 (18f)).

## Storage (Postgres, migration 116; number to be reconciled before allocation)

All rows carry `target_host` (as migration 115) because Preview can share the
Production database.

- `triage_meeting_driver` — one row per (target_host, cycle_code): driver
  system-user id and name, since.
- `triage_placements` — (target_host, request_id) → band
  (`above`|`bubble`|`below`), reason (existing `wmkf_declinereason` value),
  notes (Other), placed_at, placed_by.
- `triage_moves` — permanent log: who, when, request, from band, to band,
  reason; also take-overs and each close's per-proposal result
  (`confirmed`, `skipped`, `failed` with message).

A move is "set band from X to Y": the server rejects it (409) if the stored
band is no longer X, so two stale screens cannot both apply.

## The close (slice 2a)

Driver only. A confirmation lists the Below-the-line proposals. For each, in
order:

- skip if Dataverse already shows Not Scored, whatever its reason: a recorded
  reason is never overwritten (re-run safe; a different reason is logged as
  skipped with a message);
- otherwise one staff-attributed, ETag-conditional PATCH of
  `wmkf_phaseistatus` = Not Scored, `wmkf_declinereason`, and
  `wmkf_denialnotes` only for Other — the fields the Not Scored reason writes
  today [VERIFIED via `not-scored-reason-service.js:40-58`]; only from a status
  `isScoringEditable` accepts (`shared/config/j27Scoring.js`);
- log the result in `triage_moves`.

The browser drives the close in batches of about 20 requests per call until
none remain, so no single function runs long; a failure or closed tab is
resumed by pressing Close again. After the last batch the server stores a
placement for every surviving row in the close's scope. Marking Not Scored triggers nothing outside
the app (owner statement, D83 (18d)); inside the app only a Chairs "yes"
starts the integrity screen [VERIFIED via `scoring-service.js:81-84`].

## Review findings built into this plan (contract-reconcile, Session 707)

1. **Driver check is atomic.** Each move and close batch checks the driver in
   the same SQL statement that writes (a `WHERE` on the driver row), not a read
   followed by a write, so a take-over between the two cannot let the old
   driver's move through.
2. **Close batches re-check per request** [PLANNED]: fresh Dataverse read,
   phase admission (as `saveTriageRecommendation`'s `beforeWrite`), the reason's
   live-metadata `available` check (`getReasonMetadata`,
   `not-scored-reason-service.js:22-35`), notes bounded by the live memo length,
   `ifMatch`. The response lists each request id with `confirmed`, `skipped` or
   `failed`; the server, not the browser, says how many remain. A failed row
   stays Below the line and is retried by the next Close.
3. **After a confirmed Not Scored** the request's placement row is deleted; the
   proposal leaves the screen because it is no longer living. Residual risk: a
   superuser who later sets it back to Scored brings it back with its band
   derived from the lead PD recommendation (Below the line if Triage), not
   where it was. Acceptable for 2a; that change is made in the Assessment
   editor, which writes no move to the log.
4. **A Scored proposal moved Below the line** is marked Not Scored by the close,
   because `isScoringEditable` accepts Scored (`shared/config/j27Scoring.js:3-6` [VERIFIED]).
   Before the about-50 meeting only the superuser fallback sets Scored, so the
   close confirmation names any such proposal.
5. **Label consumers of the eight reasons** [VERIFIED via grep of
   `TRIAGE_REASONS` in lib/pages/shared/scripts]: `not-scored-reason-service.js`,
   `assessment-service.js`, `triage-recommendation-service.js`,
   `NotScoredReason.js`, `NotScoredReasonFields.js`, `AssessmentForm.js`,
   `TriageRecommendation.js`, `scripts/extend-request-decline-reasons.mjs`. The
   rename window (below) must keep each working.
6. **No cycle literal** (memory `feedback-mutable-parameters-not-in-code`).

## Codex review of the build (Session 708)

Built in after the branch review: the close is bound to what the driver
confirmed, as a short key per proposal over its reason, Other notes and Scored
state (a changed disposition, or a proposal Scored since, is skipped, never
applied); the confirmation shows and sends one frozen list; a write needs a
concrete ETag; a database error keeps the results already done and names the
uncertain proposal; the next meeting's bands are stored from a fresh read, and a take-over
before that is reported; the run works through exactly the confirmed
proposals, each getting one outcome; each proposal is claimed in one
statement (driver, band, reason) before its write, and moves wait for the
claim; the close panel stays visible to whoever started it after a take-over; before each write
the server re-reads the driver and the band (a take-over stops the batch; a row
moved up is skipped), list membership (Research program, readiness, J27 stage)
and the rollout setting; each attempt is logged before the write and settled
after it; attempts are grouped by a server-issued run id instead of browser
time; a read-only Preview may read but never POST; the request link opens
Overview. Residual: a take-over after a proposal's claim lets that single write finish.

## Reason labels

The Dataverse option labels are renamed in this release (D83 (12), (19)):
Too applied/translational → Too applied or translational; Basic science
question unclear → Unclear basic science question; Limited impact → Limited
impact or incremental; Implementation/risk → Feasibility. An owner-run script
(dry run, then execute) does the rename. Because the Not Scored reason save
checks exact live labels (`not-scored-reason-service.js:31-32`), the code
accepts either the old or the new label for those four until the rename is
verified, then the old labels are removed.

**Done 2026-12-02 (Session 708):** the owner ran the rename (dry run, then
`--execute`; published and read back). The rename ran before the label code was
on `main`, so for one deploy cycle Production's Not Scored and Assessment
editors showed those four reasons as unavailable; the label commit was
cherry-picked to `main` (`3e4dadfef`, Vercel deploy succeeded). The old labels
were then removed on this branch.

## Route and security

`/api/workbench/triage-meeting` (GET state; POST `take-over`, `move`,
`close-run`: the slice 2b manifest close, merged to `main` 2026-12-07 (#715), which replaced `close-scoped-batch` (#714), which had replaced `close-batch`). `requireAppAccess('reviewers')`, mapped session staff actor,
J27 and phase admission as the Initial Assessment routes, trusted DAL context,
GUID validation on request ids, impersonated Dataverse writes for the close.
New rows in the API route security matrix and the Postgres Atlas.

## Tests and checks

Unit tests: band derivation; move conflict; driver enforcement; close skip,
write, failure and resume; label acceptance during the rename window. All
startup gates. Rehearsal on Production test requests (memory
`feedback-question-the-rehearsal-venue`): place two or three test requests,
close, confirm Not Scored with reason, re-run the close.

Test requests are hidden on the meeting screen by default (owner,
2026-12-06): select **N test requests hidden** in the header (the same link every list uses) to rehearse on them.
The choice is remembered in the browser and shared with the Workbench J27
lists. Hidden rows are not listed for Close, so Close never marks them; the
switch is frozen while a move saves, a reason is open or Close is open.

**Rehearse only with "Rehearse the close"** (Session 716, 2026-12-07): before the fix,
showing test requests listed real rows too and Close took every row Below the line, so
a rehearsal close would have marked real proposals Not Scored. The fix (slice 2b build
order item 1) merged in #714 (`db3377ba6`) and deployed to Production on 2026-12-07,
with migration 121 applied the same day. With test
requests shown, Close becomes "Close test requests" (named "Rehearse the close" until
2026-12-09, when the owner renamed it; an amber "Test mode" line on the board says so):
it lists and marks only test
requests, and stores next-meeting bands only for them. With them hidden it is a real
close of ordinary proposals only. The server enforces the scope on every write and
refuses a close it cannot classify.

## Slice 2b (before the about-50 meeting)

About-50 close (Above the line → Scored); about-25 close (Chairs
recommendation yes/no and the integrity-screen fan-out); final-close rules
(Bubble empty, every proposal recommended); Staff rationale reminders; where
reasons for proposals 26–50 are stored.

**Slice 2b decisions (owner, 2026-12-06, Session 715).** Build status lives in `docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md` (section 8a): the closes are on `main` (#714–#718); the read-only line and writer retirement are deployed (#719, 2026-12-08); Rationale needed is deployed (#720, 2026-12-08).

1. **Timing.** Assume the about-50 and about-25 meetings are both done by the
   end of January 2027, so the two closes ship together, early in January.
2. **What a PD sees.** After the about-50 close, Initial Assessment shows one
   read-only line ("Scored at the triage meeting, <date>", or "Not Scored:
   <reason>"). The superuser-only Scoring select is removed. This answers the
   open question below; D83 (18a) already settled that the about-50 close sets
   Scored.
3. **Reasons for about 26–50 go in Dataverse**: the same `wmkf_declinereason`
   (and `wmkf_denialnotes` for Other) the Not Scored reason uses, written with
   Chairs recommendation No at the about-25 close. Sandbox probe 2026-12-07
   (Session 716): Dynamics kept a decline reason and notes alongside Chairs No;
   Other is untested because the sandbox lacks it (build plan, section 4).
4. **The about-25 close starts the integrity screens** (owner: "ok to start
   the screens"): each Chairs Yes starts its automatic screen, about 25 at one
   close. This means the Chairs recommendation must work on real proposals;
   today the save needs `CHAIRS_RECOMMENDATION_ENABLED=on` and, outside the
   Preview-only rehearsal ids (`j27-integrity-readiness.js:10-21`), refuses any
   request that is not a sandbox factory test request
   (`scoring-service.js:70-76`) [VERIFIED via source 2026-12-06].
5. **Staff rationale reminders** go on the lead PD's Initial Assessment list:
   a "Rationale needed" marker and filter beside the recommendation column.
6. **Close confirmation.** About-50: lists what becomes Scored and what is
   skipped as already Not Scored. About-25: lists the Yes group and the No
   group and says the integrity screen starts for each Yes. May change later.

**Build plan (draft, Session 716, 2026-12-07; not built):**
`docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md`. Owner questions are settled
(Q10 answered 2026-12-07: the Chairs value creates a draft email that Sarah sends); contract-reconcile and a Codex plan review are folded in.

**Open question for 2b: who records Scored, and what a PD sees** (owner,
2026-12-06, parked to this build; answered by decision 2 above). Today a PD's Initial Assessment shows their
Save for now / Triage recommendation and, under it, a Scoring decision select
that only superusers can change (`assessment-service.js` `canDecide`); the
meeting close sets Not Scored for Below the line, and nothing sets Scored for
proposals above the line until the about-50 close exists. Decide whether the
meeting sets both (the PD then sees one read-only line) or a named person sets
Scored by hand.

**Entry point** (2026-12-06, branch `claude/j27-launch-ux-fixes`): the
Initial Assessment view leads with a "Triage meeting" bar and a primary
"Open triage meeting" link, replacing the filter-styled button. No counts:
the list's standing counts are scoped, include test requests and skip Scored
rows, so they would disagree with the meeting (Codex review, 2026-12-06).

**Moves: smooth sliding cards instead of arrows** [BUILT Session 709; merged to `main` (`16d3a5f25`); owner dragged cards on Production test requests 2026-12-06] (owner, 2026-12-02,
Session 708). Slice 2a moves a proposal between bands with up/down arrow
buttons. Next time, replace them with the smooth drag-and-slide card mechanism
the Proposal Ranking app uses (`@hello-pangea/dnd` in
`shared/components/proposal-ranking/AssessmentWorkflow.js`). The server move
contract (`moveProposal` with `from`/`to`, the reason prompt when a card lands
in Below the line, driver-only) stays as it is; only the interaction changes.

As built (`shared/components/workbench/TriageMeeting.js`): every band, and
every group within it, is a drop target; only the band matters, since order
within a band is not stored. A drop in the card's own band, or outside any
band, does nothing. Collapsed Above the line shows a drop zone; an empty band
accepts drops. A card sent Below the line (by drop or menu) waits there with
the reason picker open and focused; nothing is saved until the reason is, and
Cancel sends the card back. Since 2026-12-09 the rest of the board stays movable
while cards wait (each waiting card is itself fixed until saved or cancelled), and
Close waits for every open reason. While the board is frozen (a close panel open, a
move saving) or cards are waiting, a line above the bands says why. The save names the band the card had on the server
when it was sent, so the server refuses it if someone else moved the proposal
meanwhile. A refresh drops the waiting card (nothing saved) if someone else
moved the proposal (with a message), if this screen stopped driving, or if the
proposal left the meeting. A failed save keeps the card waiting with its
entries, to retry or cancel (two Codex reviews, Session 709). A saving move shows the card in its new band at
once. No poll starts during a drag; a refresh that finishes mid-drag is held
and redone when the drag ends, and that drop is ignored with a message, since
it was judged on old state. Each card also has a "Move to" menu, the keyboard path (Proposal
Ranking's equivalent is its "Change position" dialog). While a move is saving
(until its refresh finishes), a reason is being chosen, or the close panel is
open, no card moves and Close this meeting is disabled. Viewers get plain cards with no drag handles.

First real drag: the owner slid cards between bands on Production test
requests, 2026-12-06 (a Preview deployment that reads Production is read-only,
`lib/services/workbench/preview-read-only.js`). The reason picker, Move to
menu, viewer mode and two-window conflict were not reported on.
