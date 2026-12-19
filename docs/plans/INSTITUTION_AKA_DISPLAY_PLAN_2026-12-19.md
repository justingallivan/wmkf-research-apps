---
title: Show institutions by their AKA across the apps
domain: platform
kind: plan
status: draft
summary: "Owner rule (2026-12-19): the apps show an institution by the applicant account's AKA (akoya_aka), not its formal name. One shared rule in requestInstitution, an akoya_applicantid expand on each display query, the three account-reading pages switched, and name-as-identity uses (matching, fingerprints, filenames, frozen snapshots) handled deliberately. Draft for Codex review; nothing built."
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
- [VERIFIED via read-only sandbox query, 2026-12-19] A request query accepts `$expand=akoya_applicantid($select=akoya_aka)` and returns `akoya_applicantid: { accountid, akoya_aka }` per row. Sandbox AKAs include `null` and `" "`, so the fallback must trim. `akoya_applicantid_account` and `akoya_Applicantid` are rejected.
- [VERIFIED via `lib/services/dynamics/restrictions.js:68-81`] Restriction checks validate `$expand` navigation properties and nested `$select` fields; an account-table or `akoya_aka` restriction would refuse the read rather than degrade.
- [VERIFIED via `lib/dataverse/adapters/grant-request.js` `getById`] `expand` requires `select`; full-record reads (no select) cannot carry the expand.
- [VERIFIED via `lib/services/pre-site-visit/funding-history.js:85-91`] Pre-site-visit already prefers `akoya_aka`, then account `name`, then the formatted name.
- [ASSUMED] The applicant lookup always targets an account (the sandbox and Production samples did); a contact applicant would expand to nothing and fall back to the formal name.

## Design

1. **One rule.** `requestInstitution(request)` returns `trim(request.akoya_applicantid?.akoya_aka)` when non-empty, else the current formatted name. Add `APPLICANT_AKA_EXPAND = 'akoya_applicantid($select=akoya_aka)'` and a `withApplicantAka(expand)` helper that appends it to an existing `$expand` with a comma (no duplicate), in the grant-request adapter or `shared/utils/institution.js` (adapter side, so pages do not compose OData).
2. **Display queries add the expand.** Each request query whose rows reach `requestInstitution` or a raw `_akoya_applicantid_value_formatted` display read gets the expand; raw display reads switch to `requestInstitution`. Queries with an existing expand combine via the helper.
3. **Account readers switch field.** The deliberation briefing page, the post-presentation materials page and grantee document assembly already read the account; they select `akoya_aka` and prefer it over `name`.
4. **Full-record reads** (no select): add a select, or read the account once, per site.
5. **Fail behavior.** The expand rides on the existing read, so a refused expand fails that read as today's reads fail (no silent fallback to the formal name on error). A returned account with a blank AKA falls back.

## Sites

Display (switch to the AKA):

| Audience | Site |
|---|---|
| Board (link pages) | `deliberation-briefing/briefing-page-service.js:211`; `post-presentation-materials/presentation-page-service.js:328` |
| External reviewers | `review-manager/render-emails-service.js:334` (invitation emails); `external-review/context-service.js:230` (portal header) |
| Applicant PI or liaison | `site-visit-materials/collection-service.js:518`; `site-visit-materials/contributor-service.js:145` |
| Public website, grantees | `grantee-document-assembly.js:131` (portal preview, website HTML, cycle export) |
| Staff | `workbench/{dashboard,request-search,resolve-request,triage-meeting,export-candidates}-service.js`; `meeting-tracker/{program-briefing,session}-service.js`; `site-visit/logistics-service.js`; `final-writeup/{dashboard,handoff-email,leadership-digest}-service.js`; `review-panel-service.js`; `cycle-dossier-service.js`; `reviewer-finder/{my-proposals,my-candidates}-service.js`; `review-manager/reviewers-service.js`; `dataverse/adapters/reviewer-suggestion.js` (applicant label); `pre-site-visit/cycle-list-service.js`; `dynamics-explorer/tools/get-related.js` |
| AI inputs and generated documents | `cycle-dossier-generation.js`; `review-panel-input.js`; `pre-rp-brief/input-service.js`; `workbench/discussion/document.js`; `workbench/integrity-service.js`; `initial-assessment/artifact-{model,service}.js`; `review-documents/individual-{file-service,review-builder}.js` |

Name used as identity (decide per site; do not switch blindly):

| Site | Use | Plan |
|---|---|---|
| `reviewer-request-context.js` | conflict matching on every name form | Keep all forms; add the AKA it already reads. No change. |
| `review-manager/draft-fingerprint.js:66` | change detection for saved drafts | Keep the formal name, or switching marks every saved draft changed. Verify what the fingerprint guards before deciding. |
| `board-writeups/source.js:46` (`filename`) and model | SharePoint filename and labels | Check whether existing files are found by this filename. If yes, keep the formal name in the filename and show the AKA in labels. |
| `initial-assessment/artifact-service.js:84` | required field and document text | Check whether the institution enters a filename, hash or registry key. |
| `review-documents/individual-file-service.js:268` | applicant label on files | Same check. |
| `board-directory/inventory.js` | done in PR #781 | none |
| `proposal-lists/list-{link,snapshot}-service.js` | old Scored lists, retired by step B | Leave; step B replaces them. |

Persisted copies keep the name they were written with until regenerated: proposal-list snapshot items, cycle dossiers, review panel inputs, generated documents, Postgres caches. The plan changes new writes only and lists, per site, whether old rows need a refresh.

## Build

One branch, Tier 2, in slices that each pass tests: (1) helper + `requestInstitution` + tests; (2) external-facing sites; (3) staff sites; (4) AI inputs and documents after the identity checks above. Tests: `requestInstitution` (AKA, blank AKA, missing expand), the expand helper (combining, no duplicate), and one test per changed query asserting the expand is requested and the AKA shown. Grep gate afterwards: no display read of `_akoya_applicantid_value_formatted` outside `shared/utils/institution.js` and the recorded identity sites. Codex reviews this plan before the build and the code before merge.

## Verification

Unit tests per site. A read-only Production check (owner permission) on a few pages after release. Sandbox Preview is limited (missing keyword fields block some flows) but works for Workbench reads.
