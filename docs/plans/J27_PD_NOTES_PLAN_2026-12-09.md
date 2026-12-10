---
title: J27 request page — PD Notes
domain: workbench
kind: plan
status: complete
summary: "Plan, revision 5: one shared, staff-only PD Notes field per J27 request (new Memo wmkf_pdnotes, 100,000 characters, schema wave 44), edited with the staff HTML editor on the request page's Overview and Initial Assessment tabs and on the triage meeting cards (collapsed behind a caret) by any staff member with Workbench access. Saves compare the notes themselves (a server digest), not the whole request. No sandbox step: Production only, rehearsed on J27 test requests after the switch is on (owner, 2026-12-09). It is the first build of the cycle plan's staff notes (D1) and workbook column Y. Owner decisions 2026-12-09; revised after three Codex reviews (sections 7, 8 and 10). No owner questions open; merged to main 2026-12-09 (#736, 75ca5ea74); wave 44 applied to Production 2026-12-10 UTC (owner-run `--target=prod --execute`, attribute created; VERIFIED via command output); `WORKBENCH_PD_NOTES_READY=on` (Config) set in Vercel Production and redeployed 2026-12-10; owner's Production test 2026-12-10: "working fine" (steps not itemized)."
canonical: false
cataloged: 2026-12-09
last_verified: 2026-12-09
owner: product-engineering
related:
  - docs/plans/J27_CYCLE_INFORMATION_PLAN_2026-11-04.md
  - docs/plans/J27_WORKBOOK_FIELD_MAP_2026-11-16.md
  - docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md
  - docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md
  - docs/atlas/dataverse-akoya-request.md
---

# J27 request page — PD Notes

