---
title: J27 Workbench ask model (standing, obligations, viewer projection)
domain: workbench
kind: plan
status: draft
summary: "Draft product model, revision 3 after two rounds of adversarial review; not built; owner answered the main questions 2026-12-09 (D87); the build plan J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md is approved (D88). Each J27 Research request is described in three layers by one pure function used by the list and the request page: a standing read from the authoritative stores, a set of owned obligations that clear from live state, and a viewer projection. One headline per row, other open obligations named, badge counts what the viewer can act on. Initial Assessment in full; Peer Review as action contracts; later phases sketched. Owner answered questions 1-6 on 2026-12-09 (alignment log D87) and questions 7-10 on 2026-12-10 (D93); each later phase lands with its own short plan."
canonical: false
cataloged: 2026-12-08
last_verified: 2026-12-10
owner: product-engineering
related:
  - docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md
  - docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md
  - docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md
  - docs/plans/J27_READ_MODEL_AND_DISCOVERY_PLAN_2026-11-08.md
  - docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md
---

# J27 Workbench ask model

Build plan: `docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md`, approved 2026-12-09 (D88).
Where the build plan departs from this model (who counts `assign-lead`), the build plan wins.

## Owner summary

**The model.** Every request has a *standing*: where it is, read from Dynamics and the
meeting's stored band. It has zero or more *obligations*: a named person owes a named thing
before a named event. An obligation exists because the workflow needs it, and it clears
when the live record shows it done. If nothing is owed, the row says who it is waiting on.
If a fact could not be read, the row says so instead of saying "nothing owed".

**What a PD sees on a row.** A standing tag ("Scored · Bubble"), their recommendation with
its date, one headline ("Recommend Save or Triage"), and a short named tag for anything else
open ("Rationale missing"). Their own work is amber; other people's is muted and names them.

**What the badge counts.** Requests where you are the accountable person and can act on
this site. Nothing else.

**What changes from today.** No "Next:" line and no "Nothing is waiting on staff". The row
shows the meeting band. A Scored proposal owes a recommendation, not a rationale. An
integrity hold stays visible. A site that cannot record something says so; it no longer
hides the work. A closed proposal with no drop reason stays on the list.

**Owner answers, 2026-12-09** (alignment log D87; detail in section 7):

1. A recommendation carries across meetings, shown with its date. **Yes.**
2. The badge counts only what I can act on here. **Yes.**
3. The lead PD owns "record the drop reason" and "start the integrity screen". **Yes.**
4. An integrity disposition is owed only on flagged screens, as today. **Yes.**
5. The six closed statuses are confirmed; anything else shows as "cannot tell". **Yes.**
6. A Deliberations row before its presentation names open work, reversing D65. **Yes.**
7. The rest (integrity hold blocking invitations, follow-up, summary owner, not-ready
   reconciliation) waits for the build. PR #724 merged as the interim fix (2026-12-09).
   **Answered 2026-12-10 (D93)**; see section 7, questions 7-10.

---

Status: draft, revision 3 (2026-12-08). Nothing here is built. Everything is a proposal
unless it carries a `[VERIFIED via file:line]` label, which describes source on `main` as read
on 2026-12-08 (source only: no database, Dataverse or deployment was probed).
`[ASSUMED]` marks a claim that was not checked.
Update 2026-12-09: PR #724 merged to `main` as an interim fix, so D86 and the
phase-list plan's corrected Scored rule are on `main`; PR #725 (the new reason) and PR #726 (a failed recommendation read degrades the basis) merged the same day. Source citations
below were not re-read after that merge.

Read coverage. These cited sources were read in part only, by the drafting subagent:

- [NOT-READ: lib/services/reviewer-rollup.js — in full; lines 60-164 were read]
- [NOT-READ: lib/services/workbench/j27-integrity-jobs.js — in full; lines 262-351 were read, plus greps]
- [NOT-READ: lib/services/workbench/integrity-service.js — in full; lines 205-214, 395-425 and 600-625 were read]
- [NOT-READ: lib/services/workbench/phase-admission.js — in full; a grep of its exports and modes was read]
- [NOT-READ: shared/utils/j27PageStage.js — in full; lines 105-125 were read]
- [NOT-READ: shared/components/workbench/useJ27CycleRows.js — in full; lines 1-76 by grep and 44-58 were read]
- [NOT-READ: shared/components/workbench/TriageMeeting.js — in full; lines 140-150 were read]
- [NOT-READ: shared/components/workbench/J27Overview.js — in full; only a grep for its next-action function was read]

