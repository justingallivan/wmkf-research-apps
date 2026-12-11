---
title: Workbench J27 flow — fixes from the 2026-12-10 design critique
domain: workbench
kind: plan
status: draft
summary: "Plan for every finding of the 2026-12-10 Impeccable critique of the J27 Workbench flow from All requests through Initial Assessment (25/40). Stage 1, Back returns to the list a request was opened from and the tab is titled by request number, is built (PR #739). Then a Next link to the next row of the list you came from, the Initial Assessment decision panel (decision beside the evidence, one Save, unsaved-changes warning, no PD Notes save order), the filter chips and row height, polish, wording and status-once, and minor layout notes. Owner answers 2026-12-10: all findings in scope; Next follows the list; build now; the filter chips, the Overview status card, PD Notes placement and row height may change. Draft for owner review."
canonical: false
cataloged: 2026-12-10
last_verified: 2026-12-10
owner: product-engineering
related:
  - docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md
  - docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md
  - docs/plans/J27_PD_NOTES_PLAN_2026-12-09.md
  - docs/plans/J27_REQUEST_FIRST_VISIT_OVERVIEW_PLAN_2026-12-09.md
  - DESIGN.md
---

# Workbench J27 flow — fixes from the 2026-12-10 design critique

Status: draft for owner review. Stage 1 is built (PR #739, not merged). Nothing else is built.

## Owner summary

The critique scored the flow 25/40. The list works well as a queue, but the request page
makes a PD hunt for the decision and loses their place afterwards. You chose to fix
everything, starting with keeping your place, and to build now.

| Stage | What changes for a PD | Size |
|---|---|---|
| 1 | Back returns to the same list (cycle, tab, filter, search); the browser tab shows the request number | Built, PR #739 |
| 2 | "Next →" on the request page opens the next row of the list you came from | Small |
| 3 | Initial Assessment: your decision sits beside the evidence, one Save, a warning before leaving with unsaved work, and no "save in this order" rule for PD Notes | Largest |
| 4 | Fewer filter chips, search on the phase tabs, shorter rows | Medium |
| 5 | Visual consistency: section switch, headings, keyboard focus, no browser pop-up for Run screen | Small |
| 6 | Wording: status shown once, bands and Dynamics terms explained, plainer errors | Small |
| 7 | Minor: line length, PDF button label, loading placeholder, count explanation | Small |

Each stage is its own branch and PR (Tier 1: Preview, then your go). Stage 3 changes how
saving works, so it gets a contract review before it is built.

**Questions for you are marked "Owner:" in the stages below. Each has a recommendation; say
"as recommended" to accept them all.**

## Stage 1 — keep my place (built, PR #739)

- List rows carry the list's own address. The request page keeps it across tab switches,
  and Back rebuilds it through the Workbench's own address reader, so only known list
  settings survive and Back never leaves the Workbench.
- The browser tab reads "#1003534 · Request Workbench".

## Stage 2 — Next →

Owner, 2026-12-10: Next opens the next row of the list you came from.

- When the list renders, it records the order of the rows on screen (after filter, search,
  scope and closed toggle), keyed by the list's address, in browser storage. No extra
  server read.
- The request page header shows "Next: #1003541 →" beside Back when this request is in that
  stored order and is not last. The link keeps the same list address, so Back and Next keep
  working down the list.
- A request you just finished may drop out of the filter (for example, out of "Needs a
  step"). Next still uses the order you saw, so it opens the row that was below it.
- No link when: the request was not opened from a list, storage is unusable, the stored
  order is more than a day old, or the request is last.
- Owner: should the header also show "Previous"? Recommendation: no; Back covers it.

## Stage 3 — Initial Assessment decision panel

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
  rationale, one Save, then PD Notes. Advisor picks sit below it.
- Narrow screens stack the panel first, then the evidence.
- The strip's "To do: …" becomes a link that scrolls to and focuses the control it names.

**One Save.** The recommendation and the Staff rationale (with the decline reason) save
together.

- They are two different writes today: the recommendation is Postgres working state
  (`pages/api/workbench/initial-assessment-rationale.js:41-49`, mode `recommendation`); the
  rationale and decline reason go to the Dataverse request (same route, mode `assessment`, with
  the version the form loaded, `AssessmentForm.js:88-93`). [VERIFIED]
- The single Save runs them in order and reports each: "Recommendation saved. Rationale
  saved." If one fails, it says which, and keeps that draft.
- Advisor ticks keep saving on tick, because ticking emails the CSO. Owner: keep that?
  Recommendation: yes.
- PD Notes keeps its own Save in the panel: it is a shared note, not part of your
  decision.

**No save order for PD Notes.** A PD Notes save changes the request's version, so today a
later rationale save is refused and the page says "save any assessment edits before saving
PD Notes" [VERIFIED via `PdNotesEditor.js:87`; `J27_PD_NOTES_PLAN_2026-12-09.md`, "Interaction
with the other editors"]. How the server reports that refusal (status and body) is [ASSUMED]
until the contract review traces it. Instead, when a rationale save is refused for a version change, the form
re-reads the request. If the rationale and reason on the server are still what the form
loaded, it saves again on the new version. If they changed, it shows today's conflict
message. The hint line is removed.

**Unsaved-changes warning.** Leaving the page or the request (Back, Next, another tab of the
app, closing the browser tab) with an unsaved recommendation, rationale or PD Notes draft
asks first, as the narratives card does today [VERIFIED: among workbench components and the
request page, `beforeunload` appears only in `RequestNarrativesCard.js:105` and
`useDistributionUnsavedChanges.js:39`].

**PD Notes placement.** Owner, 2026-12-10: PD Notes may move. Today it shows on the Overview
and Initial Assessment phases (`[requestId].js:237`, `showPdNotes`). PD Notes appears once, in the
decision panel, on the Initial Assessment section only. Overview shows a one-line excerpt
that links to it. The triage meeting cards are unchanged (D92).

**Contract review before building:**

- the two-write Save and what each partial outcome shows;
- the retry rule, against the server's version check;
- the warning's coverage of hidden-but-mounted drafts.

## Stage 4 — filters and rows

Owner, 2026-12-10: the chips and row height may change.

- Chips on the Initial Assessment tab:
  - "All", "Needs a step (104)" and "Needs attention" stay.
  - Under "Needs a step", a line reads "103 to recommend · 1 rationale".
  - The standings (No recommendation yet, Save for now, Triage, Recommended Invite,
    Rationale needed) move into one "More" menu, which shows the chosen standing when one
    is selected.
- The search field from All requests appears on every phase tab.
- The control row keeps its place when "N closed requests hidden" appears or goes.
- Rows: the title and the PI/PD line share one line where the width allows, and the
  status column tightens. Target: about 64px, from about 89px.

## Stage 5 — polish

- The Assessment / Integrity switch uses the grey selected style of the scope control, not
  solid black.
- Card titles are one size (`text-base`, semibold). "Scoring" is no longer smaller than
  "Staff rationale" under it.
- "FIELD PRIMER" loses its uppercase label style.
- The request tabs and the section switch get a visible keyboard focus ring.
- "Run screen" confirms inline, as other consequential actions do, instead of the
  browser's pop-up.

## Stage 6 — wording and status once

Owner, 2026-12-10: the Overview status card may go.

- **Status once:**
  - The strip is the status.
  - On the J27 layout, Overview drops the bottom "Initial assessment pending" card.
  - "Recorded request status: Phase I Pending" moves into a collapsed "Record details"
    section.
- **Plain terms:**
  - "Above the line", "Bubble" and "Below" get a one-line explanation where they first
    appear on the list.
  - "Scored / Not Scored is set when a triage meeting confirms it" becomes "The triage
    meeting sets whether this is scored."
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
- Scope counts: "Assigned to me (144)" against 138 listed gets "6 closed hidden" beside the
  count.

## Not in this plan

- The triage meeting screen.
- Peer Review and later phases.
- Keyboard shortcuts for Save for now / Triage. They come up again after Stage 3, if the
  panel still needs them.

## Verify

- Each stage: unit tests for the components touched, `npm run check:types`, every
  `npm run` step in `.github/workflows/test.yml`, then a signed-in Preview check by the
  owner.
- After Stage 7: re-run `/impeccable critique` on the same flow and compare against 25/40.
