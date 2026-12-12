---
title: Workbench critique Stage 3 — Initial Assessment decision panel, build plan
domain: workbench
kind: plan
status: complete
summary: "Complete: PRs 1-4 merged and checked on Production (PR #744, #746, #748, #749, 2026-12-11). Build plan for Stage 3 of the J27 Workbench flow critique (decision beside the evidence, per-part Saves shown on change, one page-level unsaved-changes guard, no PD Notes save order, a save date on every part). Revision 4 after two Codex reviews (gpt-6.3-astra, medium; every finding checked against source and folded in). Four PRs: (1) save contract, Tier 2: a same-request refresh never unmounts editors, coded 409s, one guarded retry on a version conflict, distinct post-write outcomes, one hidden-text policy; (2) one request-page leave guard, Tier 1, in both layouts, asking only about drafts a navigation would destroy; (3) save dates, Tier 2: a Postgres ledger (migration 125) whose date shows only while the field still holds the Workbench-saved content; (4) layout, save lines, request-scoped PD Notes and an actionable strip sentence for every Initial Assessment ask, Tier 1. Owner: dates on every part; checks on Production."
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
#741 and #742. Status: revision 4 after the second Codex review (section "Review record"). PR 1 is
merged (PR #744, merge `aa5ed2f25`, 2026-12-11) and checked on Production; PR 2 is merged (PR #746,
merge `7cffa2e6d`, 2026-12-11) and checked on Production; PR 3 is merged (PR #748, merge `843612859`,
2026-12-11; migration 125 applied to Production first) and checked on Production; PR 4 is merged (PR #749,
merge `6c5892eee`, 2026-12-11) and checked on Production. Stage 3 is complete.

## What a PD will see

- Initial Assessment → Assessment (wide screens): evidence on the left, a sticky "Your decision"
  panel on the right with the Lead PD recommendation, Staff rationale (with the decline reason
  where it applies), PD Notes, then advisor picks.
- Each part shows Save and Discard only after it changes. No save order.
- Leaving the request, or a tab switch that would throw away an open draft, asks first.
- PD Notes leaves the Overview; the Overview shows a one-line excerpt that opens the editor.
- The strip's button opens the place for every Initial Assessment ask; on that place it focuses
  the control.
