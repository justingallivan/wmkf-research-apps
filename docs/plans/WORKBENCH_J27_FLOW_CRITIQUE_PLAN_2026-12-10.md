---
title: Workbench J27 flow — fixes from the 2026-12-10 design critique
domain: workbench
kind: plan
status: draft
summary: "Plan for every finding of the 2026-12-10 Impeccable critique of the J27 Workbench flow from All requests through Initial Assessment (25/40). Stage 1, Back returns to the list a request was opened from and the tab is titled by request number, is built and merged (PR #739). Stage 2, a Next link to the next row of the list you came from, is built and merged (PR #742, owner-checked on Production 2026-12-11; saved when a row is about to be opened; ids and phase keys only; owner 2026-12-11: Next lands on the tab a list click would). Stage 3, the Initial Assessment decision panel (decision beside the evidence, per-part Saves shown on change, one page-level unsaved-changes warning, no PD Notes save order, a save date on every part), is built and merged in four PRs (#744, #746, #748 with migration 125, #749; checked on Production 2026-12-11). Then the filter chips and row height, polish, wording and status-once, and minor layout notes. A second critique of the request page's first screen added a focal next-step strip and a title-first header to Stage 6 (built and merged, PR #741). Owner answers 2026-12-10: all findings in scope; Next follows the list; build now; the filter chips, the Overview status card, PD Notes placement and row height may change; per-part Saves that appear on change. Revision 2 after a Codex adversarial review (review record)."
canonical: false
cataloged: 2026-12-10
last_verified: 2026-12-11
owner: product-engineering
related:
  - docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md
  - docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md
  - docs/plans/J27_PD_NOTES_PLAN_2026-12-09.md
  - docs/plans/J27_REQUEST_FIRST_VISIT_OVERVIEW_PLAN_2026-12-09.md
  - DESIGN.md
---

# Workbench J27 flow — fixes from the 2026-12-10 design critique