## 0. The rule

**An obligation exists when the next event that moves a request needs something from a
person and does not yet have it.** It is not "a fact is missing".

| Request stands at | Next event that moves it | What that event needs from the lead PD |
|---|---|---|
| Unscored or Scored, in Initial Assessment | A triage meeting close | A Save for now / Triage recommendation. |
| Recommended Invite | The Chairs' invite decision | The written Staff rationale (D83 (18b)). |
| Flagged by the integrity screen | Reviewer invitations | A disposition on the latest screening. |

A Scored proposal's next event is still a triage meeting, so it owes the recommendation and
not the rationale. That is how the three Scored rules of 2026-12-08 fall out.

Limit of the rule: only the final close, and the about-50 close for Above-the-line proposals,
refuse a missing recommendation [VERIFIED via
`lib/services/workbench/triage-meeting-service.js:524-526`]. An ordinary close accepts one.
"Owed before every meeting" is owner intent (D83 (2); D86 (1)).

## 1. The model: three layers, one function

One pure function takes the facts for a request plus the viewer and returns all three
layers. The list and the request page both call it. Today at least three places compute a
next step: the list helper, the page's client-side stage, and the Overview's own function
(`J27Overview.js:12`) [ASSUMED the last still renders].

### 1.1 Layer A: standing

| Fact | Store | Read by the list today? |
|---|---|---|
| Recorded decision | `wmkf_phaseistatus`, request status class, `wmkf_phaseiistatus` | Yes [VERIFIED via `lib/services/workbench/j27-read-model-inputs.js:62-77`] |
| Meeting band | `triage_placements` (Above, Bubble, Below with reason) | No: a grep finds it read only by the meeting and recommendation services |
| Lead PD's recommendation and its date | `triage_recommendations`, keyed by request and PD | Yes, value only [VERIFIED via `j27-read-model-inputs.js:140-143`] |
| Drop reason | `wmkf_declinereason` | No: a grep finds no select of it in the dashboard service |

The band follows the meeting's own precedence: a stored placement wins; with none, Triage
means Below and anything else means Above
[VERIFIED via `triage-meeting-service.js:94-110`]. When the recommendation was saved after the
placement, the row shows the meeting's "Recommendation changed since placed" marker
(`TriageMeeting.js:144-145`).

**The cycle list takes standing from Dataverse and these two tables only.** Close runs
(failed, uncertain or skipped items, and the final-close screening preflight) stay on the
Triage Meeting screen, where Resume and Close live. The list never reads close items.

### 1.2 Layer B: obligations

| Field | Meaning |
|---|---|
| `key` | Which obligation. |
| `accountable` | The one person who must see it done. Null when it would be the lead PD and none is assigned. |
| `permitted` | Who the server lets act (lead only; lead or superuser; any staff; a grant). |
| `gate` | A workflow condition that must hold first. A gated obligation is "not yet": named on the request page, not counted, not amber. |
| `completedBy` | The live fact that clears it. Always authoritative current state, never a log. |

**Need, gate and capability are three different things.**

| | Comes from | Effect |
|---|---|---|
| Need | Workflow facts (status, recommendation, rationale, screening) | The obligation is open. |
| Gate | Workflow order: D85 for invitations, the phase, a presentation that has ended, a lead PD being assigned | "Not yet". Not counted. |
| Capability | This site or rollout: field not provisioned, read-only, pilot rollout that excludes the request, rollout off, a close in progress | `blockedHere`. The need stays open and named, with the clause "cannot be recorded on this site". |

Today a not-provisioned rationale field removes the recommend task
[VERIFIED via `lib/services/workbench/j27-read-model.js:272-273`]. Under this rule it cannot.

**Evaluation order.**

1. Terminal outcome first, in the built precedence: request status class, then the Phase II
   offramp, then Phase I status [VERIFIED via `j27-read-model.js:133-142`]. A closed request
   keeps only `record-drop-reason` (section 2.2).