- Revised after the owner's check (2026-12-11, branch `claude/ia-panel-clarity`, not yet merged):
  no "Your decision" heading; the recommendation card states the task; the strip, the empty
  pre-meeting Scoring card and the empty feedback section step aside on this section. Detail:
  the critique plan, "Panel clarity follow-up".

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
| Router guards that can mount under the request page: the Overview narratives card (both layouts, `OverviewTab.js:184, 205`) and the distribution panel, which mounts only in the legacy layout: the phase layout renders the Deliberations tab in `presentation` mode, which returns before the panel (`[requestId].js:554`; `StaffDeliberationsTab.js:246, 1603, 1874`). The decision editors need the phase layout, so distribution and a decision draft never coexist; narratives and distribution can (legacy). The other five `beforePopState` owners in `shared/` (`useScheduledDefaultsUnsavedChanges`, `useReviewerThankYouDefaultsUnsavedChanges`, `useAdminUnsavedChangesGuard`, `useBoardUnsavedChanges`, `AssessmentWorkflow`) mount on other pages only | `rg -l beforePopState shared pages`, then each import chain [VERIFIED 2026-12-11; Codex found no other] |
| The rationale editor, the recommendation and advisor picks are all off together when `rationaleFieldReady()` is false: one prop gates the form that contains them, and the recommendation route itself 404s | `[requestId].js:165, 603, 651`; `initial-assessment-rationale.js:28` [VERIFIED] |
| A failed `loadCtx` keeps only the message, not the HTTP status | `[requestId].js:290, 299-305` [VERIFIED] |
| `requestJson` accepts any parsed 2xx body; the form never checks the receipt | `api-request.js:180-192`; `AssessmentForm.js:88-95` [VERIFIED by Codex; read at build] |
| The form's status-change effect reloads when `dirty` is false, so a hidden Other explanation is reloaded away | `AssessmentForm.js:62-77` [VERIFIED] |
| Next's history entries carry a random key, not a position, so a cancelled multi-step Back cannot be reversed exactly | `node_modules/next/dist/shared/lib/router/router.js:481, 540` [VERIFIED] |
| Both existing guards capture the address once, when installed, and push it back on a cancelled pop | `RequestNarrativesCard.js:97-104`; `useDistributionUnsavedChanges.js:30-38` [VERIFIED] |
| What a tab address renders depends on legacy aliases, sections, the awardee bookmark and the `#deliberations-writeup` hash | `[requestId].js:184-225` [VERIFIED] |
| The strip looks up its "Open <tab>" target by task key, but on Initial Assessment it is given ask keys (`recommend`, `write-rationale`, `record-drop-reason`, `review-integrity`); only `review-integrity` resolves, so the other three show no button today (a PR #741 gap) | `J27StageStrip.js:29-31, 107-111`; `j27-read-model.js:38-51`; `j27Labels.js:162-165` [VERIFIED] |
| With the rationale editor on, the visible Assessment section's key is `proposal`; `assessment` is the legacy document surface | `[requestId].js:204-216` [VERIFIED] |
| Ticking an advisor contacts no one; the CSO emails them from Share Proposals | `AdvisorPicks.js:12, 66` [VERIFIED; the parent's "ticking emails the CSO" is wrong and is corrected] |

## PR 1 — save contract (no layout change)

Merged: PR #744 (merge `aa5ed2f25`, 2026-12-11). Built by Codex (`gpt-6.3-astra`, medium), reviewed
by Claude. Checked on Production the same day: PD Notes then rationale saved through one guarded
retry (409, re-read, 200) on test request #1003517; a recommendation save kept an unsaved PD Notes
draft; recommendation Other text survived a reason switch. The Not Scored Other path in the
assessment form is covered by unit tests only (no Not Scored request this cycle).

1. **Refresh keeps the page.** `loadCtx` keeps the HTTP status of a failure.
   `refreshPhaseIStatus` gets its own path: a transient failure (network, 5xx, malformed body)
   keeps the current context and editors and shows "Couldn't refresh this request's status" with
   Retry. Only the first load of a route clears the context. An authoritative refusal (401, 403,
   404) clears it, fail-closed, and the guard's reporters for that request are dropped with it.
   A successful refresh that changes admission, lead or status applies, as today; if it removes
   an editor that held lost work, the page says so ("This request changed; your unsaved text
   could not be kept") rather than dropping it silently. Both success and failure check the load
   generation. The callback returns whether the refresh succeeded.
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
   message. The existing generation and in-flight guards cover both attempts; the generation is
   also bumped by the status-change effect and on unmount, so a pending retry stops when its
   editing context is gone. Exactly two POSTs at most.
4. **Outcomes after the write**, kept distinct:

   | Outcome | Behavior |
   |---|---|
   | `{ success: true }`, re-read fails | "Saved. Reload to keep editing." Only the submitted fields count as saved; unsubmitted hidden text stays unsaved; Save stays off until reload |
   | `{ success: true }`, valid re-read shows someone else's later change | Today's conflict warning; the draft stays visible even if the new status hides its field (read-only "Your unsaved text" box with Copy) |
   | Saved and reconciled, page refresh (step 1) fails | Form shows saved; the page shows its own refresh notice |
   | No receipt, or a 2xx body that is not `{ success: true }` (network loss, `{}`, `null`) | "Couldn't confirm the save"; the draft kept; Reload to check |
   | A hidden draft that was not submitted | Still unsaved |

   A later refresh failure never replaces an earlier conflict warning. The service's no-op path
   (`assessment-service.js:109`, values already saved) returns `{ success: true, changed: false }`
   so PR 3 can skip the ledger.
5. **Hidden text, one policy for both editors.** Each editor has three predicates: `canSubmit`
   (what Save sends), `lostWork` (anything leaving or a reload would destroy, including a hidden
   Other explanation) and the submitted fields of the last save. Deselecting Other keeps its text
   until Discard or a save of that part with a different reason (then it is deliberately
   abandoned and cleared). The status-change effect, every automatic reload and the
   recommendation's post-save reset (`TriageRecommendation.js:69-70`) use `lostWork`, never
   `dirty`, before replacing a draft.
6. Remove the PD Notes save hint (`PdNotesEditor.js:87`).

Rejected alternative: PD Notes' server-side pattern (send the loaded values; the server compares
and retries a 412). The form's Save gating, status effect and reconcile are built on
`record.version`, so it would be a rewrite, not a smaller change.

Tests: a recommendation save with a dirty rationale and a failing refresh keeps the rationale;
403 on refresh clears the page; service and route codes; retry after a PD Notes save (only the
version moved); no retry for a rationale-only change, a reason-only change, a notes-only change,
a status change, `status_changed`, `stale_format`, a missing or unknown code, or a second
conflict; a real 412 translated to `version_changed` retries; request departure during the
re-read stops the retry; each outcome row above; `{}` and `{ success: false }` receipts; a
hidden Other explanation survives a status change from another save (Codex sequence: saved
non-Other reason, choose Other and type, switch back, another action refreshes status).

## PR 2 — one leave guard for the request page

Merged: PR #746 (merge `7cffa2e6d`, 2026-12-11). Built by Codex (`gpt-6.3-astra`, medium), reviewed
by Claude. Checked on Production the same day on #1003594 (prompt answered Stay through a page
stub; the guard code ran unchanged): a same-request tab switch and Back within the request do not
ask; Back to the list, Next and leaving Overview with an unsaved narrative ask once, and Stay keeps
the address, page and text; reload raises the browser's leave prompt. Deviation accepted: Overview
and Deliberations render exclusively, so narratives and distribution are never open together; the
combined priority is tested in a harness and at the registry level.

7. **Registry.** New `shared/components/workbench/useRequestLeaveGuard.js`: a module-level
   registry (the Admin guard is the pattern only; it stays unchanged). An editor reports
   `{ lostWork, message, priority, survives }`, where `survives(destination)` says whether it
   stays mounted for a destination and `lostWork` is the predicate from PR 1. One page-owned
   installation reads the reporters synchronously. It runs in both layouts (narratives and
   distribution can both be open in the legacy layout).
8. **Destination classification.** The page's phase and section resolution (`[requestId].js:184-225`)
   moves into one pure function used for both rendering and the guard. A navigation asks only
   about editors whose `survives` is false for its resolved destination: a different request
   always; on the same request, the active tab the destination resolves to (layout, phase,
   section, legacy aliases and the `#deliberations-writeup` hash). Hash-only changes are covered
   through `hashChangeStart`. Reselecting the current tab never asks. `beforeunload` is always
   installed while any editor has lost work, whatever the destination. Request identity is the
   lower-cased GUID everywhere: the guard, the context effect and the editors' React keys (today
   keys and the context effect use the raw route id, `[requestId].js:319, 605`), so a case-only change neither remounts
   nor asks.