Status: revision 2 after a Codex adversarial review (section "Review record"). Stage 1 is built and merged (PR #739, 2026-12-10). Stage 6 gained the request page's first screen after a second critique (2026-12-10); its strip and header are built and merged (PR #741, 2026-12-10). Stage 2 is built and merged (PR #742, 2026-12-11) and the owner checked it on Production. Nothing else is built.

## Owner summary

The critique scored the flow 25/40. The list works well as a queue, but the request page
makes a PD hunt for the decision and loses their place afterwards. You chose to fix
everything, starting with keeping your place, and to build now.

| Stage | What changes for a PD | Size |
|---|---|---|
| 1 | Back returns to the same list (cycle, tab, filter, search); the browser tab shows the request number | Merged, PR #739 |
| 2 | "Next →" on the request page opens the next row of the list you came from | Merged, PR #742 |
| 3 | Initial Assessment: your decision sits beside the evidence, a Save that appears only under what you changed, a warning before leaving with unsaved work, and no "save in this order" rule for PD Notes | Largest |
| 4 | Fewer filter chips, search on the phase tabs, shorter rows | Medium |
| 5 | Visual consistency: section switch, headings, keyboard focus, no browser pop-up for Run screen | Small |
| 6 | Wording: status shown once, bands and Dynamics terms explained, plainer errors | Small |
| 7 | Minor: line length, PDF button label, loading placeholder | Small |

Each stage is its own branch and PR (Tier 1: Preview, then your go). Stage 3 changes how
saving behaves on screen, so it gets a contract review before it is built. Owner, 2026-12-11:
Stages 2 and 3 are checked on Production instead of Preview; Stage 3 is four PRs, two of them
Tier 2 (its build plan, "Release").

Owner answers, 2026-12-10: no "Previous" link; advisor ticks keep saving on tick; after the
Codex review, a Save that appears only after a change (one per part) instead of one Save
for everything (mockup reviewed in session).

## Stage 1 — keep my place (built, PR #739)

- J27 list rows (All requests and the phase tabs), the Peer Review follow-up panel's request
  links and Find (the exact-number jump and its results) carry the list's own address,
  with the search that is on screen. The request page keeps it across tab switches, and Back
  rebuilds it through the Workbench's own address reader, so only known list settings
  survive and Back never leaves the Workbench.
- Not covered, and still returning to the Workbench home: the December 2026 Request list,
  direct links, and links from the stage strip or meeting screens.
- The browser tab reads "#1003534 · Request Workbench".

## Stage 2 — Next → (built, PR #742)

Owner, 2026-12-10: Next opens the next row of the list you came from.

- Each order a list draws (after filter, search, scope, closed and test toggles, and
  discipline grouping) gets a random id in that list, and each row link carries it as
  `list`. The list saves the snapshot under that id only when a row is about to be opened
  (pointer down, key down, context menu or click on a row link), not on every render, so typing
  a search cannot push out a snapshot another tab is following (built 2026-12-11; the
  earlier "saves when the list renders" wording would have let a few keystrokes evict
  it). Two tabs, or the same list mounted twice, get different ids. One storage key per
  snapshot, so tabs never rewrite each other's. No extra server read.
- A snapshot holds record ids in order, each row's phase key, the signed-in profile id
  and a timestamp: no search text, names or request numbers. The phase key lets Next land
  on the tab a list click would: an unseen request on its Overview, a seen one on its
  phase (owner, 2026-12-11). Contract: `shared/utils/listSnapshots.js` header. At most
  five snapshots, dropped after a day; a snapshot for another signed-in person is
  ignored.
- The request page header shows "Next →" beside Back when this request is in its snapshot
  and is not last. Next opens the row that was below it in the order you saw, even if this
  request or that one has since left the filter. It does not re-check the filter; the row
  you land on shows its own current state. The link carries the same snapshot id and list
  address, so Back and Next keep working down the list.
- No link when: there is no snapshot id, storage is unusable, the snapshot is gone, or the
  request is last.
- Only the J27 list rows (All requests and the phase tabs) carry a snapshot id. Requests
  opened from the Peer Review follow-up panel, Find or anywhere else show Back but no Next.
- No "Previous" link; Back covers it (owner, 2026-12-10).

## Stage 3 — Initial Assessment decision panel

Build plan: `docs/plans/WORKBENCH_STAGE3_DECISION_PANEL_BUILD_PLAN_2026-12-11.md` (revision 4 after two
Codex reviews, 2026-12-11; four PRs; source line references below re-derived after PRs #741 and #742).
The build plan adds what this design missed: a failed refresh after a save unmounts the editors today,
the strip has no target for three Initial Assessment asks, PD Notes must stay request-scoped, and the
distribution guard mounts only in the legacy layout. Owner, 2026-12-11: a save date on every part (a
new save-date PR with a Postgres ledger) and checks on Production instead of Preview for this stage;
PRs 1 and 3 are Tier 2 and keep Tier 2's other steps (build plan, "Release"). PR 1 (save contract)
is merged (PR #744, 2026-12-11) and checked on Production; PR 2 (leave guard) is merged (PR #746, 2026-12-11) and checked on Production; PR 3 (save dates, migration 125) is merged (PR #748, 2026-12-11) and checked on Production; PR 4 (layout) is merged (PR #749, 2026-12-11) and checked on Production. Stage 3 is complete.

Today the Assessment section stacks: the proposal link, Intake findings, the Field primer,
then the Lead PD recommendation (third card, about 900px down), Scoring and Staff
rationale, 11 advisor checkboxes, Consultant and Board feedback, PD Notes, and the Chairs
recommendation card. It has four ways of saving. [VERIFIED via the Assessment-section render in
`pages/workbench/[requestId].js` (ProposalReadLine, IntakeFindings, FieldPrimer, then AssessmentForm,
ConsultantFeedbackSection, PdNotesPanel, ScoringCard); `AssessmentForm.js:122-148` (TriageRecommendation
first, then Scoring, then AdvisorPicks); `AdvisorPicks.js:45,78`; `PdNotesEditor.js:87`. The 900px is
the critique's measurement at 1397px wide.]

**Layout (desktop, lg and wider):** two columns.

- Left (evidence, scrolls): proposal link, Intake findings, Field primer, Consultant and
  Board feedback.
- Right (sticky "Your decision" panel): the recommendation radios and reason, Staff
  rationale, then PD Notes. Advisor picks sit below it. The Chairs recommendation card,
  where it applies, stays in the left column.
- Narrow screens stack the panel first, then the evidence.
- The strip's "To do: …" becomes a link that scrolls to and focuses the control it names.

**Save appears only after a change** (owner, 2026-12-10, replacing one Save for all).

- Each part (recommendation, Staff rationale with the decline reason, PD Notes) shows
  "Saved Dec 9" under it when nothing has changed. Changing it replaces that line with
  "Save … · Discard · Unsaved changes"; after saving, the line reads "Saved just now".
- The line keeps the same height in every state, so nothing moves when Save appears.
  Screen readers hear "Unsaved changes", and Save comes next in keyboard order.
- Each part still saves on its own, through its own write. They are different stores: the
  recommendation is Postgres working state (`pages/api/workbench/initial-assessment-rationale.js:41-49`,
  mode `recommendation`; lead PD only); the rationale and decline reason go to the Dataverse
  request with the version the form loaded (same route, mode `assessment`,
  `AssessmentForm.js:88-93`). [VERIFIED] Keeping them apart avoids the partial-save and
  replay problems of one combined Save (Codex review, finding 1).
- Advisor ticks keep saving on tick (owner, 2026-12-10). Ticking contacts no one; it puts the
  advisor on the CSO's list in Share Proposals (`AdvisorPicks.js:66`; reason corrected 2026-12-11).

**No save order for PD Notes.** A PD Notes save changes the request's version, so today a
later rationale save is refused and the page says "save any assessment edits before saving
PD Notes" [VERIFIED via `PdNotesEditor.js:87`; `J27_PD_NOTES_PLAN_2026-12-09.md`, "Interaction
with the other editors"]. The server refuses a stale version with HTTP 409 (`lib/services/workbench/assessment-service.js:86-90`,
and a Dataverse 412 is translated to 409 at lines 112-115), but a stale-format check also
uses 409 (`lib/services/workbench/validate-staff-html.js:5-6`), and the route returns only a message.
[VERIFIED via the Codex review; re-read at build.]

Instead:

- The route returns a machine-readable code for a version conflict, distinct from the
  stale-format 409.
- On that code only, the form re-reads the request once. If the status, editability and
  every field this save can overwrite (rationale, reason and "Other" notes) still hold the
  values the form loaded, it saves again on the new version. Otherwise, or on a second
  conflict, it keeps the draft and shows today's conflict message.
- A save that succeeded but whose re-read failed reports "Saved", not an error.
- The "save in this order" hint line is removed.

**Unsaved-changes warning.** Leaving the request (Back, Next, browser history, another
page of the app, closing the browser tab) with any unsaved part asks first. Today only the
narratives card and the distribution panel warn [VERIFIED: among workbench components and
the request page, `beforeunload` appears only in `RequestNarrativesCard.js:105` and
`useDistributionUnsavedChanges.js:39`]. The narratives card's guard owns
`router.beforePopState` and resets it on unmount (`RequestNarrativesCard.js:80-116`), so
copying it into each editor would let one editor switch off another's. Instead the request
page owns one guard and each editor reports whether it has unsaved changes, including
editors that are hidden but kept mounted (`[requestId].js:603-630`). Leaving the request
warns. Switching tabs within the same request depends on whether the editor survives it:

- Editors kept mounted while hidden (the assessment form, the recommendation, PD Notes)
  keep their drafts, so a tab switch does not warn.
- Editors that unmount on a tab switch lose their drafts. The Overview narratives card
  keeps its draft in component state (`RequestNarrativesCard.js:47-52`) and unmounts when
  Overview is left (`[requestId].js:469-472`, `OverviewTab.js:205`), so a tab switch with an
  unsaved narrative still warns, as it does today.

The narratives card moves onto the same guard with that rule. Acceptance case (Codex
re-review): edit a narrative, try to switch to Assessment, and get the warning; choose to
stay, and the exact text is still there.

**PD Notes placement.** Owner, 2026-12-10: PD Notes may move. Today it shows on the Overview
and Initial Assessment phases (`[requestId].js:236-241`, `showPdNotes`). PD Notes appears once, in the
decision panel, on the Initial Assessment section only. Overview shows a one-line excerpt
(or "No notes yet") that opens the Assessment section and focuses the editor. PD Notes
stays independent of the assessment form: any Workbench staff member can edit it (D92), and
it shows even when the rationale editor is off (`[requestId].js:165, 603` gates only the form).
The triage meeting cards are unchanged (D92).

**Contract review before building:**

- the retry rule against the server's version check, including a notes-only change by
  someone else, an unrelated PD Notes save and a stale-format 409;
- a save whose re-read fails;
- the page guard with two unsaved editors, one hidden, against Back, Next, browser history
  and closing the tab, and an unsaved narrative against a tab switch;
- PD Notes for a non-lead staff member and with the rationale editor off.

**Panel clarity follow-up (owner check of #749 on #1003594 and an Impeccable critique, 28/40,
2026-12-11; branch `claude/ia-panel-clarity`, not yet merged):** the recommendation card opens
with the task ("Read the proposal, then recommend…", or "You can change this until a triage
meeting confirms it"), headed "Your recommendation" for the lead and "Lead PD recommendation"
otherwise, and its Save reads "Save recommendation"; the page-level "Your decision" heading is
gone. Beside the card the stage strip hides only when it would repeat it
(`stripRepeatsRecommendation` in `J27StageStrip.js`; a band, another open step, a blocker, a
previous lead or a changed-since-placed line keep it). The Scoring card renders nothing before a
triage meeting (status unset, nothing editable) and during its first load. The proposal's View /
Download links are the first row of the Intake findings card. On Initial Assessment an empty
Consultant and Board feedback section is one "Add Board or consultant feedback" action (Peer
Review → Reports unchanged). Advisors is a card and says ticks save as you click. The triage
chip keeps the list's shared colours (owner, same day).

## Stage 4 — filters and rows

Owner, 2026-12-10: the chips and row height may change.

- Chips on the Initial Assessment tab:
  - "All", "Needs a step (104)" and "Needs attention" stay.
  - Under "Needs a step", a line reads "103 to recommend · 1 rationale".
  - The standings move into one "More" menu, built from the existing standing list
    (`J27_STANDING_KEYS`, which includes Scored), with their counts. A selected standing
    shows in the menu even at zero, so a saved link such as `standing=scored` still matches,
    and the closed toggle stays hidden while a standing is selected, as today.
- The search field from All requests appears on every phase tab.
- The control row keeps its place when "N closed requests hidden" appears or goes.
- Rows: the title and the PI/PD line share one line where the width allows, and the
  status column tightens. Target: about 64px, from about 89px.

## Stage 5 — polish

- The Assessment / Integrity switch uses the grey selected style of the scope control, not
  solid black.
- Card titles on the request page are one size: `text-lg` semibold, a stated density step
  down from DESIGN.md's Title role (1.25–1.5rem), which DESIGN.md allows for operational
  panels. "Scoring" is no longer smaller than "Staff rationale" under it.
- "FIELD PRIMER" loses its uppercase label style.
- The request tabs and the section switch get a visible keyboard focus ring.
- "Run screen" confirms inline, as other consequential actions do, instead of the
  browser's pop-up.

## Stage 6 — wording and status once

Owner, 2026-12-10: the Overview status card may go.

**Request page first screen (added 2026-12-10).** A second Impeccable critique, of the
request page's first screen (25/40; snapshot
`.impeccable/critique/2026-12-11T02-13-41Z__pages-workbench-requestid-js.md`), found it flat
because the next step has the least weight on the page: the strip is `bg-gray-50` on the
`bg-gray-50` canvas (`J27StageStrip.js:55,87`, `Layout.js:193`), and the next-step card
renders last of seven equal cards (`OverviewTab.js:188-215`). Owner answers: build the
strip and the header next, on their own branch and PR; leave the card regrouping for later.

- **The strip is the page's focal point.** White surface; the phase at title weight; "Next:"
  at body size, weight 500-600, with its reason (D94); one dark button that opens the tab
  where the step is done. An amber left edge when the next step is yours, as on the list
  rows (owner), and a quiet strip otherwise. The bottom next-step card folds into the strip,
  so the next step is said once, at the top. Built (PR #741): with no strip (an out-of-scope
  cycle) the card still leads.
- **The header leads with the request.** The title is the heading (semibold, not bold); "#number
  · cycle · program · institution" is the line below; the status chip sits on the heading row.
- **Later, not in that PR:** regroup the Overview into at most four regions (the strip; the
  request as the abstract with a snapshot facts rail; the one-page summary; one "More" group
  for keywords, documents and reviewer counts), snapshot labels at gray-500 weight 500, and
  the 11px status badge (`StatusTab.js:33`) and 10px test badge raised to the 12px floor.

- **Status once:**
  - The strip is the status.
  - On the J27 layout, Overview drops the bottom "Initial assessment pending" card.
  - "Recorded request status: Phase I Pending" moves into a collapsed "Record details"
    section.
- **Plain terms:**
  - "Above the line", "Bubble" and "Below" get a one-line explanation where they first
    appear on the list.
  - "Scored / Not Scored is set when a triage meeting confirms it" becomes "The triage
    meeting sets whether this is scored." (Since the Stage 3 panel clarity follow-up the
    J27 Assessment panel no longer shows this line before a meeting.)
  - "Some facts load as you open tabs." becomes "More detail appears as you open tabs."
- **Your recommendation:** after a decision, "Lead PD recommendation: Save for now" reads
  "Your recommendation before the meeting: Save for now" (or the lead's name when it is not
  yours).
- **Errors:** raw error messages in the assessment form and advisor picks become plain
  sentences with Try again.

## Stage 7 — minor

- Abstract and Executive Summary: at most about 75 characters per line.
- The floating PDF button gets a visible "PDF" label.
- The Workbench landing shows placeholder rows while loading, as the list does.
- (Dropped after the Codex review: the scope count and the listed count have different
  bases, so their difference is not the closed count. The list's existing "N closed requests
  hidden" line, computed from the closed-row rule, stays the one place that says it.)

## Not in this plan

- The triage meeting screen.
- Peer Review and later phases.
- Keyboard shortcuts for Save for now / Triage. They come up again after Stage 3, if the
  panel still needs them.

## Review record

Codex adversarial review, 2026-12-10, of revision 1 and PR #739 (verdict: needs attention).

| Finding | Severity | Resolution |
|---|---|---|
| One combined Save can replay the recommendation and block assessment-only edits | Blocker for Stage 3 | Separate per-part saves that appear on change (owner) |
| The retry compares too few fields; the 409 is ambiguous | Blocker for Stage 3 | Machine-readable conflict code; compare every field the save can overwrite, including notes; retry once |
| A list address does not identify the order a person saw; storage held search text | Stage 2 | Per-render snapshot id, ids only, tied to the signed-in person, capped and aged |
| Per-editor guards can switch each other off; hidden drafts are missed | Stage 3 | One page-level guard fed by every editor |
| Back used the address's lagging search, and long non-Latin searches fell back to the default cycle | PR #739 | Fixed: on-screen search, 4000-character cap, tests |
| Other entry points lacked the address | PR #739 | Follow-up panel and Find carry it; the rest are named as not covered |
| PD Notes nested under the form could vanish | Stage 3 | Kept independent of the form's gate |
| The More menu omitted Scored | Stage 4 | Built from `J27_STANDING_KEYS` |
| Closed count by subtraction is wrong | Stage 7 | Item dropped |
| Card title size differs from DESIGN.md's Title role | Stage 5 | Stated density step down |

Codex re-review, 2026-12-10, of PR #739 at `082b0e472` and revision 2 (verdict: needs
attention).

| Finding | Severity | Resolution |
|---|---|---|
| A tab switch could silently drop an unsaved Overview narrative under the new guard | Blocker for Stage 3 | Tab switches still warn for editors that unmount (above) |
| Back recomputed a default scope | PR #739 | Fixed: the J27 lists record the scope shown |
| A search over 200 characters filtered rows, then vanished on Back | PR #739 | Fixed: search boxes stop at 200 |
| A late exact Find jump used the address from submit time | PR #739 | Fixed: read when it navigates |
| A Find result clicked within the list search's 300 ms debounce carries the previous search | PR #739 | Accepted by the owner |

## Verify

- Each stage: unit tests for the components touched, `npm run check:types`, every
  `npm run` step in `.github/workflows/test.yml`, then a signed-in Preview check by the
  owner.
- After Stage 7: re-run `/impeccable critique` on the same flow and compare against 25/40.