2. Each obligation is evaluated from its own facts. A failed read of one fact never hides an
   obligation that the other facts establish.
3. If none is open, one named waiting state.

**Three groups, one per request.** "Owed" if any obligation is known to be open. Otherwise
`cannot-tell` if a fact that decides an obligation could not be read. Otherwise "waiting".

**Headline.** For a viewer who owes something on the row, the headline is the viewer's own
obligation, so the badge and the row agree. Otherwise the order is: recovery obligations
(`assign-lead`, `screen-needed`, `record-drop-reason`); then the current phase's obligations
by their completing event (Initial Assessment: recommendation, rationale, integrity; Peer
Review: send invitations, find candidates, staff summary); then anything left from an
earlier phase. **Every other open obligation is named on the row** as a short tag. This
keeps D84 (2).

### 1.3 Layer C: viewer projection

| Viewer is | Projection | Shown as | Personal badge |
|---|---|---|---|
| Accountable and permitted | `owedByMe` | Amber | Counted |
| Accountable, not permitted (a lead PD without the integrity-screener grant) | `owedByMeNeedsHelp` | Amber outline, with who can act: "needs someone with integrity access" | Not counted |
| Not accountable, permitted (a superuser) | `canActForOther` | Muted, names the accountable person; the editor is enabled | Not counted |
| Neither | `owedByOther` | Muted, names the accountable person | Not counted |
| Anyone, when `accountable` is null | `unassigned` | Muted: "No lead PD". The open obligation is `assign-lead`, owed by the assigner. | Counted for the assigner only |
| Anyone, when the site cannot record it | `blockedHere` | The clause on the row, or once above the list when it applies to every row | Not counted |

"All in program" is therefore mostly muted. A site-level block outranks a per-person limit.

### 1.4 Facts: only what the list actually reads

| Obligation | Facts | On the list |
|---|---|---|
| `recommend` | Phase I status, lead PD, the lead's recommendation | Read today. The band is extra: if it cannot be read the tag says "band unavailable" and the obligation stands. |
| `write-rationale` | Phase I status, rationale presence | Read today. |
| `record-drop-reason` | Phase I status, `wmkf_declinereason` | One more field on the same request read. |
| Integrity (disposition, hold, screen needed) | Latest screening, flagged, latest disposition, job state | Two batch reads from Postgres; today only "flagged" and "any review exists" [VERIFIED via `j27-integrity-jobs.js:306-331`]. |
| Integrity remediation (roster changed, sources incomplete, a name missing) | Per-request reads of the current PI roster (`integrity-service.js:404-415`) | **Page only.** The list shows the lighter obligation; the Integrity tab may add "re-screen first". The list is never `cannot-tell` for this. |
| Peer Review actions | Reviewer progress buckets | Carried on list rows [VERIFIED via `lib/services/workbench/dashboard-service.js:449-452`]. The page must supply the same buckets. |
| Staff review summary missing | Summary presence | Read today. |
| Staff review summary out of date | Staleness against current evidence, known only to a client panel [VERIFIED via `j27PageStage.js:116-119`] | **Page only**, until the server can compute it. The list is never `cannot-tell` for this. |

- A failed list refresh keeps the previous rows and sets an error
  [VERIFIED via `useJ27CycleRows.js:49-56`]. Rows and badges from a kept snapshot are marked
  "not current". A badge shows zero only after a successful read.
- Build item: the list does not reload when the PD returns from a request opened in another
  tab [ASSUMED from the second review; the reload effect was not read in full]. Reload on
  window focus, or the badge goes stale across a pass of 75 proposals.

### 1.5 Wording

Row phrases are short; the full sentence with its event goes on the request page strip.

| Kind | Row phrase | Request page |
|---|---|---|
| Owed by me | Recommend Save or Triage | To do: Recommend Save for now or Triage, before the next triage meeting |
| Owed by other | Lee: recommend | Waiting on Dr. Lee (lead PD) to recommend Save for now or Triage |
| Waiting | Waiting · triage meeting | Waiting on the triage meeting. Lee recommended Save for now on Dec 12. |
| Closed | Not Scored: Feasibility | The same |
| Cannot tell | Cannot tell · recommendation | The recommendation could not be read. Reload to try again. |

