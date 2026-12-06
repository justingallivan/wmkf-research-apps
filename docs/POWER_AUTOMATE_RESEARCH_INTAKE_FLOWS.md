---
title: "Power Automate Research Intake Flows"
domain: document-workflows
kind: spec
status: active
summary: "Connor's Research intake flow map: what each Power Automate step writes, where and when. Steps 1, 2, 3 and 5 live (2026-11-30)."
canonical: true
owner: product-engineering
last_verified: 2026-11-30
related:
  - docs/POWER_AUTOMATE_PROPOSAL_FILE_CONTRACT.md
  - docs/DATAVERSE_SHAREPOINT_FILE_MODEL.md
  - docs/plans/PA_PROMPT_DELIVERY_HANDOFF_2026-11-16.md
  - docs/plans/PREFLIGHT_PROMPTS_HANDOFF_2026-11-10.md
  - docs/BACKEND_AUTOMATION_PLAN.md
---

# Power Automate Research Intake Flows

## Provenance and how to read this

**Source:** Connor's "Research intake — what is written where, and in what format",
as of 2026-11-20, sent to the owner as a text file
(`intake-field-map-2026-11-20.txt`). Sections 1–8 below transcribe it in the same
structure and wording, with every field name, option value, length and JSON
format copied exactly. Two changes only: section headings were turned into
Markdown, and the two example PD nicknames in the PD-scores format were replaced
with placeholders. **Edits since (2026-11-30):** the status of steps 3 and 5 (the
sequence block, the flag row in section 1, the section 5 and 7 headings) and the
"Prompt" cells for PD scores, injection and compliance in section 5 were updated
from the owner's statement and the owner-run probes below. Everything else is
Connor's 2026-11-20 text.

**Evidence level:** the flow behavior in sections 1–8 (what runs when, what each
step writes, status labels) is **Connor's report** `[REPORTED by Connor 2026-11-20]`.

What was independently checked (owner-approved, read-only Production metadata reads
through the repo's interlocked Dataverse client, 2026-11-20; no request or
applicant rows read):

- **Fields: all 57 named fields exist** on `akoya_goapplystatustracking` (2),
  `akoya_request` (30, including `akoya_programid`), `wmkf_apprequestperson` (8),
  `wmkf_programlevel3` (7), `wmkf_ai_run` (9) and `account` (1), with the option
  values the map gives `[VERIFIED via attribute metadata]`. Label differences only:
  `682090003` is "Document done", and `682090004`/`682090005` read "AI Review …".
  `wmkf_apprequestperson.wmkf_role` also has Senior Personnel, Key Personnel and Other
  (`100000002`–`100000004`) beyond the PI/Co-PI the map uses. `wmkf_ai_run.wmkf_ai_status`
  also has `682090002` Needs Review; `wmkf_ai_runsource` also has PowerAutomate Manual
  `682090005` and three Vercel values.
- **Lookup targets:** `wmkf_programlevel3.wmkf_keywordinternalprogram` →
  `akoya_program` (the same table as the request Program field `akoya_programid`);
  `wmkf_programlevel3.wmkf_parentgrantprogram` → `wmkf_grantprogram`;
  `akoya_request.wmkf_programareaserved` → `wmkf_programlevel3`
  `[VERIFIED via LookupAttributeMetadata]`.
- **Flows: not verifiable from the app identity.** No cloud flow (workflow category
  5) visible to the Dataverse application user is named "Research Application
  Fields", "Research Application Documents" or "Research Intake Staff Version"; a
  broader search for names containing Research/Intake/Application found only
  unrelated Sales/GOapply flows. The flows' existence and on/off state are therefore
  `UNKNOWN` to us (likely not shared with the application user, as in the 2026-07-27
  probe) — rely on Connor for status.

- **Steps 3 and 5 ran on a J27 request (2026-11-30).** Owner-run read-only
  probes of J27 test request 1003542:
  - `scripts/probe-intake-step3-outputs.cjs`: 13 of the 15 step-3 output fields in
    section 5 hold values. `wmkf_ai_injectionnotes` is empty and
    `wmkf_ai_injectionflag` reads No. That No is not a screening result: the
    probe ran before Connor reported his phrase-list check built, and he is not
    building much around the flag (section 10 question 10). There are 58 `wmkf_ai_run` rows with run source PowerAutomate Auto
    (plus three PowerAutomate Test rows), from six full passes between 2026-11-21
    and 2026-11-24. Each pass ran `grantee-title.generate`,
    `intake.executive-summary`, `intake.methodology`, `intake.personnel`,
    `intake.rationale`, `intake.keywords`, `intake.fit-assessment`,
    `intake.clerical` and `intake.pd-scores` `[VERIFIED via owner-run probe]`.
    No pass ran an injection prompt or a separate methods prompt; the latter is
    evidence, not an answer, on section 10 question 6.
  - `scripts/probe-staff-version-match.mjs`: the request folder holds the staff
    version (`<AKA>_<Primary Keyword>_Staff-Version_1003542.pdf` at the root),
    `AI Materials/Narrative-Bibliography_1003542.pdf`, and the step-5 derived
    files in `Submission-Documents/`; the app's matcher finds the staff version
    `[VERIFIED via owner-run probe]`.

Do not upgrade other lines to verified without a named, owner-approved read.

**Status labels are Connor's (2026-11-20 definitions) and must not be rounded up:**

