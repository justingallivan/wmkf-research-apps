# One-page summary editing — plan (2026-11-29)

Status: **draft for owner and Codex review. Not built.**
Owner: Justin. Author: Claude (Session 699), branch `claude/session-2026-11-28`.

## Why

The CSO's PD workflow (2026-11-29; not stored in the repo) has Lead PDs edit
all AI draft text before the First Cut meeting (about Jan 14), then edit and
approve the four text fields of the one-page Program Chairs summary:
**Executive Summary, Methodology, Personnel and Rationale for Recommendation**
(one-pagers due about Feb 10–12; dates from the alignment log's timeline).
Connor/Duncan format the page from that text, outside the app.

Today only the Executive Summary is editable. The other three are read-only
in the "Intake findings" card on Initial Assessment.

Out of scope: the "ready" and "all PDs agree" sign-off flags (next plan);
the short title; keywords and discipline (separate branch); rationale versions
(waiting on the CSO, see Decision 1).

## Current state

- **Executive Summary editor** [VERIFIED via source]. `wmkf_layabstract`.
  `shared/config/requestNarratives.js` lists the editable fields;
  `lib/services/workbench/request-narratives-service.js` reads them and saves
  only the changed ones. The save requires a concrete ETag, uses `ifMatch`,
  writes as the signed-in staff member with `noFallback`, and keeps the draft
  on a 409. Only the lead PD (`_wmkf_programdirector_value`) or a superuser
  with a linked staff identity may edit; Preview read-only and impersonation-off
  block edits. Route `pages/api/workbench/request-narratives.js`; UI
  `shared/components/workbench/RequestNarrativesCard.js` (Overview, read-first
  with Edit on the J27 layout; always open on the legacy layout). The service
  enforces one length cap for every field, 100,000 characters.
- **The three read-only fields** [VERIFIED via source and Atlas]:
  - Methodology: `wmkf_ai_methodologysummary` (Memo; length not recorded in the repo).
  - Personnel: `wmkf_ai_teaminfo` (Memo, 8,000).
  - Rationale: `wmkf_recommendationrationale` (Memo; length not recorded in the repo).

  They're read in `resolve-request-service.js` `loadIntakeFields` (second,
  separately caught read) and shown by `IntakeFindings` in
  `shared/components/workbench/IntakeFields.js` under "Written by Claude when
  the application came in."
- **Staff rationale** [VERIFIED via source]: a separate field,
  `wmkf_initialassessmentrationale` (Memo, 10,000). It's edited on the Initial
  Assessment form when the decision is Scored. The read model asks for it
  ("Record the staff rationale"), and the Recommendation to Chairs step
  requires it.
- **Who writes the AI text** [REPORTED by Connor, `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` §5]:
  intake step 3 overwrites all of these fields on each run and "never runs
  after staff review starts." Step 3 has run on test requests (1003544); its
  go-live check is pending.

## Decision 1 (owner): which field is the one-page "Rationale for Recommendation"?

The app already has two rationales: Claude's (`wmkf_recommendationrationale`,
called "Intake rationale (Claude)") and the PD's (Staff rationale). Separately,
whether to keep earlier versions of the rationale is waiting on the CSO
(`J27_WORKBOOK_FIELD_MAP_2026-11-16.md`, decision 1).

- **A (recommended). The Staff rationale is the one-page rationale.** Claude's
  rationale stays read-only as the draft. The Staff rationale editor gets a
  "Start from Claude's draft" action that copies Claude's text into an empty
  box. No new field and no change to the read model or the Chairs step, and
  Claude's intake version stays intact (which partly answers the versioning
  question). Connor/Duncan's export reads the Staff rationale.
- **B. Edit Claude's rationale in place.** The PD overwrites
  `wmkf_recommendationrationale`. Two rationales remain (Claude's edited, plus
  the Staff rationale), and the intake version survives only in Dynamics audit
  history.
- **C. Edit Claude's rationale in place and retire the Staff rationale.** One
  field, but the read model, the Scoring form, the Chairs step and their tests
  all change.

The rest of this plan assumes A. Under B, Rationale joins the three fields
below.

## Decision 2 (owner): edit Methodology and Personnel in place?