"Next:" and "Nothing is waiting on staff right now." are retired.

## 2. Initial Assessment

Phase boundary: a request enters the Workbench when staff mark it ready
(`wmkf_readyforreview`; rows without it are filtered out before the model
[VERIFIED via `shared/config/workbenchVisibility.js:104-106`]). It leaves Initial Assessment
when Phase I Status is Invited [VERIFIED via `j27-read-model.js:212-218`], or when it closes.

### 2.1 Standing

Phase I Status values [VERIFIED via `j27-read-model.js:22`, `shared/config/j27Scoring.js:1,8`]:
Scored 100000004, Not Scored 100000005, Recommended Invite 707510005, Recommended Do Not
Invite 707510006, Invited 100000003, Not Invited 100000002; unset is null or 100000000.

| Standing | Data | Row tag | Waits on (when nothing is owed) | Ends when |
|---|---|---|---|---|
| Unscored, not yet placed | Status unset, no placement | "No recommendation yet", "Save for now", or "Triage: Feasibility" | Triage meeting | A close places it; Below becomes Not Scored. |
| Unscored, placed | Status unset, placement row | "Above the line", "Bubble", or "Below: Feasibility", plus "Recommendation changed since placed" | Triage meeting | Ordinary close: Below becomes Not Scored. About-50 close: Above becomes Scored. |
| Scored | Status 100000004 | "Scored" plus the band | Triage meeting | The final close: Above becomes Recommended Invite, Below becomes Recommended Do Not Invite (`triage-meeting-service.js:135-145`). |
| Not Scored | Status 100000005 | "Not Scored: reason" | Nobody (closed) | A reopen only. |
| Recommended Invite | Status 707510005 | "Recommended Invite" | The Chairs | The Grants Manager records Invited or Not Invited (D35, D39). |
| Recommended Do Not Invite | Status 707510006 | "Recommended Do Not Invite: reason" | Nobody (closed) | A reopen only. |
| Invited | Status 100000003 | Leaves the phase (section 5) | n/a | n/a |
| Not Invited | Status 100000002 | "Not Invited by the Chairs" | Nobody (closed) | n/a |
| Withdrawn or decided | Terminal request status class [VERIFIED via `j27-read-model.js:79,200`] | The outcome | Nobody (closed) | n/a |
| Closed in Dynamics | One of the six owner-approved statuses: Incomplete, Ineligible, Proposal Late, Rescinded Grant, Request Withdrawn, Deferred (owner decision recorded at `shared/utils/j27CycleRows.js:55-57`) | The Dynamics label | Nobody (closed) | n/a |
| Not recognised | Any other Phase I value, or a request status the classifier cannot place (`j27-read-model-inputs.js:66-68`) | `cannot-tell`, with the raw value and label. Kept in the open list. No obligation is raised on it. | Whoever maintains the status in Dynamics [ASSUMED the Grants Manager] | The value is corrected, or added to the approved list. |

- A Scored proposal can sit Below the line or in the Bubble through several meetings while
  its lead PD's recommendation still says Save for now. The band tag is what tells the PD.
- Under every open tag the row shows the current lead's recommendation and its date.
- Today every unmapped Phase I value is treated as closed, not just the six
  [VERIFIED via `j27-read-model.js:127-128`, `j27CycleRows.js:59-63`], and can render as plain
  "Closed" (`j27CycleRows.js:98-102`).
- A lead PD picks from five reasons
  [VERIFIED via `shared/config/triageRecommendationReasons.js:11-17`]; Other needs an
  explanation. PR #725 (merged 2026-12-09) adds a sixth, "Solid not spectacular" (owner wording), with no explanation, offered once the Dataverse option exists.

### 2.2 Obligations

All clear from live state. None reads a log.

