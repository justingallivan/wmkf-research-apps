# One-page summary editing — plan (2026-11-29)

Status: **draft, revised after Codex adversarial review; owner decisions recorded (2026-11-29). Not built.**
Owner: Justin. Author: Claude (Session 699), branch `claude/session-2026-11-28`.

## Why

The CSO's PD workflow (2026-11-29; not stored in the repo) has Lead PDs edit
all AI draft text before the First Cut meeting (about Jan 14), then edit and
approve the four text fields of the one-page Program Chairs summary:
**Executive Summary, Methodology, Personnel and Rationale for Recommendation**
(one-pagers due about Feb 10–12, per the alignment log's timeline).
Connor/Duncan format the page from that text, outside the app.

Today only the Executive Summary is editable. The other three are read-only
in the "Intake findings" card on Initial Assessment.

Out of scope: the "ready" and "all PDs agree" sign-off flags (next plan);
the short title; keywords and discipline (separate branch); rationale versions
(waiting on the CSO, see owner decision 1).

## Current state

- **Executive Summary editor** [VERIFIED via `lib/services/workbench/request-narratives-service.js:15-77`].
  - Field: `wmkf_layabstract`.
  - `shared/config/requestNarratives.js` lists the editable fields. The
    service builds one unconditional SELECT from that list (`:15-16`), so
    every field added there is read on every GET and PATCH.
  - The save requires a concrete ETag and uses `ifMatch`. It writes as the
    signed-in staff member with `noFallback` and sends only changed keys.
  - Only the lead PD (`_wmkf_programdirector_value`) or a superuser with a
    linked staff identity may edit (`:33-38`). Preview read-only and
    impersonation-off block edits.
  - One length cap, 100,000 characters, applies to every field.
  - No cycle or program check: the editor works on any request.
  - Route: `pages/api/workbench/request-narratives.js`. UI:
    `shared/components/workbench/RequestNarrativesCard.js`.
- **The three read-only fields** [VERIFIED via `resolve-request-service.js:59-63,86,145-158`]:
  - Fields:
    - Methodology: `wmkf_ai_methodologysummary` (Memo; length not recorded).
    - Personnel: `wmkf_ai_teaminfo` (Memo, 8,000, per the Atlas).
    - Rationale: `wmkf_recommendationrationale` (Memo; length not recorded).
  - They're hand-made columns, so `loadIntakeFields` reads them in a second,
    separately caught read: a missing column marks the block unavailable
    instead of failing the page.
  - That read runs only when `inScope` (phase release admitted and a
    2027-or-later cycle).
  - Shown by `IntakeFindings` in `shared/components/workbench/IntakeFields.js`.
- **Research scope** [VERIFIED via `j27-read-model.js:100-104`, `j27-read-model-inputs.js:164-166`]:
  - `isJ27ScopeCycle` checks only the cycle code and year.
  - `isJ27StageRow(row, scope)` adds Research membership (`isReadinessOnlyRow`),
    with the scope from `resolveDiscoveryScope()`, which reads the program
    catalog by name. An empty scope means no stage anywhere (fail closed).
- **Staff rationale** [VERIFIED via `assessment-service.js:36-52`; `initial-assessment-rationale-service.js:24-33`]:
  - Field: `wmkf_initialassessmentrationale` (Memo, 10,000).
  - It's saved with Save assessment when the decision is Scored. The read
    model asks for it, and the Recommendation to Chairs step requires it.
  - **Permission differs from the narrative editor.** The lead-PD-or-superuser
    check applies only when the decision changes. Any staff caller with a
    linked identity can rewrite the rationale under the same decision, and
    the older rationale route writes with no lead check.
  - That was a deliberate choice for annotations (field map, single-save
    follow-up, 2026-11-19).
- **Who writes the AI text** [REPORTED by Connor, `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md:203-215`]:
  - Intake step 3 overwrites every listed field on each run and "never runs
    after staff review starts."
  - Nothing in the repo says what enforces that.
  - The overwrite list includes `wmkf_layabstract`, so **the live Executive
    Summary editor already carries this exposure**.

## Owner decisions (2026-11-29)

1. **The Staff rationale is the one-page "Rationale for Recommendation"** (option A).
   - Claude's `wmkf_recommendationrationale` stays read-only as the draft.
   - The Staff rationale box gets "Start from Claude's draft."
   - No new field and no change to the read model or the Chairs step.
   - Step 3 doesn't write the Staff rationale, so reruns can't overwrite it.
   - Rejected:
     - editing Claude's rationale in place (two rationales remain);
     - retiring the Staff rationale (wide change).
   - Whether to keep earlier rationale versions still waits on the CSO
     (`J27_WORKBOOK_FIELD_MAP_2026-11-16.md`, decision 1).
2. **Methodology and Personnel are edited in place**, overwriting Claude's text
   as the Executive Summary does.
   - This depends on the step-3 barrier (prerequisite 1).
   - Claude's original survives only in Dynamics audit history, if audit is on
     (prerequisite 2).
3. **Anyone with Workbench access may edit the Staff rationale.** Today's rule
   stands: the lead-PD-or-superuser check applies only to changing the scoring
   decision.
   - No permission change in either rationale save path.
   - Executive Summary, Methodology and Personnel keep the narrative editor's
     lead-PD-or-superuser rule. Whether those should open up too wasn't
     asked; see open question 1.
4. **Length is a soft word-count warning, never a blocker** (build step 3).

## Release prerequisites (before any production write is enabled)

1. **Step-3 overwrite barrier, confirmed and rehearsed.**
   - Connor states what stops step 3 after staff review starts (which
     field or condition), and what happens to a run already queued or in
     flight.
   - On one Production test request: a staff save, then Connor reruns step 3.
     The staff text must survive.
   - If no barrier exists, Connor adds one, for example skipping a field that
     isn't empty, or skipping once a staff-review flag is set.
   - This also closes the gap for the live Executive Summary editor.
2. **Owner-run, read-only metadata read** of the three columns:
   - maximum length;
   - field-level audit enabled;
   - presence in the sandbox and Production.

   No production read without the owner.
3. **Owner decisions** recorded in the alignment log (done with this revision).

## Build

1. **Separate read for the new fields.**
   - The Executive Summary keeps its own SELECT and works as today, on every
     request.
   - Methodology and Personnel are read in a second read that runs only for
     in-scope requests.
   - If that read fails (for example a column missing from a target), the
     card shows the two fields as unavailable and the Executive Summary still
     works.
   - A write of an unavailable field is refused.
   - Per-field config adds `column`, `maxLength` (the column's maximum),
     `wordTarget` and `j27Only`.
2. **Server-side Research scope.**
   - Reads and writes of the new fields require a phase release admitted
     (`workbenchPhaseReleaseAdmitted`), then `isJ27StageRow(row, scope)` with
     the scope from `resolveDiscoveryScope()`. This matches how
     `resolve-request-service.js:145-158` decides `inScope`.
   - The request read adds the linked cycle and program columns that
     `isJ27StageRow` needs.
   - A catalog failure or empty scope refuses the new fields (fail closed).
   - The Executive Summary is unaffected.
3. **Length: a soft word-count warning, never a blocker** (owner, 2026-11-29).
   - Each field shows a live word count, with a target taken from the J27
     application instructions:
     - Executive Summary: 200 words;
     - Methodology: 100 words;
     - Staff rationale: 100 words;
     - Personnel: no target, since it scales with team size.
   - Past the target, the count turns amber and says the one-page target is
     exceeded. The PD can save anyway.
   - Targets live in the per-field config (`wordTarget`), not in the service,
     which doesn't check words.
   - The only hard limit is the Dataverse column's own maximum, which
     Dynamics enforces regardless: Personnel 8,000 characters, the Staff
     rationale 10,000, and Methodology from prerequisite 2. These are many
     times the one-page targets.
     - The service checks the column maximum before the PATCH so a PD gets a
       clear message, not a Dataverse error.
     - The draft is kept.
4. **Placement.**
   - On the J27 Overview, the Executive Summary card becomes "Summary for the
     Program Chairs": Executive Summary, Methodology and Personnel in
     one-page order.
   - The read-first layout and one Edit / Save stay.
   - The card points to the Staff rationale on Initial Assessment.
   - `IntakeFindings` drops Methodology and Personnel, so staff-edited text
     isn't shown under "Written by Claude". It keeps Claude's rationale, fit
     check and flags.
   - Legacy and non-Research requests show only the Executive Summary, as
     today.
5. **Start from Claude's draft (owner decision 1).**
   - Add a button to the Staff rationale box on the Initial Assessment form.
   - Visible only when the box is empty and Claude's rationale is loaded
     (`intake.rationale`); no new read.
   - It fills the draft only. Nothing is saved until Save assessment, and the
     save paths and their permissions are unchanged (owner decision 3).
6. **Docs.** Update these:
   - the Atlas entries for the three fields (new writer, permission);
   - the API route security matrix (narrative route: the wider field set and the Research scope);
   - the intake flow doc (the barrier, staff edits after step 3);
   - the service catalog;
   - the alignment log.

No schema change, migration or new route.

## Tests

- **Characterization first (Tier 2).** Pin today's behavior before changing it:
  - the narrative editor on a D26 request;
  - a same-decision rationale edit by a non-lead staff member stays allowed
    (owner decision 3).
- **Service:**
  - text over the word target saves;
  - text over the column maximum is refused with a clear message, and the
    draft is kept;
  - only changed keys sent;
  - lead PD, superuser and other PD (refused);
  - new fields refused on a 2027 SoCal request, a request with no program,
    a pre-2027 request, and on a catalog failure;
  - Executive Summary still reads and saves when the second read fails;
  - a write of an unavailable field is refused.
- **Card:**
  - three fields, read-first, one save;
  - word count turns amber past the target and Save stays enabled;
  - a 409 keeps the draft;
  - unavailable fields are shown as such;
  - legacy requests show the Executive Summary only.
- **Draft button:** fills the box without saving; hidden when the box has text.
- **Gates:** api-routes, atlas, doc-currency, fact-consistency,
  trust-boundary-guid, route-service-boundary, dataverse-access-layer,
  dynamics-context-boundary.

## Tier 2 release record

Required by `docs/CAMPAIGN_RELEASE_AND_DATAVERSE_TEST_STRATEGY.md` §4 Tier 2
and §10. Filled in before the merge to `main`:

- **Branch and commit.**
- **Rehearsal:** local app against production Dynamics (Mode D), with a
  `DATAVERSE_REHEARSAL_GRANT` limited to PATCH on one named test request
  (recipe in `SESSION_PROMPT.md`).
  - Actor: the owner's staff identity.
  - Scenarios:
    - save each field;
    - a stale save gets 409;
    - a non-lead save of the three narrative fields is refused;
    - the step-3 rerun (prerequisite 1).
- **Expected durable writes:** the three fields and the Staff rationale on the
  named test request only. Before-values are recorded so the text can be
  restored. The cleanup owner is Claude, with the owner running the restore.
- **Gates run and their results.**
- **Last-known-good production deployment** (Vercel deployment and `main`
  commit) and the rollback path: promote it back. The person authorized is
  the owner.
- **Owner decision to merge and push `main`.**
- **After deploy:** staff sign-in, then one read-only Overview check on a J27
  request.

**Code rollback is not data rollback.** Reverting the deployment stops new
edits but doesn't restore text. If a bad save or a step-3 overwrite replaces
text in production:
- the before-value comes from Dynamics audit history (if prerequisite 2 shows
  audit on);
- otherwise from Claude's original, regenerated by rerunning step 3 on that
  request (Connor), which also discards staff edits.

The owner decides which, per request.

## Open questions

1. Should Executive Summary, Methodology and Personnel also be editable by
   anyone with access, to match the Staff rationale? Today only the lead PD
   or a superuser can edit them.
2. Connor: the step-3 barrier and in-flight runs (prerequisite 1).
3. Should the short title (`wmkf_wmkfprojectdescription`) be editable here too?
   The CSO's "edit all AI draft text" may include it. Step 3 and the
   grantee-title job both write that field.