| Label | Meaning |
|---|---|
| `[LIVE]` | running in production |
| `[BUILT]` | built and tested, live once step 3 exists (no step carries this label since 2026-11-30) |
| `[PLANNED]` | design decided, not built |
| `[MANUAL]` | set by staff, no flow writes it |

**Current status (2026-11-30):** steps 1, 2, 3 and 5 are **LIVE** for real J27
requests (owner, 2026-11-30; steps 3 and 5 observed on test request 1003542, see
above); steps 6–7 are **PLANNED**; steps 0 and 4 are vendor/manual. Connor's
2026-11-20 map had step 3 as PLANNED and step 5 as BUILT, waiting on step 3; the
section labels below are updated to the current status.

**Scope:** Research applications on the production phase only (phase
`51cf300c-f2b1-f111-aaac-000d3a361c1f`). All names are Dataverse logical names;
"request" means `akoya_request`.

## Sequence at a glance

```text
Step 0  Portal (vendor)           creates request, simple form fields, uploads to SharePoint
Step 1  Application data  LIVE    request fields, personnel, suggested reviewers, CRO
          └─ wmkf_ingeststage: Tables in progress → Tables done ───────┐
Step 2  Documents         LIVE    Submission-Documents/*.pdf          ◄┘
          └─ Documents in progress → Documents done ──────────────────┐
Step 3  AI review         LIVE    prompts → request fields, keyword rows, AI run log ◄┘
          └─ AI review in progress → AI review done (= awaiting coordinator review)
Step 4  Coordinator review MANUAL akoya_submissionaccepted = Yes (+ fix primary discipline)
          └─ triggers ────────────────────────────────────────────────┐
Step 5  Staff version     LIVE    staff-version PDF, front matter, Narrative-Bibliography ◄┘
Step 6  PD assignment     PLANNED batch, started by staff after the deadline
Step 7  PD packets        PLANNED batch, started by staff; safe to re-run
```

## 1. Stage tracking

On the status tracking row, `akoya_goapplystatustracking`:

| Field | Type | Values / meaning |
|---|---|---|
| `wmkf_ingeststage` | Choice | The relay between the automated steps. `682090000` Tables in progress (step 1 start; also the reset on resubmission) · `682090001` Tables done (step 1 end → triggers step 2) · `682090002` Documents in progress · `682090003` Documents done (step 2 end → triggers step 3) · `682090004` AI review in progress · `682090005` AI review done (step 3 end = awaiting coordinator review) · `682090006` Failed |
| `wmkf_ingesterror` | Text (2,000) | `"<Step>: <message>"` for the last failure; cleared when a step starts. |

After step 3, state lives on the request:

| Field | Who writes it | Meaning |
|---|---|---|
| `akoya_submissionaccepted` | [MANUAL] | Coordinator acceptance; triggers step 5. |
| `wmkf_phistaffversioncompleteflag` | Step 5 (live) | Set by step 5 on success. Not yet checked on a request. |
| `wmkf_readyforreview` | [MANUAL] | Staff handoff for review; no flow writes it. |

- **Resubmission:** step 1 clears `akoya_submissionaccepted` and
  `wmkf_phistaffversioncompleteflag`.
- Step 3 sets `akoya_submissionaccepted` to **No** if it was already Yes
  (acceptance must follow the AI review).

## 2. Step 0 — Portal (vendor automations, not Connor's)

Creates the request and maps the simple form fields, **for example** (Connor's
list is illustrative, not exhaustive): `akoya_title`, `akoya_request` (amount),
`akoya_expenses` (budget), `wmkf_summaryscientificquestion`,
`wmkf_summarypotentialimpact`, `wmkf_summaryrisks`, `wmkf_summaryenablingadvances`,
`wmkf_summarynewarea`, `wmkf_summarypeergroups`, `wmkf_summarypriorsupport`,
`wmkf_summaryaiuse`, `wmkf_granteeimagecaption`, `wmkf_iacucanimalmodels`,
`wmkf_pipublications`, `wmkf_abstract` (raw; cleaned by step 1).

Uploads land in the request's SharePoint folder (akoyaGO site, `akoya_request`
library).

## 3. Step 1 — Application data `[LIVE]` (flow: Research Application Fields)

### Request (`akoya_request`)

| Field | Content |
|---|---|
| `wmkf_abstract` | Text. Applicant abstract, cleaned in place (PDF line breaks removed). |
| `wmkf_excludedreviewers` | JSON text (since 2026-11-20; earlier: one reviewer per line, `{first} {last} ({info}) — {reason}`). Shape `{"schema":"wmkf-excludedreviewers/1","source":"applicant","reviewers":[{"firstName","lastName","info","reason"}]}` [VERIFIED 2026-11-20 via owner-approved read-only Production read of test request 1003526 after Connor's end-to-end rerun]. `firstName`, `lastName` and `reason` are required on the form; `info` is optional free text that may hold the institution. Empty JSON when no one is excluded (the field is optional on the form). |
| `wmkf_projectleader` | Lookup → `contact`. The PI's contact. |
| `wmkf_type` | = Program |
| `wmkf_grantprogram` | = Research |
| `wmkf_request_type` | = Request |
| `wmkf_phaseistatus` | = Pending Committee Review |
| `wmkf_numberofyearsoffunding` | = 3 |
| `wmkf_grantcycle` | From the GOapply opportunity. |

Not in Connor's list: the legacy Program field `akoya_programid` (see
section 9).

### Personnel (PI + co-PIs) — clear-and-rebuild on each run

