---
title: Workbench critique Stage 3 — Initial Assessment decision panel, build plan
domain: workbench
kind: plan
status: draft
summary: "Build plan for Stage 3 of the J27 Workbench flow critique (decision beside the evidence, per-part Saves shown on change, one page-level unsaved-changes guard, no PD Notes save order). Revision 2 after a Codex review (gpt-6.3-astra, medium; verdict needs rework: 4 blockers, 7 should-fix, 2 nits, all folded in). Revision 3 adds the owner's decisions: dates on every part (new PR 3, a Postgres save ledger checked against each field's current value) and Production checks. Four PRs: (1) save contract: a same-request refresh never unmounts editors, coded 409s, one guarded automatic retry on a version conflict, distinct outcomes after a confirmed write; (2) one request-page leave guard that asks only about drafts a navigation would destroy, tracks the last committed address, and carries the narratives and distribution guards' messages; (3) save dates; (4) two-column layout, per-part save lines, request-scoped PD Notes in the panel, and a strip target for every Initial Assessment ask."
canonical: false
cataloged: 2026-12-11
last_verified: 2026-12-11
owner: product-engineering
related:
  - docs/plans/WORKBENCH_J27_FLOW_CRITIQUE_PLAN_2026-12-10.md
  - docs/plans/J27_PD_NOTES_PLAN_2026-12-09.md
  - DESIGN.md
---

# Stage 3 build plan — Initial Assessment decision panel

Parent: `docs/plans/WORKBENCH_J27_FLOW_CRITIQUE_PLAN_2026-12-10.md`, section "Stage 3" (design and
owner answers). This plan says how to build it, checked against source on 2026-12-11 after PRs
#741 and #742. Status: revision 3 (the owner's decisions on dates and checking, added after the revision 2 Codex review; section "Review record"); not built.

## What a PD will see

- Initial Assessment → Assessment (wide screens): evidence on the left, a sticky "Your decision"
  panel on the right with the Lead PD recommendation, Staff rationale (with the decline reason
  where it applies), PD Notes, then advisor picks.
- Each part shows Save and Discard only after it changes. No save order.
- Leaving the request, or a tab switch that would throw away an open draft, asks first.
- PD Notes leaves the Overview; the Overview shows a one-line excerpt that opens the editor.
- The strip's button opens the place for every Initial Assessment ask; on that place it focuses
  the control.

## Current state the build depends on