Recommended: **yes**, overwriting Claude's text in the same field (as the
Executive Summary already does). No copies; Dynamics audit history keeps the
AI's original text. Connor's map already says "staff edit it later" for the
rationale and treats these the same way.

## Build (assuming A and yes)

1. **Config.** Add `methodology` → `wmkf_ai_methodologysummary` and
   `personnel` → `wmkf_ai_teaminfo` to `REQUEST_NARRATIVE_FIELDS`, with a
   per-field `maxLength`. Replace the single 100,000 limit with per-field
   limits in the service's validation and the card's counters.
   - Executive Summary stays at 100,000.
   - Personnel is 8,000.
   - Methodology's limit comes from a live metadata read (owner-run, read-only;
     no production read without the owner).
2. **J27 scope.** Show the two new fields only for 2027-or-later Research
   requests (`isJ27ScopeCycle`), because earlier cycles never had them. The
   service accepts them only for those requests (403 or 400 otherwise), so a
   hand-made request can't write them on a D26 request.
3. **Placement.** On the J27 Overview, the Executive Summary card becomes
   "Summary for the Program Chairs" with three fields in one-page order:
   Executive Summary, Methodology, Personnel. The read-first layout and a
   single Edit / Save for the group stay as they are. The Staff rationale stays
   where it is (Initial Assessment), and the card names where to find it.
   - `IntakeFindings` drops Methodology and Personnel, so the edited text
     isn't shown under "Written by Claude". It keeps Claude's rationale, fit
     check and flags.
4. **Start from Claude's draft (Decision A).** On the Initial Assessment
   form's Staff rationale box, a button visible only when the box is empty and
   Claude's rationale exists. It fills the draft only; nothing is saved until
   Save assessment. Claude's rationale is already loaded on the page
   (`intake.rationale`), so no new read is needed.
5. **Reads.** The card reads through the narratives route, as now. The
   Overview and `IntakeFindings` keep `loadIntakeFields`. Make sure the
   Overview doesn't show the same text twice.
6. **Docs.** Update these:
   - the Atlas entries for the two fields (writer: Workbench staff save);
   - the API route security matrix row (same guard, wider field set);
   - the intake flow doc (staff edit after step 3);
   - the service catalog;
   - the alignment log, with the owner's decisions.

No schema change, migration or new route.

## Risks

- **Step 3 reruns after a PD edits.** Step 3 would overwrite the PD's text.
  Connor says step 3 never runs after staff review starts; ask him what stops
  it. If nothing does, the card shows a warning when a field changed under the
  PD (the ETag 409 already catches concurrent changes, but not a rerun between
  sessions).
- **Field length.** Methodology's length is unknown until the metadata read.
  Dataverse rejects an over-long write, and the service should catch it first
  with a clear message.
- **Privilege.** The Executive Summary editor already writes Request text
  fields as the staff member in production, and these are plain Memo fields
  on the same table. No new privilege is expected (unlike the discipline
  lookup). This hasn't been rehearsed.

## Release

Tier 2 (a new production write path). Build on a branch. Before merging,
rehearse on one Production test request with the local app and a
`DATAVERSE_REHEARSAL_GRANT` (recipe in `SESSION_PROMPT.md`):
- save each field;
- check a stale save gets 409;
- restore the original text.

## Tests

- **Service:** per-field limits; J27 scope refusal; only changed keys sent;
  permission (lead PD, superuser, other PD refused).
- **Route:** the security-matrix guard is unchanged.
- **Card:** three fields, read-first, one save, a 409 keeps the draft, and
  legacy requests show only the Executive Summary.
- **Staff rationale:** the draft button fills the box and doesn't save; it's
  hidden when the box has text.
- **Gates:** api-routes, atlas, doc-currency, fact-consistency,
  trust-boundary-guid, route-service-boundary, dataverse-access-layer.

## Open questions

1. Decision 1 (A / B / C).
2. Decision 2.
3. Should the short title (`wmkf_wmkfprojectdescription`) be editable here too?
   The CSO's "edit all AI draft text" may include it. A grantee-title job also
   writes that field.
4. Connor: what stops step 3 from rerunning after staff review starts?