| Key | Accountable | Permitted (server rule) | Gate | Open when | Cleared when |
|---|---|---|---|---|---|
| `assign-lead` | The CSO or a delegate, in AkoyaGO (D76). The Workbench has no assignment control. | Outside the app | None | The request is open and `_wmkf_programdirector_value` is null | The field is set. |
| `recommend` | Lead PD | Lead PD only; a superuser is refused too (`lib/services/workbench/triage-recommendation-service.js:143-145`) | A lead PD is assigned | Status is unset or Scored, and the current lead has no recommendation row | A recommendation row exists for the current lead. |
| `write-rationale` | Lead PD | Lead PD or superuser [VERIFIED via `lib/services/workbench/assessment-service.js:24,97`] | A lead PD is assigned; status is Recommended Invite or Invited | The rationale is empty | The rationale has text. |
| `screen-needed` | Lead PD (D87 (3)) | A holder of the integrity-screener grant [ASSUMED from the second review; the run endpoint was not read] | Status is Recommended Invite or Invited | No screening is stored and no integrity job is queued or running | A screening exists, or a job is queued or running. |
| `integrity-disposition` | Lead PD | Lead PD or superuser [VERIFIED via `integrity-service.js:205-213,609-611`], who also holds the integrity-screener grant (the review endpoint requires it at its lines 19-22) | A screening exists | The latest screening is flagged and has no disposition (today's flagged-only trigger, `j27-read-model.js:237-238`; D87 (4)) | A disposition is recorded on the latest screening. |
| `integrity-hold` | Lead PD | Same | None | The latest disposition is hold (`integrity-service.js:410-412`) | An approved disposition on the latest screening. The row carries "Integrity on hold" until then. |
| `record-drop-reason` | Lead PD (D87 (3)) | Any staff: the reason editor is open to staff for Not Scored and Recommended Do Not Invite (`assessment-service.js:20-21,38`) | None | Status is Not Scored or Recommended Do Not Invite and `wmkf_declinereason` is empty | The reason has a value. |

- `record-drop-reason` is owed **although the request is closed**. A closed row with an open
  obligation is always listed; "Show closed" does not hide it. This is the case a close can
  leave behind when Dynamics does not keep the reason (`triage-meeting-service.js:1165-1168`).
- `recommend` is open whatever the placement, and is not erased while a meeting close is in
  progress. The save is refused during a close (`triage-recommendation-service.js:146-157`);
  that is capability, shown as "being closed, try again shortly".
- A hold is not "reviewed". The list today treats any review row as reviewed
  [VERIFIED via `j27-integrity-jobs.js:311-313`], so a hold reads as done.
- On a request with no lead PD, the lead's obligations are gated ("not yet: needs a lead")
  and `assign-lead` is the open one.
- **The driver's close check stays on the meeting screen** and is not restated on the list:
  nothing in the Bubble at the final close, no never-Scored proposal Above the line at the
  final close, a reason on every drop (`triage-meeting-service.js:519-537`).

"Needs attention" is a filter over the three recovery obligations (`assign-lead`,
`screen-needed`, `record-drop-reason`) and the "not recognised" rows. It is not a group.

### 2.3 Waiting states

Shown only when no obligation is open. One is named, by this order.

| Waiting on | When | Row phrase |
|---|---|---|
| System | An integrity job is queued or running | Waiting · integrity screen |
| Triage meeting | Unscored or Scored, with a recommendation on record | Waiting · triage meeting |
| Chairs | Recommended Invite, rationale present, nothing open on integrity | Waiting · Chairs' decision |

A test request is tagged "Rehearsal" and waits on a rehearsal close
(`triage-meeting-service.js:59-60,163-166`). Whether a given close will take a given request
is the meeting screen's business.

### 2.4 Two handoffs to the Chairs

D83 was checked: there are two [VERIFIED via `docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md:119`,
items (10) and (18a)].

| Handoff | When | What goes | What it needs from the lead PD |
|---|---|---|---|
| About-50 list | After the about-50 close marks Above-the-line proposals Scored | The Scored survivors; the Chairs are asked whether they want to see them | Nothing new. No rationale. |
| Invite decision | After the final close writes Recommended Invite | The roughly 25 | The written Staff rationale. |

So `write-rationale` names its event as "before the Chairs' invite decision". If the Chairs
invite first, it stays open and named on the Peer Review row.

Conflict to clear before any build: the phase-list UI plan on `main` still records "a Scored
request with no staff rationale owes a step" as an owner decision (its section 3, part D,
item 3). D86 (3) rejects that. Resolved 2026-12-09: PR #724 merged and replaced the
phase-list plan's item on `main`.

