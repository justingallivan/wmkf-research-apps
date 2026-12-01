# One-page summary editing — plan (2026-11-29)

Status: **rehearsed on test request 1003544 and merged to `main` (owner-approved, 2026-11-29); after-deploy checks passed 2026-12-01 (Session 703).**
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
    - Methodology: `wmkf_ai_methodologysummary` (Memo, 1,000,000).
    - Personnel: `wmkf_ai_teaminfo` (Memo, 1,000,000; the Atlas said 8,000).
    - Rationale: `wmkf_recommendationrationale` (Memo, 1,000,000).
    - Also: Executive Summary 100,000 and Staff rationale 10,000. All five are
      readable and updatable, and field, table and organization audit are
      on [VERIFIED via owner-run `probe-one-page-summary-fields.cjs --target=prod`, 2026-11-29].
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
  - The owner confirmed on 2026-11-29 that the flows stop long before PDs use
    the Workbench and aren't rerun (prerequisite 1).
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
   - Step 3 can't overwrite staff edits in practice (prerequisite 1).
   - Claude's original survives in Dynamics audit history, which is on for these
     fields (prerequisite 2).
3. **All four one-page fields are edited by the lead PD or a superuser.** That
   includes the Staff rationale.
   - The narrative editor's rule already covers Executive Summary,
     Methodology and Personnel.
   - The Staff rationale gains the same check in both of its save paths: the
     assessment save (also for same-decision edits) and the older rationale
     route.
   - Decline reason and notes keep today's rule.
   - This revises an earlier same-day ruling that left the Staff rationale
     open to anyone with access.
4. **Length is a soft word-count warning, never a blocker** (build step 3).
5. **No Executive Summary on earlier cycles** (owner, 2026-11-29, during the
   rehearsal).
   - The card showed an empty editor on D26 request 1002852. Earlier cycles
     never had an Executive Summary, and no one has written one there.
   - Pre-2027 and unlinked requests now show no card, and the service refuses
     their saves (`cycleScope: false`).

## Release prerequisites (before any production write is enabled)

1. **Step 3 doesn't overwrite staff edits: settled by the owner, 2026-11-29.**
   - Connor's intake flows stop running long before PDs use the Workbench,
     and he doesn't rerun them. Only surgical changes to documents may occur
     afterwards.
   - No barrier rehearsal is needed.
   - Residual risk, accepted: a manual rerun of step 3 on a request would
     replace staff text. Recovery is in "Code rollback is not data rollback"
     below.
2. **Metadata read: done for Production, 2026-11-29.**
   - Run as `node scripts/probe-one-page-summary-fields.cjs --target=prod`.
   - Every field is present, readable and updatable.
   - Field, table and organization audit are all on, so Claude's original
     text is recoverable from audit history after an in-place edit.
   - Lengths are under Current state.
   - The sandbox (`--target=sandbox`) hasn't been checked. It's only needed if
     the build is exercised against the sandbox; the separate read keeps a
     missing column from breaking the page.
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
     Dynamics enforces regardless: Executive Summary 100,000 characters,
     Methodology and Personnel 1,000,000, and the Staff rationale 10,000. These are many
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
5. **Rationale (owner decisions 1 and 3).**
   - Add the lead-PD-or-superuser check to the Staff rationale in
     `assessment-service.js`, so it also covers same-decision edits, and in
     `initial-assessment-rationale-service.js`. Both checks run before the
     ETag-conditioned PATCH.
   - Other staff see the rationale read-only.
   - Add "Start from Claude's draft": visible only to editors, only when the
     box is empty and Claude's rationale is loaded (`intake.rationale`). It
     fills the draft only; nothing is saved until Save assessment.
6. **Docs.** Update these:
   - the Atlas entries for the three fields (new writer, permission);
   - the API route security matrix (narrative route: the wider field set and the Research scope; both rationale routes: the lead-PD-or-superuser check);
   - the intake flow doc (flows stop before staff use; staff edit these fields afterwards);
   - the service catalog;
   - the alignment log.

No schema change, migration or new route.

## Tests

- **Characterization first (Tier 2).** Pin today's behavior before changing it:
  - the narrative editor on a D26 request;
  - a same-decision rationale edit by a non-lead staff member (allowed today);
  - the older rationale route.
