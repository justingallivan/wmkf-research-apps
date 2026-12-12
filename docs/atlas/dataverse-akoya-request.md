# Atlas: `akoya_request` (Dataverse, vendor entity + WMKF extensions)

<!-- drain-table:file-purpose=atlas-state-page -->

**Last verified:** live shape 2026-05-07 via `scripts/audit-dataverse-state.js`; discriminator/era distributions 2026-05-15 via `scripts/probe-akoya-request-discriminators.js`; application routing 2026-07-27 via source and caller inspection; automatic review-synthesis lifecycle 2026-07-28 via the controlled Production smoke and exact cleanup; writeup document-authority/search interpretation reconciled 2026-07-28 against the governed artifact contract and Graph tenant probe; Initial Assessment canonical pointer provisioned and count-probed 2026-07-30; capped legacy reviewer-slot context read verified in feature-branch source/tests 2026-08-21 (deployment pending); reviewer-reminder flags and hold exposure reconciled via read-only production probe 2026-09-01; organization-wide Reviewer Follow-up cycle projection and request-bound lead-PD/superuser authorization verified in source/tests, independently reviewed, deployed, and authenticated-read proved on D26/J26 in Production 2026-09-02; governed `review-synthesis.generate` v5 sole-current and exact six-key source parity verified by independent Production readback 2026-09-16; reviewer-honorarium `Pending`/`Withdrawn` cancellation contract and `wmkf_datewithdrawalreceived` verified by read-only live probe plus source/tests 2026-09-16 (accepted-reviewer release promotion pending); `wmkf_currentprerpbrief` pointer schema record added and applied to Production by the owner 2026-09-16 (relationship created under `DATAVERSE_PROD_WRITE_ACK`, re-read, preflight 43 exact / 0 absent / 0 divergent)
**Live row count:** **~25,561** (FetchXML aggregate, 2026-05-15). ⚠️ OData `/$count` returns **5,000** — Dataverse caps `$count` at 5,000; the "5,000" figure is the cap, not the total. Use FetchXML aggregate / RetrieveTotalRecordCount for the true count.
**Entity set:** `akoya_requests`

> ✅ **Label collision resolved 2026-05-26 (Connor walkthrough).** Set D now exclusively means PD Assignment (canonical: `docs/DYNAMICS_AI_FIELDS_SPEC_v3_cn.md`). The `wmkf_ai_fitassessment` + `wmkf_ai_fitrationale` pair has been relabeled to Set E — fields and deployment unchanged. Cross-doc references updated in this session; `check:memory-drift` should clear on next run.

## Source of truth

**Master grant-request record.** AkoyaGO-vendor-owned core fields + WMKF-added `wmkf_*` extension fields. The lifecycle pivot for proposals — Reviewer Finder, Review Manager, and Workbench read here. Phase I Dynamics and Grant Reporting service logic remains preserved, but their standalone routes are authenticated retirement responses in source (2026-11-19; deployment not established here).

**Application adapter:** `lib/dataverse/adapters/grant-request.js`. Domain routes call
services, and those services use the grant-request adapter for normal request reads
and writes. `DynamicsService` remains the underlying transport; Dynamics Explorer
uses its generic query surface rather than the domain adapter.

**Related Dataverse system entity:** `savedqueries` stores the system views that
configure request discovery. [VERIFIED via source inspection 2026-09-08]
`scripts/probe-request-search-index-config.mjs` reads the single
`akoya_request` Quick Find view to report its FetchXML projection, search
conditions, and layout. The dry-run-by-default
`scripts/add-akoya-request-programid-quick-find-column.mjs` targets that same
row through the guarded Dataverse client; its production apply path is blocked
after two HTTP 400 / `0x80040216` attempts, which left the view unchanged and
did not call `PublishXml`. This is platform configuration metadata, not
application-owned request state.

**Related automation metadata entities:** `workflows` and
`sdkmessageprocessingsteps` are read-only inputs to
`scripts/probe-test-request-platform.js`. [VERIFIED via complete bounded
Production/sandbox metadata census 2026-09-20 and the controlled sandbox
rehearsals 2026-09-21] They inventory visible classic/cloud process definitions
and registered request/location plug-in steps; they are not runtime application
state. Runtime application code does not write them. The bounded rehearsal
operator temporarily changed only the sandbox GoVerify workflow definition's
state around one authorized Request POST and restored it. The first create
rolled back in GoVerify; the bypassed create produced Request 1000338 and a
server number, but no document location while sandbox background processing was
disabled. See `docs/plans/CONNOR_TEST_REQUEST_FACTORY_HANDOFF_2026-09-19.md`.

## Key fields (live, sample-probed 2026-05-07)

Identity / status:
- `akoya_requestid` (PK)
- `akoya_requestnum` (e.g. `1002787`) — natural join key; the dropped historical
  Postgres `reviewer_suggestions.request_number` column used it before the Dataverse cutover
- `akoya_title`
- `akoya_requeststatus` (String — `Concept Pending | Phase I Pending | Phase II Pending | Approved | Closed | Phase I Declined | ...`; there is **no live `Accepted`** value — an earlier draft listed one in error. Full live distribution + the decided-state class map are below.)
- `akoya_requesttype` (Picklist), `wmkf_request_type` (Picklist)
- `akoya_fiscalyear` (e.g. `December 2026`) — joins to `grant_cycles.short_code` via `cycle-code.js`
- `wmkf_meetingdate` (DateOnly)

Money / dates:
- `akoya_request` (requested amount), `akoya_paid`, `akoya_expenses`
- `akoya_loireceived`, `akoya_loiacknowledged`, `akoya_loirequestedamount`
- `akoya_begindate`, `akoya_enddate`
- `akoya_submitdate`, `akoya_submitdatetime`
- `wmkf_datewithdrawalreceived` (DateTime) — reused on retained Research
  Reviewer honorarium requests when the Foundation cancels an open honorarium;
  the accepted-reviewer release writer is source-built, promotion pending.

People (lookups):
- `akoya_applicantid` → `accounts`
- `akoya_payee` → `accounts`
- `akoya_primarycontactid` → `contacts` (the Request's own copy of the Primary Contact; for Research the Liaison of record is the applicant account's `primarycontactid`, resolved by `lib/services/contacts/request-liaison.js`)
- `wmkf_projectleader`, `wmkf_researchleader`, `wmkf_ceo` → `contacts`
- `wmkf_copi1..5` → `contacts` (legacy 5-slot Co-PI roster — superseded by `wmkf_apprequestperson` junction since S139; intake portal pilot will extend that junction with `wmkf_effortpct` / `wmkf_biosketchurl` / `wmkf_lineorder` and expand `wmkf_role` to PI / Co-PI / Senior Personnel / Key Personnel / Other per 2026-05-14 schema review)
- `wmkf_potentialreviewer1..5` → `wmkf_potentialreviewers` (legacy slots — actual reviewer state lives in `wmkf_appreviewersuggestion`; the slots remain a read-only source of prior-request recognition context for an exact server-resolved reviewer)
- `wmkf_programdirector` (lead PD), `wmkf_programdirector2` (secondary, no reviewer assignment role) → `systemusers`
- `wmkf_programcoordinator` → `systemusers`
- `wmkf_grantprogram`, `wmkf_programareaserved` → vendor program entities. `wmkf_programareaserved` is the request's
  primary (Discipline) keyword in the Keywords table `wmkf_programlevel3s`; two readers place a request by the keyword's
  discipline branch and group: the proposal-list snapshot (`lib/services/proposal-lists/list-snapshot-service.js`) and,
  since #731 (merged 2026-12-09), the Workbench J27 list (`dashboard-service.js`
  `loadDisciplineIndex` / `disciplineFor`, one table read per staged list, read-only; a failed read leaves every
  row `discipline: 'unknown'` and the list ungrouped).
- `wmkf_type` → vendor type entity