### 2.5 Recommendations across meetings, reassignment, readers

| Case | Today | Proposed |
|---|---|---|
| Saved before an earlier meeting | Not cleared by any code found (a grep of `lib`, `scripts` and `pages` finds no delete on `triage_recommendations`); it satisfies every later close | It stands, always shown with its date (D87 (1)). |
| Differs from the stored band | The band wins; the meeting shows the marker | The same marker on the row. The row never says what the meeting "will" do. |
| Lead PD reassigned | The list uses the current lead's row (`j27-read-model-inputs.js:140-141`); other PDs' rows stay stored | `recommend` is open for the new lead. The row shows "Previous lead: Triage, Dec 12", without a name: the table stores only the PD's id. |
| Reassigned back to an earlier lead | That PD's old row satisfies `recommend` again | It stands, shown with its date. |
| "Ask to read" (D83 (7), not built) | n/a | A reader's view is a separate record that never satisfies `recommend`. When it ships, the table needs a way to tell a reader's row from a previous lead's. |

The lead PD's pass keeps D83 (16): "N of M recommended" and Previous / Next with position.

## 3. Site capability and failed reads

| Cause | Result |
|---|---|
| The field is off on this deployment, or the site is read-only | `blockedHere`, said once above the list. |
| The rollout is off, or in pilot mode and excludes the request (`phase-admission.js:104-106`) | `blockedHere`. Not a task for anyone. |
| The admission read failed or timed out (1.75 s total, or 8.25 s for a recognized sandbox settings host outside Production, `phase-admission.js`) | `cannot-tell`, retryable. Today all three causes read as "not provisioned" [VERIFIED via `j27-read-model-inputs.js:188-191`]. |
| Integrity screening is off on this site | `screen-needed` is `blockedHere`. |
| One batch read failed | Only the obligations that depend on it are `cannot-tell`. The rest stand. |

A viewer at the triage meeting who is not the driver sees the same obligations on each card
as the driver; only the controls differ.

## 4. Counts and badges

Every number is a tally of distinct requests, never of obligations.

"Assigned to me" loads only the rows the viewer leads, filtered on the server
[VERIFIED via `lib/services/workbench/dashboard-service.js:396`]. "All in program" loads every
row. So what can be computed depends on the view:

| Number | Definition | Under "Assigned to me" | Under "All in program" |
|---|---|---|---|
| Personal badge | Requests with an obligation the viewer is accountable for and can act on here | Yes, for the lead PD's work, which is all of it | Yes, including non-lead work such as the CSO's `assign-lead` |
| Program number, "Need action" | Requests with any open obligation, any owner | Not shown: the rows are not loaded | Yes |
| "Assigned to me (N)" | Listed requests on this tab that the viewer leads (as approved in the phase-list UI plan) | Yes | Yes |
| Listed | Open requests, plus closed requests with an open obligation = owed + waiting + cannot-tell | Yes | Yes |
| Closed hidden | Closed requests with nothing open | Yes | Yes |
| "N of M recommended" | Of the viewer's Unscored and Scored requests, how many have a recommendation | Yes | Yes |

- A viewer who leads nothing in the cycle opens on "All in program"
  [VERIFIED via `shared/components/workbench/WorkbenchShell.js:229-232`], so the CSO's
  `assign-lead` tally is available where the CSO lands.
- No server change is proposed. If a PD is ever accountable for work on a request they do
  not lead, the personal badge under "Assigned to me" would miss it; that needs the server
  to return a per-viewer tally.
- Filters match a request when the obligation is open on it at all, headline or not.
  "Rationale needed" lists every request where `write-rationale` is open, in any phase.
- Triage meeting numbers use the meeting's own basis and are never shown beside a list number.
- Test requests are in every number only while they are shown.

## 5. Later phases

### 5.1 Peer Review: action contracts

Boundary: Phase I Status Invited (D84) [VERIFIED via `j27-read-model.js:217`].

Tag and actions both come from the rollup's exclusive progress buckets, which leave out
declined and released reviewers [VERIFIED via `reviewer-rollup.js:118-125,138`]. The current
stage word is retired as the tag: it is built from totals that keep a released reviewer's
acceptance [VERIFIED via `reviewer-rollup.js:98-102,154-161`].