- **`contact`** — matched on `emailaddress1` (created if new): `firstname`,
  `lastname`, `salutation`, `jobtitle`, `department`, `wmkf_orcid`,
  `wmkf_copiorganizationname` (institution as typed), `wmkf_co_pi` (co-PIs),
  `parentcustomerid` (fill-if-empty).
- **`wmkf_apprequestperson`** — one row per person: `wmkf_request`,
  `wmkf_contact`, `wmkf_role` (`100000000` PI / `100000001` Co-PI),
  `wmkf_lineorder` (form order, PI = 1), `wmkf_projectresponsibilities` (stated
  role, up to 150 characters), `wmkf_institutionatawardraw` (institution as
  typed), `wmkf_institutionataward` (account, when it resolves),
  `wmkf_assignmentkey`.

### Suggested reviewers (5 per application) — never deleted or rebuilt

- **`wmkf_potentialreviewers`** — matched on `wmkf_emailaddress` (created if new):
  `wmkf_firstname`, `wmkf_lastname`, `wmkf_name`, `wmkf_title`,
  `wmkf_organizationname` / `wmkf_primaryaffiliation`.
- **`wmkf_appreviewersuggestion`** — one row per request + reviewer:
  `wmkf_request`, `wmkf_potentialreviewer`, denormalized
  `wmkf_reviewerfirstname` / `lastname` / `title` / `affiliation` / `email`,
  `wmkf_notes` = stated expertise, `wmkf_sources` = `"applicant"` (appended to an
  existing row's sources), `wmkf_suggestionlabel` = `"{title} — {first} {last}"`,
  `wmkf_applicantdisposition` = Recommended (`100000000`) [REPORTED by Connor
  2026-11-20: already added; every request from now on gets it. Test requests
  written before the change have a blank disposition]. `wmkf_selected` is not in
  Connor's list but reads `false` [VERIFIED 2026-11-20 via owner-approved read-only Production read of test request 1003526 (created 2026-11-17): five suggestion rows with `wmkf_sources` = `"applicant"`, blank disposition (created before Connor's change), `wmkf_selected` = false; all five request lookups empty].
- **Not written:** the request's legacy reviewer lookups
  `wmkf_potentialreviewer1`–`5`. Connor calls them deprecated [REPORTED by Connor
  2026-11-20].

### Chief research officer

`contact` (matched on email) → `account.wmkf_researchleader` on the **applicant
organization**, NOT the request's own `wmkf_researchleader`.

## 4. Step 2 — Documents `[LIVE]` (flow: Research Application Documents)

No Dataverse fields beyond the stage. SharePoint, in the request folder:

```text
Submission-Documents/Project-Narrative_<num>.pdf
Submission-Documents/Bibliography_<num>.pdf
Submission-Documents/Biosketches_<num>.pdf
Submission-Documents/Other-Support_<num>.pdf
Submission-Documents/Collaboration-Letters_<num>.pdf          (if uploaded)
Submission-Documents/Graphical-Abstract_<num>.<png|jpg>
Submission-Documents/declarationofstatus_<applicant AKA or name>.pdf   (if uploaded)
```

## 5. Step 3 — AI review `[LIVE]`

Prompts marked "tested" have passed on a test request. Each task is one prompt
from `wmkf_ai_prompt`, run in sequence on the same cached documents. **Every field
is overwritten on each step-3 run** (it never runs after staff review starts).

**Staff edits after step 3** (Production-live 2026-11-29, `main` `42af0a2fc`). The Workbench lets the lead PD or a superuser edit `wmkf_layabstract`,
`wmkf_ai_methodologysummary` and `wmkf_ai_teaminfo` in place for the one-page Program
Chairs summary. Owner, 2026-11-29: the intake flows stop long before PDs use the
Workbench and are not rerun, so a rerun of step 3 would replace staff text (recoverable
from Dynamics audit history). Plan: `docs/plans/ONE_PAGE_SUMMARY_EDITING_PLAN_2026-11-29.md`.

### Request (`akoya_request`)

**HTML narratives (December 3, 2026).** [Verified via Production Admin readback] The current prompts return a single HTML paragraph on success. Executive Summary, Methodology and Personnel return it in the existing JSON narrative property. Rationale returns raw HTML. Connor will verify version selection and Word rendering on the next run.