9. **Address and history.** The guard keeps the last committed address and history state,
   set when it installs and updated on every `routeChangeComplete` and `hashChangeComplete`. A
   cancelled Back or Forward pushes that address and state back, as both existing guards do.
   Accepted limit: Next's history entries carry no position (current-state table), so a
   cancelled Back loses the forward entries and a multi-step jump cannot be undone exactly; the
   page and address always match afterwards. Observed and recorded on Production after PR 2
   merges [ASSUMED until then].
10. **One approval.** One destination-specific approval is shared by `beforePopState`,
   `routeChangeStart` and `hashChangeStart`, cleared on complete, error, cancel, or when another
   navigation starts. Cancelling keeps the
   `{ cancelled: true }` error that `selectTab` already ignores (`[requestId].js:344`).
11. **Messages.** One confirm per navigation. The highest-priority message wins: distribution
    recovery and uncertain default changes first (their existing messages), then the single
    editor's message, then a general one. Only the legacy layout can combine distribution with
    another editor (narratives).
12. **Reporters.** Recommendation, assessment form, PD Notes (through the page, PR 4; until then
    the card reports), the Overview narratives card (does not survive leaving Overview), and the
    legacy distribution panel (does not survive leaving Deliberations; keeps its retention
    reporting, `StaffDeliberationsTab.js:1874-1897`, and its own close and reopen confirms). The
    narratives card and `useDistributionUnsavedChanges` stop installing router handlers in the
    same commit that installs the registry (their cleanups reset the shared `beforePopState`);
    their in-card reload and close confirms stay.

Tests: two editors with lost work, one hidden, against Back, Next, history, `beforeunload`;
Next to another request with a dirty form asks; a tab switch with only hidden-kept editors dirty
does not ask; reselecting the current tab does not ask; an unsaved narrative against a tab switch
asks, and after Stay the exact text and the address are unchanged; a hidden Other explanation
counts as lost work; on a legacy request, distribution recovery plus a dirty narrative shows the
recovery message, and the message order is also tested at the registry level; Stay, then
another navigation, asks again; an approved hash navigation and a cancelled one; repeated
Back/Forward; a case-only GUID change; the legacy `#deliberations-writeup` address.