Content / abstract:
- `wmkf_abstract` (full proposal abstract; added by WMKF, not in vendor schema). J27 Research: the portal writes it raw and Power Automate step 1 cleans it in place (PDF line breaks removed) [REPORTED by Connor 2026-11-20; `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md`]
- `wmkf_excludedreviewers` (free-form names for D26 and earlier). J27 Research: Power Automate step 1 writes one excluded reviewer per line, `{first} {last} ({info}) — {reason}` (`({info})` omitted when blank) [REPORTED by Connor 2026-11-20]. Step 1 also writes `wmkf_projectleader` (the PI's `contact`), `wmkf_grantprogram` = Research, and `wmkf_phaseistatus` = Pending Committee Review, and does not list `akoya_programid`, so the J27 Program field stays blank [REPORTED by Connor 2026-11-20]
- J27 application summary answers (Memo; applicant-entered on the J27 portal form,
  per owner 2026-11-17): `wmkf_summaryscientificquestion`, `wmkf_summarypotentialimpact`,
  `wmkf_summaryrisks`, `wmkf_summaryenablingadvances`, `wmkf_summarynewarea`,
  `wmkf_summarypeergroups`, `wmkf_summarypriorsupport`, `wmkf_summaryaiuse`. Created by
  hand in Production 2026-10-22 (W. M. Keck Foundation solution; owner-run metadata audit
  2026-11-16). Also applicant-entered, added the same day:
  `wmkf_pipublications` (up to 5 relevant team publications with DOIs) and
  `wmkf_iacucanimalmodels` (animal models requiring IACUC approval). Applicant text:
  treat as untrusted if passed to prompts. **Read (display only) since 2026-11-27,
  on `main` (commit `6f5ded130`):** `resolve-request-service.js`
  `loadIntakeFields` reads these ten plus the step-3 display fields
  (`wmkf_wmkfprojectdescription`, `wmkf_ai_keywords`, `wmkf_ai_methodologies`,
  `wmkf_ai_methodologysummary`, `wmkf_ai_teaminfo`, `wmkf_recommendationrationale`,
  `wmkf_ai_fitassessment`, `wmkf_ai_fitrationale`) in a second,
  separately caught read for J27 read-model requests; a failed read (for example a
  column absent from the sandbox) returns `intake: {status:'unavailable'}` and never
  fails the request context. The Overview shows the short title, folded summary
  answers and keywords; Initial Assessment shows Claude's intake findings. No writes.
  **[Production-live 2026-11-29: `main` `42af0a2fc`, Vercel `wmkfresearchapps-j2mqh8wkd` Ready; rehearsed on test request 1003544; signed-in after-deploy checks passed 2026-12-01]**: staff edit `wmkf_ai_methodologysummary` and `wmkf_ai_teaminfo` in place through
  `/api/workbench/request-narratives` (lead PD/superuser, 2027-or-later Research only,
  staff-attributed ETag PATCH), on the Overview's "Summary for the Program Chairs" card;
  Intake findings no longer shows them. `wmkf_recommendationrationale` stays read-only
  (Claude's draft); the one-page rationale is the Staff rationale. Owner, 2026-11-29:
  intake step 3 stops before staff use and is not rerun. Field audit is on for all of them
  [VERIFIED via owner-run `probe-one-page-summary-fields.cjs --target=prod`, 2026-11-29]. Plan: `docs/plans/ONE_PAGE_SUMMARY_EDITING_PLAN_2026-11-29.md`.
  **Staff text format [merged to `main` 2026-11-30, owner decision; rehearsed on 1003544; Staff rationale after-deploy check partly done 2026-12-01: plain-text save and restore through Save assessment on test request 1003542; formatted text, the rationale-only save mode and a raw-value comparison not yet exercised].**
  - **Fields:** `wmkf_layabstract`, `wmkf_ai_methodologysummary`, `wmkf_ai_teaminfo`,
    `wmkf_initialassessmentrationale` and `wmkf_recommendationrationale`.
  - **Storage:** these fields hold a small Markdown subset (`**bold**`, `*italic*`,
    `++underline++`, `~sub~`, `^sup^`), not HTML. Plain text is valid and shows
    unchanged.
  - **The app's side:** it parses, renders and edits the format through
    `shared/utils/staff-text.js`, `StaffText.js` and `StaffTextEditor.js`.
  - **Connor's side:** under owner decision A, his intake prompts write the
    format.
  - **Data check:** none of the existing J27 values contained the format's
    symbols [VERIFIED via owner-run `scripts/probe-staff-text-collisions.cjs`,
    2026-11-30].
  - Plan: `docs/plans/STAFF_TEXT_FORMATTING_PLAN_2026-11-30.md`.
  Observed populated on Production test request 1003544 (owner-run probe
  2026-11-27). The Workbench does not read `wmkf_ai_riskflags`. Zero Production Requests held a value on
  2026-11-29 [VERIFIED via `scripts/probe-riskflags-ever-written.cjs`]. The audit-history query
  returned HTTP 403, so earlier writes remain unknown. Connor’s intake may populate the field on new proposals. Definitions: J27 application instructions
  (see `docs/plans/J27_WORKBOOK_FIELD_MAP_2026-11-16.md`).
- `wmkf_layabstract` and `wmkf_initialassessment` (optional plain-text Memo,
  100,000 characters each) — **[SCHEMA LIVE: historical owner-approved probe,
  2026-11-09; Executive Summary editor deployed at `1037d2dbd` and authenticated
  Safari save/clear/conflict/reload tested on #1003518, 2026-11-16; original blank
  Summary restored and reloaded]**. Wave `36-request-narratives` provisioned both in Production;
  `probe-request-narrative-fields.js --target=prod --verify` confirmed typed
  metadata and zero-row selection. The current editor exposes only `lay_abstract`
  as **Executive Summary**, via GET/PATCH `/api/workbench/request-narratives`.
  Workbench users read; linked lead PD/superuser saves with the original ETag.
  **[Production-live 2026-11-29: `main` `42af0a2fc`, Vercel `wmkfresearchapps-j2mqh8wkd` Ready; rehearsed on test request 1003544; signed-in after-deploy checks passed 2026-12-01]**: the same editor also writes Methodology and Personnel for 2027-or-later Research requests (see the J27 intake fields below), and the Executive Summary is no longer shown or writable on pre-2027 or unlinked requests (owner, 2026-11-29: earlier cycles never had one).
  `wmkf_initialassessment` remains outside this editor and separate from the
  governed Initial Assessment document pointer below.
  Connor's intake contract (reported by Justin 2026-11-16; extended 2026-11-17 to all
  intake prompts — `intake.executive-summary`, `intake.methodology`, `intake.personnel`):
  generation precedes final `wmkf_readyforreview`; any failed run halts intake and
  notifies check-in staff. No later flow is intended to write Summary. Justin accepts
  exceptional intake reruns overwriting later staff edits/clears; no staff-edit
  marker is required. External flow/form behavior is not independently verified.
  Status of those intake prompts: step 3 (AI review) is LIVE for real J27 requests, and the executive-summary, methodology, personnel and rationale prompts ran on Production [owner, 2026-11-30, from step-3 runs VERIFIED on J27 test request 1003542 via owner-run `scripts/probe-intake-step3-outputs.cjs`] (Connor's 2026-11-20 map had step 3 PLANNED). Step 3 overwrites `wmkf_layabstract` (executive summary, one paragraph of 150–200 words) on each run [REPORTED by Connor 2026-11-20; `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` section 5].
  See `docs/plans/REQUEST_NARRATIVES_HANDOFF_2026-11-09.md`.

Governed artifact pointers:
- `wmkf_currentinitialassessment` (Lookup →
  `wmkf_requestdocument`; relationship
  `wmkf_request_currentinitialassessment`) — **LIVE in Production 2026-07-30
  via Wave 16 apply and idempotent metadata readback.** This is the canonical
  Initial Assessment pointer and shared request-level ETag fence. The
  controlled production pilot populated it for Request `1002788` with registry
  row `fb995f0f-628c-f111-ab0f-6045bd018a07`; same-input retry preserved that
  pointer and row. The proposal source was later identified as an old Phase I
  document, so this proves pointer/idempotency mechanics but not approved
  Phase II semantics.
- `wmkf_currentprerpbrief` (Lookup → `wmkf_requestdocument`; relationship
  `wmkf_request_currentprerpbrief`) — **[VERIFIED LIVE 2026-09-16 — owner-run insert and re-read; preflight `--target=prod` 43 exact / 0 absent / 0 divergent]**
  schema-as-code record `zz_akoya_request_pre_rp_brief_pointer.json`
  (`docs/plans/PRE_RESEARCH_PRESENTATION_BRIEF_PLAN_2026-09-16.md` §3, §5
  slice 1), shaped identically to `wmkf_currentinitialassessment` above. Will
  be the canonical Pre-Research Presentation Brief pointer once the owner
  runs `apply-dataverse-schema.js --wave=16-request-document-registry
  --execute` in Production; nothing reads or writes it yet.

WMKF AI writeback fields (canonical: `docs/DYNAMICS_AI_FIELDS_SPEC_v3_cn.md` — v2 is archived, do not use):
- `wmkf_ai_summary` (Memo) — Phase I summary text. **Field Set A: schema retained.** The standalone Phase I Dynamics writer is retired in source; existing values are preserved.
- `wmkf_ai_dataextract` (Memo, JSON) — domain tags / structured extract. **Field Set A: ready.**
- `wmkf_ai_complianceissues` (Memo, JSON), `wmkf_ai_compliancesummary` (Memo). **Field Set C: ready.** (v3 also reuses existing `akoya_submissionaccepted`.) **Connor's 2026-11-20 intake map supersedes the v3 compliance design for J27 Research [REPORTED by Connor 2026-11-20]:** step 3 (confirmed LIVE 2026-11-30) writes `wmkf_ai_compliancecheck` (Choice: Compliant 682090000 / Non-Compliant 682090001 / Human Review 682090002; Reviewed 682090003 is for staff; option values and field type [VERIFIED via read-only attribute metadata read, 2026-11-20]) and `wmkf_ai_complianceissues` (plain-language clerical issues, advisory), and `akoya_submissionaccepted` is MANUAL coordinator acceptance, always set by a person (owner, 2026-11-30); step 3 resets it to No if it was Yes. `wmkf_ai_compliancesummary` is not retired; Connor writes it only when a submission does not follow the instructions (intake map section 10 question 7). Both compliance fields held values on J27 test request 1003542 after `intake.clerical` runs (that prompt-to-field mapping ASSUMED from the run log) [owner, 2026-11-30, from step-3 runs VERIFIED on J27 test request 1003542 via owner-run `scripts/probe-intake-step3-outputs.cjs`]. See `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` section 9.4. The earlier "do not write to `compliancecheck`" guidance applied to the app, which still writes neither.
- `wmkf_ai_fitassessment` (Picklist) + `wmkf_ai_fitrationale` (Memo) — **Field Set E: ready**. Relabeled 2026-05-26 (Connor walkthrough) from the prior overloaded "Set D" label; canonical Set D now means PD Assignment only. Formerly written by the Phase I Dynamics summarize-v2 Executor path; that route is now an authenticated HTTP 410 stub in source. Existing fields, values, prompt rows, and Executor support remain preserved. J27 Research: Power Automate step 3 writes both fields (Fit 682090000 / Not a Fit 682090001 / Unclear 682090002) with `intake.fit-assessment`; LIVE, both held values on J27 test request 1003542 [owner, 2026-11-30, from step-3 runs VERIFIED on J27 test request 1003542 via owner-run `scripts/probe-intake-step3-outputs.cjs`].
- `wmkf_ai_fieldprimer` (Memo, JSON, 100000) — **Field live in prod (S258, 2026-06-14, `apply-dataverse-schema --wave=2-fieldprimer`).** Workbench Proposal-tab Field Primer JSON envelope (9 primer sections + OpenAlex expert grounding + provenance). Schema spec: `lib/dataverse/schema/wave2-fieldprimer/akoya_request-fieldprimer.json` (deployed in an isolated wave to avoid re-touching wave2's drifted `wmkf_appreviewersuggestion_honorariumrequest` relationship). **Written by `/api/field-primer/generate` requestId mode (S258)** — explicit `updateRecord` after expert grounding (NOT the Executor raw-output writeback); idempotent (returns stored primer without a paid call unless `regenerate:true`); single-flight via an ETag-conditional generation lease (the field transiently holds a `field-primer/lease` marker — schema `field-primer/v1` is the DONE envelope, see `shared/utils/field-primer-envelope.js`). Read by `/api/workbench/resolve-request` → Proposal tab. Staff orientation only, never a reviewer-candidate source.
- `wmkf_reviewsynthesisjson` (Memo, JSON, 20000) — **PROVISIONED IN PROD 2026-07-03 (workbench Reviews tab Phase 4; live-probed selectable). Governed `review-synthesis.generate` v3 became sole-current on 2026-07-28 with the tracked native JSON schema. Version 4 added `writeupThemes` and `writeupQuotations` on 2026-09-15. Version 5 became sole-current on 2026-09-16 UTC via owner-authorized guarded `--force` publication (row `d8b80702-29b2-f111-aaac-002248086b29`); independent readback confirmed exact tracked/live parity and the current six-key schema deliberately omits `writeupQuotations` while representative quotation generation is suspended. Both a direct controlled smoke and the later controlled automatic lifecycle smoke on Request `1002788` persisted valid five-key syntheses on their first semantic attempts. The automatic result remains visible as Stale after exact review cleanup, which proves the read surface preserves a stored synthesis when no submitted reviews remain.** AI synthesis of a proposal's submitted peer reviews. New or regenerated v5 syntheses have six keys: `{consensus, disagreements, keyConcerns, ratingSummaries, overall, writeupThemes}`. The read path remains version-tolerant: it accepts earlier five-key syntheses and v4 seven-key syntheses, and still verifies and renders stored `writeupQuotations` from v4 at the `reviewers-service.js` boundary; the model is no longer asked to create new quotation data. Written by the Executor via the `review-synthesis.generate` prompt (`guard: always-overwrite`; regeneration gated at the calling route, not the Dataverse guard). Schema-as-code: `lib/dataverse/schema/wave11-review-synthesis/` (applied to prod 2026-07-03). Written directly by `POST /api/review-manager/synthesize-reviews` or automatically by the durable `review_synthesis_jobs` drain; read (fail-soft JSON parse) by `GET /api/review-manager/reviewers` → `proposal.reviewSynthesis` → `ReviewsTab`'s Synthesis card. Deploy-order note (historical, satisfied 2026-07-03): the wave had to be applied before deploying the reading code — selecting a not-yet-created column hard-400s (wave10 precedent).

**Workflow-chaining fields (S139, deployed `b536121`)** — cached extractions so downstream prompts don't re-parse the narrative:
- `wmkf_ai_keywords` (Memo, MaxLength 10,000), `wmkf_ai_methodologies` (Memo, MaxLength 10,000) [VERIFIED via Production attribute metadata 2026-11-20; the earlier "JSON array, 4000" note was stale], `wmkf_ai_riskflags` (Memo, JSON array, 4000 per the schema record, metadata not re-read; see the November 29 value count and history limitation above). J27 Research: Connor's step 3 (confirmed LIVE 2026-11-30) writes `wmkf_ai_keywords` and `wmkf_ai_methodologies` as JSON objects (`wmkf-keywords/1`, `wmkf-methods/1`), plus `wmkf_programareaserved` (primary discipline, lookup to `wmkf_programlevel3`) [REPORTED by Connor 2026-11-20; `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` section 5]
- `wmkf_ai_teaminfo` (Memo, 1,000,000 [VERIFIED via owner-run `probe-one-page-summary-fields.cjs --target=prod`, 2026-11-29]; earlier recorded here as 8000; repurposed 2026-11-17 from a JSON object to readable text, description "Summary of key personnel and expertise", for the J27 intake Personnel output, written by Power Automate step 3 (`intake.personnel`; LIVE [owner, 2026-11-30, from step-3 runs VERIFIED on J27 test request 1003542 via owner-run `scripts/probe-intake-step3-outputs.cjs`]); Dynamics description changed by Connor 2026-11-17), `wmkf_ai_budgetsummary` (Memo, narrative, 8000), `wmkf_ai_timeline` (Memo, narrative, 8000)

**Field Set B (Grant Report) — DEPLOYED (S139, `b536121`).** 22 fields covering counts (postdocs / grad students / undergrads / pubs total / pubs peer-reviewed / pubs non-peer-reviewed / patents awarded / patents submitted), narrative summaries (additional funding, project impacts, awards & honors, implications, outcome summary, notes for staff), per-goal JSON (`wmkf_ai_reportgoalsassessment` at 32000 chars — documented exception to the flat-fields convention), top-2 publication triples (`wmkf_ai_reportpub{1,2}{citation,abstract,source}`), and overall rating (Picklist: Successful / Mixed / Unsuccessful). Schema spec: `lib/dataverse/schema/wave2-existing/akoya_request-ai-extensions.json`. Naming follows the v3 rule (`wmkf_ai_<concept>` with no underscore between concept words — so `wmkf_ai_riskflags`, NOT `wmkf_ai_risk_flags`). The fields are provisioned, but current Grant Reporting code does not write them: the retired interface returned extraction results to its UI, and the retained service attempts best-effort `wmkf_ai_run` audit logging when a request GUID is supplied; there is no save-to-request endpoint (`lib/services/grant-reporting/extract-service.js`).

**Workbench triage field (S261).** `wmkf_triagestatus` (Picklist, local option set: `Advancing`=100000000 · `Set aside`=100000001; null/unset = untriaged). **[LIVE in prod (S261, 2026-06-15, `apply-dataverse-schema --wave=2-triagestatus --execute`); D26 backfill applied — 35 Advancing + 170 Set aside (205 rows, `scripts/backfill-d26-triage.mjs --execute`, idempotent). CONSUMED by the dashboard (§3 switch, S261): `/api/workbench/dashboard` now reads this field for visibility — Advancing + Phase II Pending shown, Set aside hidden, untriaged/Concept rows excluded (live-probed: D26 default 35, includeSetAside 205). The dashboard's per-row triage-flip control (S261) WRITES it via `POST /api/workbench/triage` (lead PD / superuser; cosmetic UI gate, hard server gate). §5 allowlist retirement DONE (S261): the cycle picker now derives from the PD's meeting-dated proposals (default = latest); `d26Allowlist.js` is retired from live use (kept as historical record + one-time-backfill source). Triage feature fully shipped.]** Staff winnowing signal that drives the Workbench dashboard going-forward filter (VISIBILITY ONLY, reversible) — replaces the throwaway `shared/config/d26Allowlist.js`. NOT the official Phase I→II status flip, NOT the board "Invited" signal (`wmkf_phaseistatus`), NOT the doc-arrival signal (`akoya_requeststatus='Phase II Pending'`). Schema spec: `lib/dataverse/schema/wave2-triagestatus/akoya_request-triagestatus.json` (isolated wave `--wave=2-triagestatus`, same drift-avoidance reason as wave2-fieldprimer). App-side constants: `shared/config/triageStatus.js`. Written by `POST /api/workbench/triage` (hard manage gate). The 205-row backfill reported 205 written / 0 failed. **PA-trigger risk assessed low + accepted (Justin, S261):** only the new `wmkf_triagestatus` was written — no existing field changed and `akoya_requeststatus` was untouched — so a column-filtered flow (incl. the status-driven intake-recompute flow) cannot fire; the only residual would be an *unfiltered* "any modify" flow on `akoya_request` (run-history not spot-checked). Plan: `docs/WORKBENCH_TRIAGE_FIELD_BUILD_PLAN.md`.

> **Reviewer Follow-up picker supersession (Production-live 2026-09-02):** the
> S261 PD-scoped cycle-picker statement above is historical. The implementation
> derives cycles from every organization-wide meeting-dated eligible
> request, labels active and set-aside counts separately, and defaults first to
> the caller's newest active assigned cycle and then the newest organization-wide
> active cycle. A capped discovery read fails closed; the approved Production
> read probe returned 236 eligible rows with `capped:false`. Authenticated
> Production proof showed D26 My 10 → All 44 and J26 My 0 → All 5; no write was
> exercised. Runtime merge `acf40fb8` is deployed.

**Reviewer-engagement campaign config (S275, 2026-06-21).** Per-request config backing the reviewer-engagement build (`docs/REVIEWER_ENGAGEMENT_SPEC.md`). **[LIVE in prod — provisioned `apply-dataverse-schema --target=prod --wave=7-reviewer-engagement --execute`, published + verified in live metadata 2026-06-21; only newly-created columns, no existing field touched, no Power Automate trigger.]** Discrete columns (NOT a JSON blob) so reminder and quota code can OData `$filter` server-side. **Phase 1 LIVE (S275):** `wmkf_respondoffsetdays` + `wmkf_reviewduedate` are written on first invite and read/edited through campaign config. **Phase 2 LIVE (S275):** `wmkf_reviewduedate` anchors token TTL. **Phase 3 mechanism IMPLEMENTED (S275), Vercel schedule PAUSED (2026-09-01):** `/api/cron/reviewer-reminders` consumes the reminder enabled/lead pairs, but the route is absent from the Vercel cron registry under an incident hold. The Campaign settings modal omits those controls, the schema defaults both flags true, and a 2026-09-01 read-only probe found 92 current-cycle active requests with both flags true; 8 also had the sweep's date/offset inputs. These are armed rows, so reactivation requires an owner-approved backfill/disarm decision plus the canonical spec's remaining prerequisites. **Phase 4 LIVE (S275; PD email + quota write path S352):** `wmkf_desiredcount` + `wmkf_quotanotifiedat` are consumed by `lib/services/reviewer-quota.js`; `wmkf_desiredcount` is seeded from the admin default and editable through campaign config. All 8 columns are consumed by implemented code, although the Phase-3 scheduler is paused:
- `wmkf_respondoffsetdays` (Integer ≥0) — days a panelist is given to respond.
- `wmkf_reviewduedate` (DateTime, **DateOnly**) — review deadline; anchors reminders + token TTL cap.
  **Writer (2026-10-29, D48; PR 2 of `docs/plans/REVIEWER_INVITATION_CALENDAR_BUILD_PLAN_2026-10-29.md`, PR #552, merge `54070863f`, deployed to Production 2026-10-29 per Vercel commit status):** only
  `lib/services/review-due-date-service.js` `ensureRequestReviewDueDate`, called by
  `send-emails-service.js` before an invitation is dispatched: a blank date is filled from
  the `wmkf_researchreviewsduedate` of the operations Grant Cycle row this request links to
  (`_wmkf_grantcycle_value`; the first app reader of that lookup; a blank link refuses, with no
  meeting-date fallback, owner 2026-10-29), with `If-Match`; a 412 re-reads and keeps the winner; a stored date is
  never changed. The campaign-config route no longer writes it (read-only there). Before PR #552,
  the first invitation send wrote the browser's date after delivery.
- `wmkf_respondreminderenabled` (Boolean, default true) / `wmkf_respondreminderleaddays` (Integer ≥0) — respond-by reminder toggle + lead.
- `wmkf_reviewduereminderenabled` (Boolean, default true) / `wmkf_reviewduereminderleaddays` (Integer ≥0) — review-due reminder toggle + lead.
- `wmkf_desiredcount` (Integer ≥0) — PD-confirmed reviewer quota target.
- `wmkf_quotanotifiedat` (DateTime, UserLocal) — Phase-4 concurrency marker (conditional null→set via If-Match/ETag).

Schema spec: `lib/dataverse/schema/wave7-reviewer-engagement/akoya_request-reviewer-engagement.json` (isolated wave, same drift-avoidance reason as wave2-triagestatus). The matching per-reviewer marker `wmkf_respondremindersentat` lives on `wmkf_appreviewersuggestion` (see that Atlas page).

**Wave 18 transition (production-live, 2026-08-11):** this request field
remains the proposal-wide default. The reviewer-due-date feature adds a
nullable `wmkf_appreviewersuggestion.wmkf_reviewduedateoverride`; consumers use
that engagement value first and fall back here. The dedicated accepted-reviewer
writer requires a non-null override to be current/future in the
Foundation-Pacific calendar and strictly after this original date, with no
maximum; null restores this default. [VERIFIED via production create,
entity-scoped publish, typed metadata, and runtime `$select` on 2026-08-11 /
2026-08-12 UTC] the suggestion field is live and EXACT. [VERIFIED via the
non-clobbering extension-body seed, main `8647af33`, Vercel
`dpl_AbTvWvMYb5inwPnYKTK2mkrkNXZz`, and live HTTP checks] the override-first
runtime is production-live. The request campaign
editor continues to own this default and response timing is unchanged.

**Grantee Deliverables Portal abstract fields (S268/S271).** The request keeps only the abstract text
that is semantically part of the award/request record:
- `wmkf_abstractformatted` (Memo, 32000) — AI style-guide abstract drafted FROM the applicant's `wmkf_abstract` (the source above); shown to the grantee to edit/approve. Not overwritten by the grantee edit. **Writers:** `grantee-deliverables/generate` (AI draft) and, S278, `grantee-deliverables/abstract` PUT (PD refine before send — editable in null/Drafted/Invited/Reminder Sent).
- `wmkf_abstractapproved` (Memo, 32000) — grantee-edited/approved abstract (stored separately to preserve the AI-draft provenance). **Writers:** the grantee submit (`grantee-upload`, primary author) and, S278, `grantee-deliverables/abstract` PUT — a PD correction to the *published* version, allowed only post-submission in Submitted/Staff Review (never written when empty, so staff text never precedes a grantee submission). Publish precedence: `wmkf_abstractapproved ?? wmkf_abstractformatted` (`lib/services/grantee-document-assembly.js`).

**Retired from application shape (S271):** lifecycle status, image reference, image caption, invited date,
and reminder date now live on the related `wmkf_granteedeliverable` table, not on `akoya_request`. The
old flat fields `wmkf_granteedeliverablestatus`, `wmkf_granteeimagefileref`, and
`wmkf_granteeimagecaption` may still exist in live Dataverse until a manual admin cleanup, but app code no
longer reads or writes them. Canonical package page: [`dataverse-wmkf-granteedeliverable.md`](dataverse-wmkf-granteedeliverable.md).

No consent field exists by design — the publication-consent waiver is a client-side submit gate (the checkbox
enables submit), not stored; a submitted package IS the consent record. App-side picklist constants:
`shared/config/granteeDeliverableStatus.js`.

**Edited title — `wmkf_wmkfprojectdescription` (S269).** EXISTING field (Memo 2000, "WMKF Project
Description") holding the house-style one-line board-summary objective ("To [verb] …"). Staff curate it
manually; before J27 it populated **late** — empty pre-Invited (probed 0/179 `Pending Committee Review`,
0/202 `Phase I Pending`), filled at/after the `wmkf_phaseistatus=Invited` board flip. **Writers now
(2026-11-30):** staff in Dynamics, and for J27 Research Power Automate intake step 3, which overwrites
the field on each step-3 run with a short project title from the `grantee-title.generate` prompt row
[owner, 2026-11-30, from step-3 runs VERIFIED on J27 test request 1003542 via owner-run
`scripts/probe-intake-step3-outputs.cjs`]. **The app no longer writes it:** the S269/S270 grantee-title
cron (write-when-empty, ETag-conditional, research awardees at Invited) and its generator were retired
2026-11-30 (alignment log D82). The prompt row stays because Power Automate runs it. The "no flow
writer" finding below dates from S270 and predates step 3. ✅ **RESOLVED (S270): no AkoyaGO/Power Automate flow fires on a
`wmkf_wmkfprojectdescription` write — safe for the cron to write.** Evidence: field-level audit-trail
analysis across J26/D25/J25/D24 shows the field is **exclusively human-curated** — every dated set-event
is a named staff member (Sarah Hibler, Kevin Moses, Jean Kim, Thomas Rieker, Melissa Gage, Connor Noda),
**no service-principal / application-user / flow writer anywhere**, with human-paced gaps (seconds within
a sitting → days/months across the cycle, multiple editors per cycle, multi-edit revisions) — the
opposite of a flow's single-identity tight burst. No service-account audit follows the human edits
(no read/react trigger-flow). Owner confirmed S270: no trigger-flow watches the field. The cron's
write-when-empty simply does, automatically, what staff do by hand. ⚠️ `wmkf_projecttitle1..3` (String 500, "Project Title
N") is a SEPARATE numbered-slot family with a different hypothesis phrasing (SoCal fills it at concept;
Research late) — **no repo code reads/writes it; do not target.** [VERIFIED S269 via live probe + grep.]

**Cruft / do-not-write fields** [VERIFIED via `project_dynamics_ai_writeback.md`]:
- `wmkf__ai_summary` (double underscore) — exists alongside the real `wmkf_ai_summary`; Connor will delete. Do not target.
- `wmkf_ai_rundatetime` on `wmkf_ai_run` — vestigial; use built-in `createdon` instead.

WMKF status / flags (the long tail):
- `wmkf_phaseistatus` (Picklist), `wmkf_phaseiicheckincomplete` (Picklist), `wmkf_phistaffversioncompleteflag`
  (set by Power Automate when the Phase I staff-version files are ready; owner 2026-10-26; no app code reads it yet; written by step 5, which is LIVE [owner, 2026-11-30; staff version present on J27 test request 1003542 via owner-run `scripts/probe-staff-version-match.mjs`] (the flag itself not yet checked on a request), and cleared when step 1 re-runs on resubmission [REPORTED by Connor 2026-11-20; `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md`])
- **Status option sets [VERIFIED 2026-10-26 via `scripts/probe-akoya-request-status-values.js`, owner-run]:**
  `akoya_requeststatus` is `String` (24 live values). `wmkf_phaseistatus` (Picklist): 100000000 Pending
  Committee Review · 100000004 Scored · 100000005 Not Scored · 707510005 Recommended Invite · 707510006
  Recommended Do Not Invite · 100000003 Invited · 100000002 Not Invited · 707510004 Incomplete · 100000001
  " Ineligible" (label has a leading space) · 707510001 Proposal Late · 707510002 Rescinded Grant · 707510003
  Request Withdrawn · 682090001 Deferred. `wmkf_phaseiistatus` (Picklist): 100000002 Phase II Pending Committee
  Review · 100000004 Recommended · 100000005 Not Recommended · 100000003 Approved · 100000001 Phase II Declined ·
  100000000 Phase II Deferred · 707510001 Phase II Request Below Minimum · 707510002 Phase II Withdrawn · 682090001 Phase II Offramped (Production only, added 2026-11-09, D51).
  **Semantics (owner 2026-10-26):** the phase picklists record the staff recommendation for that stage;
  `akoya_requeststatus` changes only at the Board's final decision. Example: on 2026-10-26 staff marked 8 of
  the 23 D26 Advancing proposals `Not Recommended` (15 `Recommended`); all 23 stayed `Phase II Pending`
  [VERIFIED via `scripts/probe-d26-phase-statuses.js`, owner-run].
- **J27 scoring decision (formerly "First Cut") [VERIFIED via sandbox browser rehearsal and successful Production deployment of `dc3eb523`, where the route is still `/api/workbench/first-cut`; renamed `/api/workbench/scoring` on `claude/j27-read-model`, 2026-11-09, not yet promoted].** The Workbench Proposal tab reads the Phase I status and row version via `GET /api/workbench/resolve-request`. `POST /api/workbench/scoring` authorizes the lead PD or a superuser and writes only `wmkf_phaseistatus`, conditionally on the row version. Eligible current values are unset, Pending Committee Review, Scored and Not Scored. The staff choices are Scored and Not Scored. The recommendation to Chairs (formerly "Semi-finalist") and final outcomes are outside this writer's allowed transitions. **Retired [merged to `main` as #719 (`886f00439`) and deployed to Production 2026-12-08, Session 717; owner cleared it ahead of the about-50 close]:** the route refuses any stage but `chairs-recommendation` before reading, `saveScoring` is removed, and the Scored / Not Scored card mounts are gone from the request page; only the triage meeting close writes Scored / Not Scored.
- **J27 triage meeting close [VERIFIED via `lib/services/workbench/triage-meeting-service.js`].** `POST /api/workbench/triage-meeting` writes `wmkf_phaseistatus` Not Scored with `wmkf_declinereason` (and `wmkf_denialnotes` for Other) on each confirmed proposal Below the line. The write is staff-attributed (impersonated) and ETag-conditional, and never overwrites a recorded Not Scored. Since #715 (merged to `main` 2026-12-07, Session 716) this is `close-run`, which replaced `close-scoped-batch` (#714). The about-50 close also writes Scored (`wmkf_phaseistatus` only) on each confirmed proposal Above the line, and neither close writes a proposal that is already Scored. Postgres state and the run manifest: `docs/atlas/postgres-infra-tables.md` (`triage_*`).
- **J27 Reports staff summary [development branch, sandbox only].** Wave 37 adds `wmkf_staffreviewsummary` (Memo) and `wmkf_staffreviewevidencehash` (String). `/api/workbench/staff-review-summary` reads both and saves them together with the request ETag. Reports keeps the generated reviewer facts separate. Deliberations reads the same memo. The route refuses non-sandbox targets. The review synthesis JSON retains its independent generated content.
- **J27 staff visit assessment [development branch, sandbox only].** Wave 38 adds `wmkf_staffvisitassessment` (Memo). Staff Deliberations edits the memo through `/api/workbench/staff-visit-assessment` with the request ETag. The Final Writeup tab displays the memo read-only. A save is independent of transcript availability and Word workflow transitions.
- **J27 meeting roster [development branch, sandbox only].** Wave 39 adds `wmkf_confirmedmeetingroster` (Memo), keyed by Site Visit activity ID. The request ETag protects staff confirmation even after the presentation activity is completed. The saved occurrence and scheduled times must match before Workbench displays the sentence. Zoom supplies on-demand name suggestions. Staff confirm the categories. Enable `MEETING_ROSTER_SCHEMA_READY=on` after provisioning.
- **J27 Initial Assessment rationale and decline reasons.** Wave 40 defines `wmkf_initialassessmentrationale` (Memo, 10,000 characters), accessed through `/api/workbench/initial-assessment-rationale` with phase/field admission and staff-attributed ETag saves. **[Production-live 2026-11-19: PR #644, merge `2ab19cd5d`, Vercel Ready verified in the release session.]** The deployed editor shows Staff rationale for Scored proposals (including those subsequently advanced), and Reason for Not Scored, with Invite/Decline Notes only editable for Other. The existing fields are `wmkf_declinereason` (Picklist) and `wmkf_denialnotes` (Memo). **[Ask model PR 1, merged 2026-12-09 (#728, `180ccb1fe`), live in Production; display only, rendered since PR 2 (#729, merged 2026-12-09)]** `loadJ27DropReasons` (`lib/services/workbench/j27-read-model-inputs.js`) reads `wmkf_declinereason` for the Workbench list and request page in a separate batch read (chunks of 25), outside the base request select, so a failure marks only the drop reason unavailable. [VERIFIED via owner-run probes supplied 2026-11-19] original values: 682090000 Limited impact; 682090001 Too applied/translational; 682090002 Basic science question unclear; 682090003 Continuation/incremental; 682090004 Implementation/risk. All 36 workbook sample requests have one of these; 13 have notes. [OWNER-CONFIRMED 2026-11-19: `scripts/extend-request-decline-reasons.mjs` verified all eight options] additions: 682090005 Overlap with existing funding, 682090006 Overlap with a recent Keck award, 682090007 Other; existing labels stay unchanged. **[Code merged (#725, `3a43cd08b`); whether the live Dynamics option exists is not checked here]** 682090008 "Solid not spectacular" (owner proposal awaiting the CSO; label negotiable): a triage reason with no explanation. It is in the code lists, but the recommendation and meeting services offer and accept it only once the live option exists (5-minute cached metadata check; a failed read hides it for a minute), and the Not Scored editor leaves it out rather than showing it disabled. The owner adds it with the same script. **[Single-save follow-up Production-live 2026-11-19: PR #645 / `755e4a96d`, Vercel `dpl_CNZLeiiDGHsb8HeF6q71tjd4ufKy` Ready verified in the release session.]** `AssessmentForm` uses `mode=assessment` to load all four fields once and switch visible editors locally. One Save assessment calls `assessment-service.js`, which writes the selected details and any scoring change in one conditional PATCH. A decision change requires the lead PD or a superuser and an editable current scoring state; same-decision staff annotation edits retain their prior permissions, and advanced statuses remain unchanged. **[Production-live 2026-11-29: `main` `42af0a2fc`, Vercel `wmkfresearchapps-j2mqh8wkd` Ready; rehearsed on test request 1003544; signed-in after-deploy checks passed 2026-12-01]**: a changed Staff rationale requires the lead PD or a superuser (both save modes); it is the one-page Chairs rationale, with a "Start from Claude's draft" button that copies `wmkf_recommendationrationale` into an empty box without saving. Scored omits decline reason/notes; Not Scored omits staff rationale; standard reasons omit notes. Drafts survive choice/tab switches and failed/conflicting saves until explicit reload. Existing `rationale`/`not-scored` endpoint modes remain. Runtime validates live reason labels and notes bounds. The form's View proposal link was removed in Production by PR #646 / `1882697dc` (`dpl_E3LsnFC1BwUZFuXZA9Qo5HBKEoNA`, Ready verified in the release session). Full CI passed for both releases; signed-in saves were not exercised. No new field or Word mutation. **Slice 2b item 5 [merged to `main` as #719 (`886f00439`) and deployed to Production 2026-12-08, Session 717; owner cleared it ahead of the about-50 close]:** `saveAssessment` never writes `wmkf_phaseistatus` and refuses any posted `decision` (400). The recorded status decides what saves: Staff rationale on Scored or past it, the reason (and Other notes) on Not Scored and Recommended Do Not Invite (707510006, both together allowed); anything else returns 409 without a write. The `not-scored` mode also accepts Recommended Do Not Invite. The form shows a read-only status line in the Dynamics labels, dated from the latest `triage_close_items` write for the request when that write is the current status.
- **J27 offramp justification [applied to Production 2026-11-15 UTC, owner-run `--target=prod --execute`; VERIFIED via command output].** Wave 41 defines `wmkf_offrampjustification` (Memo, 2,000 characters, optional): the staff-written reason a request took the offramp (`wmkf_phaseiistatus = 682090001`, alignment log D51, D69). Staff write it in the Workbench, like the wave 37–40 memos; it is not on an AkoyaGO form. **Writer [on `main`, live in Production since 2026-11-15 with `WORKBENCH_OFFRAMP_READY=on`; VERIFIED via source and `tests/unit/workbench-offramp.test.js`]:** `/api/workbench/offramp` (`lib/services/workbench/offramp-service.js`) reads and saves it with the request ETag, only while the request is offramped. An undo leaves the text in place, hidden; a later offramp shows it again.
- **J27 Workbench save dates (migration 125, Production verification pending).** The date identifies the latest recorded Workbench save whose content still matches. The combined assessment shares one date across trimmed `wmkf_initialassessmentrationale`, numeric `wmkf_declinereason` and exact `wmkf_denialnotes`, including unchanged hidden values. A reason-only edit dates the whole part. PD Notes have a separate date including saves from meeting cards. Legacy editors, meeting close and Dynamics can change values independently. A mismatch hides the date and restoring identical content can reveal the old date again. This cannot establish the last edit by any writer. The recommendation uses its own Postgres update time. See [the save ledger](postgres-infra-tables.md#workbench_field_saves-migration-125-production-application-and-verification-pending).
- **J27 PD Notes [LIVE in Production, sandbox not applied (owner, no sandbox step); writer merged to `main` 2026-12-09 (#736, `75ca5ea74`), Vercel deploy succeeded; wave 44 applied to Production 2026-12-10 UTC (owner-run `--target=prod --execute`, attribute created; VERIFIED via command output); `WORKBENCH_PD_NOTES_READY=on` (Config) set in Vercel Production and redeployed 2026-12-10; owner's Production test 2026-12-10: "working fine" (steps not itemized); VERIFIED via source on `main`].** Wave 44 (`lib/dataverse/schema/wave44-j27-pd-notes/akoya_request.json`) defines `wmkf_pdnotes` (Memo, 100,000 characters): one shared, staff-only working note per J27 request, never shown to the Chairs or Board (plan `docs/plans/J27_PD_NOTES_PLAN_2026-12-09.md`; it is the cycle plan's D1 staff notes and workbook column Y). Production only: the sandbox does not get the column (owner, 2026-12-09). **Writer and reader:** `/api/workbench/pd-notes` (`lib/services/workbench/pd-notes-service.js`) is the only code that names the column (a unit test pins this), behind `pdNotesFieldReady()` (`WORKBENCH_PD_NOTES_READY=on` on the Production rule) and the phase admission; any Workbench user may save, as the staff member. A save compares the stored notes' SHA-256 with the hash the editor loaded and PATCHes with a fresh ETag (one retry on 412), so other writes to the request do not refuse it; a notes save does change the request ETag, so an unsaved Staff rationale or a triage close write for that request made between its read and PATCH is refused (412) and needs a retry. **Full-row reads:** once the column exists, the Executor's unprojected `getById(requestId)` returns it too; prompt variables resolve by declared field name, so that read alone does not put the notes in a prompt. Edited on the request page's Overview and Initial Assessment tabs and on the triage meeting cards.
- **J27 offramp status writer and Phase II Status before offramp [on `main`, live in Production since 2026-11-15 (`WORKBENCH_OFFRAMP_READY=on`, deployment of `382ee6d52`); wave 42 applied to Production 2026-11-15 UTC, owner-run `--target=prod --execute`, VERIFIED via command output (attribute created); not applied to the sandbox].** Owner decision D70 (2026-11-15) reverses D36's "the apps read it": Workbench staff set and undo the offramp. Wave 42 (`lib/dataverse/schema/wave42-j27-phase-ii-status-before-offramp/akoya_request.json`) defines `wmkf_phaseiistatusbeforeofframp` (Integer, optional). `/api/workbench/offramp` writes `wmkf_phaseiistatus = 682090001` and the previous value (blank or 100000002 only; any other current value is refused) in one conditional PATCH as the staff member; undo, allowed only while Offramped, writes the remembered value back (blank when nothing was remembered, e.g. an offramp set in AkoyaGO; any other remembered value is refused) and clears the field. Readiness: Production deployment and target with `WORKBENCH_PRODUCTION_SCHEMA_READY=on` and `WORKBENCH_OFFRAMP_READY=on`, then the request-page phase admission. Production's `WMKF_Set Request Status Program Phase II` derives `Phase II Pending` from 100000002 and has no branch for 682090001, so neither direction should change `akoya_requeststatus` [VERIFIED 2026-11-09 for those two values via memory `project-sandbox-request-status-business-rules.md`; restore of blank not separately observed].
- `wmkf_readyforreview` (**Boolean**, Yes/true and No/false; [VERIFIED 2026-11-02 via owner-authorized Production metadata GET, `scripts/probe-j27-readiness-contract.cjs`]). Connor's 2026-11-20 map lists it as [MANUAL] (staff set it; no Power Automate flow writes it) [REPORTED by Connor 2026-11-20; `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` section 1], superseding the earlier "Power Automate owns the handoff marker" description. The apps read it for J27-and-later dashboard visibility; earlier linked cycles retain their prior eligibility. Runtime deployed via PR #611 (`46b4cd2cf`); bounded owner-authorized read-only Research Workbench verification passed 2026-11-02, including unchanged D26 membership and exclusion of unready J27. Evidence: `docs/plans/evidence/j27-readiness-production-visibility-2026-11-02.json`. Policy: `shared/config/requestReadiness.js`; scope and evidence: `docs/plans/J27_READY_FOR_REVIEW_VISIBILITY_PLAN_2026-11-02.md`.
- `wmkf_galreadyforreview`, `wmkf_pcgoverifycomplete` (Picklist; unchanged historical classification)
- `wmkf_vendorverified` (Picklist), `wmkf_rationalesummarycompleted`
- `wmkf_groupexempt`, `wmkf_organizationisgovernmententity`, `wmkf_california`, `wmkf_caftb`, etc. — eligibility booleans

Sample row had **364 total fields** (vendor + WMKF + standard Dataverse audit fields). Most fields are vendor-owned and not touched by app code.

## Read paths (high-traffic)

- `lib/dataverse/adapters/grant-request.js` — domain adapter over the canonical
  `lib/services/dynamics-service.js` transport
- Reviewer Finder services including `load-proposal-service.js`,
  `my-proposals-service.js`, and `my-candidates-service.js`
- Review Manager services for reviewer state, synthesis, and email delivery
- Workbench services for dashboard, request resolution, and triage
- Expertise Finder and Grantee Deliverables services
- Preserved Grant Reporting and Phase I service logic (standalone API callers retired in source; see [retirement manifest](../plans/APP_SUITE_RETIREMENT_2026-11-19.md))
- `pages/api/dynamics-explorer/*` — natural-language queries use the generic
  Dynamics client intentionally
- (NOT `pages/api/integrity-screener/*`, NOT `pages/api/virtual-review-panel.js` — both read no Dataverse. `integrity-service.js` imports only Postgres `sql`; `virtual-review-panel.js` is a single file (not a directory) that's PDF-upload-driven and Postgres-backed via `PanelReviewService`.)
- `lib/dataverse/adapters/reviewer-suggestion.js` `findByPD` — joins requests by lead PD
- `lib/services/site-visit/logistics-service.js` `getRequestIdentity` — **[Merged
  2026-10-11, Site Visit redesign]** read-only number, title,
  applicant institution, grant program and meeting date for the Site Visit page header. Only
  the Meeting Tracker visit GET opts in (`includeRequestIdentity`); a failed read returns
  `request: null`.
- `lib/services/reviewer-contact-reconciliation.js` →
  `grantRequestAdapter.findByPotentialReviewerSlots` — capped read across the
  five legacy reviewer lookups for optional Find-card prior-request context;
  excludes the current request and never treats a slot as lifecycle proof

- **J27 later-phase facts (built on `claude/j27-cycle-page`, 2026-11-10; not
  promoted).** The Workbench request list feed and request resolution select
  `_wmkf_currentpresitevisit_value` and `_wmkf_currentfinalwriteup_value`
  (both from the pre-site draft schema, wave 19) for 2027-or-later rows, and
  read `wmkf_confirmedmeetingroster` where its schema is on, so
  `lib/services/workbench/j27-later-facts.js` can work out the Board draft,
  review stage and confirmed attendance. The Final Writeup transition's
  request read also selects `wmkf_phaseiistatus` and expands the linked Grant
  Cycle (offramp and presentation-first guards, alignment log D63). Reads
  only. `[VERIFIED via source on the branch]`

## Write paths

- `lib/services/phase-i-dynamics/summarize-service.js` — retained implementation, no active standalone route caller after retirement; when invoked, writes ONLY
  `wmkf_ai_summary` through `grantRequestAdapter.updateById`, with a pre-flight
  overwrite guard. The preserved legacy implementation defers structured extraction;
  do not assume this path writes `wmkf_ai_dataextract`.
- `lib/services/execute-prompt.js` (`persistOutputs()` →
  `grantRequestAdapter.updateById`) — Executor contract writer. **Dynamically
  writes to whichever `akoya_request` field the prompt's `target.field`
  declares.** The retired Phase I summarize-v2 route formerly used it; the Executor remains shared active infrastructure. Same skip-if-populated
  overwrite-guard pattern (`preflightGuards()`).
- (Dynamics Explorer has no CRM business-record write tools; its 11 tools are search, get_entity, get_related, describe_table, query_records, count_records, aggregate, find_reports_due, list_documents, search_documents, and export_csv. The `dynamics_restrictions` table exists but no write-tools are wired in. The app still writes Postgres request/query/usage telemetry and logs model usage. In `export_csv`, an unconfirmed `process_instruction` estimate may sample one CRM record through the provider before bulk-export confirmation; confirmation samples again before batching. This documents the current runtime path, not a new approval policy.)
- `lib/services/workbench/triage-service.js` — writes ONLY
  `wmkf_triagestatus` through `grantRequestAdapter.updateById`, with the acting
  caller supplied after the route's hard manage gate (superuser or lead PD).
  `scripts/backfill-d26-triage.mjs` also writes `wmkf_triagestatus` in bulk
  (one-time D26 backfill, restriction-bypassed). **[LIVE — field deployed +
  backfilled + read by the dashboard (§3, S261); see Key fields. The route
  remains the authoritative authorization gate.]**
- `lib/dataverse/adapters/reviewer-suggestion.js`
  `applyStaffReviewerRelease` and
  `withdrawLinkedHonorariumForReleasedSuggestion` — source-built 2026-09-16,
  promotion pending. These named reviewer-lifecycle operations can write the
  exact linked Research Reviewer honorarium request in the same ETag-guarded
  changeset as the suggestion: retain the `akoya_request`, change
  `akoya_requeststatus` from `Pending` to `Withdrawn`, and stamp
  `wmkf_datewithdrawalreceived`. Paid, authorized, unexpected, unreadable, or
  non-versioned honoraria fail closed before the writer runs.
- `lib/services/test-requests/intake-fields.js` (through the Factory's create
  POST, `production-write-fence.js`) — **[Built 2026-12-03;
  merged 2026-12-04 (`7edeaca0b`), deployed; proven live 2026-12-05 by Request 1003700.]** A Test Request Factory clone is
  created carrying the source's intake request fields verbatim (owner,
  2026-12-03): step 1's `wmkf_excludedreviewers` and
  `wmkf_numberofyearsoffunding`, and step 3's summaries, keywords, PD scores, injection,
  compliance and fit fields, plus `wmkf_programareaserved` on Production only.
  Only test requests (`wmkf_istestrequest`), only at create; a column the
  target lacks is left out. It never writes `wmkf_phaseistatus`,
  `akoya_submissionaccepted`, `wmkf_phistaffversioncompleteflag` or the
  tracking row's `wmkf_ingeststage`, so Connor's flows are not started.

> **Codex R7 corrections (2026-05-07):**
> - At the dated correction, `pages/api/grant-reporting/extract.js` returned extracted fields and goals assessment to the caller (now an authenticated HTTP 410 stub in source); `lib/services/grant-reporting/extract-service.js` writes the model output to `wmkf_ai_run` as best-effort audit logging. The Grant Reporting path does not write the Field Set B fields on `akoya_request`; they are provisioned schema without a current save-to-request implementation. See the service's `tryLogAiRun` comment and the active Grant Reporting owner-direction memory before planning any writeback or destination.
> - `pages/api/integrity-screener/*` writes screenings to **Postgres** `integrity_screenings` via `IntegrityService.saveScreening`; no `akoya_request` writes exist anywhere in integrity-screener or integrity service files.

All user-driven writes use `MSCRMCallerID` (impersonation contract per `docs/DYNAMICS_IDENTITY_RECONCILIATION_PLAN.md`); preview + prod flag now ON.

## Junction relationship (S139)

`wmkf_apprequestperson` is the new PI/co-PI history junction (5,561 rows after backfill). UNION-read with `_wmkf_projectleader_value` per `pages/api/reviewer-finder/contact-history.js`. Power Automate step 1 (LIVE) writes the junction for J27 Research applications, one row per PI/co-PI, clear-and-rebuild on each run, alongside `wmkf_projectleader` [REPORTED by Connor 2026-11-20; `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` section 3]. The legacy `wmkf_copi1..5` slot lookups were the only co-PI write path before that. Full details: [`atlas/dataverse-wmkf-apprequestperson.md`](dataverse-wmkf-apprequestperson.md).

## SharePoint linkage

`sharepointdocumentlocation` rows linked via `_regardingobjectid_value`; folder pattern `{requestNumber}_{guidNoHyphensUpper}`. Multiple libraries: `akoya_request` (active) + `RequestArchive1/2/3` (migrated). See `lib/utils/sharepoint-buckets.js` and `project_dynamics_explorer_archive_libs.md`.

## Cross-system

| Postgres | Dataverse | Notes |
|---|---|---|
| historical `reviewer_suggestions.request_number` (table dropped by migration 018) | `akoya_request.akoya_requestnum` | former natural join key |
| historical `proposal_searches.request_number` (table dropped by migration 018) | same | former join; table was empty |
| `grant_cycles.short_code` | derives from `akoya_request.wmkf_meetingdate` via `cycle-code.js`; the reviewer email path (render/send) reads the linked Grant Cycle row's code instead (`_wmkf_grantcycle_value`; PR #552, owner 2026-10-29 | not stored on request |

## Polymorphism & era distribution (live-probed 2026-05-15)

> **Status-semantics scope correction (2026-09-16):** the May 2026
> grant-process classifications below—including “Withdrawn” as
> applicant-initiated—describe the probed ordinary grant cohort. They are not
> universal across this polymorphic entity. Research Reviewer honorarium rows
> use `akoya_requeststatus=Withdrawn` for Foundation cancellation while the row
> is retained; the accepted-reviewer writer is source-built and promotion is
> pending. Reporting must segment by Internal Program before interpreting this
> status.

> **2026-07-28 document-authority correction for the field-only chronology
> below:** SharePoint Word/PDF bodies are searchable through Microsoft Search;
> the current `GraphService.searchFiles()` path and a read-only tenant probe
> establish that capability. The governed writeup target keeps editable prose
> in SharePoint Word and registers typed identity, workflow state, and
> structured decisions in Dataverse. Later phrases saying “filename/title
> only,” “no content search,” or moving writeup prose onto Dataverse tables are
> superseded; structured decline fields and optional bulk extraction remain
> separate concerns.

`akoya_request` is **polymorphic** — "grant" is a *view* over it, not the entity. No single discriminator; it is a **composite**. ⚠️ **Correction (S157, 2026-05-16, `scripts/probe-akoya-field-dictionary.js` on a verified record):** the S157 composite `wmkf_request_type` × `wmkf_grantprogram` × `akoya_requesttype` **omitted a distinct axis** — the AkoyaGO UI field labelled **"Type"** is **`wmkf_type` (Lookup → `wmkf_type` table)**, *not* the `wmkf_request_type` Picklist. They are different concepts: `wmkf_request_type` (Picklist) = *interaction kind* (Request / Concept / Office Visit / …); `wmkf_type` (Lookup) = *grant type* (e.g. `Discretionary`). The axes are **correlated cross-cutting axes, NOT a flat composite and NOT strictly nested** (S157, `scripts/probe-akoya-wmkf-type-taxonomy.js`, corrected by `scripts/probe-akoya-codex-followups.js` block B): `wmkf_type` is the **coarse class** (`Program` / `Discretionary` / `Site Visit` / `Special Grants` / `Special Projects` / `Individual` / `Miscellaneous`); `wmkf_grantprogram` & `akoya_programid` are **finer program axes that span most `wmkf_type` values, not contained within `wmkf_type=Program`** — the joint group-by shows a program present on **13,754 rows under `wmkf_type=Program` vs 10,991 under other `wmkf_type` values**, so "program ⊂ Program" is false. They are NOT redundant either — joint `wmkf_type`×`wmkf_grantprogram` same-label only 21%, and that 21% is entirely the `Discretionary`×`Discretionary` cell (5,345 = the Puzzle-1 directed/no-ask giving mode; the two axes are the *same population* there — a strong correlation, not a hierarchy). 🔴 **Pervasive-polymorphism invariant:** *every* type-ish axis mixes grant categories with non-grant operational/interaction buckets — `Site Visit`/`Office Visit` in `wmkf_type` *and* `wmkf_request_type`; `Research Reviewer` in `akoya_program`; `Individual` (wmkf_type) ≡ `Research Reviewer` (akoya_program), same Jan-2026 all-native 87-row cohort. Any "real grants" filter must strip operational buckets on **every** axis. **`akoya_programid` ("Internal Program", Lookup → `akoya_program`) is form-required *now*** — the most granular program classifier (816 legacy nulls; better than `wmkf_grantprogram`'s 4,634-null but not guaranteed). Hazard differential: `wmkf_type` has *no* duplicate-name issue + low null (159) — "key by GUID" is a defensive default justified by `akoya_program` specifically, not universal. Business-label → logical map for the program/type cluster: "Type"→`wmkf_type`, "Grant Program"→`wmkf_grantprogram`, "Internal Program"→`akoya_programid` (all Lookups). Counts below are still valid per-field; re-probe `wmkf_type`/`akoya_programid` distributions before relying on the type taxonomy. FetchXML aggregate counts (within the 50k aggregate reliable range):

- `akoya_requesttype` (Picklist): `Grant` 25,473 · `Scholarship` 88 · (`Interfund`/`Program Expense` defined but unused). Too coarse to use alone.
- `wmkf_request_type` (Picklist): `Request` 16,227 · `Concept` 3,273 · `Office Visit` 2,826 · `Site Visit` 1,528 · `Phone Call` 914 · *null* 706 · `Individual` 87. **`Concept` = feedback-only, not a funding ask. Office/Site Visit + Phone Call (~5,268) are interaction logs, not grants.**
- `wmkf_grantprogram` (lookup): `Research` 8,500 · `Discretionary` 5,345 · *null* **4,634** · `Southern California` 4,489 · `Undergraduate Education` 2,017 · `Young Scholars` 326 · `Honorarium` 87 · `Law` 62 · `Strategic Fund` 47 · `Other` 43 · `Emeritus` 7 · `Memorial` 4. **SoCal is its own large separate-process program; Discretionary is high-volume staff-directed giving.** ⚠️ The ~4,634 null is **NOT a real data-quality hole** (Puzzle 3 RESOLVED, S157, `scripts/probe-akoya-grantprogram-gap.js`): within migrated, 4,603 null-`wmkf_grantprogram` but **98% (4,492) have the authoritative `akoya_programid`** — program is known, just in the other axis (dual-field artifact, Puzzle-1 pattern). Only **111 rows (0.5% of migrated)** are genuinely program-less (both fields null); both-null **rate per decision-decade is flat and <1% everywhere** (1980s 0.21% · 1990s 0.53% · 2000s 0.72% · 2010s 0.63% · 2020s 0.03% — `scripts/probe-akoya-codex-substantiation.js` C4, not raw counts) = sporadic data-entry, not systematic. **Always read program from `akoya_programid`, never `wmkf_grantprogram`.**
- `akoya_requeststatus` (String): 24 live values (2026-10-26 recount: `Closed` 7,502 · `Phase I Declined` 6,119; `Phase I Pending` 16 total, 14 created since 2025) — `Closed` 7,479 · `Phase I Declined` 5,905 · `Concept Done` 3,047 · `Office Visit` 2,826 · `Site Visit` 1,528 · `Phone Call` 914 · `Approved` 766 · `Phase II Declined` 707 · … (interaction types also appear here as status — overlapping/messy). Note the 2026-05-07 "Key fields" line listing `Accepted` is stale — no live `Accepted`; closest is `Approved`.
- `akoya_programid` ("Internal Program", **Lookup → `akoya_program`**, entity set `akoya_programs`) — the granular program axis, **distinct from `wmkf_grantprogram`** (different taxonomy/granularity: `akoya_program` splits Undergraduate Education into *Liberal Arts* 861 + *Science & Engineering* 2,583; `wmkf_grantprogram` has a single `Undergraduate Education` 2,017 — the two do NOT map 1:1). Authoritative taxonomy = **24 programs** (`scripts/probe-akoya-program-taxonomy.js`, 2026-05-16, GUID-keyed). **816 rows null** (form-required *now* but legacy/migrated rows precede that — better than `wmkf_grantprogram`'s 4,634-null but NOT "always populated"; the earlier "required ⇒ ~always" was too strong). Top: `Medical Research` 4,763 · `Science and Engineering Research` 4,632 · `Civic & Community` 2,790 · `Undergraduate Ed - Sci&Eng` 2,583 · `Directors' Directed Grant Program` 1,841 · …. **🔴 Three Track B hazards:** (1) **duplicate name** — `Law and Legal Administration` exists twice (2023-11-30 *Inactive*, 0 requests; 2024-02-15 *Active*, 62) — data is clean (all on the Active GUID) but a name-keyed filter can pick the empty one; filter by GUID. (2) **era-scoped programs** — `Strategic Fund` (created 2024-08-19), `Disaster Relief` (2025-01-23), `Bridge Funding` (2025-09-03), `Research Reviewer` (2026-01-06) have **0 migrated** rows: a pre-creation grant *cannot* be in them; conversely `Undergraduate Education - Liberal Arts` (861, all migrated, 0 native) is legacy-retired. A program filter must be era-aware. (3) **non-grant operational buckets** — `Research Reviewer` (87, all native, created 2026-01) is a reviewer-tracking bucket, not a grant program (polymorphism, like Office-Visit in `wmkf_request_type`). Creation waves: 14 programs 2023-11-30 (founding seed, 3 days before the request import), 6 on 2024-02-15, then incremental — **the taxonomy is living, not static.**
- `statecode`: 0 (active) 25,518 · 1 (inactive) 43.

**Era — boundary is precise and Dataverse-derived (2026-05-16, `scripts/probe-akoya-createdon-2023.js`):** `createdon` by year — **2023: 22,573** · 2024: 1,167 · 2025: 1,376 · 2026: 445. Day-level drill: **100% of the 2023 cohort (22,573 rows) was created on a single date, 2023-12-03**, within one ~43-minute window (`2023-12-03T17:42:10Z … 2023-12-03T18:25:32Z`). Zero native creates anywhere in 2023; the 2,988 native rows are all 2024+ (1,167 + 1,376 + 445 = 2,988; 22,573 + 2,988 = 25,561 ✓). Unambiguous single bulk-import event. **Practical native-vs-migrated classifier (no external dependency): `createdon` on 2023-12-03 ⇒ migrated/historical; `createdon` after 2023-12-03 ⇒ Akoya-native (clean, Connor-authoritative).** The *system* create date of migrated rows is gone — `overriddencreatedon` is **null on 100% of rows (0 / 25,561)** (DISCONFIRMED as an era marker, 2026-05-16 `scripts/probe-akoya-overriddencreatedon.js`, FetchXML aggregates not `$count`). **But the true business history was preserved in a domain field — see below.** Connor / AkoyaGo are a **cross-check on the 2023-12-03 go-live**, no longer a blocker for the era classifier. The earlier "cutover ~2023, confirm with Connor" / "inconclusive `overriddencreatedon`" framings are superseded.

**Era field-shape — what changed Blackbaud→AkoyaGO (2026-05-16; rates are EXACT full-cohort FetchXML aggregates from `scripts/probe-akoya-export-col-rates.js`, migrated tot=22,573 / native tot=2,988).** The prior grant system was **Blackbaud (a.k.a. "Sky")**; the 2023-12-03 import was the cutover. ⚠️ The initial `probe-akoya-era-field-shape.js` n=1,200 GUID-ordered sample was **proven biased** in the migrated cohort (`probe-akoya-era-robustness.js`: `akoya_grant` asc 95% / desc 61%; `grantprogram` asc 58% / desc 99%) — exact rates below supersede it. **Historical key:** `akoya_decisiondate` is **100% migrated / 31% native** with a reproducible realistic spread (1950s:6 · 1980s:1,929 · 2000s:5,249 · 2010s:7,636 · 2020s:3,646; **zero pre-1954** — Keck founded 1954; `probe-akoya-era-robustness.js` block d); the reliable historical-year key for the migrated cohort (mirror `wmkf_meetingdate`), *not* `createdon` (collapsed) or `akoya_datereceived` (7% mig). 🔴 **`createdon`-era ≠ business-era — MANDATORY rule, not advisory (S157 substantiation, `scripts/probe-akoya-codex-substantiation.js` C5, `docs/atlas/evidence/akoya-codex-substantiation-2026-05-16.txt`):** the `createdon`=2023-12-03 split is exact as a *creation-provenance* partition (backfill/net-new/BB-lineage findings are solid) but **168 native rows (18% of the 931 dated native rows) carry `akoya_decisiondate` < 2024-01-01**, 169 (5.66% of native) have some pre-2024 business date — native-created rows about pre-cutover decisions. Slicing *business history* by `createdon`-era is therefore contaminated by ~169 rows: always time-slice on `akoya_decisiondate`, treat migrated/native as a *provenance* dimension not a *period* one, and disclose this cross-contamination when both dimensions appear. **Bound (S157, `scripts/probe-akoya-decline-recording.js`):** presence on *declined* rows is era-dependent — migrated declined = 100% `akoya_decisiondate`, native declined = 10%. The dates remain real (decade spread clean); but a declined row carrying a decision date is a migrated-era property, not era-stable. **Measured ≥97% both cohorts:** `akoya_requestnum` (human Request #), `akoya_requesttype`, `wmkf_request_type` (97/99), `akoya_requeststatus`, `statecode`, `akoya_applicantid` (100/97), `wmkf_meetingdate`, `akoya_fiscalyear`, `akoya_paid` (`akoya_programid` 99/80 just below). **Amount-field gap is field-specific:** `akoya_grant`/`akoya_originalgrantamount` 84% mig / ~32% nat = **strongly-confirmed lifecycle confound, decided class correctly split** (`scripts/probe-akoya-codex-substantiation.js` C3, 2026-05-16, `docs/atlas/evidence/akoya-codex-substantiation-2026-05-16.txt`): native in-flight `Pending*` **0% (0/474)** vs **award-eligible decided (Approved/Active/Closed) 96% (762/796) for `akoya_grant`, 100% (796/796) for `akoya_originalgrantamount`** vs non-award terminal **11% (≈0 by design — declines never carry an amount)**. The earlier blended "decided-terminal 38%/39%" (`probe-akoya-codex-followups.js` block C) is **retired as a mis-cut** — it pooled award-eligible with declines, muddying the denominator; the original `probe-akoya-era-robustness.js` block c decisiondate-presence split was circular. The confound rests on the 0%-vs-96/100% contrast; `akoya_request`/`akoya_expenses` 100% mig / ~46% nat = **migration backfill artifact + request-type mix, NOT a mystery** (`scripts/probe-akoya-request-by-type.js`): migrated 100% even on Office-Visit/Phone-Call rows that can't have a budget ⇒ import backfill, **never export migrated `akoya_request`/`akoya_expenses` as a real amount**; native `Concept` 11% (feedback-only, no budget); native `Request`-type 68% — the 32% with no ask are directed/no-ask awarded giving (`scripts/probe-akoya-native-request-amount.js`: 577/582 `Approved`, 93% awarded, 98% paid; requested-amount N/A by design). **Predominantly but not entirely Discretionary** (`scripts/probe-akoya-codex-followups.js` block A: 492/577 ≈ **85% `wmkf_type=Discretionary`**; ~15% tail across other types — sentinel logic must not assume every no-ask Approved native row is Discretionary). **Puzzle fully resolved, no Connor input needed.** Export rule: requested-amount nulls are class-aware sentinels (migration-backfill / feedback-request / invited-discretionary-award / not-captured), never bare blanks. **Full table + 5-bucket classification + disclosure spec: `docs/DATAVERSE_POWER_TOOLS_DESIGN.md` → "Artifact 3".** **Net-new in AkoyaGO (~28 fields, 0% migrated by nature, not loss):** the GOapply online-intake + review-workflow layer (`akoya_goapply*`, `wmkf_readyforreview`, eligibility/completion flags, `akoya_requestsource`, `akoya_submitdatetime`). **Blackbaud lineage retained as columns:** `wmkf_bbstatus` (BB Status, mig 100/nat 9) + `wmkf_bbstaffid` (BB Staff ID, mig 90/nat 10) — secondary migrated-cohort confirmation; `_wmkf_programlevel2_value` the lone migrated-only field. The earlier "Bucket C = Blackbaud didn't capture this" framing is **retracted** — exact rates (`wmkf_grantprogram` 80/99, `akoya_primarycontactid` 70/77) are substantively present in both eras; the migrated shortfall's cause is not isolated. **Decided-state predicate (2026-05-16, `scripts/probe-akoya-status-predicate.js`):** `akoya_requeststatus` (String, 100% both eras) is the lifecycle field — Pending family `Phase I/II Pending`/`Concept Pending`/`Pending` (native ~474 rows) is a clean undecided signal (100% no decision date, 0% leakage). **`akoya_decisiondate` is NOT a "decided" flag — it is an *approval* stamp** (probe-tested status-class cross-tab, native): `APPROVED` 89% / `CLOSED` 100% carry a date vs `DECLINED/INELIGIBLE` 10% / `CONCEPT DONE` 13% / `PENDING` 0%; **1,490** terminal-decided rows (declined/ineligible/concept-done/closed) carry no date (exact, summed — not inferred). Use the `akoya_requeststatus` class map for "decided," not decision-date presence. **Ambiguous middle behaviorally resolved (S157, `scripts/probe-akoya-ambiguous-status.js`):** `Active` = decided-terminal **funded/active grant** (grant 100% / paid>0 ~99% both eras); `Proposal Not Invited` = decided-terminal **triage-decline at the invite gate** (no award; native-process-only, 0 migrated — era-scoped status); `Withdrawn` = **terminal-non-decision, applicant-initiated** (request present, 0 award/paid; migrated decisiondate=100% vs native 0% = backfill-on-terminal artifact, not a real decision). Connor residual on the three = naming/sign-off only. **Decline-reason recording relocated across the migration (S157, `scripts/probe-akoya-decline-recording.js`; ⚠️ all decline percentages here are WHOLE-ENTITY aggregates — per-program segmentation is an explicit open follow-up, not a closed result, since the finding is research-process-specific):** within declined requests, migrated uses the structured Picklist `akoya_denialreason` (98%, *not* backfill — 0% on Approved both eras), native abandoned it (8%) for free-text Memo `wmkf_denialnotes` (47%). Track B "denial reason" must be era-aware (`akoya_denialreason` migrated / `wmkf_denialnotes` native); a single-field export shows a false post-2023-12-03 cliff. ≤~50% of native declines have a reason in *either* field (Akoya-era data-quality gap). Stage detail (`scripts/probe-akoya-decline-by-stage.js`): Blackbaud enforced structured capture ~97–100% across *all* migrated decline stages; native is sporadic & stage-inconsistent — triage-out unrecorded by process (`Proposal Not Invited` 2%, `Concept Ineligible` 6%), best native = `Phase I Declined` 62% (n=640); NOT a monotonic gradient (Phase II Declined 10% but n=20, weak). ⚠️ **Field-only blind spot (user-provided backstory, S157):** the decline probes measured Dataverse fields only. Research process: Phase I-invited and *all* Phase II declines have the rationale in a **SharePoint Word doc on the request**, not a field — so "≤50% undocumented" really means "≤50% have a reason *in a field*". This rationale is **reachable via existing proven infra** (user-corrected S157 — NOT a scope boundary): `sharepoint-buckets.js::getRequestSharePointBuckets` → `graph-service.js::listFiles/downloadFile` → `file-loader.js::extractTextFromBuffer` (DOCX→text); Dynamics Explorer already does find+download (`pages/api/dynamics-explorer/download-document.js`). Cheap default = detect doc presence + link, but current capability is **filename/title only** (no content search; legibility = staff-naming-dependent, inconsistent) — bulk DOCX→text extraction is real engineering (volume/perf phase). Forward intent (user, S157): move doc-resident knowledge onto Dataverse **tables** (structured/legible/searchable); doc-link surfacing is an interim bridge. Early post-AkoyaGo all Phase I had a rationale doc (field intentionally empty); triaged-Phase-I later went undocumented/shadow-Excel (no enforcement); research is **NOT dropping Phase I** (user-corrected S157) — consolidating to a single-submission model (one robust Phase I replaces the old short-Phase-I→separate-Phase-II-package two-step; advancement to "Phase II" = a **status promotion on the same `akoya_request` record**, original submission migrates, no new doc/package/entity). Decline capture separately moving toward standardized reason options + "Other". 🔴 **"Phase II" is process-era-dependent** (pre-change = separate package; post-change = same record promoted by status) — counting "Phase II proposals" across that boundary conflates two different things. **All S157 decline findings are research-process-specific** — SoCal (own `wmkf_socalreasonsfordecline2`, Virtual) and discretionary are separate processes; decline analysis must be program-segmented. Track B declined-null categories: with-field-reason / triage-no-reason-expected / rationale-in-doc (retrievable via Graph/SharePoint path above — surface a link) / shadow-Excel (irrecoverable) / genuinely-missing. Meta: backfill is field-specific — `akoya_request` was backfilled, `akoya_denialreason` was not; no blanket migrated-high rule.

## Person-role & contact fields — per-program (S162 probes, 2026-05-18; Track B floor-scoping)

Three live probes (read-only FetchXML aggregates / census; dated evidence in `docs/atlas/evidence/`) refined the person/contact + meeting-date picture for the bulk-export filter floor. **Headline: "PI" and "primary contact" are per-program, not entity-global — an entity-wide field→concept map is provably wrong for non-research volume.**

- **`wmkf_meetingdate` is ~universal across every *named* process** (`scripts/probe-akoya-meetingdate-by-type.js`, `akoya-meetingdate-by-type-2026-05-18.txt`): 99.5% overall; ~100% of Program/Discretionary/Site Visit/etc. (Discretionary 1/5,345, that one `Pending`; migrated Discretionary 0/4,749). The ~0.5% no-meeting-date residue is **not** a giving-type hole — it concentrates in already-`wmkf_type`/`wmkf_request_type`-null rows + in-flight `Pending`. Refines the whole-entity "≥97% Bucket A" line above with the program-segmented confirmation: meeting date is a sound fail-safe temporal handle; the off-cycle/no-cycle tail must fail loud, not silently drop.
- **Per-program lead-person mapping** (`scripts/probe-akoya-person-role-by-program.js`, `akoya-person-role-by-program-2026-05-18.txt`; native): **Research** → `wmkf_projectleader` (the PI) + the `wmkf_apprequestperson` junction for co-PIs; **SoCal** → NO project leader (3%), lead = Primary Contact (89%) / `wmkf_ceo` (88%, org exec); **Discretionary** → no grantee lead at all (~15–18%), the "who" is the internal director in `wmkf_donorname`. ⚠️ `DESIGN.md:196` PI "98%/90%" is a *fine `akoya_programid`* cut; the coarse process-family `wmkf_grantprogram=Research` is **61% native** (diluted by concepts/site-visits). Segmentation-sensitive — reconcile which cut any AI-grounding map uses (Connor flag candidate).
- **"Primary contact" is a request-vs-org fan-out** (`scripts/probe-akoya-socal-contacts.js` / `-contact-divergence.js`; Rosetta-anchored on #1001159, native SoCal 500/~681 sample + SoCal-2025 n=268). Label→field, verified: **Request Primary Contact** = `akoya_request.akoya_primarycontactid`; **Org Primary Contact** = `account.primarycontactid` (on the applicant `account` — *not* on the request); **Organization Leader / President/CEO** = `akoya_request.wmkf_ceo`. Native SoCal: both present 84%, of-both same-GUID ~68% / divergent ~32%. ⚠️ GUID-divergence **overstates person-divergence**: duplicate `contact` records (same human, two GUIDs — e.g. Rosalie Brown / Doug Rimerman) inflate it; contact-lookup axes fragment a person across records (name-match ≠ GUID-match — an AI footgun). The two primary-contacts are NOT interchangeable; any contact axis must force the request-vs-org choice.
- **`wmkf_donorname` is a Lookup → `wmkf_donors`** (`probe-akoya-meetingdate-by-type.js` PART 2), **not an external philanthropic donor**: on discretionary requests it is the WMKF board member / staffer who *directed* the gift (samples: Thomas E. Everhart = board, Niloo Hassas = staff). Labeling an axis "Donor" misleads — it is the directed-giving sponsor.

## Migration disposition

Stays as the system of record. WMKF AI fields and lifecycle additions are merged into the vendor entity, not extracted.

## Open questions / gotchas

- **Research cohorts include non-Program grants; a `wmkf_type = Program` filter drops real investigator awards.** [VERIFIED via owner-authorized production reads, 2026-10-20] Awarded (`Approved`/`Active`/`Closed`) requests in the Medical Research and Science & Engineering Research programs (`akoya_programid`) with `wmkf_meetingdate` from 2017-01-01: 238 in total. By `_wmkf_type_value`: Program 208 ($230.4M), Special Grants 26, Special Projects 4 (the 30 non-Program total $41.2M). 24 of the 30 have a PI ($23.2M). 19 of those 24 are the UCLA **Keck Court Biomedical Initiative**: two individual-investigator awards a year to different UCLA faculty, $1.5M each in 2017–2018 and $500K each from 2019, many titled "(Keck Court Biomedical Initiative) …". The other 5 with a PI are directed grants (Stanford climate ×2, UC Davis, Santa Monica College, Columbia). The 6 without a PI are institutional (UCLA renovation, UCLA COVID-19 fund ×2, Doheny Eye Institute, a Caltech endowed professorship, a National Academy of Sciences study). Choose the filter for the question: `wmkf_type = Program` for program-process analyses (matches the export's Option B program totals in `lib/services/dataverse-export/constants.js`); program + award status, keeping the Keck Court grants, for PI/investigator analyses. The PI Institution at Award backfill used the program + status scope, so these grants are included (`docs/plans/RESEARCH_INSTITUTION_AT_AWARD_BACKFILL_PLAN_2026-10-20.md`).
- **"NCE" = no-cost extension** (owner, 2026-10-20): an extension of the grant period that lets the grantee spend down remaining funds. Request files named with NCE (e.g. `WMKF_NCE Request…`, `NCE … Justification and Itemized Spending Plan`) are post-award paperwork, like budget reallocations and revised-budget approvals; they do not describe the proposed team or budget. `scripts/lib/research-copi-roles.mjs` excludes them when reading proposal budgets.
- **Trashed requests keep their business status.** AkoyaGO "deletes" a request by setting `statecode` = Inactive and `statuscode` = Trash (`100000001`); `akoya_requeststatus` is unchanged, so a trashed test grant can still read `Approved`. AkoyaGO search hides it, but OData queries return it. Filter `statecode eq 0` alongside any `akoya_requeststatus` filter. [VERIFIED via owner-authorized production read 2026-10-20 on 1001976.] Test requests also cannot be found by `wmkf_istestrequest`: no awarded request has it set, including the W. M. Keck Foundation test request 1002807; a W. M. Keck Foundation applicant (three accounts carry that name) is the better signal.

- **~25,561 rows** (not "5,000" — that is the OData `$count` cap; see header). Many vendor-only fields not in our scope. Don't accidentally touch fields outside the WMKF-owned set.
- The 5-slot `wmkf_copi1..5` and `wmkf_potentialreviewer1..5` patterns are vendor-conceived but feel artificial — they're being phased out via child entities (`wmkf_apprequestperson` extended per 2026-05-14 schema review for roster, `wmkf_appreviewersuggestion` for reviewer state). Code that reads slots directly should be flagged for migration. **J27 Research:** Connor's step-1 flow does not fill `wmkf_potentialreviewer1..5` (he calls them deprecated) and writes applicant-suggested reviewers directly as `wmkf_appreviewersuggestion` rows with disposition Recommended [REPORTED by Connor 2026-11-20; `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` section 3]. The slot reader `lib/services/workbench/applicant-reviewers-service.js` still serves earlier cycles, and the same service then lists existing Recommended rows read-only, so J27 applicant-suggested reviewers appear on the Find tab (flow map section 9 item 7).
