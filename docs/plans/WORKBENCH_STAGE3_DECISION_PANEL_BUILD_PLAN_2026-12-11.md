---
title: Workbench critique Stage 3 — Initial Assessment decision panel, build plan
domain: workbench
kind: plan
status: draft
summary: "Build plan for Stage 3 of the J27 Workbench flow critique (decision beside the evidence, per-part Saves shown on change, one page-level unsaved-changes guard, no PD Notes save order). Three PRs: (1) the assessment save contract: machine-readable 409 codes, one automatic retry on a version conflict, and 'Saved' when the write succeeded but the follow-up failed; (2) one request-page guard that the decision editors, the Overview narratives card and the distribution email panel all report into; (3) the two-column layout, per-part save lines and PD Notes placement. Checked against source on 2026-12-11 after PRs #741 and #742. Open owner question: save dates where only the recommendation records one."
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

Parent: `docs/plans/WORKBENCH_J27_FLOW_CRITIQUE_PLAN_2026-12-10.md`, section "Stage 3". That
section is the design and holds the owner's answers. This plan says how to build it, checked
against source on 2026-12-11 (after PRs #741 and #742). Status: draft, for Codex review.

## What a PD will see

- On Initial Assessment → Assessment (wide screens), the evidence is on the left and a
  sticky "Your decision" panel on the right: Lead PD recommendation, Staff rationale (with the
  decline reason where it applies), PD Notes, then advisor picks.
- Each part shows its own Save only after it changes, with Discard. Nothing has to be saved in
  any order.
- Leaving the request (Back, Next, history, another app page, closing the tab) with unsaved
  work asks first.
- PD Notes leaves the Overview; the Overview shows a one-line excerpt that opens the editor.

## Current state the build depends on

| Fact | Evidence |
|---|---|
| The assessment form saves rationale and reason with the version it loaded; Save, the status-change effect and the post-save reconcile all hang on `record.version` | `AssessmentForm.js:55-58, 62-77, 81-119, 146, 152` [VERIFIED] |
| The server raises three different 409s: version mismatch on read, status no longer allows the field, and Dataverse 412 on write | `assessment-service.js:87`, `:90`, `:114` [VERIFIED] |
| A fourth 409 comes from the format check before the service runs | `lib/services/workbench/validate-staff-html.js:5-6` [VERIFIED; the parent plan cites a non-existent `lib/utils/validate-staff-html.js`] |
| The route sends only `{ error }` for every service error, so the client cannot tell them apart | `pages/api/workbench/initial-assessment-rationale.js:86` [VERIFIED] |
| After a successful write the form re-reads and calls `onSaved()` inside the same `try`; a failure there shows as a save error and drops the version | `AssessmentForm.js:95-115` [VERIFIED] |
| The recommendation is Postgres working state with its own save and a stored `updatedAt` | `TriageRecommendation.js:56-78`; `triage-recommendation-service.js:47` [VERIFIED] |
| The rationale and PD Notes are Dataverse fields; neither read returns a save time | `assessment-service.js:73-80`; `pd-notes-service.js` `getPdNotes` [VERIFIED] |
| PD Notes already uses a machine-readable conflict code (`notes_changed`, and `stale_format` for the format 409) and retries an unrelated 412 once on the server | `pages/api/workbench/pd-notes.js:44-47`; `pd-notes-service.js:53-75` [VERIFIED] |
| The "save in this order" hint | `PdNotesEditor.js:87` [VERIFIED] |
| PD Notes shows on Overview and every Initial Assessment section, mounted on first visit and hidden after | `[requestId].js:237-241, 615-619` [VERIFIED] |
| The form, consultant feedback, PD Notes and Chairs card render after the tab switch, outside the tab branch | `[requestId].js:603-630` [VERIFIED] |
| The form is keyed by request, so Next to another request drops its drafts today without a warning | `[requestId].js:605` and PR #742 [VERIFIED] |
| Request-page guards that own `router.beforePopState`: the Overview narratives card and the distribution email panel (Deliberations tab, `StaffDeliberationsTab` → `DistributionSenderPanel` → `PreSiteDistributionPanel`). The four other owners in `shared/` (`useScheduledDefaultsUnsavedChanges`, `useReviewerThankYouDefaultsUnsavedChanges`, `useAdminUnsavedChangesGuard`, `useBoardUnsavedChanges`, plus `AssessmentWorkflow`) mount only on other pages | `rg -l beforePopState shared pages`, then the import chain of each [VERIFIED 2026-12-11] |
| The strip's "Open <tab>" button hides when the viewer is already on the target | `J27StageStrip.js:49-58` [VERIFIED] |

## PR 1 — save contract (no layout change)

Server:

1. `assessment-service.js` throws `ServiceHttpError` with `code`: `version_changed` at `:87` and
   `:114`; `status_changed` at `:90`.
2. The route's catch sends `{ error, code }` when the error has a code, and the format check's
   409 is sent as `code: 'stale_format'` (as `pd-notes.js:44-47` does).

Client (`AssessmentForm.js`):

3. On `version_changed` only (an allowlist of one code), re-read once. Retry the same POST on the
   new version only if the re-read has the same `status`, `rationaleEditable` and
   `reasonEditable` as the form loaded, and the same `rationale`, `reason` and `notes`.
   All three fields are compared, even ones this save does not send, so a notes-only change by
   someone else stops the retry. A second `version_changed`, any difference, or a failed
   re-read keeps the draft and shows today's conflict message. `status_changed` and
   `stale_format` never retry.
4. Once the POST has succeeded, a failure in the re-read or in `onSaved()` shows "Saved. Reload
   to keep editing." and keeps the version cleared so Save stays off until reload; never an
   error.
5. Remove the PD Notes save hint (`PdNotesEditor.js:87`).

Rejected alternative: PD Notes' server-side pattern (the client sends the values it loaded and
the server compares and retries a 412). It would remove the client retry, but the form's Save
gating, status-change effect and reconcile are all built on `record.version`, so it is a
rewrite of the form, not a smaller change.