## PR 3 — save dates (server)

Merged: PR #748 (merge `843612859`, 2026-12-11) after migration 125 was applied to the Production
database (only pending file; tracker row, six columns, primary key and both checks verified
read-only). Built by Codex (`gpt-6.3-astra`, medium), reviewed by Claude (fix: the panel's PD
Notes card still confirms an empty save). Checked on Production on test request #1003517: plain
"Saved" before the first ledger save, "Saved Dec 11" on the rationale and PD Notes after saving and
after a reload, two ledger rows and no text stored. One unexplained "Staff rationale is
unavailable." (the route's admission 404) on a first load of #1003594 did not recur in three
watched reloads.

Owner, 2026-12-11: every part shows when it was saved. Only the recommendation records a time
today (`triage-recommendation-service.js:47`); the Staff rationale, the decline reason and PD
Notes are Dataverse fields written by several paths: this panel, the legacy rationale editor
(`initial-assessment-rationale-service.js:47`), the not-scored editor
(`not-scored-reason-service.js`), the triage meeting close (`triage-meeting-service.js`), and
Dynamics itself. [VERIFIED via `rg -l "wmkf_declinereason|wmkf_denialnotes|wmkf_initialassessmentrationale|wmkf_pdnotes" lib`.]

**What the date means** (stated, not implied): the date of the latest Workbench save whose
content the field still holds. It is not proof of the latest change by anyone: if another
writer changes the text and later restores exactly the Workbench's text, the old date shows
again. The assessment part (rationale, reason and Other notes) has one date: a reason-only save
dates the part. PD Notes saved from a triage meeting card date PD Notes too (shared endpoint);
the meeting card's screen is unchanged.

