# One-page summary editing — plan (2026-11-29)

Status: **draft, revised after Codex adversarial review (2026-11-29). Not built.**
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
(waiting on the CSO, see Decision 1).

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

## Decisions for the owner

### Decision 1: which field is the one-page "Rationale for Recommendation"?

The app already has two rationales:
- Claude's: `wmkf_recommendationrationale`, labeled "Intake rationale (Claude)";
- the PD's: the Staff rationale.

Whether to keep earlier versions of the rationale is waiting on the CSO
(`J27_WORKBOOK_FIELD_MAP_2026-11-16.md`, decision 1).

- **A (recommended). The Staff rationale is the one-page rationale.** Claude's
  stays read-only as the draft. The Staff rationale box gets a "Start from
  Claude's draft" action that fills an empty box.
  - No new field and no change to the read model or the Chairs step.
  - Claude's intake version stays intact, which partly answers the
    versioning question.
  - Step 3 doesn't write the Staff rationale, so it isn't exposed to reruns.
  - Its edit permission is wider than the other three fields'; see Decision 3.
- **B. Edit Claude's rationale in place** through the narrative editor.
  - It inherits lead-PD-or-superuser editing and the step-3 exposure.
  - Two rationales remain.
- **C. Edit Claude's rationale in place and retire the Staff rationale.** One
  field, but the read model, the Scoring form, the Chairs step and their
  tests all change.

### Decision 2: edit Methodology and Personnel in place?

Recommended: **yes**, overwriting Claude's text in the same field, as the
Executive Summary does.

- This depends on the step-3 barrier (release prerequisite 1).
- Recovering Claude's original relies on Dynamics audit history. Whether
  field-level audit is on for these hand-made columns is checked in the
  metadata read (prerequisite 2).

### Decision 3: who may edit the one-page rationale (under A)?

- **Recommended: lead PD or superuser**, matching the other three one-page
  fields.
  - Applied to the Staff rationale in both save paths: the assessment save
    (also for same-decision edits) and the older rationale route.
  - The check runs inside the same request version (ETag) check.
  - Decline reason and notes keep today's rule.
- **Alternative: keep today's rule** (any staff member may edit the rationale)
  and accept that another PD can change the text the Chairs see.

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
3. **Owner rulings** on Decisions 1–3, recorded in the alignment log.

## Build (assuming A, yes and lead-only)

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
5. **Rationale (A + lead-only).**
   - Add the lead-PD-or-superuser check to the rationale in
     `assessment-service.js` (also for same-decision edits) and in
     `initial-assessment-rationale-service.js`. Both checks run before the
     ETag-conditioned PATCH.
   - The UI shows the rationale read-only to others.
   - Add "Start from Claude's draft": visible only when the box is empty and
     Claude's rationale is loaded (`intake.rationale`). It fills the draft
     only; nothing is saved until Save assessment.
6. **Docs.** Update these:
   - the Atlas entries for the three fields (new writer, permission);
   - the API route security matrix (both routes);
   - the intake flow doc (the barrier, staff edits after step 3);
   - the service catalog;
   - the alignment log.

No schema change, migration or new route.

## Tests

- **Characterization first (Tier 2).** Pin today's behavior before changing it:
  - the narrative editor on a D26 request;
  - a same-decision rationale edit by a non-lead staff member (today
    allowed);
  - the older rationale route.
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
- **Rationale:** a non-lead same-decision edit is refused in both paths, and a
  direct request to the older route is refused; decline reason and notes are
  unchanged.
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
    - a non-lead save is refused;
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

1. Decisions 1–3.
2. Connor: the step-3 barrier and in-flight runs (prerequisite 1).
3. Should the short title (`wmkf_wmkfprojectdescription`) be editable here too?
   The CSO's "edit all AI draft text" may include it. Step 3 and the
   grantee-title job both write that field.
