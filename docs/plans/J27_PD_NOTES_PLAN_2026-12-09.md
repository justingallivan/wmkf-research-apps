---
title: J27 request page — PD Notes
domain: workbench
kind: plan
status: draft
summary: "Plan: one shared, staff-only PD Notes field per J27 request (new Memo wmkf_pdnotes, 100,000 characters, schema wave 44), edited with the staff HTML editor on every phase tab of the request page by any staff member with Workbench access. It is the first build of the cycle plan's staff notes (D1) and workbook column Y. Owner decisions 2026-12-09; awaiting Codex review."
canonical: false
cataloged: 2026-12-09
last_verified: 2026-12-09
owner: product-engineering
related:
  - docs/plans/J27_CYCLE_INFORMATION_PLAN_2026-11-04.md
  - docs/plans/J27_WORKBOOK_FIELD_MAP_2026-11-16.md
  - docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md
  - docs/atlas/dataverse-akoya-request.md
---

# J27 request page — PD Notes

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
3. **Every phase.** PD Notes show and can be edited on the Initial Assessment, Peer Review,
   Deliberations and Final Assessment tabs.
4. **Length: 100,000 characters,** counting the HTML markup.

Proposed alignment log entry: D92, recording decisions 1 to 4.

## 1. Current state [VERIFIED via source on `main` at `dddfb8553`, 2026-12-09]

- **No staff notes or PD notes exist.** `grep -rniE "staff ?notes|staffnote|pd ?notes|pdnote"`
  over `lib/`, `pages/` and `shared/` (`.js`) finds nothing apart from the Grant Report's
  `wmkf_ai_reportnotesforstaff`, which is unrelated. Searching every schema wave under
  `lib/dataverse/schema/` for `wmkf_*Notes` columns finds them only on other tables (reviewer
  suggestion, deliberation session and slot, prompt, run, account, request document), none on
  `akoya_request`. Whether Production already has an unrelated column named `wmkf_pdnotes`
  is not checked here; the wave 44 dry run shows it.
- **The editor:** `shared/components/workbench/StaffTextEditor.js` (Tiptap; bold, italic,
  subscript, superscript; no lists, headings or links). Used by `AssessmentForm.js`,
  `InitialAssessmentRationale.js` and `RequestNarrativesCard.js`.
  `InitialAssessmentRationale.js:56` sends `format: STAFF_HTML_FORMAT` with the HTML and the
  request `version` (ETag).
- **Server HTML check:** `lib/services/workbench/validate-staff-html.js`
  (`validateStaffHtml(format, value, limit)`: 409 on an old format, 400 when the value is not
  canonical staff HTML or is over the limit).
- **The closest route and service:** `pages/api/workbench/staff-review-summary.js` and
  `lib/services/workbench/staff-review-summary-service.js`:
  - `requireAppAccess(req, res, 'reviewers')`;
  - a field-readiness check (404 when off);
  - a GUID check on `requestId`;
  - `phaseRouteAdmitted(requestId, <readiness>)` on entry and again in `beforeWrite`, just
    before the write;
  - `withDalContext(...)`;
  - writes need a mapped staff actor (`actorRefFromSession`) and
    `DYNAMICS_IMPERSONATION_ENABLED === 'true'`;
  - the service reads with `getById` and checks the linked cycle is a J27 scope cycle
    (`isJ27ScopeCycle(linkedCycleCode(row))`);
  - the write is `updateById(..., { ifMatch: version, actingUserSystemId: actor, noFallback: true })`,
    which turns a 412 into a 409.
- **Field readiness:** `lib/utils/workbench-field-readiness.js`. The newest field, the
  offramp justification (wave 41), is Production only:
  `offrampControlReady() = productionWorkbenchFieldsReady() && WORKBENCH_OFFRAMP_READY === 'on'`.
  A column that does not exist yet must never be selected; a read that selects it fails with
  a 400 (Atlas, wave 11 deploy-order note).
- **Hiding a control:** `shared/components/workbench/OfframpControl.js:66` hides the control
  when its GET returns 404 with no record. It needs no server-side page prop.
