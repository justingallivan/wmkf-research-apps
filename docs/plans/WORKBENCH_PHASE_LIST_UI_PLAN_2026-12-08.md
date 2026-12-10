---
title: Workbench phase-tab list UI plan (density, colour, type)
domain: workbench
kind: plan
status: active
summary: "Approved refinement plan for the Workbench phase-tab request list (Initial Assessment first): cut the control band, use status colour, collapse text to four roles, and fix the scope-count and tab-badge mismatches. Owner decisions 2026-12-08 (section 4): build D first, then A and C, then B; part D merged to main 2026-12-09 (PR #724); A and the PI/PD line of C merged with ask model PR 2 (#729, 2026-12-09; section 8); chip colour merged (#730, D90; section 9); the rest of B built 2026-12-10 on branch claude/j27-phase-list-part-b (section 10); the rest of C not started."
canonical: false
cataloged: 2026-12-08
last_verified: 2026-12-10
owner: product-engineering
related:
  - .impeccable/critique/2026-12-08T22-04-26Z__shared-components-workbench-j27requestlist-js.md
  - DESIGN.md
---

# Workbench phase-tab list UI plan

Status: approved 2026-12-08 (decisions in section 4). Part D merged to main
2026-12-09 (PR #724, section 7). Part A and C's PI/PD line are built in ask model PR 2
(#729, merged 2026-12-09; section 8); chip colour (B, revised) merged in #730 (section 9); the rest of C and of B are not started. The J27 PD ask model
(`J27_PD_ASK_MODEL_2026-12-08.md`) will later rebuild part D's internals; #724 is the interim fix (owner, 2026-12-09). This refines the list within the current design system (DESIGN.md); it
is not a new look. It is a runtime UI change, so build it on a branch (Tier 1+ per
`docs/CAMPAIGN_RELEASE_AND_DATAVERSE_TEST_STRATEGY.md`). The page needs a login, so the owner checks
it locally or on a Preview deploy.

## 1. Evidence

- **Critique, 2026-12-08:** two-pass (design review plus detector), scored 24/40 with 0 P0, 3 P1,
  10 P2 and 4 P3 findings. Saved at
  `.impeccable/critique/2026-12-08T22-04-26Z__shared-components-workbench-j27requestlist-js.md`.
  The F-numbers below refer to it. The detector found nothing, but it only scans the source
  statically. The review worked from an owner screenshot taken before the "Recommended Invite"
  label change.
- **Owner's view, 2026-12-08:** there is too much on the screen, essentially no colour to guide the
  eye, and text is presented in too many different ways.
- **Text-style inventory** [VERIFIED via grep of `J27RequestList.js`, `ScopeSegment.js` and
  `WorkbenchViewsNav.js`]:
  - Sizes: `text-xs`, `text-sm`, `text-base`, plus a larger bold request number.
  - Weights: `font-medium`, `font-semibold`.
  - Greys: 500, 600, 700 and 900.
  - Also underlines and an all-caps badge.
  - The only colour on the list is the amber tab badge and the yellow TEST tag (screenshot).

## 2. Surfaces

- `shared/components/workbench/J27RequestList.js`: the control band, filter chips, summary line
  and rows.
- `shared/components/workbench/ScopeSegment.js`: the scope segmented control.
- `shared/components/workbench/WorkbenchViewsNav.js`: the tab badge.
- `shared/components/workbench/WorkbenchShell.js`: the description line and the scope count source.
- `shared/config/j27Labels.js` and `shared/utils/j27CycleRows.js`: labels, row derivation and
  filters.

The same list renders on the other phase tabs. Check Peer Review and All requests after each change.

## 3. Proposed work

The owner approves this before work starts. It can be taken one part at a time.

### A. Less on screen (F3, F5, F9, F14, F16)

1. On phase tabs, remove the phase description sentence and the "Scope" label.
2. On Initial Assessment only, replace the triage card with a single solid-ink "Open triage
   meeting" button at the right end of the control row.
3. Hide standing chips whose count is zero.
4. Combine the closed and test toggles:
   - Fold "Show closed" and "Hide test requests" into the count line, as one pattern in one tense.
     For example: "7 requests · 4 closed hidden, Show · 3 test shown, Hide".
   - Put that line on the control row.
   - Target: the first row starts within about 240px (DESIGN.md's Content-First Queue Rule).
5. While a standing chip is selected, disable or hide the closed toggle. Today it toggles with no
   effect (F5).

### B. Colour that guides the eye (F8, F11, F17)

1. **Amber** means a staff step is owed: a thin left edge on the row plus an amber standing tag.
   This matches what the amber tab badge already means.
2. **Green** means a settled outcome, such as Recommended Invite.
3. **Neutral grey** means waiting.
4. Selected chips and scope get a light grey fill with ink text or border. Solid ink is used only
   for the primary action.
5. Status tags become small rounded-md tags, so they stop looking like the clickable filter pills.
   Tags keep their text, so colour is never the only signal (DESIGN.md rule).

### C. One way of presenting text (F4, F13)

Four roles, used everywhere on the list:

- **Title:** request number and title on one line, 14px semibold. This replaces the large bold
  number.
- **Body:** 14px, gray-700.
- **Meta:** 12px, gray-500. Organization, PI and PD go on one line as labelled fields spaced apart,
  with **no "·" separators** (owner decision 2026-12-05). Rows go from four lines to two.
- **Tag:** 12px medium.

### D. Counts that agree (owner chose these three P1s on 2026-12-08)

1. **F1, scope counts.** On phase tabs, compute "Assigned to me (N)" and "All in program (M)" from
   the loaded phase rows, on the same open/test basis as the list.
   - The shell takes `myCount` from the selected cycle [VERIFIED via `WorkbenchShell.js:229`].
   - It then adds the caller's shown test rows [VERIFIED via `WorkbenchShell.js:264`].
   - The server counts it once per cycle, with set-aside rows excluded [VERIFIED via
     `lib/services/workbench/dashboard-service.js:250-255`]. So it is cycle-wide, not per phase.
   - "All in program" has no count today.
2. **F2, tab badge.**
   - The badge counts the phase's rows whose line starts "Next:" [VERIFIED via
     `j27CycleRows.js:244-248`]. It renders as a bare number [VERIFIED via
     `WorkbenchViewsNav.js:151-155`].
   - Fix: give it an accessible label and tooltip ("3 need a staff step"), plus a matching "Needs a
     step" filter, or make the badge link to that filter.
3. **F6, the idle line on Scored rows. Owner question open.**
   - Scored rows show "Nothing is waiting on staff right now" unless
     `j27ChairsRecommendationEnabled()` is true.
   - That function needs `CHAIRS_RECOMMENDATION_ENABLED === 'on'` plus the rationale and isolation
     flags [VERIFIED via `lib/utils/j27-integrity-readiness.js:7-8`]. It feeds `features` [VERIFIED
     via `lib/services/workbench/j27-read-model-inputs.js:153`], which gates the task at
     `j27-read-model.js:275` (cited by the critique, not reread).
   - The Production value is not checked [ASSUMED unknown].
   - The final close writes the Chairs values itself (Session 717 handoff), so the idle line may be
     correct.
   - **Owner decision 2026-12-08 (settled after discussion):** there is no fixed number of triage
     meetings, and proposals fall out by attrition (the PD recommends Triage before a meeting, or the
     meeting moves them Below). Nothing may get lost:
     - *Going into every meeting:* each open proposal, Scored or not, needs its lead PD's Save for
       now / Triage recommendation. A Scored proposal in Initial Assessment without one owes
       `record-scoring` ("Recommend Save for now or Triage"): amber, counted in the badge.
     - *Dropped at a meeting:* always has a reason; the meeting refuses a move Below without one
       [VERIFIED via `triage-meeting-service.js:357`], and the close writes it.
     - *Recommended Invite:* owes the rationale, unchanged from Session 717 (D83 (18b)).
     - Otherwise a Scored row shows the grey "Waiting for the next triage meeting" line instead of the idle line; on the request page it waits for a full basis,
       as idle does.
   - Two rejected drafts, both built and reverted the same day: "every Scored proposal without a
     rationale owes one", then "Scored + Save without a rationale owes one". Both asked PDs for
     rationales on proposals likely to drop (see commit `48ea25677`, which narrowed the task per
     D83 (18b)).
   - Related owner decision: a "Solid not spectacular" triage reason with no
     explanation (owner wording 2026-12-09, first proposed as "Good but not great"; PR #725, merged 2026-12-09, offered once the Dataverse option exists), so a meeting of about 75 proposals does not need typed reasons (built separately).

## 4. Open owner decisions

Answered by the owner on 2026-12-08:

1. **Order:** D first, then A and C together, then B.
2. **F1:** the scope counts follow the tab. "Assigned to me (N)" and "All in program (M)" count
   the loaded phase rows on the list's open/test basis. The cycle-wide `myCount` stays only for
   choosing the opening scope (`WorkbenchShell.js:229-231`), so a tab never jumps to "All" just
   because none of the caller's requests are in that phase.
3. **F6:** a Scored proposal owes its lead PD's recommendation before each meeting, not a
   rationale (see D.3 above); otherwise a grey waiting line.
4. **PI/PD:** C's single labelled meta line is approved. It supersedes the 2026-12-05 "one line
   each" layout. That decision's purpose holds: no "·" or other separator characters, only
   labels and spacing.

## 4a. Build finding (2026-12-08)

Only the selected scope's rows are loaded: `scope=my` filters on the server
(`lib/services/workbench/dashboard-service.js:396`). So "All in program" cannot be counted while
"Assigned to me" is selected without a second, heavier load. Owner decision: "Assigned to me (N)"
always follows the tab; "All in program (M)" carries a count only while it is selected.

## 5. Not in scope

- Row semantics, except the F6 recommendation step (D.3).
- Filter logic beyond F2 and F5.
- The triage meeting screen itself.
- The other critique findings (F12 row link names, F15 shared button), unless folded in
  deliberately.

## 6. Verify

- Run the unit tests for the J27 list and Workbench components you touched, plus
  `npm run check:types`.
- Run every `npm run` step in `.github/workflows/test.yml` before the PR.
- Re-run `/impeccable critique` on `J27RequestList.js` afterwards to compare against 24/40.

## 7. Part D as built (PR #724, merged 2026-12-09)

- **F1:** `J27RequestList.js` counts the scope from the tab's rows (test filter applied; closed rows
  only with Show closed) and passes `allCount` to `ScopeSegment.js`. All requests keeps the shell's
  cycle-wide count. No count shows on a phase tab before its rows load.
- **F2:** the tab badge has a tooltip and screen-reader text ("3 need a staff step"). The
  "Needs a step" filter is not built. Owner, 2026-12-09: build it in part A, matched to the ask
  model's personal badge (only what the viewer can act on here).
- **F6:** `j27-read-model.js` raises `record-scoring` for a Scored request still in Initial
  Assessment with no lead PD recommendation (after a successful read, and only where the editor can
  show). A Scored row with nothing owed shows the grey wait line `triage-meeting-pending`
  (`j27Labels.js`) instead of the idle line. `record-rationale` is unchanged. When the
  recommendation read fails, a row a triage meeting still places (unscored, or Scored in Initial
  Assessment) shows no line, on the list and the request page, because nothing backs "nothing
  owed": the failed read makes the stage basis `degraded` (owner, 2026-12-09; PR
  #726, merged 2026-12-09, replacing the list-only guard added before #724 merged).
- The scope count ignores Show closed while a standing chip is selected, as the list does.
- Verified: `npm run test:ci`, `npm run build`, every check step in `.github/workflows/test.yml`.
  `npm run lint` is red locally only from the untracked `outputs/j27-staff-release` worktree;
  the changed files lint clean.

## 8. Part A and C's PI/PD line as built (ask model PR 2, #729, merged 2026-12-09)

- **A.1:** phase tabs drop the description sentence; the "Scope" label is screen-reader only there (`ScopeSegment.js` `showLabel`). All requests keeps both.
- **A.2:** the triage card is replaced by one solid-ink "Open triage meeting" button at the right end of the control row.
- **A.3:** a chip with a zero count is hidden; a selected one stays, so an empty filter link still says so.
- **A.4:** the closed toggle folds into the count line on the control row. The wording follows the existing test-request toggle rather than the plan's example: "N closed requests hidden" reveals them, "Hide closed requests" hides them. The test toggle itself is unchanged: it is shared by every staff list.
- **A.5:** while a chip is selected the closed control is not offered.
- **F2:** "Needs a step" is built, using the ask model's personal badge rule.
- **C (part):** PI and PD on one labelled line, spaced apart, with no separator. The title line and the text roles are not changed.
- **Not measured:** the 240px target for the first row.

## 9. Chip colour (owner, 2026-12-09, D90; merged 2026-12-09, #730)

Revises part B items 1–3. Chips are coloured by where the request is heading, on every phase
tab and on the request page strip:

| Colour | Means | Chips |
|---|---|---|
| Green | Moving on | Save for now, Above the line, Scored, Recommended Invite, Invited; Awaiting replies, In review, Sufficient coverage; Before or After presentation; Group or Leadership review; Awarded |
| Red (rose) | Out or done | Triage, Below, Not Scored, Recommended Do Not Invite, Not Invited, Offramped, Not awarded |
| Yellow | Needs work or undecided | No recommendation yet, Bubble, Status not recognised; No active candidates, Candidates not yet invited; Not scheduled, Presentation time not confirmed; Draft Writeup |
| Grey | Otherwise | Withdrawn and other closed statuses, an unreadable standing, the phase-name fallback |

- One map: `J27_CHIP_TONE_CLASS` in `shared/utils/j27AskView.js`. The ask chips carry `tone`;
  the other tabs' chips use `chipToneKey` in `shared/utils/j27CycleRows.js`. This replaces the
  Request list's reviewer-stage colours (rose, amber, blue, indigo, green) on the J27 tabs.
- Rose rather than the error red, so "out" does not read as "failed".
- Chips keep their words, so colour is never the only signal.
- The Initial Assessment row drops "Recommend Save or Triage" (and "Pat Lee: recommend")
  under a yellow "No recommendation yet" chip. The line stays when the step is blocked here or
  needs help. The request page strip keeps the full sentence.
- Still to do from part B: the amber left edge, the selected-chip fill, and rounded-md status
  tags. Built 2026-12-10 (section 10).

## 10. Rest of part B as built (2026-12-10, branch `claude/j27-phase-list-part-b`)

- **B.1 amber edge:** a 4px amber left edge on a row that counts in its tab's amber badge
  (`tabCounts`): the ask view's `counted` on Initial Assessment, a "Next:" line on the other
  tabs. A row whose step is the viewer's but cannot be recorded here keeps its amber text and
  gets no edge, because the badge does not count it (D87 (2)). Drawn as an inset shadow: the
  list's `divide-gray-200` would recolour a left border.
- **B.4 selected fill:** a selected standing chip is a mid-grey fill (`bg-gray-200`, owner 2026-12-10) with an ink border and
  ink text. `ScopeSegment` follows it (owner-approved for every list), which also changes the scope control on the other
  staff lists that share it (Request list, Reviewer follow-up, Staff Deliberations,
  Awardees). The solid-ink "Open triage meeting" button is the one solid control left.
- **B.5 status tags:** the list's standing, band and phase chips are `rounded-md` and
  slightly smaller, so they no longer look like the filter pills. They now match the request
  page strip, which already used `rounded-md px-2 py-0.5` (`J27StageStrip.js`).
- **Owner, 2026-12-10:** the grey selected style applies on every list that shares
  `ScopeSegment`; a step that is the viewer's but cannot be recorded here keeps amber text
  and no edge.