| Field | Type | Content | Prompt |
|---|---|---|---|
| `wmkf_wmkfprojectdescription` | Text (2,000) | Short project title. | `grantee-title.generate` (tested) |
| `wmkf_layabstract` | Text | Executive Summary HTML paragraph, at most 200 words. | `intake.executive-summary` (v4) |
| `wmkf_ai_methodologysummary` | Text | Methodology HTML paragraph, at most 100 words. | `intake.methodology` (v5) |
| `wmkf_ai_teaminfo` | Text | Personnel HTML paragraph in roster order, with investigator names underlined at first mention. | `intake.personnel` (v6) |
| `wmkf_recommendationrationale` | Text | Generated rationale HTML paragraph, at most 100 words. Staff can copy it into their separate rationale. | `intake.rationale` (v3) |
| `wmkf_programareaserved` | Lookup → `wmkf_programlevel3` (keyword table) | The PRIMARY DISCIPLINE. The coordinator may repoint it in step 4. The AI's original pick stays in `wmkf_ai_keywords`. | `intake.keywords` (tested, v4) |
| `wmkf_ai_keywords` | Text (10,000) | JSON, format `wmkf-keywords/1` (below). | `intake.keywords` |
| `wmkf_ai_methodologies` | Text (10,000) | JSON, format `wmkf-methods/1` (below). | Not stated by Connor [ASSUMED: `intake.keywords`, since its source block is "same as above"] |
| `wmkf_ai_pdscores` | Text (100,000) | JSON, PD expertise scores (below). Scores ONLY; step 3 never assigns a PD. | `intake.pd-scores` [held a value on 1003542, 2026-11-30; prompt from the run log, field mapping ASSUMED] |
| `wmkf_ai_injectionflag` | Yes/No | Hidden-instruction screen; flags for staff, never blocks. | Not an AI prompt: a phrase-list check on the extracted proposal text, built as a test for this cycle; it notifies the check-in team. Whether it sets this flag is not stated [REPORTED by Connor via owner, 2026-11-30]. Treat No as unscreened, not clean. |
| `wmkf_ai_injectionnotes` | Text (10,000) | The quoted passages and their source document. | Not stated whether the phrase-list check writes it [REPORTED by Connor via owner, 2026-11-30]. |
| `wmkf_ai_compliancecheck` | Choice | `682090000` Compliant / `682090001` Non-Compliant / `682090002` Human Review (`682090003` Reviewed is for staff). | `intake.clerical` [held a value on 1003542, 2026-11-30; prompt from the run log, field mapping ASSUMED] |
| `wmkf_ai_complianceissues` | Text | Plain-language list of clerical issues. Advisory only. Also receives a line when any prompt returns `INSUFFICIENT_MATERIAL`. | `intake.clerical` [held a value on 1003542, 2026-11-30; prompt from the run log, field mapping ASSUMED] |
| `wmkf_ai_fitassessment` | Choice | `682090000` Fit / `682090001` Not a Fit / `682090002` Unclear. | `intake.fit-assessment` [REPORTED by Connor in reply to the owner's 2026-11-27 email; both fields held values on test request 1003544, owner-run probe 2026-11-27, per `docs/atlas/dataverse-akoya-request.md`] |
| `wmkf_ai_fitrationale` | Text | — | `intake.fit-assessment` [REPORTED, same reply] |

Connor's map lists no step-3 prompt that writes `wmkf_ai_riskflags`, and no production Request has ever held a
value in it [VERIFIED 2026-11-29 via `scripts/probe-riskflags-ever-written.cjs`:
0 Requests with a value; an empty field means it was never written]. The
workbook's intake "Flags" column is not stored in this field.

### Keyword table (`wmkf_programlevel3`)

A term the AI coins (one not in the table) becomes a new row: `wmkf_name`,
`wmkf_keywordtype` (Discipline / Method / Object of Study),
`wmkf_keyworddisciplinegroup` (the group the AI chose),
`wmkf_parentgrantprogram` = Research, `wmkf_needsreview` = Yes.

The table holds 247 seeded Research rows (70 disciplines, 82 methods, 95 objects
of study). Disciplines also carry `wmkf_keyworddisciplinebranch` and
`wmkf_keywordinternalprogram` (legacy MR/SE bucket).

### AI run log (`wmkf_ai_run`, one row per Claude call, success or failure)

| Field | Value |
|---|---|
| `wmkf_ai_prompt` | Lookup |
| `wmkf_ai_promptversion` | — |
| `wmkf_ai_request` | Lookup |
| `wmkf_ai_model` | The concrete model id |
| `wmkf_ai_status` | Completed / Failed |
| `wmkf_ai_rawoutput` | Full answer |
| `wmkf_ai_notes` | `"latency=...; tokens in=/out=/cache_create=/cache_read=...; cacheHit=...; stopReason=..."` |
| `wmkf_ai_runsource` | PowerAutomate Auto (`682090000`) in production / PowerAutomate Test (`682090004`) in tests |
| `wmkf_ai_tasktype` | Summary (`682090000`) for title, executive summary, methodology, personnel and rationale; Check-in (`682090002`) for keywords, PD scores, clerical and fit |

### `INSUFFICIENT_MATERIAL`

When a text prompt replies with exactly this, its field is left empty, a Teams
notice is posted, and a line is added to `wmkf_ai_complianceissues`.

### `wmkf_ai_keywords` format (`"wmkf-keywords/1"`)

```text
{"schema": "wmkf-keywords/1",
 "source": {"prompt": "intake.keywords", "version": 4, "run": "<wmkf_ai_run id>", "assigned": "<UTC ISO time>"},
 "primary":   {"term": "Structural Biology", "group": "Molecular and Cellular Biology", "coined": false, "id": "<wmkf_programlevel3 id>"},
 "runner_up": {"term": "Chemical Biology", "group": "Chemistry", "coined": false, "id": "<id>"},
 "reason": "<one sentence on what decided the primary>",
 "secondary": [ <item>, ... ],          (0-3 disciplines)
 "objects":   [ <item>, ... ],          (objects of study, at most 8)
 "other":     ["poly(ADP-ribose)", "microcrystal electron diffraction (MicroED)", ...]}  (0-5 free-text terms)
```

`<item>` = `{"term", "group", "coined", "id"}`. `id` = the keyword row; for a
coined term, the new Needs Review row. `runner_up` is `null` when there is no
close second. Empty lists are `[]`.

### `wmkf_ai_methodologies` format (`"wmkf-methods/1"`)

```text
{"schema": "wmkf-methods/1", "source": { ...same as above... }, "methods": [ <item>, ... ]}  (at most 6)
```

### `wmkf_ai_pdscores` format (proposed)

```text
{"prompt": "intake.pd-scores v1", "scored_on": "<UTC ISO time>",
 "scores": [{"pd": "<PD nickname>", "score": 7, "rationale": "<one sentence>"},
            {"pd": "<PD nickname>", "score": 9, "rationale": "<one sentence>"}, ...]}
```

One entry per PD. `pd` = the PD user's Nickname (`systemuser.nickname`).
`score` = integer 0–10.

## 6. Step 4 — Coordinator review `[MANUAL]`

| Field | Action |
|---|---|
| `akoya_submissionaccepted` | Yes = accepted (triggers step 5). |
| `wmkf_programareaserved` | Corrected if the AI's primary discipline is wrong. |

## 7. Step 5 — Staff version `[LIVE]` (flow: Research Intake Staff Version)

**Request:** `wmkf_phistaffversioncompleteflag` = Yes on success (cleared at the
start of each run).

**SharePoint, request folder (akoyaGO):**

| Path | Content |
|---|---|
| `<AKA>_<Primary Keyword>_Staff-Version_<num>.pdf` (no keyword yet → `<AKA>_Staff-Version_<num>.pdf`) | Cover, summary, graphical abstract, project abstract, narrative, bibliography, biosketches, other support, collaboration letters (if any) |
| `Submission-Documents/Front-Matter_<num>.pdf` | Cover, summary, graphical abstract, project abstract |
| `Submission-Documents/Cover-Page_<num>.docx`, `Summary_<num>.docx`, `Graphical-Abstract-Page_<num>.docx`, `Project-Abstract-Page_<num>.docx` | Working files |
| `AI Materials/Narrative-Bibliography_<num>.pdf` | Narrative + bibliography, for AI tools |

**SharePoint, Research staff site** (`Shared Documents/Research/Current Phase I/`):

```text
<AKA>_<num>/<staff version file>
00_All Staff Versions/<staff version file>
```

## 8. Steps 6–7 — PD assignment and packets `[PLANNED]`

**Step 6 — PD assignment** (batch flow, started by staff after the deadline).
Reads `wmkf_ai_pdscores` for every accepted request, assigns and load-balances.
Writes `akoya_request.wmkf_programdirector` (Lookup → `systemuser`, the assigned
PD), plus a reference spreadsheet of the assignments (as last cycle).

**Step 7 — PD packets** (batch flow, started by staff; safe to re-run).
SharePoint, Research staff site (`Current Phase I/`):

```text
00_<PD Nickname>/<staff version file>                one copy per assigned request
00_<PD Nickname>/00_<PD Nickname>_Front-Matter.pdf   all of the PD's front matter, by request number
```

No Dataverse writes.

## 9. What this means for the Vercel app (our analysis, not Connor's)

Checked against our source on 2026-11-20 unless labeled.

1. **Short project title: step 3 is the only automated writer.** Step 3 writes
   `wmkf_wmkfprojectdescription` using the Dataverse prompt row
   `grantee-title.generate`. The app's own title cron, which used the same row
   to fill empty titles on Invited Research requests, was retired 2026-11-30
   (alignment log D82). An Admin edit of `grantee-title.generate` changes step
   3's output.
2. **J27 requests get no Program field from the flows.** Step 1 sets
   `wmkf_grantprogram` = Research and does not list `akoya_programid`. This
   matches the blank-Program J27 test request behind the Grant-program membership
   rule; see `docs/audits/program-field-membership-readers-audit-2026-11-20.md`.
3. **A possible S&E/MR source.** Discipline keywords carry
   `wmkf_keywordinternalprogram` (Connor: "legacy MR/SE bucket"). It is a lookup to
   `akoya_program`, the same table as the request Program field
   [VERIFIED via lookup metadata 2026-11-20], so request → `wmkf_programareaserved`
   → keyword → `wmkf_keywordinternalprogram` yields the same program IDs the app's
   `RESEARCH_PROGRAM_IDS` use. Connor confirmed (2026-11-20) that every keyword has
   a default MR/SE assignment and that MR/SE is set at the same time as the primary
   keyword (section 10 question 2). Step 3 is live (2026-11-30) and set the primary
   discipline on 1003542, but the request's MR/SE Program field
   (`akoya_programid`) is empty there [VERIFIED 2026-11-30 via owner-run `scripts/probe-intake-step3-outputs.cjs` on J27 test request 1003542]. So the class A Program-field
   readers find nothing for J27 until MR/SE is set later (owner, 2026-11-30; how is
   to be decided, alignment log C5).
4. **Compliance: no screening in the app (owner decision 2026-11-20).**
   - The app does not build compliance screening. Compliance lives in Connor's
     flow and with staff: step 3 writes advisory `wmkf_ai_compliancecheck` and
     `wmkf_ai_complianceissues`; acceptance (`akoya_submissionaccepted`) is manual
     [REPORTED by Connor]; and staff do not set the ready flag
     (`wmkf_readyforreview`, item 8) on a non-compliant application, so it never
     reaches the app surfaces that require it (owner, 2026-11-20).
   - The older v3 spec (`docs/DYNAMICS_AI_FIELDS_SPEC_v3_cn.md`) had the AI write
     `akoya_submissionaccepted`; Connor's map supersedes that for J27 [ASSUMED
     until Connor confirms; low priority, nothing in the app reads acceptance
     except the Factory clone, `lib/services/test-requests/basic-clone-steps.js`].
   - `wmkf_ai_compliancesummary` exists in Dataverse [VERIFIED 2026-11-20 metadata
     read] and is still written, but only when a submission does not follow the
     instructions; a blank value on a J27 request means compliant [REPORTED by Connor
     2026-11-20; section 10 question 7]. No app code reads it. The Dynamics Explorer
     prompt describes it as a report (interim/final) check-in summary
     (`shared/config/prompts/dynamics-explorer.js:112`), which does not match the
     intake use.
   - Fit (`wmkf_ai_fitassessment`, `wmkf_ai_fitrationale`) and the injection
     screen are separate step-3 tasks.