13. **Ledger.** `lib/db/migrations/125_workbench_field_saves.sql` (124 went to the board directory,
    PR #747; check again at build), additive `CREATE TABLE IF NOT EXISTS`, following migration 121: `target_host TEXT`,
    `request_id UUID`, `part TEXT CHECK (part IN ('assessment','pd-notes'))`, `saved_at
    TIMESTAMPTZ`, `saved_by UUID` (the acting systemuser), `value_hash TEXT CHECK (~
    '^[0-9a-f]{64}$')`, primary key `(target_host, request_id, part)`, a table comment. No staff
    text is stored. Kept as long as the request (no purge job; one row per part).
14. **Hash.** `assessment`: sha256 of the canonical tuple `[rationale trimmed or null, reason as
    a number or null, notes exactly as stored or null]`, built from the server's pre-write row
    overlaid with the normalized PATCH, and on read from the row read. `pd-notes`: the existing
    `hashNotes`. The notes concurrency fingerprint stays independent of the ledger.
15. **Writers.** `saveAssessment` and `savePdNotes` upsert only after a PATCH that changed
    something (not on the no-op path), with `saved_at = now()` taken after the PATCH and
    `ON CONFLICT … DO UPDATE … WHERE workbench_field_saves.saved_at <= EXCLUDED.saved_at`, so a
    late upsert cannot replace a newer one. The whole ledger step (host, hash, SQL) is its own
    failure boundary, outside the 412 retry; a failure is logged without staff text and never
    fails the save. Accepted limit: if that upsert fails, an older row for the same content can
    still show its older date.
16. **Readers.** `getAssessment` and `getPdNotes` return `savedAt` only when the row's
    `value_hash` equals the hash of the values just read; otherwise `null`, and `null` on any
    ledger read failure. The PD Notes POST returns `savedAt` too, and `usePdNotesStore` keeps it
    on load and save (today it drops extra properties, `usePdNotesStore.js:76-82, 117-119`).
17. **Line.** "Saved Dec 9" when `savedAt` is present; plain "Saved" when a value exists without
    one (saved before this PR, or changed elsewhere since); nothing extra for an empty value
    ("No recommendation yet", "Not yet written", "No notes yet").
18. **Durable surface.** The manifest regenerated by its generator (`npm run prebuild`) and
    committed; the table documented in `docs/atlas/postgres-infra-tables.md` (host isolation,
    access through the two services only, failure behavior, `saved_by` meaning) and the date's
    meaning added to the request-field ownership in `docs/atlas/dataverse-akoya-request.md`;
    `check:atlas`, `check:migrations-manifest`, `check:fact-consistency`. The fresh-install path
    is checked. Applied to the Production database with `node scripts/apply-migrations.js`
    before PR 3 merges (the code tolerates the table being absent: reads and writes fail soft);
    the tracker row and schema are verified before dates are called working.

Tests: upsert after a changing PATCH only, not on the no-op path; ledger failure keeps the save
and returns `savedAt: null`; a late upsert does not replace a newer row; hash match shows the
date, a mismatch (another writer) or a missing row shows none; a partial assessment PATCH
hashes the full tuple; the route-to-store path keeps `savedAt` for PD Notes; a missing table.

## PR 4 — layout, save lines, PD Notes placement, strip targets

Merged: PR #749 (merge `6c5892eee`, 2026-12-11). Built by Codex (`gpt-6.3-astra`, medium), reviewed
by Claude. Deviation accepted: step 26 reads `j27.input.recommendationHistory.lead`
(`j27-read-model-inputs.js:180, 187`), not `band`, because a meeting placement can override the
band and Above includes unreviewed requests. PD Notes now show in the panel on Initial Assessment's
Assessment section and as the Overview line, not under Integrity. Checked on Production the same day
at 1397px on #1003594 and #1003534 (no saves): the Overview line shows the recommendation or "No
decision recorded"; the Overview PD Notes line opens the panel with focus in PD Notes; the panel is
a 400px sticky column with no horizontal overflow; the strip's recommend sentence opens the panel and
focuses the first choice. Not checked by an agent: the narrow (stacked) layout and 200% zoom (the
browser tool could not resize the window), and the sticky panel on a request whose evidence column
is longer than the panel (both checked requests were shorter, so the panel scrolled with the page).
The panel's height is capped to the window, so with every part shown the advisors are reached by
scrolling inside the panel.

19. **Panel and tree.** The request page owns the panel. One wrapper renders in the same tree
    position on every tab, and the editors inside keep their component types and request keys;
    only classes change. On Initial Assessment, section `proposal` (the visible Assessment
    section with the rationale editor on, the Proposal section with it off), it is a grid: `lg`
    evidence column and a 400px panel. Elsewhere it is a plain block and the panel is hidden.
    DOM order puts the panel first (narrow screens stack it first); `lg` places it right.
20. **Panel contents.** `AssessmentForm` stops rendering `TriageRecommendation` and
    `AdvisorPicks`. The panel renders recommendation → assessment form → PD Notes → advisor
    picks. Consultant feedback and the Chairs card move to the evidence column. Who sees what,
    unchanged from today except PD Notes' place:

    | Part | Rationale editor on | Rationale editor off (`rationaleFieldReady()` false) | Preview read-only |
    |---|---|---|---|
    | Recommendation | Lead PD edits; others read | Not shown (its route 404s) | Read-only (gains the `previewReadOnly` prop it lacks today) |
    | Staff rationale and reason | Lead PD or superuser edits the rationale; staff edit the reason where it applies | Not shown | Read-only (rationale via `canManage`, reason fields disabled) |
    | PD Notes | Any Workbench staff | Shown (independent, D92); a 404 hides it as today | Read-only |
    | Advisor picks | As today (their own server read-only flag) | Not shown, as today | As today |
21. **PD Notes, request-scoped.** The page creates the store and is the only one that loads:
    once per request, on the first visit to Overview or Initial Assessment, and only from the
    `idle` state (an effect keyed on the request id and the entry's status, not on the whole
    store object, which changes on every mutation). The card becomes controlled (no store, no
    GET of its own). An entry is removed with `dismiss()` only after a confirmed departure
    (`routeChangeComplete` to another request), never on a cancelled navigation; returning loads
    fresh. `reconcile()` stays the meeting's. A request generation guards late replies
    (A → B → A). The store gains `discard(requestId)`: refused while saving; it bumps the entry's
    generation so a pending load cannot land on it, resets the draft to `loadedNotes` and
    reseeds the editor; a conflicted entry keeps its conflict (Load their version stays the way
    out).
22. **Overview excerpt.** One line: loading, couldn't load, not available (hidden, as today), "No
    notes yet", or the first line of the notes, plus "Unsaved changes" when a draft exists. It
    opens Initial Assessment, section `proposal`, and focuses the editor once it has rendered.
23. **Save line.** Under each part, one fixed height in every state (clean, dirty, saving,
    error, saved), measured in a test, wide enough that the controls do not wrap at the panel's
    400px. Order:
    clean shows the saved state ("No recommendation yet" stays as it is for an empty
    recommendation); dirty shows "Unsaved changes · Save · Discard", Save next in tab order,
    announced politely; after a save, "Saved just now". Dates from PR 3.
24. **Sticky panel.** `lg:sticky lg:top-4` with `lg:max-h-[calc(100vh-2rem)]` and its own
    scroll (the shell header is in normal flow, `Layout.js:201`, so the inset is from the
    viewport top). Static below `lg`. Checked with long content in both editors, keyboard
    navigation, 200% zoom and a short desktop window.
25. **Strip targets.** A map from ask key to place and control: `recommend` → Initial
    Assessment `proposal`, the recommendation radios; `write-rationale` → the same section, the
    rationale editor; `record-drop-reason` → the reason select; `review-integrity` →
    `integrity`. The headline sentence itself becomes the action (the parent's "To do" link):
    from another place it opens the place; on the place it scrolls to and focuses the control.
    The page passes the ask key through `selectTab` and holds one pending focus request, which
    runs when the control mounts and is cancelled by any other navigation. A control that is
    read-only, loading or absent gets the scroll without focus. When the Integrity section is not
    available to the viewer, `review-integrity` has no action (the sentence stays text). The
    separate "Open <tab>" button is removed for these four keys.
26. **Overview "Saved staff work" line** (owner, 2026-12-11). Before a triage meeting records a
    decision, the Initial Assessment line reads "No decision recorded" even when the lead PD has
    recommended (`J27Overview.js:57-66` reads only `wmkf_phaseistatus`). While the status is still
    open and a recommendation exists, it shows the recommendation, for example "Recommended Triage:
    Feasibility · waiting for the triage meeting" or "Recommended Save for now · waiting for the
    triage meeting", from the same J27 facts the strip uses (the `band` input,
    `j27-obligations.js`); with no recommendation it stays "No decision recorded"; a recorded
    decision shows as today; a failed read of the recommendation shows "No decision recorded".

Tests: draft, switch tab, return: same text, same undo history, one mount and one GET per
editor on ordinary tab switches (a deliberate reload or status change may read again); PD Notes in the panel for a non-lead staff member and with the rationale editor off;
GET counts and a delayed reply across A → B → A; a cancelled departure keeps the draft; the
excerpt's states and focus; Discard restores each part including hidden fields; Discard during
a pending load and during a save; Strict Mode double effects; all four strip keys from Overview,
Assessment and Integrity, with a slow editor mount and with Integrity unavailable; keyboard
from each editor to its Save and Discard; focus visible after scrolling inside the panel; the
Overview line for no recommendation, Save for now, Triage with a reason, Triage with Other, a
recorded decision, and a failed recommendation read.

## Owner decisions (2026-12-11)

1. **Save dates:** every part shows its date (PR 3), meaning the latest Workbench save whose
   content the field still holds (PR 3, "What the date means"). Where a date cannot be known
   (saved before PR 3, or changed outside the Workbench since), the line says "Saved" without
   one.
2. **Where to check:** Production, as for Stage 2, instead of Preview.

## Release

`main` deploys to Production. Tiers per `docs/CAMPAIGN_RELEASE_AND_DATAVERSE_TEST_STRATEGY.md`:

| PR | Tier | Why |
|---|---|---|
| 1 save contract | 2 | Changes a Dataverse write path's contract and retry |
| 2 leave guard | 1 | Client navigation only |
| 3 save dates | 2 | Migration and new durable state |
| 4 layout | 1 | Client layout; no new contract |

Each PR, in order: its own branch; characterization tests of today's behavior before changing
it (Tier 2); the tests above and CI green; for PR 3, migration 125 applied to the Production
database and verified; the last-known-good Production deployment and the rollback step (Vercel
promote of that deployment; PR 3's table is additive and can stay) recorded in the PR; the
owner's explicit go; merge; the owner's check on Production. The owner's Production choice
stands in for the Tier 2 "integrated preview or local deployment" step; everything else in
Tier 2 applies.

## Not in this plan

- Advisor ticks keep saving on tick: ticking contacts no one; it puts the advisor on the CSO's
  list in Share Proposals (owner, 2026-12-10; reason corrected, `AdvisorPicks.js:66`).
- The triage meeting cards and their PD Notes editor are unchanged (D92).
- Other request-page editors (Staff visit assessment, meeting roster, reviewers, integrity) do
  not report to the guard in this stage.

## Verify

Each PR: the tests above, `npm run check:types`, every `npm run` step in
`.github/workflows/test.yml`, then the sequence in "Release", ending with the owner's check on
Production with real rich-text editing, browser history, concurrent saves and a failed
refresh.

## Review record

Codex review of revision 1, 2026-12-11 (`gpt-6.3-astra`, medium effort; verdict: needs rework).
Each finding was checked against source before acceptance.

| # | Finding | Severity | Resolution |
|---|---|---|---|
| 1 | A failed refresh after a save unmounts every decision editor and drops drafts (`[requestId].js:299-305`; true today) | Blocker | Step 1 |
| 2 | A guard that captures the address at install can restore a stale one after an allowed tab switch | Blocker | Step 9 |
| 3 | "Same request" is not the same as "editor survives" (aliases, sections, hash, reload) | Blocker | Steps 7-8 |
| 4 | A page-owned PD Notes store outlives its request: drafts can come back, loads can double | Blocker | Step 21 |
| 5 | Post-write outcomes need separating; a confirmed write must not read as unsaved | Should-fix | Step 4 |
| 6 | The retry needs exact boundaries (the field comparison itself covers the PATCH) | Should-fix | Step 3 |
| 7 | `dirty` misses a hidden Other explanation | Should-fix | Steps 5, 7 |
| 8 | Guard merge must keep distribution recovery messages, one approval, the cancelled-error contract | Should-fix | Steps 10-12 |
| 9 | The strip cannot target three of four Initial Assessment ask keys (a #741 gap) | Should-fix | Step 25 |
| 10 | The Assessment destination differs with the rationale editor on or off | Should-fix | Steps 19, 22 |
| 11 | Production checking contradicts the parent's Preview rule | Should-fix | Owner decision 2 (Production, 2026-12-11) |
| 12 | Stable position needs stable types and keys; sticky inset unspecified | Nit | Steps 19, 24 |
| 13 | Inventory count, empty-recommendation state, the advisor rationale | Nit | Current-state table, step 23, "Not in this plan" |

Codex re-review of revision 3, 2026-12-11 (`gpt-6.3-astra`, medium; verdict: needs rework; it
confirmed the retry comparison covers every PATCH field and found no other router guard under
the page). Findings checked against source; all accepted.

| # | Finding | Severity | Resolution (revision 4) |
|---|---|---|---|
| 1 | A status refresh reloads away a hidden Other explanation (`AssessmentForm.js:62-77`); the hidden-text policy was inconsistent | Blocker | Step 5 |
| 2 | Distribution mounts only in the legacy layout (`StaffDeliberationsTab.js:246, 1603`), not beside the decision panel | Blocker | Current-state table; steps 7, 11, 12 and their tests |
| 3 | A value hash cannot prove the latest save; late upserts could reorder | Blocker | "What the date means"; steps 14-16 |
| 4 | Migration and Dataverse-write PRs are Tier 2; merge and check order contradicted | Blocker | "Release" |
| 5 | Refresh must keep the HTTP status and handle 401 and eligibility changes | Should-fix | Step 1 |
| 6 | History restore, hash approval, initial address, GUID case in keys | Should-fix | Steps 8-10 |
| 7 | Receipt validation; conflicting text hidden by a new status; the no-op path | Should-fix | Steps 3-4 |
| 8 | Ledger hash tuple, ordering, failure boundary, `savedAt` dropped by the store | Should-fix | Steps 14-16 |
| 9 | Store load and Discard mechanics | Should-fix | Step 21 |
| 10 | Strip focus needs the ask key, deferred focus, Integrity unavailable; the parent wants the sentence actionable | Should-fix | Step 25 |
| 11 | Migration deliverables incomplete | Should-fix | Steps 13, 18; "Release" |
| 12 | Preview and flag behavior per part | Should-fix | Step 20 matrix |
| 13 | Sticky and save-line acceptance checks | Nit | Steps 23-24 and PR 4 tests |