Revision 5: after three Codex reviews (sections 7, 8 and 10), with the sandbox step removed (owner, 2026-12-09, section 9). No owner questions open. Merged to `main` 2026-12-09 (#736, `75ca5ea74`), Vercel deploy succeeded; wave 44 applied to Production 2026-12-10 UTC (owner-run `--target=prod --execute`, attribute created; VERIFIED via command output); `WORKBENCH_PD_NOTES_READY=on` (Config) set in Vercel Production and redeployed 2026-12-10; owner's Production test 2026-12-10: "working fine" (steps not itemized) (section 11).

## Owner ask and decisions (2026-12-09)

The owner asked for a PD Notes section on the Initial Assessment page. It should be editable
with the simple HTML editor used elsewhere, and it should save to Dataverse.

Owner decisions, 2026-12-09:

1. **PD Notes are D1's staff notes and workbook column Y.** The cycle information plan's D1
   (owner, 2026-11-05) made staff notes one editable field per request, with no entry history,
   for staff only and never the Chairs or Board. The workbook field map lists column Y,
   "PD notes, added to over time", as missing. Neither was built (section 1). PD Notes is
   that field.
2. **Any staff member with Workbench access can edit.** This is not limited to the lead PD.
3. **Where:** the request page's **Overview** and **Initial Assessment** tabs, and the
   **triage meeting cards**. Not Peer Review, Deliberations or Final Assessment.
4. **On a meeting card:** editable, hidden by default behind a caret that opens them.
5. **Length: 100,000 characters,** counting the HTML markup.
6. **No sandbox step** (section 9), and **no server-side limit during the Production
   rehearsal**: switching on enables PD Notes on every admitted J27 request, and the rehearsal
   uses test requests by choice. This is the owner's exception to the release strategy's
   mode D allowlist (section 10, finding 1).

Proposed alignment log entry: D92, recording decisions 1 to 6.

## 1. Current state [VERIFIED via source on `main` at `dddfb8553`, 2026-12-09, unless marked]

- **No shared staff notes or PD notes exist.** `grep -rniE "staff ?notes|staffnote|pd ?notes|pdnote"`
  over `lib/`, `pages/` and `shared/` (`.js`) returns nothing. Two existing request columns
  are not this: `wmkf_ai_reportnotesforstaff` (a Grant Report extraction field, schema
  wave 2) and `wmkf_denialnotes` (the explanation for a decline reason of Other). The wave 44
  dry run shows whether Production already has a column named `wmkf_pdnotes`.
- **The editor:** `shared/components/workbench/StaffTextEditor.js` (Tiptap; bold, italic,
  underline, subscript, superscript; no lists, headings or links). Used by `AssessmentForm.js`,
  `InitialAssessmentRationale.js` and `RequestNarrativesCard.js`. It takes a `resetKey`
  (line 196) that reloads it from the server value. It counts serialized HTML with
  `.length` and warns over the limit but does not stop a save [Codex, section 7].
- **Server HTML check:** `lib/services/workbench/validate-staff-html.js`
  (`validateStaffHtml(format, value, limit)`: 409 on an old format, 400 when the value is not
  canonical staff HTML or is over the limit).
- **The closest route and service:** `pages/api/workbench/staff-review-summary.js` and
  `lib/services/workbench/staff-review-summary-service.js`:
  - `requireAppAccess(req, res, 'reviewers')`;
  - a field-readiness check (404 when off);
  - a GUID check on `requestId`;
  - `phaseRouteAdmitted(requestId, <readiness>)` on entry and again in `beforeWrite`;
  - `withDalContext(...)`;
  - writes need a mapped staff actor (`actorRefFromSession`) and
    `DYNAMICS_IMPERSONATION_ENABLED === 'true'`;
  - the service reads with `getById` and checks the linked cycle is a J27 scope cycle;
  - the write is `updateById(..., { ifMatch: version, actingUserSystemId: actor, noFallback: true })`;
    the service turns a 412 into a 409.
  - The route requires the client's `version` to match `W/"digits"`. The Dataverse write path
    adds `If-Match` only when `ifMatch` is truthy, so a missing ETag would send an
    unconditional PATCH [Codex, section 7, finding 1].
- **Field readiness:** `lib/utils/workbench-field-readiness.js`. The offramp fields (waves 41
  and 42) are Production only:
  `offrampControlReady() = productionWorkbenchFieldsReady() && WORKBENCH_OFFRAMP_READY === 'on'`.
  The rationale and roster helpers have a sandbox rule with their own literal-`on` setting.
  A read that selects a column that does not exist yet fails with a 400 (Atlas, wave 11
  deploy-order note).
- **Hiding a control:** `shared/components/workbench/OfframpControl.js:66` hides the control
  when its GET returns 404 with no record.
- **Request page:** `pages/workbench/[requestId].js`.
  - Tabs include `overview`, `initial-assessment` and the later phases (line 177); `phase` is
    resolved from the tab and legacy links (lines 196–197).
  - `phaseLayout = staffReviewSummary && visibleContext?.phaseLayout === true` (line 159).
  - `AssessmentForm` and `StaffVisitAssessment` mount once on first use, keyed by request,
    and are then hidden rather than unmounted (lines 563–569, 587–592), so drafts survive tab
    changes.
  - `previewReadOnly` is true on a Preview whose target is not the sandbox (line 599).
- **Other editors share the request's ETag.** `AssessmentForm` and `StaffVisitAssessment` save
  with the ETag they loaded. Any write to the request, including a PD Notes save, makes their
  next save fail with a conflict. `AssessmentForm` then keeps the drafts and says that
  reloading replaces them (`AssessmentForm.js:110`, `:153`).
- **Triage meeting screen:** `shared/components/workbench/TriageMeeting.js`.
  - Each proposal is a card (`Row`, line 116) showing the request number, title, primary
    field, institution, lead PD and status chips.
  - Cards sit in band lists (`CardList`) and move between bands by drag or "Move to", so a
    moved card unmounts from one list and mounts in another. Grouping (primary field, lead
    PD, none) also rebuilds the lists.
  - The screen polls the meeting state about every 5 seconds (file header).
  - `state.readOnly` marks a read-only preview (line 701).
  - The meeting service reads requests with `meetingRequestQueryShape()`
    (`lib/services/workbench/triage-meeting-service.js:375`), which this plan does not change.
- **Full-row reads.** The Executor reads the whole request row when it is given a request
  id. Once the column exists, that read returns PD Notes too, whatever the switch says. Prompt
  variables are resolved by declared field name, so that read alone does not put the notes in
  a prompt or a packet [Codex, section 7, finding 5; not re-read here].
- **Route lifecycle:** `shared/config/appRegistry.js` already covers the `/api/workbench`
  namespace (line 360).
- **Applying a schema wave:** `scripts/apply-dataverse-schema.js`. It defaults to the sandbox
  and a dry run. `--wave` takes the directory's exact suffix, so this wave is
  `--wave=44-j27-pd-notes`. Production needs `--target=prod --execute` with
  `DATAVERSE_TARGET_INTERLOCK=on` and `DATAVERSE_ALLOW_PROD_READS=yes`, and for a write a
  same-UTC-day `DATAVERSE_PROD_WRITE_ACK`. The existence check reads only the logical name
  [Codex, section 7, finding 3]. The highest wave today is wave 43.

## 2. Design

### Field (schema wave 44)

`lib/dataverse/schema/wave44-j27-pd-notes/akoya_request.json`, shaped like wave 40:

```json
{
  "name": "akoya-request-j27-pd-notes",
  "kind": "extensions-on-existing",
  "entityLogicalName": "akoya_request",
  "attributes": [{
    "type": "Memo",
    "schemaName": "wmkf_PdNotes",
    "displayName": "PD Notes",
    "description": "Staff-only working notes on a J27 request, edited in the Workbench. Never shown to the Chairs or Board.",
    "maxLength": 100000
  }]
}
```

The logical name is `wmkf_pdnotes`. If the dry run shows that name already exists, stop and
ask. After applying it to Production, read back the logical name, the Memo type, the
100,000 maximum length, and one real `$select=wmkf_pdnotes` read.

### Readiness

Add `pdNotesFieldReady()` to `lib/utils/workbench-field-readiness.js`:

`productionWorkbenchFieldsReady() && process.env.WORKBENCH_PD_NOTES_READY === 'on'`.
Production only, like `offrampControlReady()`: wave 44 is not applied to the sandbox (owner,
2026-12-09, section 2 deploy order), so no sandbox rule.

Unset or any other value means off. `wmkf_pdnotes` is selected only by the PD Notes service,
behind this check; it is added to no shared request select, page loader or list projection.
With the switch unset, nothing names the column. The switch must not be set before wave
44 is applied to Production; readiness reads settings, not Dataverse metadata. Document
the switch where `WORKBENCH_OFFRAMP_READY` is documented (the route matrix, the service
catalog and the Atlas).

### Route: `pages/api/workbench/pd-notes.js` (GET, POST)

Same guards as `staff-review-summary.js`:

- `requireAppAccess(req, res, 'reviewers')`, kept literal for the gates;
- `pdNotesFieldReady()` (404 when off), before any Dataverse read;
- a GUID `requestId`, checked at the route;
- `phaseRouteAdmitted(requestId, pdNotesFieldReady)` on entry and in `beforeWrite`;
- `withDalContext('workbench-pd-notes', ...)`;
- the actor comes only from the session; writes need a mapped staff actor and impersonation on;
- POST body: `{ requestId, notes, format, baseHash }`. `notes` is checked with
  `validateStaffHtml(format, notes, 100000)`; `baseHash` must be 64 hex characters.
- `bodyParser.sizeLimit: '1mb'`. With no baseline text in the body, the largest valid body
  is one 100,000-character string: at most 300,000 bytes of UTF-8, more if JSON escapes some
  characters. 1mb leaves room. A parser-level test sends a 100,000-character CJK body.
- No lead-PD check (owner decision 2).
- GET under an auth bypass returns the notes like the precedent routes. A production-mode
  runtime (Preview and Production) enforces auth unless `EMERGENCY_AUTH_BYPASS=true` is set
  explicitly (`lib/utils/auth-policy.js`, `isAuthRequired`); the bypass is otherwise a
  local-development mode.

### Service: `lib/services/workbench/pd-notes-service.js`

`hashNotes(value)` is the SHA-256 hex of the stored value, with Dataverse `null` read as `''`.

- `getPdNotes(requestId)` reads `akoya_requestid,wmkf_pdnotes` with the linked cycle expand.
  It returns 404 unless the request is in a J27 scope cycle (2027 or later; a missing cycle
  link is out of scope). Otherwise it returns `{ notes, notesHash }`, where `notes` is the
  stored HTML unchanged except `null` → `''`.
- `savePdNotes({ requestId, notes, baseHash, actor, beforeWrite })`, at most two attempts:
  1. Read the request (`wmkf_pdnotes`, the cycle expand, `_etag`). Re-check J27 scope.
  2. If the stored notes already equal `notes`, return success with no write. This also
     makes a repeated POST, after a lost response, succeed.
  3. If `hashNotes(stored) !== baseHash`, return 409 with code `notes_changed`.
  4. The ETag just read must match `W/"digits"`. If not, fail closed (500, no PATCH).
  5. Run `beforeWrite` (admission), then
     `updateById(requestId, { wmkf_pdnotes: notes || null }, { ifMatch: etag, actingUserSystemId: actor, noFallback: true })`.
  6. On 412, something else wrote the request between steps 1 and 5. Repeat steps 1–5 once,
     including the scope, hash and admission checks. A second 412 returns 409 with code
     `busy` ("The request is being updated. Try again.").
  7. On success return `{ notes, notesHash: hashNotes(notes) }`, so the editor's base moves
     to the saved value, including a clear to empty.

  Error codes: the three actionable conflicts come back as `{ error, code }`.
  `validateStaffHtml` throws only a message and a status, so the route catches its 409 at
  that call and returns code `stale_format`; the service's two 409s carry `notes_changed` and
  `busy`. Other refusals keep their existing shape: `requireAppAccess` writes its own
  `{ error }`, and the body parser refuses an oversize body before the handler runs. The
  editor offers "Load their version" only for `notes_changed`; any other or uncoded error
  keeps the draft and shows the message. The shared request client already keeps the parsed
  error body.

  The guarantee is that the stored notes equal what the editor loaded. If someone changes
  them and changes them back, the save goes through, which is intended.

  Why not the request ETag from page load, as the other memo fields do: any write to the
  request changes it, including the other staff fields, status changes and the triage close.
  A meeting moves many requests while the notes are open, so a page-load ETag would refuse
  saves even when nobody touched the notes.

### Shared editor: `shared/components/workbench/PdNotesEditor.js`

One component used on the request page and on the meeting cards.

- Holds the loaded `{ notes, notesHash }` apart from the editable draft. The draft is the
  editor's output; the base is the server's hash, so the editor's normalising of markup
  cannot cause a false conflict.
- `StaffTextEditor`, a Save button and a character count that warns near 100,000 and
  disables Save over it.
- Says "Staff only. Never shown to the Chairs or Board." (in the editor, so both the request page and the meeting cards show it).
- GET 404 with no unsaved draft hides the editor (an unsaved draft stays, with the error, for copying) ("PD Notes are not available for this
  request" on a meeting card).
- On `notes_changed`, it says someone else changed the notes and offers "Load their version".
  The draft stays until that reload's GET succeeds; then the draft is replaced and the
  editor's `resetKey` changes. Staff can copy their text out first; there is no merge.
- On `busy`, `stale_format` or a failed request, it keeps the draft and says what to do;
  only `notes_changed` offers "Load their version".
- `readOnly` prop: no Save, and the editor itself is read-only.
- Ignores a GET or POST that completes after the editor has moved to another request.

### Request page: Overview and Initial Assessment

In `pages/workbench/[requestId].js`, mount one `PdNotesEditor` in a card, keyed by request,
outside the tab switch, after the `AssessmentForm` and `ConsultantFeedbackSection` blocks.

- Shown when `phaseLayout` is on and the resolved `phase` is `overview` or
  `initial-assessment` (any Initial Assessment section).
- Mounted on the first visit to one of those two, then hidden rather than unmounted on other
  tabs, like `StaffVisitAssessment`, so a draft survives a tab switch.
- `readOnly` when `previewReadOnly`.

**Interaction with the other editors on the page.** A PD Notes save changes the request's
ETag. If Staff rationale or the decline reason has an unsaved draft, its next save is refused,
and `AssessmentForm` keeps the draft and asks for a reload, as it does today after any other
write. This plan does not change those editors or hand them a new ETag. The page cannot see
`AssessmentForm`'s unsaved state (it passes only `onSaved`), so on the request page the PD
Notes editor shows a fixed line beside Save: "Save any assessment edits before saving PD
Notes." The reverse order (save the assessment, then the notes) is handled by the notes' own
compare.

### Triage meeting cards

In `shared/components/workbench/TriageMeeting.js`, each card gets a caret button labelled
"PD Notes", closed by default. Opening it shows a `PdNotesEditor` for that request under the
card's text. Notes are loaded when a card is opened, never in the 5-second poll, and the
meeting service's reads are unchanged.

- **Who can edit:** anyone on the screen, the driver or not (owner decision 2). Read-only
  when `state.readOnly`.
- **When the caret shows.** The meeting route's full GET response, which already adds
  `readOnly` to `getMeetingState()`, also adds `pdNotesReady` (`pdNotesFieldReady()`), so the
  caret is hidden while the switch is off. The `versionOnly=1` poll response is unchanged,
  and the meeting service, its version, the manifest and the close are not touched. The
  browser picks the flag up on its next full load. A
  shown caret can still get a 404 (the setting changed, or a read failed); the card then says
  "PD Notes are not available for this request". Every card on the screen has already passed
  rollout admission (the meeting service filters its rows through it); the PD Notes route
  checks again on each call.
- **Drafts survive moves, with their base.** A moved or regrouped card remounts in another
  list. The meeting component keeps one entry per request,
  `{ open, loadedNotes, baseHash, draft }`, in a map keyed by request id, so the draft and the
  hash it was written against always travel together. The editor on a card reads and writes
  that entry; it does not own them.
  - A remounted card with an unsaved draft is restored from its entry without a new GET, so
    a newer saved value can never become the draft's base. If someone else saved meanwhile,
    the next save gets `notes_changed` with the draft intact.
  - Each GET carries a per-request sequence number; a GET reply older than the entry's
    latest change is ignored, so a late load can neither replace a newer draft nor mark it
    saved.
  - While a request's save is in flight, its editor is read-only, on whichever card or page
    holds it, including across a remount (the entry carries `saving`). So a save reply always
    matches the current draft, and its returned hash becomes the new base. Typing resumes
    when the reply arrives.
  - The entry also keeps the request number, so the "Unsaved PD Notes" panel can label a
    draft after its row has gone.
  - A closed card with an unsaved draft shows "Unsaved notes" beside the caret.
- **A card that leaves view is not a card that leaves the meeting.** Collapsing Above,
  hiding test requests, changing the grouping or losing the driver role hide cards, but their
  entries stay and reappear with the card. (The reason picker's cleanup, which drops its
  draft on a driver or band change, is not reused.)
- **A request that leaves the meeting** (absent from the latest successful full
  `state.rows`) with an unsaved draft moves to an "Unsaved PD Notes" panel at the top of the
  screen. The panel shows the request number and the draft as copyable text, and keeps it
  until the person dismisses it. No browser dialog, nothing stored past the page.
- **Dragging:** the editor sits beside the drag handle, not inside it. Only the grip gets
  the drag handle props (line 121), and "Move to" acts only from its own select (line 150),
  so typing in the editor cannot start a drag or a move. A test with the real drag library
  presses Space and the arrow keys in the editor (no drag) and uses the grip as the positive
  control.

### Deploy order (Tier 2: new Dataverse writer)

**No sandbox step (owner, 2026-12-09).** The sandbox is not applied or rehearsed. The
integrated rehearsal is a controlled Production rehearsal on J27 test requests (release
strategy, mode D), after the switch is on. PDs other than the owner do not use the app yet
(D89), so the exposure between switching on and the rehearsal is the owner's own.

1. Build on a branch, with the automated tests (section 4).
2. The owner decides to merge, with `WORKBENCH_PD_NOTES_READY` unset in Production. No PD
   Notes read explicitly selects `wmkf_pdnotes`; the editors and the meeting caret stay
   hidden. Rollback: the Production deployment before the merge.
3. The owner applies wave 44 to Production (`--wave=44-j27-pd-notes --target=prod`, dry run,
   then `--execute` with the interlock environment) and reads it back: logical name, Memo
   type, 100,000 maximum length, and one real `$select=wmkf_pdnotes` read.
4. The owner sets `WORKBENCH_PD_NOTES_READY=on` in Production and redeploys.
5. **Production rehearsal on J27 test requests** (by choice; no server-side limit,
   decision 6):
   - save on a test request's Overview and Initial Assessment, then reload;
   - save, then edit and save again without reloading: the second save must succeed. The
     save reply's hash is computed from the notes sent, not re-read from Dataverse, so if
     Dataverse stored the memo differently the second save would show a false "Someone else
     changed" conflict, which no unit test can see (code review, section 11);
   - a second person (or a second browser session) saves first: the other save gets
     "Someone else changed the PD Notes" with its draft intact;
   - on the meeting screen with test requests shown, open a test card's caret, edit, change
     the grouping (the card remounts), and save. Do not move the card between bands: a move
     writes a lasting placement and a move-log entry. Moving a card with an open draft is
     covered by the automated tests. Use idle test requests that are not in an unfinished
     test close; a notes save changes the request's ETag, which would make that close's write
     for the request fail and need a re-run;
   - a near-limit paste;
   - clear the notes on each test request afterwards; the owner confirms each is empty.
   Rollback: unset `WORKBENCH_PD_NOTES_READY` and redeploy. The PD Notes route then returns
   404 and a fresh full meeting response has `pdNotesReady: false`. The column and any notes
   stay; the dedicated route and editors no longer read them, though the Executor's full-row
   read (section 1) still can. Or roll back to the Production deployment before the merge.

## 3. Files

| File | Change |
|---|---|
| `lib/dataverse/schema/wave44-j27-pd-notes/akoya_request.json` | New |
| `lib/utils/workbench-field-readiness.js` | Add `pdNotesFieldReady()` |
| `lib/services/workbench/pd-notes-service.js` | New |
| `pages/api/workbench/pd-notes.js` | New |
| `shared/components/workbench/PdNotesEditor.js` | New |
| `pages/workbench/[requestId].js` | Mount the editor on Overview and Initial Assessment |
| `shared/components/workbench/TriageMeeting.js` | Caret and editor on each card; draft map |
| `pages/api/workbench/triage-meeting.js` | Add `pdNotesReady` to the full GET response (line 51) |
| `docs/API_ROUTE_SECURITY_MATRIX.md`, `docs/SERVICE_AND_UTILITY_CATALOG.md` | Add the route, service and switch |
| `docs/CANONICAL_COUNTS.md` | The guarded-endpoint and route-file counts go up by one |
| `docs/atlas/dataverse-akoya-request.md` | Add `wmkf_pdnotes`, including the Executor full-row read |
| Cycle information plan (D1, Part 4 staff notes row), workbook field map (column Y), alignment log (D92) | Point to this plan |

## 4. Tests

- **Readiness:** unset, a value other than `on`, a non-production deployment (off even with
  the switch on), a Preview reading Production, Production with the sandbox target,
  Production with a mismatched settings target. No request read happens when refused.
- **Service:**
  - J27 scope on read and on each save attempt: a 2027 cycle, a later cycle, an older cycle,
    a missing link;
  - unchanged notes, ETag moved by another field: saves;
  - notes changed by someone else: `notes_changed`, no PATCH;
  - equal to the proposed value: no PATCH, success (a repeated POST);
  - a 412 then success on retry; two 412s: `busy`; admission withdrawn after a first 412: 404,
    no second PATCH;
  - a missing or malformed ETag: no PATCH;
  - the exact PATCH body and options; empty notes written as `null`; the returned hash.
- **Route:** 405; denied app access; 404 when the switch is off; a non-GUID id; an unmapped
  actor (403); impersonation off (503); a mapped staff member who is not the lead PD (saves);
  an old format (`stale_format`); 100,000 characters accepted and 100,001 refused; a
  100,000-character CJK body accepted by the body parser; admission re-checked in
  `beforeWrite`. Add the route to the shared admission suite
  (`tests/unit/workbench-phase-admission-routes.test.js`) (read and extended in the build, section 11).
- **Editor:** hides on 404; keeps the draft on each error; only `notes_changed` offers "Load
  their version", which replaces the draft only after its GET succeeds; read-only mode; a
  late response after switching requests is ignored.
- **Request page:** shown on Overview and every Initial Assessment section, not on Peer
  Review, Deliberations, Final Assessment or Awardee; the draft survives a tab switch; both
  save orders with a dirty `AssessmentForm` draft.
- **Meeting screen:**
  - closed by default; opens and loads on click; the caret is hidden when `pdNotesReady` is
    false; a 404 shows the unavailable line;
  - the draft survives a move, a regroup, a poll, collapsing Above, the test-request toggle
    and losing the driver role;
  - **the decisive case:** Alice edits, Bob saves, Alice's card is regrouped; Alice's save
    gets `notes_changed` with her text intact (her base hash was not replaced);
  - a late GET or POST for the same request does not replace a newer draft or mark it saved;
  - a request that leaves the meeting with an unsaved draft appears in the "Unsaved PD Notes"
    panel until dismissed;
  - with the real drag library, Space and the arrow keys in the editor do not drag; the grip
    still does;
  - a non-driver can save; `state.readOnly` cannot; meeting responses carry no PD Notes
    (rows already carry triage `notes` and `recommendedNotes`, which are unrelated);
  - the full meeting GET has `pdNotesReady` true with the switch on and false with it off;
    the `versionOnly=1` response is unchanged;
  - a save in flight makes the editor read-only, including after a remount; the reply's hash
    becomes the base and the next save succeeds.
- **Error codes:** the handler's JSON body carries `stale_format`, `notes_changed` or `busy`;
  only `notes_changed` offers "Load their version".
- **Staff only:** a distinctive notes value is absent from every Chairs and Board packet and
  any other external output that reads the request.
- Every `npm run` step in `.github/workflows/test.yml`, plus `check:trust-boundary-guid` and
  `check:fact-consistency`.

## 5. Risks

- **Two people editing at once.** The second save is refused, and that person copies their
  text and loads the other version. There is no merge. This follows D1 (one field, no
  history). If it causes trouble, dated entries need a child table and a new decision.
- **PD Notes saves stale the other editors' ETags** (section 2). Their drafts are kept, but a
  reload is needed. Accepted; it is how those editors already behave after any write.
- **Many editors on a busy meeting screen.** Every open card is a separate editor. Only
  opened cards load anything.
- **Audit.** D1 did not change Dataverse auditing. With staff-attributed writes, the Dynamics
  audit log, if it is on for `akoya_request`, records who changed the field. Not checked
  [ASSUMED].
- **Full-row reads** (section 1) can return the notes once the column exists; the staff-only
  test covers what leaves the app.
- **A notes save during a triage close.** A notes save changes the request's ETag. If it lands
  between the close's read and its PATCH for that request, the close's PATCH gets 412; on a
  first attempt the close re-reads and, when the request is not yet in its target status,
  marks that item failed ("The request changed during the close. Close again to retry.")
  (`lib/services/workbench/triage-meeting-service.js:1255-1265`). The close can be run again;
  nothing is written wrongly. Avoid saving PD Notes on a request while its close is running.

## 6. Owner questions

None open. Placement and the meeting cards were answered on 2026-12-09 (decisions 3 and 4).
The rehearsal limit was answered the same day: no server-side list, recorded as the owner's
exception (decision 6). The reasons given: only the owner uses the app (D89), the field is
new and empty, and unsetting the switch turns it off.

## 7. Codex review (2026-12-09, read-only, at `f3c99ebc8`)

Verdict: request changes (three blockers, five should-fix). All were taken.

| # | Finding | Severity | Outcome |
|---|---|---|---|
| 1 | Without a client version the PATCH could go out with no `If-Match` | Blocker | Fail closed on a missing or malformed ETag before every PATCH; scope, hash and admission repeated on the retry |
| 2 | A 512kb body limit refused valid 100,000-character notes plus the echoed baseline (Codex measured 599,998 bytes, 413) | Blocker | The client sends a server hash instead of the baseline text; limit 1mb; a parser-level test |
| 3 | A new Dataverse writer is Tier 2; the wave flag is the exact suffix; the interlock env and readback were missing | Blocker | (Historical: sandbox step removed in revision 4, section 9.) Deploy order rehearsed on the sandbox before merge; `--wave=44-j27-pd-notes`; interlock env and a readback of type, length and a real select |
| 4 | Baseline, success response and conflict recovery were not defined together | Should-fix | `null` → `''`, hash base, the proposed value validated, the equal-value check first, three error codes, the draft kept until the reload succeeds, `resetKey` |
| 5 | "Only this route reads PD Notes" missed the Executor's full-row read; auth bypass on GET | Should-fix | Claim narrowed; a staff-only output test; the GET bypass matches the precedent routes, and production-mode runtimes enforce auth unless the explicit emergency bypass is set |
| 6 | Readiness and admission need independent tests; the service owns cycle scope | Should-fix | Readiness matrix tests; scope re-checked on each attempt |
| 7 | A notes save stales sibling editors' ETags; use the resolved phase; mount lazily | Should-fix | Interaction documented, with a warning while `AssessmentForm` is dirty (historical: replaced by a fixed line in revision 3, section 8); resolved `phase`; mounted on first visit |
| 8 | Files and Tests incomplete | Should-fix | `docs/CANONICAL_COUNTS.md`, the shared admission suite and the two extra gates added |

Codex's section 1 corrections were also taken: the editor has underline;
`wmkf_ai_reportnotesforstaff` and `wmkf_denialnotes` are request columns but not this field;
the offramp switch covers waves 41 and 42.

The placement decisions (Overview, Initial Assessment, the meeting cards) came after this
review; section 8 reviewed them.

## 8. Codex review, round 2 (2026-12-09, read-only, at `611c084da`)

Verdict: request changes (one blocker, four should-fix, one nit). All were taken in
revision 3. Round 1: findings 1, 2, 3, 5, 6, 7 and 8 resolved in design; finding 4 partly,
completed by round 2's findings 1 and 3. Codex parser-probed the 1mb limit: a
100,000-character note is 300,145 bytes with literal CJK and 600,124 bytes with JSON
Unicode escapes, both accepted.

| # | Finding | Severity | Outcome |
|---|---|---|---|
| 1 | On a meeting card, a remount could pair a kept draft with a newer saved value's hash, and a save would then overwrite another person's notes | Blocker | One entry per request keeps `{ open, loadedNotes, baseHash, draft }` together; a dirty entry is restored without a GET; sequence numbers drop late replies; the decisive Alice/Bob test |
| 2 | A request leaving the meeting lost its draft after only a status line; hidden is not departed | Should-fix | "Unsaved PD Notes" panel with copyable text until dismissed; departure judged from the latest full `state.rows`; hidden cards keep their entries |
| 3 | `validateStaffHtml` gives no `stale_format` code, and the precedent route returns only `{ error }` | Should-fix | The route returns `{ error, code }` for all three; tests assert the body |
| 4 | The page cannot see `AssessmentForm`'s unsaved state; the conditional warning came too late | Should-fix | Dropped; a fixed line beside Save on the request page |
| 5 | Meeting admission, field readiness and Preview need separate tests; the caret cannot stay hidden without a readiness flag | Should-fix | `pdNotesReady` in the meeting state; separate tests; a 404 handled on the card |
| 6 | Keyboard behaviour needs the real drag library | Nit | A real-library test with Space and arrows in the editor, and the grip as the positive control |

Codex judged the per-request draft state and the conditional save worth their complexity
given the owner's placements, and the dirty warning the one piece to cut (done).

## 9. Revision 4 (owner, 2026-12-09)

The owner removed the sandbox step. Changes: the readiness rule is Production only (no
sandbox rule); wave 44 is applied to Production only; the integrated rehearsal moves to a
controlled Production rehearsal on J27 test requests after the switch is on (release strategy
mode D); rollback is unsetting the switch and redeploying. Round 1 finding 3's "rehearse on the sandbox before
merge" is superseded by this decision.

## 10. Codex review, round 3 (2026-12-09, read-only, at `76a4123ab`)

Verdict: request changes (one blocker, five should-fix, one nit). Round 2's findings 2, 4 and
6 were judged resolved; 1, 3 and 5 needed the follow-ups below. Codex found the
Production-only readiness rule and wave order coherent.

| # | Finding | Severity | Outcome |
|---|---|---|---|
| 1 | The rehearsal is meant to touch only test requests, but nothing on the server limits PD Notes saves to them; mode D expects a server-side allowlist | Blocker | Owner exception, 2026-12-09: no server-side list (decision 6) |
| 2 | A rehearsal move between bands writes a lasting placement and move log; a notes save can fail an unfinished test close's write | Should-fix | The rehearsal regroups instead of moving; idle test requests outside an unfinished test close; the owner confirms cleanup; moves covered by automated tests |
| 3 | A save in flight followed by more typing left the draft's base at the old hash | Should-fix | The editor is read-only while its request's save is in flight, across remounts; the reply's hash becomes the base |
| 4 | Where `pdNotesReady` comes from | Should-fix | Added to the meeting route's full GET response next to `readOnly`; the version poll, service and close unchanged; file listed |
| 5 | "Every refusal" as `{ error, code }` was more than the shared guards deliver | Should-fix | Narrowed to the three conflicts; other errors keep their shape and the draft |
| 6 | The rollback said "nothing reads them", which the Executor's full-row read contradicts; section 9 left out the redeploy | Should-fix | Rollback wording corrected, with the 404 and `pdNotesReady: false` checks; redeploy added |
| 7 | Leftover wording: "each target", section 7 outcomes, the retry test | Nit | Fixed |

## 11. Build record (Session 722, 2026-12-09, branch `claude/j27-pd-notes`)

Built to revision 5 with decision 6.

[RECHECKED after lib/utils/workbench-field-readiness.js change: pdNotesFieldReady() added at the end of the file, Production rule plus WORKBENCH_PD_NOTES_READY=on, matching section 2]

[RECHECKED after lib/services/workbench/pd-notes-service.js change: getPdNotes, savePdNotes and hashNotes as section 2 describes; tests/unit/workbench-pd-notes.test.js]

- `lib/dataverse/schema/wave44-j27-pd-notes/akoya_request.json`: the column spec, not applied.
- `lib/utils/workbench-field-readiness.js`: `pdNotesFieldReady()`, Production only.
- `lib/services/workbench/pd-notes-service.js`: `getPdNotes`, `savePdNotes`, `hashNotes`.
- `pages/api/workbench/pd-notes.js`: GET and POST; `{ error, code }` for the three conflicts.
- `shared/utils/usePdNotesStore.js`: the browser store. It owns every request, keeps
  `{ open, loadedNotes, baseHash, draft, saving, seq, gen }` per request, and reconciles departures. `seq` comes from one counter for the store's life; `gen` names the entry's life, so replies never land on a dismissed or replaced entry (code review, below).
  `PD_NOTES_MAX` lives here so the client bundle does not import the service.
- `shared/components/workbench/PdNotesEditor.js`: the controlled editor and the request
  page's `PdNotesPanel` (default export).
- `pages/workbench/[requestId].js`: the panel on Overview and every Initial Assessment
  section, mounted on first visit and then hidden. The mount flag is set during render, not
  in an effect, so the page adds no lint warning.
- `shared/components/workbench/TriageMeeting.js`: a caret per card (`CardPdNotes`), the store
  in the meeting component, reconcile after each full load, and the "Unsaved PD Notes" panel.
- `pages/api/workbench/triage-meeting.js`: `pdNotesReady` on the full GET.
- An emptied editor emits `''`, and `''` is canonical staff HTML, so clearing notes saves
  `null` and leaves no phantom unsaved draft (`shared/utils/staff-html.js:69`, `:80`).
- **Tests:**
  - `tests/unit/workbench-pd-notes.test.js`: readiness matrix, guards, read, save (hash,
    equal-value, 412 retry, busy, admission withdrawn after a 412, missing or malformed
    ETag), the body parser with a full CJK note escaped as JSON, and a pin that only the
    service, the readiness comment and the wave spec name the column;
  - `tests/unit/workbench-pd-notes-store.test.js`: the Alice/Bob remount case, a save reply
    after unmount, late loads, Load their version (success and failure), departure;
  - `tests/unit/workbench-triage-meeting-pd-notes.test.js` (real drag library): caret hidden
    when not ready, load on open, Space and arrows in the editor do not lift a card while the
    grip does, read-only preview, non-driver save, a draft surviving a regroup, the departure
    panel;
  - `tests/unit/workbench-request-page-pd-notes.test.js`: placement on Overview and the
    Initial Assessment sections, not the later phases, mounted once and hidden, read-only on
    a Preview reading Production;
  - `tests/unit/workbench-phase-admission-routes.test.js`: PD Notes added to the shared
    admission suite.
  - A mutation check: removing the "never load over an unsaved draft" guard fails the
    Alice/Bob test.
- Docs: route matrix row, service catalog readiness entry, `docs/CANONICAL_COUNTS.md`
  (203 guarded endpoints, 333 route files), the Atlas `wmkf_pdnotes` entry, alignment log
  D92, the cycle plan's staff notes rows and the workbook field map's column Y.

### Code review (Codex, PR #736 at `9a182ae8b`): request changes, all fixed

Codex confirmed the route and service match revision 5 and decision 6. Its findings, and what
changed:

1. **A late GET could land on a replacement entry** after a request left and came back (each
   entry restarted its sequence at zero). Sequences now come from one counter for the
   store's life, and each entry carries a `gen`; a save reply applies only to the same `gen`,
   so a reply after Dismiss does nothing. Test: the eviction case fails on the old code.
2. **A departed draft saved successfully stayed in "Unsaved PD Notes".** A successful save of
   a departed entry now removes it; a failed one stays for copying.
3. **Reload failures were hidden.** A conflict no longer sets the error line (the conflict box
   explains it), so a failed "Load their version" shows its error. A 404 on refresh now marks
   a clean card unavailable; an unsaved draft stays, with the error, for copying.
4. **Malformed replies.** GET and POST hashes must be 64 lower-case hex characters, and a POST
   reply must echo the notes sent, before either becomes the base.
5. **Staff-only output test.** Added `tests/unit/execute-prompt-pd-notes-staff-only.test.js`:
   the Executor's full-row read (the one unprojected `akoya_request` read, per the adapter
   header) carrying a canary value sends none of it to the model or the audit row. The
   column-name pin stays. A search for single-argument `getById(...)` calls in `lib`, `pages`
   and `shared` found only the Executor's. The adapter's query methods (`queryRequests`,
   `queryAllRequests`, `findByIds`) take caller options; whether every caller passes a
   `select` was then enumerated [VERIFIED via grep of every call to `findByRequestNumber`,
   `findByIds`, `queryRequests`, `queryAllRequests` and `searchRequests` in `lib`, `pages` and
   `shared`, each checked for a `select`]: all pass one except `searchRequests` in
   `workbench/request-search-service.js`, which uses only the hit ids and then reads them with
   a projected `findByIds`. The raw `akoya_requests` reads outside the adapter (`dynamics/email.js`,
   `dynamics-explorer/tools/get-related.js`) all pass a `select`. The Dynamics Explorer's
   staff-facing query tools can select any column a staff member asks for; that is a staff
   surface, not a Chairs or Board output.
6. **The decisive case on screen.** The rendered meeting test now runs Bob's change, a
   regroup, Alice's save with her original base, and the visible conflict with her text
   intact. Save orders on the request page: assessment first is
   `tests/unit/workbench-pd-notes.test.js` ("an assessment saved after the notes were opened");
   notes first is AssessmentForm's existing conflict test
   (`tests/unit/workbench-assessment-form.test.js`, "keeps drafts on conflict").
7. **Meeting route contract.** `tests/unit/workbench-triage-meeting-route.test.js` now runs
   the real handler with the switch on, unset and invalid, and checks the poll's shape. The
   non-driver test now saves.
8. **Nits.** A count shows from 90% of the limit; the staff-only line is in the editor, so the
   meeting cards show it; the service catalog has a `workbench/pd-notes-service.js` entry.

### Release (2026-12-09 to 2026-12-10)

- Merged to `main` 2026-12-09 as #736 (`75ca5ea74`); Vercel deploy succeeded.
- Wave 44 applied to Production 2026-12-10 UTC by the owner (dry run, then `--execute`;
  `✓ created attr akoya_request.wmkf_PdNotes`, POST 2xx). The sandbox was not applied
  (decision on the sandbox step, section 9).
- `WORKBENCH_PD_NOTES_READY=on` set in Vercel Production by Claude with the CLI, stored as
  Config (readable; the first add defaulted to a hidden secret and was replaced), then
  Production redeployed.
- The owner tested on Production and reports it "working fine" (2026-12-10). Which rehearsal
  steps were run was not itemized; whether test notes were cleared afterwards was not reported.