| Fact | Evidence |
|---|---|
| A refresh after any save calls `loadCtx`, whose catch clears the context; `phaseLayout` then turns false and the form, PD Notes and Chairs card unmount, dropping every draft. This is today's behavior, not only the plan's | `[requestId].js:281-307` (catch at 299-305), `:321-329`, `:164-168`, `:603-630` [VERIFIED] |
| The assessment form saves rationale and reason with the version it loaded; Save, the status-change effect and the reconcile hang on `record.version` | `AssessmentForm.js:55-77, 83, 89, 146, 152` [VERIFIED] |
| The PATCH writes only `wmkf_initialassessmentrationale`, `wmkf_declinereason`, `wmkf_denialnotes` | `assessment-service.js:94, 103, 106` (the only `patch.` assignments; one `updateById` at `:112`) [VERIFIED] |
| The service raises three 409s: version mismatch on read, status no longer allows the field, Dataverse 412 on write | `assessment-service.js:87`, `:90`, `:114` [VERIFIED] |
| The format check raises a fourth 409 before the service runs | `lib/services/workbench/validate-staff-html.js:5-6`, called at route `:60` [VERIFIED] |
| The route's one catch sends only `{ error }` | `initial-assessment-rationale.js:85-86` [VERIFIED] |
| After the write the form re-reads and calls `onSaved()` inside the same `try` | `AssessmentForm.js:95-115` [VERIFIED] |
| A hidden "Other" explanation survives a switch back to another reason, but `dirty` ignores it; the recommendation has the same shape | `AssessmentForm.js:55-58`; `TriageRecommendation.js:52-54` [VERIFIED] |
| The recommendation stores `updatedAt`; the rationale and PD Notes reads return no save time | `triage-recommendation-service.js:47`; `assessment-service.js:73-80`; `pd-notes-service.js` `getPdNotes` [VERIFIED] |
| PD Notes already returns `notes_changed` / `stale_format` codes and retries a 412 once on the server | `pd-notes.js:44-47`; `pd-notes-service.js:53-75` [VERIFIED] |
| PD Notes' card creates its own store and GET, keyed by request; the page component itself survives request-to-request navigation | `PdNotesEditor.js:74-87`; `[requestId].js:615-619` [VERIFIED] |
| Router guards that can mount under the request page: the Overview narratives card and the distribution panel (Deliberations tab, `StaffDeliberationsTab` → `DistributionSenderPanel` → `PreSiteDistributionPanel`). The other five `beforePopState` owners in `shared/` (`useScheduledDefaultsUnsavedChanges`, `useReviewerThankYouDefaultsUnsavedChanges`, `useAdminUnsavedChangesGuard`, `useBoardUnsavedChanges`, `AssessmentWorkflow`) mount on other pages only | `rg -l beforePopState shared pages`, then each import chain [VERIFIED 2026-12-11; Codex found no other] |
| Both existing guards capture the address once, when installed, and push it back on a cancelled pop | `RequestNarrativesCard.js:97-104`; `useDistributionUnsavedChanges.js:30-38` [VERIFIED] |
| What a tab address renders depends on legacy aliases, sections, the awardee bookmark and the `#deliberations-writeup` hash | `[requestId].js:184-225` [VERIFIED] |
| The strip looks up its "Open <tab>" target by task key, but on Initial Assessment it is given ask keys (`recommend`, `write-rationale`, `record-drop-reason`, `review-integrity`); only `review-integrity` resolves, so the other three show no button today (a PR #741 gap) | `J27StageStrip.js:29-31, 107-111`; `j27-read-model.js:38-51`; `j27Labels.js:162-165` [VERIFIED] |
| With the rationale editor on, the visible Assessment section's key is `proposal`; `assessment` is the legacy document surface | `[requestId].js:204-216` [VERIFIED] |
| Ticking an advisor contacts no one; the CSO emails them from Share Proposals | `AdvisorPicks.js:12, 66` [VERIFIED; the parent's "ticking emails the CSO" is wrong and is corrected] |

## PR 1 — save contract (no layout change)

1. **Refresh keeps the page.** `refreshPhaseIStatus` gets its own path: a failed same-request
   refresh keeps the current context and editors and reports "Couldn't refresh this request's
   status" with Retry. Only the first load of a route clears the context. A refresh that returns
   404 or 403 (access lost) still clears it, fail-closed. The callback returns whether the
   refresh succeeded.
2. **Coded 409s.** `assessment-service.js` throws `code: 'version_changed'` at `:87` and `:114`,
   `code: 'status_changed'` at `:90`. The route sends `{ error, code }` when present and turns
   the format check's 409 into `code: 'stale_format'` for the assessment mode only.
3. **One guarded retry.** Only when an assessment POST fails with
   `status === 409 && payload.code === 'version_changed'`: re-read once. Compare the re-read with
   the snapshot the form loaded: `status`, `rationaleEditable`, `reasonEditable`, `rationale`,
   `reason`, `notes`. These cover every field the PATCH can write. All equal and a well-formed
   new version: send the frozen payload again with only the version changed, after checking the
   generation still matches. Anything else (a difference, a bad or missing version, a failed
   re-read, a second conflict, a request change meanwhile) keeps the draft and shows the conflict
   message. The existing generation and in-flight guards cover both attempts.
4. **Outcomes after the write**, kept distinct:

   | Outcome | Behavior |
   |---|---|
   | `{ success: true }`, re-read fails | "Saved. Reload to keep editing." The submitted fields count as saved (not dirty); Save stays off until reload |
   | `{ success: true }`, re-read shows someone else's later change | Today's conflict warning, the draft kept |
   | Saved and reconciled, page refresh (step 1) fails | Form shows saved; the page shows its own refresh notice |
   | No receipt (network loss, malformed body) | "Couldn't confirm the save"; the draft kept; Reload to check |
   | A hidden draft that was not submitted | Still unsaved |

   A later refresh failure never replaces an earlier conflict warning.
5. Remove the PD Notes save hint (`PdNotesEditor.js:87`).

Rejected alternative: PD Notes' server-side pattern (send the loaded values; the server compares
and retries a 412). The form's Save gating, status effect and reconcile are built on
`record.version`, so it would be a rewrite, not a smaller change.

Tests: a recommendation save with a dirty rationale and a failing refresh keeps the rationale;
403 on refresh clears the page; service and route codes; retry after a PD Notes save (only the
version moved); no retry for a rationale-only change, a reason-only change, a notes-only change,
a status change, `status_changed`, `stale_format`, a missing or unknown code, or a second
conflict; a real 412 translated to `version_changed` retries; request departure during the
re-read stops the retry; each outcome row above.

## PR 2 — one leave guard for the request page

6. **Registry.** New `shared/components/workbench/useRequestLeaveGuard.js`: a module-level
   registry (the Admin guard is the pattern only; it stays unchanged). An editor reports
   `{ lostWork, message, priority, survives }`, where `survives(destination)` says whether it
   stays mounted for a destination. `lostWork` is any retained draft that leaving would destroy,
   including a hidden "Other" explanation (the separate "can submit" predicate stays in each
   editor). Deselecting Other keeps its text until a save or Discard, as today.
7. **Destination classification.** The page's phase and section resolution (`[requestId].js:184-225`)
   moves into one pure function used for both rendering and the guard. A navigation asks only
   about editors whose `survives` is false for its resolved destination: a different request
   always; on the same request, the rendered phase and section the destination resolves to,
   legacy aliases and the `#deliberations-writeup` hash included. Hash-only changes are covered
   through `hashChangeStart`. Reselecting the current tab never asks. `beforeunload` is always
   installed while any editor has lost work, whatever the destination.
8. **Address and history.** The guard keeps the last committed address and history state,
   updated on every `routeChangeComplete` and `hashChangeComplete`, not the address at install.
   A cancelled Back or Forward restores that address. The behavior for multi-step history moves
   and the effect on forward history is checked in a real browser on Production after PR 2 merges (a known
   limit of Next's `beforePopState`; record what was observed).
9. **One approval.** One destination-specific approval is shared by `beforePopState` and
   `routeChangeStart`, cleared on complete, error or cancel. Cancelling keeps the
   `{ cancelled: true }` error that `selectTab` already ignores (`[requestId].js:344`).
10. **Messages.** One confirm per navigation. The highest-priority message wins: distribution
    recovery and uncertain default changes first (their existing three messages), then the
    single dirty editor's message, then a general one.
11. **Reporters.** Recommendation, assessment form, PD Notes (through the page, PR 4; until then
    the card reports), the Overview narratives card (does not survive leaving Overview), and the
    distribution panel (does not survive leaving Deliberations; keeps its retention reporting and
    its own close and reopen confirms). The narratives card and `useDistributionUnsavedChanges`
    stop installing router handlers in this PR; their in-card reload and close confirms stay.

Tests: two editors with lost work, one hidden, against Back, Next, history, `beforeunload`;
Next to another request with a dirty form asks; a tab switch with only hidden-kept editors dirty
does not ask; reselecting the current tab does not ask; an unsaved narrative against a tab switch
asks, and after Stay the exact text and the address are unchanged; a hidden Other explanation
counts as lost work; distribution recovery plus a dirty assessment shows the recovery message;
Stay, then another navigation, asks again; the legacy `#deliberations-writeup` address.

## PR 3 — save dates (server)

Owner, 2026-12-11: every part shows when it was saved. Only the recommendation records a time
today (`triage-recommendation-service.js:47`); the Staff rationale, the decline reason and PD
Notes are Dataverse fields written by several paths: this panel, the legacy rationale editor
(`initial-assessment-rationale-service.js:47`), the not-scored editor
(`not-scored-reason-service.js`), the triage meeting close (`triage-meeting-service.js`), and
Dynamics itself. [VERIFIED via `rg -l "wmkf_declinereason|wmkf_denialnotes|wmkf_initialassessmentrationale|wmkf_pdnotes" lib`.]

19. **Ledger.** Migration `124_workbench_field_saves.sql` and the manifest: one row per
    `(target_host, request_id, part)`, `part` in `assessment` (rationale, reason and notes
    together, as one save) and `pd-notes`; `saved_at`, `saved_by` (systemuser GUID) and
    `value_hash` (sha256 hex of the saved values in a fixed order). Upsert on each save. Host
    from `DYNAMICS_URL`, as the triage close tables do.
20. **Writers.** `saveAssessment` and `savePdNotes` upsert after the Dataverse PATCH succeeds.
    A ledger failure is logged and never fails the save (the date is then missing).
21. **Readers.** `getAssessment` and `getPdNotes` return `savedAt` only when the row's
    `value_hash` equals the hash of the values just read; otherwise `null`. So a change by any
    other writer (triage close, the legacy editors, Dynamics) shows no date instead of a wrong
    one. A ledger read failure returns `null`.
22. **Line.** "Saved Dec 9" when `savedAt` is present; plain "Saved" when a value exists without
    one (saved before this PR, or changed elsewhere since); nothing extra for an empty value
    ("No recommendation yet", "Not yet written", "No notes yet").
23. **Durable surface.** Atlas page for the table; `check:atlas`, `check:migrations-manifest`;
    applied with `node scripts/apply-migrations.js`.

Tests: upsert after a successful PATCH only; ledger failure keeps the save; hash match shows the
date, a mismatch (another writer) or a missing row shows none; the hash covers every field of a
part (a reason-only change elsewhere drops the date).

## PR 4 — layout, save lines, PD Notes placement, strip targets

12. **Panel and tree.** The request page owns the panel. One wrapper renders in the same tree
    position on every tab, and the editors inside keep their component types and request keys;
    only classes change. On Initial Assessment, section `proposal` (the visible Assessment
    section with the rationale editor on, the Proposal section with it off), it is a grid: `lg`
    evidence column and a 400px panel. Elsewhere it is a plain block and the panel is hidden.
    DOM order puts the panel first (narrow screens stack it first); `lg` places it right.
13. **Panel contents.** `AssessmentForm` stops rendering `TriageRecommendation` and
    `AdvisorPicks`. The panel renders recommendation → assessment form (when the rationale editor
    is on) → PD Notes → advisor picks. Consultant feedback and the Chairs card move to the
    evidence column. Preview read-only and the PD Notes 404 (hidden) behave as today.
14. **PD Notes, request-scoped.** The page creates the store and is the only one that loads:
    once per request, on the first visit to Overview or Initial Assessment. The card becomes
    controlled (no store, no GET of its own). An entry is retired only after a confirmed
    departure from its request (`routeChangeComplete` to another request), never on a cancelled
    navigation; returning to the request loads fresh. A request generation guards late replies
    (A → B → A). The store gains `discard(requestId)` (draft back to `loadedNotes`, editor
    reseeded).
15. **Overview excerpt.** One line: loading, couldn't load, not available (hidden, as today), "No
    notes yet", or the first line of the notes, plus "Unsaved changes" when a draft exists. It
    opens Initial Assessment, section `proposal`, and focuses the editor once it has rendered.
16. **Save line.** Under each part, with a reserved height that fits wrapped controls. Order:
    clean shows the saved state ("No recommendation yet" stays as it is for an empty
    recommendation); dirty shows "Unsaved changes · Save · Discard", Save next in tab order,
    announced politely; after a save, "Saved just now". Dates from PR 3.
17. **Sticky panel.** `lg:sticky lg:top-4` with `lg:max-h-[calc(100vh-2rem)]` and its own
    scroll (the shell header is in normal flow, `Layout.js:201`, so the inset is from the
    viewport top). Static below `lg`. Checked with long content in both editors, keyboard
    navigation, 200% zoom and a short desktop window.
18. **Strip targets.** A map from ask key to place and control: `recommend` → Initial
    Assessment `proposal`, the recommendation radios; `write-rationale` and `record-drop-reason`
    → the same section, the rationale editor or reason select; `review-integrity` →
    `integrity`. From another place the button opens it; on the place it reads "Go to …" and
    scrolls to and focuses the control once it is ready. A control that is read-only, loading or
    absent gets the scroll without focus.

Tests: draft, switch tab, return: same text, same undo history, one mount and one GET per
editor; PD Notes in the panel for a non-lead staff member and with the rationale editor off;
GET counts and a delayed reply across A → B → A; a cancelled departure keeps the draft; the
excerpt's states and focus; Discard restores each part including hidden fields; all four strip
keys from Overview, Assessment and Integrity.

## Owner decisions (2026-12-11)

1. **Save dates:** every part shows its date (PR 3). Where a date cannot be known (saved before
   PR 3, or changed outside the Workbench since), the line says "Saved" without one.
2. **Where to check:** Production, as for Stage 2. Each PR merges after its CI passes and the
   owner checks it on Production; Tier 1 "Preview, then go" is waived by the owner for this
   stage. PR 2's history behavior (step 8) is observed on Production.

## Not in this plan

- Advisor ticks keep saving on tick: ticking contacts no one; it puts the advisor on the CSO's
  list in Share Proposals (owner, 2026-12-10; reason corrected, `AdvisorPicks.js:66`).
- The triage meeting cards and their PD Notes editor are unchanged (D92).
- Other request-page editors (Staff visit assessment, meeting roster, reviewers, integrity) do
  not report to the guard in this stage.

## Verify

Each PR: the tests above, `npm run check:types`, every `npm run` step in
`.github/workflows/test.yml`, then the owner's check on Production with real rich-text
editing, browser history, concurrent saves and a failed refresh.

## Review record

Codex review of revision 1, 2026-12-11 (`gpt-6.3-astra`, medium effort; verdict: needs rework).
Each finding was checked against source before acceptance.

| # | Finding | Severity | Resolution |
|---|---|---|---|
| 1 | A failed refresh after a save unmounts every decision editor and drops drafts (`[requestId].js:299-305`; true today) | Blocker | Step 1 |
| 2 | A guard that captures the address at install can restore a stale one after an allowed tab switch | Blocker | Step 8 |
| 3 | "Same request" is not the same as "editor survives" (aliases, sections, hash, reload) | Blocker | Steps 6-7 |
| 4 | A page-owned PD Notes store outlives its request: drafts can come back, loads can double | Blocker | Step 14 |
| 5 | Post-write outcomes need separating; a confirmed write must not read as unsaved | Should-fix | Step 4 |
| 6 | The retry needs exact boundaries (the field comparison itself covers the PATCH) | Should-fix | Step 3 |
| 7 | `dirty` misses a hidden Other explanation | Should-fix | Step 6 |
| 8 | Guard merge must keep distribution recovery messages, one approval, the cancelled-error contract | Should-fix | Steps 9-11 |
| 9 | The strip cannot target three of four Initial Assessment ask keys (a #741 gap) | Should-fix | Step 18 |
| 10 | The Assessment destination differs with the rationale editor on or off | Should-fix | Steps 12, 15 |
| 11 | Production checking contradicts the parent's Preview rule | Should-fix | Owner decision 2 (Production, 2026-12-11) |
| 12 | Stable position needs stable types and keys; sticky inset unspecified | Nit | Steps 12, 17 |
| 13 | Inventory count, empty-recommendation state, the advisor rationale | Nit | Current-state table, step 16, "Not in this plan" |