- **Service:**
  - text over the word target saves;
  - text over the column maximum is refused with a clear message, and the
    draft is kept;
  - only changed keys sent;
  - lead PD, superuser and other PD (refused);
  - new fields refused on a 2027 request in another program, a request with no program,
    a pre-2027 request, and on a catalog failure;
  - Executive Summary still reads and saves when the second read fails;
  - a write of an unavailable field is refused.
- **Rationale:**
  - a non-lead same-decision edit is refused in both paths;
  - a direct request to the older route is refused;
  - decline reason and notes are unchanged.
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

- **Branch:** `claude/one-page-summary-editing`, rebased onto `main` at
  `4dfd904e3`. The merge commit is recorded at merge time.
- **Rehearsal, done 2026-11-29** (Mode D).
  - Setup:
    - local app on `localhost:3000` against production Dynamics;
    - `DATAVERSE_ALLOW_PROD_READS=yes` and `DYNAMICS_IMPERSONATION_ENABLED=true`;
    - a `DATAVERSE_REHEARSAL_GRANT` for PATCH on `akoya_requests` record
      `8b9af1cf-9261-49e8-9d84-bb887466b8b4` (test request 1003544) only,
      expiring 2026-11-30T04:33:59Z.
  - Actor: the owner's staff identity (the owner ran each step from the browser
    console while signed in).
  - Results:
    - Read-only first: D26 request 1002852's Overview loaded. It showed an
      empty Executive Summary editor, which led to owner decision 5; after the
      fix, earlier cycles show no card.
    - 1003544 read `onePage: "available"` and `canEdit: true` at
      `W/"110216553"`. Before-values were saved as `before-1003544.json`
      (lengths 1,097 / 582 / 1,084).
    - Preflight: PASS. Version unchanged, `cycleScope` true.
    - Save all three fields with a marker line: PASS (HTTP 200).
    - Read back: PASS (version `W/"110685194"`).
    - Stale save with the original version: PASS (HTTP 409, nothing written).
    - Restore of the original text: PASS (HTTP 200; read-back equals the
      before-values; final version `W/"110685199"`).
- **Not rehearsable locally:** the Staff rationale save. Its route opens only
  on a production deployment (`productionWorkbenchFieldsReady`).
  - Covered by unit tests: the lead or superuser is allowed and other staff
    are refused, in both save modes.
  - **After deploy:** the owner opens 1003544's Initial Assessment, edits and
    restores the Staff rationale, and confirms "Start from Claude's draft"
    appears only when the box is empty.
  - **Done 2026-12-01 (Session 703, PASS).** 1003544's Overview shows the
    card; D26 request 1002852 shows none. On 1003544 (no scoring decision),
    "Start from Claude's draft" showed for an empty box and hid once text was
    typed; nothing was saved, because saving would record "Scored" and the
    form cannot return to no decision. The save and restore ran on test request
    1003542, already Scored: a plain-text rationale saved through Save
    assessment and survived reload, then an empty rationale saved and the
    reload showed the box empty with the button back.
- **Unit-test only:** a non-lead save being refused (narrative fields and Staff
  rationale), since the rehearsal actor is the lead PD or a superuser.
- **Durable writes made:** three PATCHes on 1003544 (save, restore) plus the
  refused stale attempt. Net change: none; the text equals the before-values.
- **Gates:** see the merge record. The full unit suite and the touched-surface
  gates were green before the rehearsal.
- **Last-known-good production deployment:**
  `wmkfresearchapps-bv0km39wr-justin-gallivans-projects.vercel.app` (`main` at
  `4dfd904e3`; Ready per `vercel ls --prod`, 2026-11-29). Rollback is to
  promote it back, and only the owner may do so.
- **Owner decision to merge and push `main`:** approved by the owner, 2026-11-29 (fast-forward from `4dfd904e3`).
- **After deploy:**
  - staff sign-in;
  - a read-only Overview check on a J27 request (the one-page card renders);
  - a D26 request shows no Executive Summary card;
  - the Staff rationale check above.

**Code rollback is not data rollback.** Reverting the deployment stops new
edits but doesn't restore text. If a bad save or a step-3 overwrite replaces
text in production:
- the before-value comes from Dynamics audit history (on for all these fields,
  prerequisite 2);
- otherwise from Claude's original, regenerated by rerunning step 3 on that
  request (Connor), which also discards staff edits.

The owner decides which, per request.

## Open questions

1. Should the short title (`wmkf_wmkfprojectdescription`) be editable here too?
   The CSO's "edit all AI draft text" may include it. Step 3 writes that
   field (the app's grantee-title job was retired 2026-11-30).