Tests: service codes; route passes codes; retry succeeds after an unrelated PD Notes save
(only the version moved); no retry after a notes-only change by someone else, a status
change, `status_changed`, `stale_format` or a second conflict; "Saved" when the re-read fails
and when `onSaved()` throws.

## PR 2 — one leave guard for the request page

6. New `shared/components/workbench/useRequestLeaveGuard.js`: a module-level registry, as in
   `useAdminUnsavedChangesGuard.js` (which stays unchanged). Each editor calls
   `useReportUnsaved(dirty, { message, unmountsOnTabSwitch })`. One set of handlers is
   installed while anything is dirty: `beforeunload`, `routeChangeStart`, and
   `beforePopState`, restoring the page with `pushState` on cancel, as both current guards do.
7. Leaving means the destination's path or request id differs from the current one. A
   same-request navigation (a tab or section switch, which is a shallow push) asks only when an
   editor with `unmountsOnTabSwitch` is dirty. One confirm per navigation, with the single dirty
   editor's message or a general one when several are dirty.
8. Reporters: the recommendation, the assessment form, PD Notes (through the page; see 11), the
   Overview narratives card (`unmountsOnTabSwitch`) and the distribution panel (its three
   messages, `unmountsOnTabSwitch`). The narratives card and `useDistributionUnsavedChanges`
   stop installing their own handlers.

Tests: two dirty editors, one hidden, against Back, Next, history and `beforeunload`; Next to
another request with a dirty form asks; a tab switch with only hidden-kept editors dirty does
not ask; an unsaved narrative against a tab switch asks, and after "stay" the exact text is
still there; a distribution draft keeps its own messages.

## PR 3 — layout, save lines, PD Notes placement

9. The request page owns the panel. One wrapper renders in the same tree position on every tab:
   on Initial Assessment → Assessment it is a grid (`lg`: evidence column plus a 400px
   panel), elsewhere a plain block. The panel column holds the hidden-kept editors, so they
   never remount on a tab switch. DOM order puts the panel first (narrow screens stack it
   first); `lg` places it on the right.
10. `AssessmentForm` stops rendering `TriageRecommendation` and `AdvisorPicks`; the page panel
    renders recommendation → assessment form → PD Notes → advisor picks. Consultant feedback
    and the Chairs card move to the evidence column.
11. The page holds the one `usePdNotesStore()` and loads on the first visit to Overview or
    Initial Assessment. The editor shows only in the panel, even when the rationale editor is
    off. The Overview shows a one-line excerpt (or "No notes yet", or "Unsaved changes" when a
    draft exists) that opens the Assessment section and focuses the editor. The store gains
    `discard(requestId)` (draft back to `loadedNotes`, editor reseeded).
12. A shared save line under each part, fixed height. Clean shows "Saved" (dated where a date
    exists, see the owner question). Dirty shows "Unsaved changes · Save · Discard" with Save
    next in tab order, announced politely. After a save it reads "Saved just now".
13. Sticky panel: `lg:sticky` with `max-h-[calc(100vh-<header>)]` and its own scroll, so a panel
    taller than the window can still reach its bottom; static below `lg`.
14. On the target tab, the strip's "To do" line becomes a button that scrolls to and focuses
    the control it names; elsewhere the existing "Open <tab>" button stays.

Tests: draft, switch tab, return, and the draft is still there (no remount); PD Notes shows in
the panel for a non-lead staff member and with the rationale editor off; the Overview excerpt
opens and focuses the editor; Discard restores each part; the save line keeps its height.

## Owner question (blocks PR 3 only)

Only the recommendation records when it was saved. The rationale and PD Notes are single
Dataverse fields with no save time. Recommended: "Saved Dec 9" where a date exists
(recommendation), plain "Saved" elsewhere. The alternative, recording save times for the two
Dataverse fields, needs new storage and is not proposed.

## Not in this plan

- Advisor ticks keep saving on tick (owner, 2026-12-10).
- The triage meeting cards and their PD Notes editor are unchanged (D92).
- Other request-page editors (Staff visit assessment, meeting roster, reviewers, integrity)
  do not report to the guard in this stage.

## Verify

Each PR: unit tests above, `npm run check:types`, every `npm run` step in
`.github/workflows/test.yml`, then the owner's check on Production (owner choice for Stage 2,
2026-12-11) or Preview if asked.