- **Request page:** `pages/workbench/[requestId].js`.
  - Phase tabs are `initial-assessment`, `peer-review`, `deliberations` and
    `final-assessment`, plus `overview` and `awardee` (line 177).
  - `phaseLayout = staffReviewSummary && visibleContext?.phaseLayout === true` (line 159).
  - `AssessmentForm` mounts outside the tab switch, keyed by request, and is hidden rather
    than unmounted (`hidden={!editingInitialRationale}`, lines 563–569), so its draft
    survives tab changes. `StaffVisitAssessment` does the same (lines 587–592).
  - `previewReadOnly` is true on a Preview that reads Production (line 599).
- **Route lifecycle:** `shared/config/appRegistry.js` already lists the `/api/workbench`
  namespace (line 360), so a new route there needs no registry change.
- **Applying a schema wave:** `scripts/apply-dataverse-schema.js --wave=<N>`. It defaults to
  the sandbox and a dry run. Production needs `--target=prod --execute`, plus the interlock
  environment (`DATAVERSE_ALLOW_PROD_READS=yes`, and for a write `DATAVERSE_PROD_WRITE_ACK`).
  The owner runs it. The highest wave today is `wave43-expertise-profile-advisor-picks-hold`.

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

The logical name is `wmkf_pdnotes`. If the dry run shows a column of that name already
exists, stop and ask.

The owner applies wave 44 to the sandbox and then to Production, before the code is switched
on (deploy order below).

### Readiness

Add `pdNotesFieldReady()` to `lib/utils/workbench-field-readiness.js`:

- Production: `productionWorkbenchFieldsReady() && process.env.WORKBENCH_PD_NOTES_READY === 'on'`;
- sandbox: non-production deployment, sandbox target, and the same
  `WORKBENCH_PD_NOTES_READY === 'on'`, so a sandbox Preview can rehearse once wave 44 is
  applied there.

Unset means off everywhere. Document the switch where `WORKBENCH_OFFRAMP_READY` is documented
(the route matrix, the service catalog and the Atlas).

### Route: `pages/api/workbench/pd-notes.js` (GET, POST)

Same guards as `staff-review-summary.js`:

- `requireAppAccess('reviewers')`;
- `pdNotesFieldReady()` (404 when off);
- a GUID `requestId`;
- `phaseRouteAdmitted(requestId, pdNotesFieldReady)` on entry and in `beforeWrite`;
- `withDalContext('workbench-pd-notes', ...)`;
- writes need a mapped staff actor and impersonation on;
- `validateStaffHtml(req.body.format, notes, 100000)`;
- `bodyParser.sizeLimit` is `'512kb'`. The precedent routes use 64kb, which is too small for
  100,000 characters of notes plus the baseline (below) once JSON escaping is added.

No lead-PD check (owner decision 2).

### Service: `lib/services/workbench/pd-notes-service.js`

- `getPdNotes(requestId)` reads `akoya_requestid,wmkf_pdnotes` with the linked cycle expand.
  It returns 404 unless the request is in a J27 scope cycle, and otherwise returns
  `{ notes, version }`.
- `savePdNotes({ requestId, notes, baseline, actor, beforeWrite })` saves only if the notes
  are unchanged since they were loaded, not if the whole request is unchanged:
  1. Re-read the request. If the stored notes differ from `baseline` (the text the editor
     loaded), return 409 "Someone else changed the PD Notes."
  2. If the stored notes already equal `notes`, do nothing.
  3. Run `beforeWrite`, then `updateById({ wmkf_pdnotes: notes || null }, { ifMatch: <the ETag just read>, actingUserSystemId: actor, noFallback: true })`.
     A 412 means the request changed during the save; retry steps 1 to 3 once, then return 409.

  Why not the request ETag from page load, as the other memo fields use: any write to the
  request changes it, including the other staff fields, status changes and the triage close.
  Notes stay open on a page for a long time, so a page-load ETag would refuse saves even when
  nobody touched the notes. Comparing the notes themselves refuses a save only when another
  person changed the notes, and the If-Match on a fresh ETag still prevents a lost update.

  `baseline` comes from the client, up to 100,000 characters. The server compares it as an
  exact string and never stores it.

