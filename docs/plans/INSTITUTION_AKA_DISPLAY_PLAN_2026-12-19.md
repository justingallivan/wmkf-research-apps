---
title: Show institutions by their AKA across the apps
domain: platform
kind: plan
status: active
summary: "Owner rule (2026-12-19): the apps show an institution by the applicant account's AKA (akoya_aka), not its formal name. Revised after two Codex plan reviews (filed review documents and the Production-bound admin Test Request tools keep the formal name): AKAs come from restriction-checked account-adapter reads (not a request $expand), display sites move to an explicit display accessor while requestInstitution stays the formal-name accessor for identity uses, and preview/send pairs change together. Slices 0-4 built on branch claude/institution-aka (2026-12-19), not merged; tests/unit/institution-aka-census.test.js lists every remaining formal-name reader with its reason."
canonical: false
cataloged: 2026-12-19
last_verified: 2026-12-19
owner: product-engineering
related:
  - .claude-memory/project-apps-show-institution-aka.md
  - docs/plans/SCORED_PROPOSALS_SHARING_PLAN_2026-12-17.md
---

# Show institutions by their AKA across the apps

[PLANNED] Nothing here is built. The All proposals reader already shows the AKA (PR #781).

## The rule (owner, 2026-12-19)

"In general, our apps should use the AKA. We don't use the apps for business purposes such as payments." Show the applicant account's `akoya_aka`; use the formal name only when an account has no AKA (blank or whitespace). Recorded in `.claude-memory/project-apps-show-institution-aka.md`.

## Facts

- [VERIFIED via `shared/utils/institution.js:10-12`] `requestInstitution(request)` returns `_akoya_applicantid_value_formatted`, the formal account name ("Trustees of Boston University").
- [VERIFIED via read-only Production census, 2026-12-19, owner-approved] All 221 June 2027 applicant accounts have an AKA; 73 differ from the formal name; none is shared by two accounts.
- [VERIFIED via read-only sandbox query, 2026-12-19] Sandbox AKAs include `null` and `" "`, so every fallback trims.
- [VERIFIED via `lib/services/dynamics/restrictions.js:68-81`] **A request `$expand` is not a safe route to the AKA.** A table restriction matches only when the navigation property name contains the table name (`akoya_applicantid` does not contain `account`), and a nested-field restriction is compared against the root table. An account restriction would be bypassed. (Codex plan review, finding 1.)
- [VERIFIED via `lib/services/board-directory/inventory.js` `applicantCommonNames`, PR #781] The account adapter (`queryAccounts`) runs the ordinary restriction check on the `accounts` table, reads 25 accounts per call and can verify that every requested account came back.
- [VERIFIED via `lib/services/board-directory/inventory.js:138-144`] The directory relies on `requestInstitution` returning the formal name (it stores it as `formalName`).
- [VERIFIED via `lib/services/review-manager/draft-fingerprint.js:66-85`, `render-emails-service.js:334` and `send-emails-service.js:503-505,1010-1025`] Invitation send reloads the request and recomputes the draft fingerprint, which includes the institution. The fingerprint carries a version `v` that is bumped when inputs change, which marks older previews stale (`draft_stale`) so staff re-render them.
- [VERIFIED via `lib/services/proposal-lists/list-link-service.js:603-646,687-767` and `advisor-email-service.js:374-387`] Advisor collation and the advisor email overview are live (not only the old Scored lists), and advisor send rebuilds the HTML and checks hashes.
- [VERIFIED via `lib/external/verify-suggestion-token.js:144-153,189-200` and `external-review/context-service.js:230-232`] The reviewer portal's request arrives nested under the suggestion (`wmkf_Request`); its institution reads two annotation forms.
- [VERIFIED via `pre-rp-brief/input-service.js:98-107`] The pre-RP brief overwrites the formatted name with the account `name` after an account read.
- [VERIFIED via `reviewer-request-context.js:209-214,309-326` and `reviewer-prompt-composer.js:125`] `authorInstitution` (formal) goes into trusted prompt metadata and analysis output, separate from the conflict-matching name union.
- [VERIFIED via `test-requests/admin-run-service.js:362-365,452-469,674-680`] The admin Test Request run reads its source request through an explicitly production-bound client even when the destination is sandbox; the shared account adapter follows the deployment's `DYNAMICS_URL`. (Codex plan re-review.)
- [VERIFIED via `review-documents/individual-review-builder.js:45-57`, `docx-renderer.js:411` and `individual-file-service.js:524-545,902-914`] Individual review DOCX files render the institution, and retained-file verification regenerates the content and compares a semantic hash with the filed SharePoint file. Changing the label would turn every already-filed review whose AKA differs into a `content_conflict`. (Codex plan re-review.)
- [ASSUMED] The applicant lookup targets an account (all sampled rows did). A non-account applicant has no AKA and keeps its formatted name.

## Design

1. **Two accessors, explicit migration.** `requestInstitution(request)` keeps returning the formal name and is the identity accessor (matching, filenames, the directory's `formalName`). A new `displayInstitution(request, akas)` returns the trimmed AKA for the request's applicant account from a resolved map, else the formal name. Display sites switch to it one by one; nothing changes behavior implicitly.
2. **One restriction-checked lookup.** Move the directory's `applicantCommonNames` into a shared service (`lib/services/institution-names.js`): batched `queryAccounts` reads (25 per call, GUID-validated ids), coverage check (every requested account returned), trimmed AKA. Single-request sites call it with one row. The directory imports it from there.
3. **Failure classes.** Blank AKA or non-account applicant: formal name (normal). Account missing from a response, denied read or dependency failure:
   - **persisted, hashed or fingerprinted outputs** (directory editions, invitation and advisor email preview/send, generated documents and their registry rows, Postgres snapshots): fail the operation with a retryable error, never fall back, so preview and send cannot disagree;
   - **ephemeral display** (staff lists, link pages rendered per view): show the formal name and log a warning. The owner's cost model treats institution-label errors as cheap at the display tier (`project-institution-identity-cost-calibration`).
4. **Preview/send pairs change together.** Invitation render, send and `buildDraftFingerprintInputs` all use `displayInstitution` from the same lookup; bump the fingerprint version so previews made before the release are reported stale and re-rendered. Advisor collation, the advisor email preview and the advisor send rebuild use it together; previews made before release fail their hash and are re-prepared.
5. **Account readers.** Briefing page, presentation page and grantee document assembly select `akoya_aka` with the account they already read and prefer it. As built (2026-12-19), all three keep their existing behaviour when the account read fails (the formal name): the slice 0 trace found the grantee outputs are rendered on demand and never stored or compared, so they are ephemeral displays, not filed documents. The pre-RP brief is reversed from the reviewed plan: it keeps the formal name (identity table below), because the name is part of its fingerprint.
6. **Nested reviewer portal.** `context-service` reads the AKA with one account-adapter call for the nested request's `_akoya_applicantid_value`, keeping both annotation forms as the formal fallback. The shared token verifier is not changed.
7. **Reviewer request context.** Add an AKA-first `authorInstitutionLabel` for prompts and analysis output from the account it already loads; keep the name union for conflict matching unchanged.

## Sites

Inventory before the build (slice 0): a committed list of every display read: raw annotations (`_akoya_applicantid_value_formatted` and the `@OData...FormattedValue` form), `requestInstitution` callers, account `name` reads used as a label, and every API response field that carries an institution (`institution`, `applicant`, `applicantInstitution`, `applicantLabel`, `authorInstitution`) with its UI, email, PDF, DOCX, export or prompt consumer. Each entry is display (switch) or identity (keep, with the reason). The grep gate at the end checks the list.

Display (switch), grouped by audience:

| Audience | Site |
|---|---|
| Board (link pages) | `deliberation-briefing/briefing-page-service.js:211`; `post-presentation-materials/presentation-page-service.js:328` |
| External reviewers | invitation render `review-manager/render-emails-service.js:334`, send `send-emails-service.js:503`, fingerprint `draft-fingerprint.js:66` (together); portal `external-review/context-service.js:230` |
| Board members and consultants (advisor emails) | `proposal-lists/list-link-service.js:646,767` collation and overview, `advisor-email-service.js` send rebuild, `shared/components/proposal-lists/AdvisorEmails.js:305`, `advisor-email-model.js:34` (together) |
| Applicant PI or liaison | `site-visit-materials/collection-service.js:518`; `site-visit-materials/contributor-service.js:145` |
| Public website, grantees | `grantee-document-assembly.js:131` (owner confirmed the AKA for the public website HTML and cycle export, 2026-12-19) |
| Staff | `workbench/{dashboard,request-search,resolve-request,triage-meeting,export-candidates}-service.js`; `meeting-tracker/program-briefing-service.js`; `site-visit/logistics-service.js`; `final-writeup/{dashboard,handoff-email,leadership-digest}-service.js`; `review-panel-service.js`; `cycle-dossier-service.js`; `reviewer-finder/{my-proposals,my-candidates}-service.js`; `review-manager/reviewers-service.js`; `dataverse/adapters/reviewer-suggestion.js` (applicant label); `pre-site-visit/cycle-list-service.js`; `dynamics-explorer/tools/get-related.js` |
| AI inputs and generated documents | `cycle-dossier-generation.js`; `review-panel-input.js`; `workbench/discussion/document.js`; `reviewer-request-context.js` (prompt label only) `authorInstitution` (prompt and analysis label) |

Identity (keep the formal name; decide per site in slice 0 after reading the code):

| Site | Use | Plan |
|---|---|---|
| `reviewer-request-context.js` name union | conflict matching | Keep every form. |
| `board-directory/inventory.js` | `formalName` for search and saved flags | Keep `requestInstitution`; switch its AKA lookup to the shared service. |
| `board-writeups/source.js:46` `filename` | SharePoint filename | If files are found by this name, keep the formal name in the filename and show the AKA in labels. |
| `initial-assessment/artifact-service.js:84`, `review-documents/individual-file-service.js:268` | document text, possibly filenames or keys | Split label from any filename, hash or registry key. |
| `proposal-lists/list-snapshot-service.js` | frozen old Scored snapshots | Leave; step B retires them. Advisor reads in `list-link-service.js` are display (above). |
| `review-documents/individual-{review-builder,file-service}.js` | governed DOCX content checked by retained-file verification | **Keep the formal name.** A label change would make filed reviews fail verification. Any change needs a separate reviewed migration through the guarded replacement flow. |
| Any other generated document with retained-file or content-hash verification (found in slice 0) | regenerated and compared | Same rule as individual reviews: keep the current rendering. |
| `initial-assessment/artifact-service.js:84,101` | the institution is part of `buildInitialAssessmentIdentity` → `generationKey`, reused by `rereadByGenerationKey`, stored as `wmkf_generationkey`/`wmkf_inputfingerprint` | **Keep the formal name** (slice 0 trace, 2026-12-19). Switching would stop reusing every existing READY assessment and start a new paid generation. A header-only AKA would need the identity input split from the rendered label; deferred to an owner decision. |
| `pre-rp-brief/input-service.js:98-107` | `institutionName` is in `REQUEST_FINGERPRINT_FIELDS` (`pre-rp-brief/docx-renderer.js:85`), the brief generation key and the distribution live-vs-generated check | **Keep the formal name** (supersedes design step 5 for this site). Switching would make every existing brief answer `brief_inputs_stale` at share. |
| `meeting-tracker/session-service.js:370,384` | slot institution is in `agendaSnapshotComparisonTuple` (`meeting-tracker/agenda-service.js:330`) | **Switched to the AKA** (owner, 2026-12-19: between cycles, no outstanding agendas, so the one-time "schedule changed" flag on old agendas costs nothing). Read strictly; an unreadable account omits the institution, as a failed request read already did. |
| `workbench/integrity-service.js:123,130` | PI fallback institution is compared by `integrityRosterMatches` and blocks approval when it changes | **Keep the formal name.** Switching forces new paid screens for PIs on the fallback. |
| `board-writeups/source.js:19,46` | `"<num> - <institution> - Writeup.docx"` is the SharePoint upload and archive filename | **Keep the formal name** so one cycle's folder keeps one naming style; labels follow the filename. |
| `test-requests/admin-preview-service.js:246-255`, `admin-run-service.js:452-469` | superuser-only Test Request tools whose source is bound to Production | **Keep the formal name.** A deployment-bound account lookup could resolve the wrong environment; not worth an environment-bound reader for an admin label. |

[VERIFIED via a slice 0 trace of each site, 2026-12-19] Display-only (no hash or key): cycle dossier entries (its `rosterHash` matters only between preview and launch), review panel, final writeup dashboard, handoff email and digest, discussion prompt, grantee assembly, both link pages (the review-bundle key excludes the institution), program briefing, logistics, both materials services, pre-site-visit lists.

Built slice 3 notes (2026-12-19): staff lists attach AKAs once where they read rows (`withDisplayInstitutions` / `shownInstitution` in `lib/services/institution-names.js`) and fall back to formal names with a warning. The cycle dossier roster is the exception: it feeds the generated dossier, so an unreadable account stops it (503). Where a DTO already had both `institution` and `applicant`, `applicant` stays the formal account name. Not changed: `reviewer-finder/my-candidates-service.js` (already preferred the AKA), the `applicant` field of `reviewer-finder/my-proposals-service.js` (no UI reads it), and `dynamics-explorer/tools/get-related.js` (the Explorer shows CRM field values as stored).

After the Codex code review (2026-12-19): site-visit materials email previews, sends and scheduled reminders read AKAs strictly (the staff collection view falls back); the final writeup handoff email reads strictly just before a new Dynamics email is rendered (failure leaves it pending, `handoff_email_institution_unavailable`); the leadership digest reads strictly, per recipient, for only the writeups new to that recipient and, when names cannot be read, claims no new membership (alert `institution_names_unavailable`) while retries of a frozen membership still send; the advisor email's strict read covers only the emailed advisor's proposals; the candidate export no longer adds an Applicant row (it was the same account's formal name beside the AKA).

Persisted copies keep the name they were written with until regenerated (snapshots, dossiers, review panel inputs, generated documents). Slice 0 records, per store, whether a refresh is needed.

## Build

One branch, Tier 2, slices that each pass tests:

0. Inventory (above), committed in this plan.
1. Shared lookup service and `displayInstitution`; the directory switched to it. Tests: AKA, blank AKA, missing account, denied read through the real restriction checker with an `accounts` table restriction and an `akoya_aka` field restriction.
2. External-facing sites, with preview/send pairs: invitation fingerprint version bump and tests for unchanged preview-to-send success and stale rejection after an AKA change; advisor email hash parity; portal through the real verifier-to-context path with populated and blank AKAs.
3. Staff sites.
4. AI inputs and generated documents, after slice 0 confirms each has no retained-file or content-hash verification (those keep their rendering, as above).

Every changed site gets a fixture where the AKA and formal name differ, asserting the AKA in the final response, email or document. Grep gate: no display read of the formal name outside the slice 0 identity list. Codex reviews this plan before the build and the code before merge.

## Verification

Unit and component tests per site; restriction-checker denial tests. A read-only Production look (owner permission) at a few pages after release.