5. **Files.**
   - **The staff version is for display, never for AI input (owner decision
     2026-11-30).** It changes through the cycle (for example, it gains a budget
     later), so the app always shows the current file but never sends it to a
     model. AI features read the applicant's exact Project Narrative or
     Narrative-Bibliography file instead. As of 2026-11-30 only the Workbench
     documents and the proposal-list PDF link read it [VERIFIED via grep of
     `lib/`, `pages/`, `shared/`, `modules/`: `workbench-proposal-documents.js`,
     `workbench/download-proposal-document-service.js`,
     `proposal-lists/list-page-service.js`, `ProposalTab.js`]. Two
     unchecked routes: a staff member can choose any file in Reviewer Finder, and
     a prompt record in Dynamics could name a file pattern for the shared prompt
     runner (`lib/services/execute-prompt.js` `resolveSharepointVar`); no prompt
     seeded from the repo does, and live prompt records were not read. If the reviewer
     copy below is built from the staff version, Reviewer Finder's fallback would
     read it when a request has no Narrative-Bibliography file.
   - Our staff-version matcher requires exactly one root file whose lowercased
     name ends `_staff-version_{num}.pdf`
     [VERIFIED via `lib/services/workbench-proposal-documents.js:212-228`], so
     Connor's keyword-segment name matches. Connor's planned keyword-change flow
     deletes the old documents before creating updated ones (section 10 question 1),
     so the single-file match holds.
   - `AI Materials/Narrative-Bibliography_<num>.pdf` is produced by step 5, which
     is live; it was present on J27 test request 1003542 (2026-11-30).
   - Step 5 writes derived files into `Submission-Documents/` (`Front-Matter_`,
     four `.docx` working files). That contradicts the earlier understanding that
     `Submission-Documents` holds only applicant originals.
   - No step produces `Reviewer Materials/Proposal_<num>.pdf` yet. It is the only
     file the external reviewer portal serves, and Reviewer Finder's fallback.
     Connor will build it, triggered at `wmkf_phaseistatus` = Recommended (owner,
     2026-11-20); staff decide its contents; the portal serves it unchanged
     (section 10 question 4).
