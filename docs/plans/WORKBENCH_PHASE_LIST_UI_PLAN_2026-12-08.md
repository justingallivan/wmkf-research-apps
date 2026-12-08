---
title: Workbench phase-tab list UI plan (density, colour, type)
domain: workbench
kind: plan
status: draft
summary: "Draft refinement plan for the Workbench phase-tab request list (Initial Assessment first): cut the control band, use status colour, collapse text to four roles, and fix the scope-count and tab-badge mismatches. Owner direction 2026-12-08; not started."
canonical: false
cataloged: 2026-12-08
last_verified: 2026-12-08
owner: product-engineering
related:
  - .impeccable/critique/2026-12-08T22-04-26Z__shared-components-workbench-j27requestlist-js.md
  - DESIGN.md
---

# Workbench phase-tab list UI plan

Status: draft, not started. This refines the list within the current design system (DESIGN.md); it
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
   - Owner decides: keep the line (perhaps reworded, e.g. "Chairs recommendation at the triage
     meeting"), or show an owed step.

## 4. Open owner decisions

1. Approve A–D or pick an order. Suggested: A and C together, then B, then D.
2. F1: should the scope counts follow the tab (recommended)? The alternatives are dropping the
   counts, or moving the scope control beside Program and Cycle.
3. F6: does a Scored request owe a staff step before the triage meeting?
4. Does C's single meta line honour the 2026-12-05 PI/PD decision?

## 5. Not in scope

- Row semantics.
- Filter logic beyond F2 and F5.
- The triage meeting screen itself.
- The other critique findings (F12 row link names, F15 shared button), unless folded in
  deliberately.

## 6. Verify

- Run the unit tests for the J27 list and Workbench components you touched, plus
  `npm run check:types`.
- Run every `npm run` step in `.github/workflows/test.yml` before the PR.
- Re-run `/impeccable critique` on `J27RequestList.js` afterwards to compare against 24/40.