- **In hand** = accepted + invited and not yet answered.
- **Ready to invite** = selected and not yet invited.
- **Uncovered places** = 3 − in hand − ready to invite, when positive.
- Tag: "2 in hand · 1 ready to invite", then "1 report in · 2 outstanding" once reports arrive.

| Action | Accountable | Permitted | Gate | Open when | Cleared when |
|---|---|---|---|---|---|
| Find candidates | Lead PD | [ASSUMED staff with Workbench access; not read] | Phase is Peer Review. Searching earlier is allowed (D84) but not owed. | Uncovered places is above zero. Independent of Send: one ready candidate and two uncovered places still owes Find. | Uncovered places is zero. |
| Send invitations | Lead PD | Lead PD or superuser (comment in the send-emails endpoint, lines 33-34) | D85: Phase I Status Invited and request status Phase II Pending, which the Grants Manager sets together (D39). Closed gate: "not yet · invitations not open". | In hand is under 3 and ready to invite is above zero | The invitation is recorded as sent (`reviewer-rollup.js:91`). |
| Follow up | Lead PD | n/a | None: D85 permits reminders | A report is past its due date (the reviewer's override if set, else the cycle's reviews-due date), no grace period (D93). Unanswered invitations stay "waiting". | The report is received. [ASSUMED; for the Peer Review plan] |
| Write the staff review summary | Lead PD (D93) | Any staff member with a mapped identity (the staff-review-summary endpoint, lines 36-39) | At least one report received (`reviewer-rollup.js:132`) to write; owed only once at least three reports are in (D93) | No summary is saved | A summary is saved. |
| Update the summary | Same | Same | Same | Page only (section 1.4) | Saved against current evidence. |

- "Read the reviewer reports" is retired: reading clears nothing.
- `completed < 3` as a trigger is retired. It is why "Identify reviewers" sat beside
  "Awaiting replies" on #1003456.
- Obligations left from Initial Assessment stay named on the row and in their filters.
- Still needs its own contract: all reports in but engagements not closed out.

### 5.2 Deliberations, Final Assessment, decided: sketch only

Boundaries are as built [VERIFIED via `j27-read-model.js:200-211`]. Each transition below
still needs an action contract before it is built. None is invented here.

| Transition | Known today | Contract still needed |
|---|---|---|
| Schedule the presentation | Standing "Not scheduled" | Who schedules. |
| PD questions before the presentation | D68. Not built. | All of it. |
| Presentation takes place | Before, after, end not verified and schedule unreadable are distinct (`j27-read-model.js:248-250`) | "End not verified" is a staff data fix; "unreadable" is `cannot-tell`. |
| Confirm attendance | Open after the presentation ends; again when the roster goes stale (`j27-read-model.js:287`) | Reconfirmation. |
| Staff presentation assessment | Open after the presentation ends (`j27-read-model.js:288`) | Accountable person. |
| Finish the Draft Writeup | A draft's existence moves the phase (`j27-read-model.js:202-205`) | Who declares it ready. |
| Start group review | Gated on the presentation having ended, or a legacy exception (`j27-read-model.js:290-292`; D63) | Gate, not "open because a draft exists". |
| Send to leadership | An explicit action, per both reviews [ASSUMED; not read] | What completes group review. |
| Offramp | Optional task today | Whether a recorded offramp still owes its justification after closing. |

Closed requests keep only `record-drop-reason`. D65 conflict: today a Deliberations row shows
no line until its presentation has ended [VERIFIED via `j27CycleRows.js:132-135`]. Naming
every open obligation would end that; the owner decided it should (D87 (6), 2026-12-09).

## 6. Migration note

No code is written here.