### Component: `shared/components/workbench/PdNotesCard.js`

- A card titled "PD Notes", with the line "Staff only. Never shown to the Chairs or Board."
- `StaffTextEditor`, a Save button and a character count that warns near 100,000.
- On GET 404 with nothing loaded, the card hides itself, as `OfframpControl` does.
- The draft is kept on a failed or refused save. On a 409 the card says someone else changed
  the notes and shows a "Load their version" button, which replaces the draft. Before
  clicking, staff can copy their own text out of the editor; there is no merge.
- Read-only (no Save button) when `previewReadOnly` is set.

### Placement on the request page

In `pages/workbench/[requestId].js`, mount one `PdNotesCard` keyed by request, outside the tab
switch, after the `AssessmentForm` and `ConsultantFeedbackSection` blocks. It shows when
`phaseLayout` is on and the phase is `initial-assessment`, `peer-review`, `deliberations` or
`final-assessment`, and is hidden (not unmounted) on other tabs, so a draft survives a phase
switch. It does not show on Overview or Awardee (section 6, question 1).

### Deploy order

1. Merge the code with `WORKBENCH_PD_NOTES_READY` unset. Nothing selects `wmkf_pdnotes`, and
   the card stays hidden.
2. The owner applies wave 44 to the sandbox, sets `WORKBENCH_PD_NOTES_READY=on` for a sandbox
   Preview and rehearses on a sandbox J27 request.
3. The owner applies wave 44 to Production and reads it back.
4. The owner sets `WORKBENCH_PD_NOTES_READY=on` in Production and redeploys.

Tier 1 for the code (behind a switch that is off); the Dataverse column is an owner-run step.

## 3. Files

| File | Change |
|---|---|
| `lib/dataverse/schema/wave44-j27-pd-notes/akoya_request.json` | New |
| `lib/utils/workbench-field-readiness.js` | Add `pdNotesFieldReady()` |
| `lib/services/workbench/pd-notes-service.js` | New |
| `pages/api/workbench/pd-notes.js` | New |
| `shared/components/workbench/PdNotesCard.js` | New |
| `pages/workbench/[requestId].js` | Mount the card |
| `docs/API_ROUTE_SECURITY_MATRIX.md`, `docs/SERVICE_AND_UTILITY_CATALOG.md` | Add the route, service and switch |
| `docs/atlas/dataverse-akoya-request.md` | Add `wmkf_pdnotes` (planned until applied) |
| Cycle information plan (D1, Part 4 staff notes row), workbook field map (column Y), alignment log (D92) | Point to this plan |

## 4. Tests

- Service: J27 scope check; a save when the notes are unchanged but the ETag has moved
  (succeeds); a save when another person changed the notes (409); a 412 during the write
  (retried once, then 409); an unchanged save (no write); empty notes written as `null`.
- Route: 404 when the switch is off; a non-GUID id; an unmapped actor (403); impersonation off
  (503); an old format (409); over 100,000 characters (400); admission re-checked in
  `beforeWrite`.
- Component: hides on 404; keeps the draft on 409 and on failure; "Load their version"
  replaces the draft; read-only on a Preview that reads Production.
- Page: the card shows on the four phase tabs, not on Overview or Awardee, and keeps its draft
  across a phase switch.
- Every `npm run` step in `.github/workflows/test.yml`.

## 5. Risks

- **Two people editing at once.** The second save is refused, and that person must copy their
  text and load the other version. There is no merge. This follows D1 (one field, no history);
  if it causes trouble, dated entries need a child table and a new decision.
- **Audit.** D1 did not change Dataverse auditing. With staff-attributed writes, the Dynamics
  audit log, if it is on for `akoya_request`, records who changed the field. Not checked
  [ASSUMED].
- **Size.** Only this route selects `wmkf_pdnotes`; the plan adds it to no other read.

## 6. Owner questions

1. Should PD Notes also show on Overview (read-only, or editable)? This plan leaves them off
   Overview and Awardee.
2. Should anything else read PD Notes, such as the J27 lists, the meeting cards or a packet?
   This plan has nothing else read them. They never go in a Chairs or Board packet (D1).