6. **Excluded reviewers are JSON on the request.** Since 2026-11-20 step 1 writes
   `wmkf_excludedreviewers` as `{"schema":"wmkf-excludedreviewers/1","source":"applicant","reviewers":[{"firstName","lastName","info","reason"}]}` [VERIFIED 2026-11-20 via owner-approved read-only Production read of test request 1003526 after Connor's end-to-end rerun]; before that it wrote one reviewer per
   line (`{first} {last} ({info}) — {reason}`). Staff read the JSON directly
   in Dynamics; no readable copy (owner, 2026-11-20). Connor confirms the format is deterministic and will
   not write `wmkf_potentialreviewers` or `wmkf_appexcludedreviewer` rows for
   excluded reviewers: the form collects only name and institution, no email, so
   flow-created records would risk duplicates. He leaves any promotion to the app
   [REPORTED by Connor 2026-11-20; section 10 question 8]. Our parser
   (`lib/services/reviewer-exclusion-parser.js`) reads the JSON deterministically
   (`parseStructuredExclusions`, no LLM; an unknown schema or invalid entry shows the
   parse warning) and keeps the LLM path for older free text. That reading feeds the
   display and the client search soft-block only. Search blocks
   excluded names by exact normalized name (`filterExcluded`,
   `shared/components/reviewers/reviewer-search-logic.js:661`), which needs no
   email. That is the only enforcement of the text exclusions: the names go to the
   analyze/discover calls and the client filter from an editable box the PD can
   change. Manual add, save-candidates and applicant promotion refuse only rows
   whose disposition is Excluded (`skippedExcluded`, from `isExcluded` in
   `lib/dataverse/adapters/reviewer-suggestion.js`), and nothing writes Excluded, so
   they never check names [traced in code 2026-11-20].
7. **Suggested reviewers arrive as rows.** Step 1 writes five
   `wmkf_appreviewersuggestion` rows per request with `wmkf_sources` =
   `"applicant"` (appending to an existing row's sources) and
   `wmkf_applicantdisposition` = Recommended [REPORTED by Connor 2026-11-20; not yet
   seen on a J27 row]. Step 1 does not fill the request's
   `wmkf_potentialreviewer1`–`5` lookups [VERIFIED 2026-11-20 via owner-approved read-only Production read of test request 1003526 (created 2026-11-17): five suggestion rows with `wmkf_sources` = `"applicant"`, blank disposition (created before Connor's change), `wmkf_selected` = false; all five request lookups empty]. **App behavior:** the Find tab lists these rows read-only after materializing any legacy slots (`lib/services/workbench/applicant-reviewers-service.js`, `findApplicantRecommendedByRequest`), so they reach verification and promotion; the card shows the row's denormalized email and affiliation as "Applicant listed" (display only, and only before a reviewer responds); a failed row read or a row with no linked person shows a retry warning instead of the "applicant did not list any" empty state. Promotion stamps the request's cycle code on a row that has none, in the selection PATCH (`selectIfUnengaged`), and refuses untouched if the cycle cannot be read. (Before this change the list was slot-only; the gap was found 2026-11-20 on 1003526.) The app also writes this
   table through `lib/services/reviewer-engagement/`, so the two writers share
   rows.
   **Staff removals (2026-12-06).** Staff remove a reviewer in Invite by
   deselecting the row and leave its disposition as it was. A removed row with a
   blank disposition is what Removed lists (`findRemovedByRequest`). A promoted
   applicant nominee who is then removed keeps Recommended, so it is not under
   Removed and still shows as an applicant recommendation in Find; step 1 can't
   change that case, and nothing below is about it. The app's own ingestion now leaves such a row
   alone (#698, `isStaffRemovedRow`), but step 1 is outside that guard: the
   2026-11-20 rerun set Recommended on existing blank-disposition rows (section 10,
   answer 9). If a step-1 pass reaches a blank-disposition row staff removed, it would take the
   reviewer off Removed and offer them for applicant review again. It selects and
   invites no one [ASSUMED: step 1 leaves `wmkf_selected` alone, as it is not in
   Connor's list]. The app can't recover the earlier removal from the current row.
   The normal first run comes before reviewer work, so the exposure is a rerun,
   resubmission or delayed retry. **Interim operating rule, until Connor confirms
   the guard in section 10 question 11:** do not rerun Research Application Fields
   step 1 for a request once staff have begun reviewer work in Finder, Find or
   Invite. If a resubmission or recovery needs step 1 after that, coordinate with
   the reviewer-work owner first, note the affected suggestion rows and their
   state, and reconcile them before reviewer work resumes. That covers suggestion
   rows only: a rerun also restarts the stage cascade (section 1: resubmission
   clears acceptance and the staff-version flag; step 1 triggers steps 2 and 3,
   and step 3 overwrites staff-edited summary text, section 5), which the intake
   owner must account for separately. Confirming the guard lifts only this
   reviewer-specific restriction.
8. **The ready flag is a deliberate manual gate.** For 2027+ cycles the Workbench
   discovery filter, Reviewer Finder "my proposals" and the readiness rule admit a
   Research request only when `wmkf_readyforreview` is true
   [VERIFIED via `shared/config/workbenchVisibility.js:74`,
   `shared/config/requestReadiness.js:17`,
   `lib/services/reviewer-finder/my-proposals-service.js:153`]. No flow writes it
   [REPORTED by Connor]; staff set it, and do not set it on a non-compliant
   application, so the gate also keeps non-compliant applications out of most of
   the app (owner, 2026-11-20). The app writes it only for Factory test requests
   [VERIFIED via `lib/services/test-requests/readiness-finalizer.js:113`; no other
   writer in `lib/`, `shared/`, `pages/`, `scripts/`], so staff set it in Dynamics.
   Older plans (alignment log D25/D56) and the code comment at
   `shared/config/requestReadiness.js:3` ("Power Automate owns real-intake
   wmkf_readyforreview") assumed a flow-set flag; the comment is stale and is a
   code change (branch).
9. **Step-3 output limits.** Compare with
   `docs/plans/PREFLIGHT_PROMPTS_HANDOFF_2026-11-10.md` and
   `docs/plans/PA_PROMPT_DELIVERY_HANDOFF_2026-11-16.md` before changing a
   prompt; list differences for the owner rather than reconciling them silently.

## 10. Open questions for Connor

Asked 2026-11-20, ordered by urgency. Connor answered all but question 6 and the
acceptance half of question 7 the same day `[REPORTED by Connor 2026-11-20]`; the
owner closed both on 2026-11-30.

1. **Staff version after a keyword change — answered.** Connor will build a
   separate keyword-change flow that deletes the old documents and creates updated
   ones, so only the new-named staff version remains (the app's single-file matcher
   keeps working). Not yet built. **Owner, 2026-11-30:** still under discussion,
   because the staff version will change as a proposal moves through the process
   (for example, it gains a budget later).
2. **S&E/MR source — answered.** "MR/SE is set at the same time as the primary
   keyword. Each keyword has a default MR/SE assignment." So step 3 sets the
   request's MR/SE from the primary keyword's default
   (`wmkf_keywordinternalprogram`). The owner's understanding (2026-11-20): it lands
   in the request's Program field `akoya_programid`, as MR/SE does today.
   **Not observed (2026-11-30):** on J27 test request 1003542 the AI review set the
   primary discipline but `akoya_programid` is empty [VERIFIED 2026-11-30 via owner-run `scripts/probe-intake-step3-outputs.cjs` on J27 test request 1003542]. **Owner, 2026-11-30:**
   MR/SE will be set later, by a means still to be decided; the AI review is not
   expected to set it (alignment log C5). A coordinator's step-4 discipline change is unlikely to move a
   request between programs; not pursued (owner).
3. **Program field for J27 — superseded 2026-11-30.** Question 2's answer implied
   the AI review sets it, but it is empty on J27 test request 1003542, and the
   owner decided MR/SE will be set later, how still to be decided (alignment log C5).
4. **J27 reviewer copy — answered: nothing produces it yet.** Connor says it is an
   easy flow to build and asks what should trigger it (he suggests
   `wmkf_phaseistatus` = Recommended). **Owner decision 2026-11-20:** trigger on
   Recommended (sent to Connor). The owner and staff decide the file's contents; the
   app only serves the file and needs no change. **Owner, 2026-11-30:** discussed
   with Connor; not built yet, and he will build it.
   The external reviewer portal serves only `Reviewer Materials/Proposal_<num>.pdf`
   (`lib/external/reviewer-materials.js`), and J27 reviewer invitations need the
   PDF (alignment log D48; invitations start at the 2027-02-24 Chairs meeting).
5. Does step 1 set `wmkf_applicantdisposition` on the `wmkf_appreviewersuggestion`
   rows it writes? The Workbench applicant-recommended check (PubMed verification
   and COI flags) reads only rows with Recommended (`100000000`)
   (`lib/dataverse/adapters/reviewer-suggestion.js:1835`). **Answered 2026-11-20:**
   already done. Step 1 sets Recommended (`100000000`) on the five
   applicant-suggested rows for every request from now on; earlier test requests
   have a blank disposition. Connor also says step 1 does not fill the request's
   `wmkf_potentialreviewer1`–`5` lookups, which are deprecated. The deprecation is
   final (Connor, 2026-11-20), so the app lists the Recommended rows directly
   (section 9 item 7).
6. Is `wmkf_ai_methodologies` written by `intake.keywords` or a separate prompt?
   Asked again 2026-11-20; not answered. **Closed 2026-11-30 (owner):** it doesn't
   matter to the app; not pursued.
7. Low priority: confirm `akoya_submissionaccepted` is always manual (superseding
   the v3 spec's AI write), and whether `wmkf_ai_compliancesummary` is retired.
   **Compliance summary answered 2026-11-20:** not retired; written only when the
   submission does not follow the instructions. **Acceptance answered 2026-11-30
   (owner):** yes, `akoya_submissionaccepted` is always set manually.
8. **Excluded reviewers — answered 2026-11-20.** Connor keeps them in
   `wmkf_excludedreviewers`, now as JSON (section 3), and will not create reviewer
   records for them (no email is collected, so records would risk duplicates).
   `info` is optional free text that may hold the institution, not a clean
   institution field. Empty JSON when none.
9. **Rerun behavior — answered 2026-11-20 by data.** Connor's end-to-end rerun of
   1003526 updated the same five suggestion rows in place (no duplicates; sources
   still `"applicant"`) and set disposition Recommended on all five; the request's
   reviewer lookups stayed empty [VERIFIED 2026-11-20 via owner-approved read-only Production read of test request 1003526 after Connor's end-to-end rerun]. Suggested reviewers are required on the
   form; excluded reviewers are optional (Connor via owner, 2026-11-20).
10. **Prompt-injection handling in the AI review flow (step 3) — answered 2026-11-30.**
    The AI review flow runs after an application's documents are saved. It sends
    applicant text (title, abstract, proposal PDFs) to Claude and writes the
    executive summary, methodology, personnel, rationale, keywords, fit and PD
    scores. The app's own prompt runner marks such text as untrusted
    (`lib/services/execute-prompt.js`), but the app does not run these prompts.
    Asked: (a) does the AI review flow tell Claude that the applicant's text is
    material to analyze, not instructions to follow; (b) does the
    hidden-instruction screen (`wmkf_ai_injectionflag`/`notes`) run? **Answers
    [REPORTED by Connor via owner, 2026-11-30]:** (a) yes; Connor wraps his
    prompts in a way that guards against prompt injection, done differently from
    the app's prompt runner. (b) Connor's email to the owner, 2026-11-30: the
    screen he built is a simple check of the extracted proposal text against a
    list of phrases (for example "ignore your instructions"); it does not use an
    AI prompt, so it writes no `wmkf_ai_run` row. It is a test for this cycle: he
    is not building much around the flag, only a notification to the check-in
    team (Connor, Duncan and Sarah). Any real injection attempt would prompt a
    larger discussion. Whether the check sets `wmkf_ai_injectionflag`/`notes` is
    not stated, so a No there does not mean the text is clean. No app code reads
    either field (searched `lib/`, `pages/`, `shared/`, 2026-11-30).
11. **Existing-row guard for suggested reviewers — proposed 2026-12-06, not yet
    sent.** Context in section 9 item 7. Proposed rule for step 1:

    > For each nominee, read the existing suggestion for the matched request and
    > reviewer before updating it. If `wmkf_selected` is false,
    > `wmkf_applicantdisposition` is blank and `wmkf_declined` is false or blank,
    > skip the whole suggestion-row update and go on to the next nominee: leave
    > disposition, sources, label, notes, reviewer details and selection as they
    > are. Apply this on first runs, resubmissions, reruns and retries. Bind the
    > update to the version read; if the row changed, or a create finds the row
    > already exists, re-read it and apply the same check before writing. Keep the
    > current behavior for a new suggestion.

    The rule protects staff removals of rows whose disposition was blank. A
    promoted applicant nominee who is later removed keeps Recommended, so the rule
    doesn't match it and needs no step-1 change; test with a blank-disposition
    row. The rule deliberately does not exempt rows whose sources already include
    `applicant`: Remove keeps sources, so a removed row can carry the token. It also skips the legacy blank-disposition intake rows like the
    pre-rerun rows on 1003526; correct any of those explicitly, by row. Cost: a
    new nomination that matches a removed row records no applicant provenance on
    it. Record the confirmed rule under section 3 once Connor has tested it on an
    existing row.