| Today | Under the model | Retire? |
|---|---|---|
| `J27_TASKS`, `taskKeys`, task `owner` | The obligation catalogue: accountable, permitted, gate, clearing fact | Re-specified. |
| `record-scoring` | `recommend`; never removed by provisioning | Renamed. |
| `record-rationale` | `write-rationale`; stays open after Invited | Kept. |
| `record-chairs-recommendation` | Conflicts with what is built: the final close writes both Chairs values (`triage-meeting-service.js:135-139`) | Retire as a PD task. |
| `review-integrity` (flagged and any review row) | `integrity-disposition`, `integrity-hold`, `screen-needed` | Replaced. |
| `identify-reviewers`, `send-invitations`, `read-reports`, the stage word | The Peer Review contracts and bucket tag | Replaced. |
| `secondary`, `OPTIONAL_TASKS`, `primaryTask` | Gate, and the headline order | Retire. |
| `blockers`, `basis`, `readOnly`, `not-provisioned` | Gate; per-obligation `cannot-tell`; `blockedHere` | Replaced. |
| `standingKey`, `rowChip` | Standing, with the band | Extended. |
| `rowLine`, `J27_IDLE_LABEL` | Headline or waiting state | Replaced. |
| `rowNotes`, `earlierTaskKeys`, `J27_MISSING_STEP_LABEL` | The named tags | Kept in spirit. |
| `tabCounts` | Personal badge and program number | Replaced. |
| `isClosedRow` (any unmapped status) | The six approved statuses; the rest `cannot-tell` | Narrowed. |
| The page's client-side stage and the Overview's function | The same function as the list | Unified. |
| Integrity alert list (`j27-integrity-jobs.js:347-349`) | The same integrity rule [ASSUMED it differs today] | Unified. |

New list reads: placements, the latest integrity disposition, the integrity job state,
`wmkf_declinereason`, and the recommendation's date. No read of close items.

## 7. Owner questions (1-6 answered 2026-12-09, D87; 7-10 answered 2026-12-10, D93)

1. **Does a recommendation carry across meetings, including the about-50 and final closes?**
   Recommendation: yes, always shown with its date. Asking for reaffirmation of every
   survivor before each meeting would bury the real work. The same answer covers a request
   reassigned back to an earlier lead. **Owner: yes.**
2. **Does the personal badge count only what the viewer can act on here?** Recommendation:
   yes. Work the site cannot record, or that needs a grant the viewer lacks, is shown and
   named but not counted. **Owner: yes.**
3. **Who is accountable for `record-drop-reason` and `screen-needed`?** Recommendation: the
   lead PD for both, with anyone permitted able to do it. **Owner: the lead PD.**
4. **Is an integrity disposition owed on every screened request, or only a flagged one?**
   Recommendation: flagged only, as today. **Owner: yes, flagged only.**
5. **Confirm the six closed statuses** (Incomplete, Ineligible, Proposal Late, Rescinded
   Grant, Request Withdrawn, Deferred), and that any other value shows as "cannot tell" in
   the open list. Recommendation: yes. **Owner: yes.**
6. **Should a Deliberations row before its presentation name what is still open?** This
   reverses D65. Recommendation: yes; a blank row is where a missing rationale or an
   integrity hold gets lost. **Owner: yes.**
7. **Should an integrity hold block new reviewer invitations on the server?** The second
   review found no server check. Recommendation: yes, in the same hold as D85. **Owner
   (D93): yes, pause new invitations while an integrity issue is unresolved; reviewers
   already invited are not affected.** The integrity plan defines "unresolved" (working
   reading: flagged with no decision yet, or on hold).
8. **When does Peer Review "follow up" become owed?** Recommendation: when a report is past
   the reviews-due date; outstanding replies stay "waiting". **Owner (D93): yes, with no
   grace period; the reviewer's due-date override applies when set.**
9. **Who is accountable for the staff review summary?** Recommendation: the lead PD; anyone
   permitted may write it. **Owner (D93): the lead PD, owed only once at least three reports
   are in (the minimum).** This replaces section 5.1's "at least one report received" as the
   point at which it becomes owed; writing earlier stays allowed.
10. **Proposals not yet marked ready are outside the Workbench.** Should the cycle page
    reconcile received, ready, on the agenda and closed? Recommendation: yes, one line.
    **Owner (D93): yes, but show the line only when received and ready differ.**
11. **Mark the phase-list UI plan's "Scored owes a rationale" item superseded** (section
    2.4). Recommendation: yes, with D86 landing on `main`. **Done 2026-12-09:** PR #724 merged
    and replaced the item.
