---
title: Dataverse wmkf_requestdocument
domain: application-state
kind: atlas
status: active
summary: Governed request-artifact registry with Production-proved same-item Final lineage, explicit group-review attribution, and the Production-live leadership-review transition (2026-09-07).
canonical: false
owner: product-engineering
last_verified: 2026-10-08
related:
  - lib/dataverse/schema/wave16-request-document-registry/wmkf_requestdocument.json
  - lib/dataverse/schema/wave16-request-document-registry/zz_akoya_request_pre_rp_brief_pointer.json
  - scripts/extend-requestdocument-artifacttype-pre-rp-brief.mjs
  - shared/templates/pre-research-presentation-brief/brief-v1.docx
  - lib/services/pre-rp-brief/docx-renderer.js
  - lib/services/pre-rp-brief/input-service.js
  - lib/services/pre-rp-brief/artifact-service.js
  - lib/services/pre-rp-brief/share-lock-service.js
  - pages/api/workbench/pre-rp-brief.js
  - pages/api/workbench/pre-rp-brief/lock-for-share.js
  - lib/dataverse/schema/wave19-pre-site-draft/01_wmkf_requestdocument_pre_site_draft.json
  - lib/dataverse/schema/wave20-guarded-reopen/wmkf_requestdocument_guarded_reopen.json
  - lib/dataverse/schema/wave22-final-writeup-transition/wmkf_requestdocument_final_writeup_transition.json
  - lib/dataverse/schema/wave30-post-presentation-materials/wmkf_requestdocument_post_presentation_materials.json
  - lib/dataverse/schema/wave31-meeting-transcript-bundle/wmkf_requestdocument_transcript_bundle.json
  - scripts/preflight-meeting-transcript-bundle-schema.mjs
  - scripts/preflight-post-presentation-materials-schema.mjs
  - lib/utils/post-presentation-materials-readiness.js
  - lib/utils/meeting-transcript-bundle-readiness.js
  - lib/dataverse/adapters/request-document.js
  - lib/services/meeting-tracker-recordings/video-copy-worker.js
  - lib/services/initial-assessment/artifact-service.js
  - lib/services/initial-assessment/controls-service.js
  - lib/services/pre-site-visit/distribution-service.js
  - lib/services/pre-site-visit/distribution/retained-snapshot.js
  - lib/services/pre-site-visit/distribution/prepare.js
  - lib/services/pre-site-visit/distribution/send.js
  - lib/services/pre-site-visit/distribution/history.js
  - lib/services/pre-site-visit/distribution/email-recovery.js
  - lib/services/pre-site-visit/distribution/model.js
  - lib/services/pre-site-visit/distribution/composition.js
  - lib/services/pre-site-visit/distribution/context.js
  - lib/services/pre-site-visit/distribution/dependencies.js
  - lib/services/pre-site-visit/cycle-list-service.js
  - lib/services/pre-site-visit/artifact-service.js
  - lib/services/pre-site-visit/proposal-core-service.js
  - lib/services/pre-site-visit/docx-renderer.js
  - lib/services/review-manager/reviewers-service.js
  - shared/utils/review-writeup-paragraphs.js
  - lib/services/final-writeup/transition-service.js
  - lib/db/migrations/034_pre_site_distribution_attempts.sql
  - docs/DATAVERSE_SHAREPOINT_FILE_MODEL.md
  - docs/PRE_SITE_VISIT_DATAVERSE_SCHEMA_DESIGN.md
---

# `wmkf_requestdocument`

## Status

## Local decomposition ownership

**[SOURCE-BUILT ON THIS LOCAL BRANCH; NOT DEPLOYED.]** IA `artifact-model.js`, `artifact-reader.js`, `artifact-lineage.js`, and `artifact-upload-recovery.js`; Pre-Site distribution/model/context/dependency/reader/lineage/recovery leaves; and Final `transition-model.js`, `transition-dependencies.js`, `transition-state.js`, and `transition-claims.js` own the extracted implementation. The original facades remain compatibility entry points and preserve existing public exports, actor seams, and positional callers.


**[VERIFIED 2026-07-29 via repository source]** Schema-as-code, adapter, producer,
read API, Workbench panel, and cycle-wide pilot locator are implemented on the
Initial Assessment pilot branch. **[UPDATED 2026-09-06]** The Editor Dashboard
is delivered for Final artifacts as the Production-live Final writeups
dashboard; cycle scoping is in Production since 2026-09-06 (merge `842c9f13`, deployment `dpl_2xuEv64c5NQVXEhA3rSXZRQQaWPa`, owner-run signed-in smoke passed) (Slice 6A) and filters remain planned (Slice 6B of
`docs/FINAL_WRITEUP_REVIEW_IMPLEMENTATION_PLAN.md`).

**[PRODUCTION-PROVED 2026-08-30 PT / 2026-08-31 UTC]** Wave 22 defines explicit group/leadership transition actor/time fields, and `FINAL_WRITEUP_SCHEMA_READY` conditionally extends the adapter projection. The owner-authorized apply/readback reported 4 exact / 0 absent / 0 divergent; Production readiness is now literal `on` in Ready deployment `dpl_7kzQ1v7XGtyNx4Fady2JxMrTxQEJ` on `ebb147bb`. The Slice 1 service and route create/reclaim one deterministic Final row over the exact same SharePoint drive/item, then atomically move the source lifecycle to Final, ready the Final row in Review, store the explicit group-review actor/time, retain `wmkf_CurrentPreSiteVisit`, and set `wmkf_CurrentFinalWriteup`. Authorized Request `1002788` proved this contract: current Final row `b6d6220b-f0a4-f111-b8dd-70a8a59cded0` points to source/current Pre-Site row `7b059a2f-19a3-f111-b8dd-000d3a5bbe46`; both reference the same SharePoint item/version/hash/size and the Final row records Justin Gallivan at `2026-08-31T03:57:20Z`. No Graph copy/upload occurred.

**[SOURCE-BUILT on `codex/feature-request`; APPLIED TO SANDBOX DATAVERSE ONLY; NOT
APPLIED TO PRODUCTION DATAVERSE.]** Wave 30 additively defines optional `wmkf_ExternalUrl` (URL String, 2,000
characters) and `wmkf_SlotVersion` (whole number 1–2,147,483,647) for the
post-presentation materials contract. The creation-only wave has a read-only
typed preflight. `requestDocumentSelect()` includes the two fields only when
`POST_PRESENTATION_MATERIALS_SCHEMA_READY` is literal `on`; the exported base
projection and every unset/invalid configuration retain the pre-wave shape.
The separate `POST_PRESENTATION_MATERIALS_ACCESS` control defaults to `off` and
is not implied by schema readiness. Exact sandbox readback confirmed both Wave 30 fields; the
durable MP4 producer then finalized retained Request Document
`0a30ffaa-62b9-f111-aaad-70a8a5b1c1c6` for sandbox Request `1000334` through a local runtime and
disposable local Postgres store. Migration 055 was applied to the shared Preview/Production
Postgres database on 2026-09-26. **[PRODUCTION-LIVE 2026-09-29]** Wave 30 was applied to
Production Dataverse and read back exactly; Production schema readiness and general
presentation access are `on`. See the
[Production receipt](../plans/evidence/post-presentation/production-bounded-2026-09-29.md).
**[SIGNED-IN PREVIEW ACCEPTED 2026-09-29]** On separate marked sandbox Request `1000350`,
the Zoom Recording and VTT Transcript producers created two Ready Request Documents through
the Meeting Tracker card. Staff readback persisted after reload; the 203-byte SharePoint
transcript downloaded with source-equal SHA-256 and a matching registry hash. The
[bounded receipt](../plans/evidence/post-presentation/zoom-transcript-preview-2026-09-29.md)
records the exact IDs and cleanup. The Zoom link was synthetic, so real Zoom playback remains
unverified. **[SIGNED-IN RECIPIENT PREVIEW ACCEPTED 2026-09-29]** The distinct presentation-token
reader displayed the current Zoom Recording and VTT Transcript, redirected Watch to the saved
synthetic Zoom URL, downloaded the 203-byte transcript, and rejected the first token after
reissue while the replacement worked. See the
[recipient receipt](../plans/evidence/post-presentation/board-link-preview-2026-09-29.md).
Safari Private Browsing reached Vercel sign-in before the app, so anonymous recipient viewing
remains unproved on protected Preview. Preview branch access was restored to `off`. (The
Production release followed on 2026-09-29; see above.)

**[PRODUCTION-LIVE 2026-10-02 PT.]** Wave 31
adds the optional `wmkf_TranscriptBundleJson` Memo (logical name
`wmkf_transcriptbundlejson`, maximum 32,000 characters) to
`wmkf_requestdocument`. The schema-as-code record is
`lib/dataverse/schema/wave31-meeting-transcript-bundle/wmkf_requestdocument_transcript_bundle.json`;
it defines no relationship. **[VERIFIED via Production read-only schema check,
2026-10-02]** the memo is exact; the Wave 16
`wmkf_requestdocument_generation_key` over `wmkf_generationkey` is exact and
Active. Wave 30's two exact fields were reported by the separate
`scripts/preflight-post-presentation-materials-schema.mjs`.
The Wave 31 preflight is `scripts/preflight-meeting-transcript-bundle-schema.mjs`.
`MEETING_TRACKER_TRANSCRIPT_BUNDLE_SCHEMA_READY` must be exactly
`on` before the field is selected. In addition, `requestDocumentSelect()`
includes it only when a caller explicitly sets
`includeMeetingTranscriptBundle: true`; its default and
`REQUEST_DOCUMENT_SELECT` omit the field. Currently only
`findByGenerationKey` and `findByRequest` expose that opt-in. This readiness
flag only makes the projection available; it does not enable transcription or
authorize a caller.

The Production generated-publication flow registers one `TRANSCRIPT` Request Document
whose primary SharePoint file is TXT. Its optional manifest binds the TXT,
VTT, and normalized source-file descriptors for staff-side publication,
verification, and correction. All bundle reads explicitly opt into the
projection and cap each new Graph read at 4 MB; ordinary Request Document
readers omit the memo field. Production schema readiness, bundle readiness, and
staff access are enabled following controlled, non-sensitive E2E acceptance on
2026-10-02 PT. The end-to-end flow covered provider transcription, label edit,
TXT/VTT downloads, publication, and Workbench visibility. Synthetic content
was removed: the registry record was soft-retired and the three published
SharePoint files were deleted and verified absent. The publication/audit receipt
and late-upload safety watch remain by design. This does not authorize
confidential recordings; the accepted provider posture is training opt-out and
one-day retention, not zero-data-retention. Recipient DTOs do not
project the manifest or source-file descriptor; no recipient manifest, source
projection, or recipient file inventory is implemented.

**[PRODUCTION-LIVE 2026-09-07: PR #176 merged as `25dc8645`, Ready deployment `dpl_22eyAD8S4yPmx16iv3Nng2u9sw5T`, owner-run signed-in smoke passed on Request `1002788`.]** Slice 4 adds the second governed transition on the same Final row, `advanceToLeadershipReview` (`lib/services/final-writeup/transition-service.js`, route `pages/api/workbench/final-writeup/leadership-review.js`): lifecycle `REVIEW` → `FINAL`, explicit `wmkf_LeadershipReviewStartedBy`/`wmkf_LeadershipReviewStartedAt`, and the row's own SharePoint observation fields (`wmkf_sharepointversionid`, `wmkf_sharepointetag`, `wmkf_sharepointlastmodified`, `wmkf_filesize`, `wmkf_contenthash`) refreshed to the verified current version, committed in one changeset with a request-ETag re-bind of `wmkf_CurrentFinalWriteup`. **The milestone triple and `wmkf_MilestoneCreatedBy` are not written** by this transition (owner D2, 2026-09-07): that actor field means the Pre-Site → Site Visit handoff person. A Final Writeup row in lifecycle `FINAL` is therefore "leadership review" only with the complete, well-formed leadership checkpoint, enforced by one shared predicate (`lib/services/final-writeup/leadership-checkpoint.js`) in the transition status, acknowledgement, and dashboard readers, so a half-written row is a reconciliation failure on every surface; the source Pre-Site row's `FINAL` lifecycle keeps its earlier meaning (handoff receipt). No backward action exists. **Owner-run reversal** for a mistaken transition: set the Final row's `wmkf_lifecyclestate` back to `100000001` (Review) and clear `wmkf_leadershipreviewstartedat` and `wmkf_LeadershipReviewStartedBy`; the observation fields may stay. Known pre-existing gap: group-review activation stamps `wmkf_milestonecreatedat` on the Final row without a milestone actor, which the explicit-actor census reports under its Site Visit kind; a separate Tier 0 census fix is owner-decided (plan §10 D6).

**[VERIFIED 2026-08-31 via paged Production census]** The entity contains 12
rows: three Initial Assessments, eight Pre Site Visits, and one Final Writeup.
Eleven rows are Ready and one is Failed; the lifecycle breakdown is four Draft,
three Superseded, two Board Ready, one Final, and one Review.

**[VERIFIED 2026-07-30 via production Wave 16 apply and idempotent read-only
rerun]** The entity, attributes, five relationships, generation-key alternate
key, and `akoya_request.wmkf_CurrentInitialAssessment` pointer are live in
Production.

**[VERIFIED 2026-07-30 via controlled production generation and exact
readback]** Request `1002788` now has one Ready/Draft registry row
`fb995f0f-628c-f111-ab0f-6045bd018a07`; its
`wmkf_CurrentInitialAssessment` pointer resolves to that row. The row preserves
the prompt, template, AI-run, input, cycle, and stable Graph item lineage and is
visible from both the request Workbench and cycle-wide locator.

**[VERIFIED 2026-07-30 via GitHub merge status, Vercel inspection, production
alias probes, and error-log scan]** PR #102 merged as `1e958ee0`; production
deployment `dpl_AxxroabhpXLX1pz75MW6486fB4ci` is Ready on the expected aliases.
The new route fails closed to sign-in when unauthenticated, and the initial
post-deploy error scan was clean.

**[PARTIAL PILOT 2026-07-30]** A same-input UI retry returned the existing
Ready row without another run, upload, overwrite, or duplicate. Opening the
canonical Word file created a native SharePoint version. At that point, the
broader pilot was not complete: the source was an old Phase I proposal rather than the approved
Phase II reviewer package and no substantive staff content edit was verified.
Request `1003109` later closed the canonical-input, recovery, substantive-edit,
and current-version readback gaps. Production deployment
`dpl_HhiYXVFAtsGMwjU9UDcKz22AfvR2` (`68bcb4e8`) is live-verified in both
consumers. The remaining target-library boundary is classified below. Exact evidence:
`docs/INITIAL_ASSESSMENT_CONTROLLED_PILOT_2026-07-30.md`.

**[VERIFIED DEPLOYED AND PRODUCTION-EXERCISED 2026-07-30]** Production
commit `9c88a1fa` replaces whole-package byte hashing
with a `gdc1:`-tagged normalized governed-DOCX digest. It covers every `word/`
part and canonicalizes the document relationship part only to remove
SharePoint-injected `customXml` relationships and ordering/whitespace noise.

**[VERIFIED 2026-07-30 via signed-in Workbench generation/retry plus
Dataverse, Graph, and Vercel readback]** Merge `84155a5a` deployed the exact
canonical proposal-source contract. Request `1003109` has Ready/Draft registry
row `3cec63a4-768c-f111-ab0f-6045bd018a07`; the request pointer targets that
row, SharePoint item `01G4GVMS3U3DHMJQ7GERBLB2QA3SYTLNHO` is registered, and
AI run `528b97af-768c-f111-ab0f-7ced8d3d15a6` carries the correct request
lookup. A fresh recomputation from `Reviewer Materials/Proposal_1003109.pdf`
matched the persisted input fingerprint and generation key. Exact-input retry
left one row, the same run/item, attempt count `1`, and unchanged
`modifiedon`.
The controlled interrupted-finalization exercise then retried the Failed row
through the Workbench and restored the same row and request pointer with
attempt count `2`. It preserved the one AI run and the same SharePoint
item/version, eTag, last-modified timestamp, size, and governed hash, proving
that recovery made no second model call, upload, overwrite, or duplicate.
The actual pilot producer and SharePoint v1 packages hash equally; v2 differs.
The historical pilot row retains an untagged legacy digest. A non-Ready legacy
row recovers only if downloaded bytes match that digest exactly; otherwise it
blocks for operator reconciliation without a model call or duplicate upload.

**[VERIFIED 2026-07-30 local / 2026-07-31 UTC via Graph, DOCX inspection,
Dataverse readback, and both signed-in consumers]** Justin Gallivan's
substantive edit advanced Request `1003109`'s stable SharePoint item to version
`2.0`; Foundation Opportunity contains staff-authored content and no
`STAFF INPUT REQUIRED` marker. Both consumers still open the same item.
Dataverse retains the upload-time version `1.0`, eTag, size, and last-modified
values, however. The registry fields are therefore an upload/finalization
snapshot, not Graph-current metadata after native Word edits.

**[VERIFIED DEPLOYED 2026-07-30 via production deployment
`dpl_HhiYXVFAtsGMwjU9UDcKz22AfvR2`, commit `68bcb4e8`, and signed-in Request
`1003109` checks]** the shared read model now
uses stable Graph drive/item identity to overlay response-only current
name/size/link/version/eTag/last-modified metadata. Successful reads are marked
`current`; 404, transient failure, incomplete-identity, mismatched/non-file,
and total-budget cases preserve the registry snapshot as `missing` or
`unavailable` and never guess by path or write Dataverse. Request and cycle
reads deduplicate identical identities and cap Graph concurrency at eight
under a ten-second total refresh budget. Only Graph's publication version is
labeled as a version. Both consumers use one renderer for
current/missing/unavailable/unchecked semantics and suppress the Open link
after a confirmed 404. Both live consumers displayed current SharePoint
version `2.0` and the same stable document link.

**[VERIFIED 2026-07-30 local / 2026-07-31 UTC via production Graph and
signed-in SharePoint probes]** a disposable file in the actual Request library
proved prior-version inspection/download and restore to a new current version
with exact expected bytes. Justin then restored the deleted probe from the
first-stage recycle bin, and Graph confirmed the same item and exact contents
live. Both probes were removed from the first-stage bin after testing. Justin
was denied the second-stage administrator view at the time; 2026-08-20 IT
screenshots later showed both probes in the second-stage bin (bin confirmed
present) and closed the Members level as built-in Edit on a Public M365 group
site. Version limits were read 2026-08-10 (major-only, keep 500, no age
limit); Purview retention and the Edit level's Delete flags remain
owner-accepted-open (see `docs/DATAVERSE_SHAREPOINT_FILE_MODEL.md`).
**Workbench version-history DISPLAY is built as of S413 (2026-08-10)** —
`GET /api/workbench/initial-assessment/versions`, read-only, resolving drive/item
from the request pointer's exact canonical Ready registry row and never from
the caller. **[PRODUCTION-DEPLOYED + SIGNED-IN READ-SMOKED 2026-08-30; WRITES
NOT PRODUCTION-EXERCISED]** administrator
restore promotes one selected native version, verifies the selected governed
content, and ETag-refreshes registry metadata. Board freeze creates or reuses
one distinct Ready/Board Ready row/item linked to the exact canonical source
row/version/hash. Snapshot rows never move the request pointer or participate
in editable Ready cardinality/supersession. The Site Visit handoff milestone is a distinct
source-verified writer described below; it records version/hash/time on the
working Pre-Site row but does not retain Board-distribution bytes.

**[VERIFIED INVENTORY / PRODUCTION SCHEMA 2026-08-17]** The pre-generation
read-only Production inventory confirmed that the registry already had a
`Pre Site Visit` artifact type but no Pre-Site rows. The legacy
`wmkf_sitevisit` activity and
`akoya_request.wmkf_researchwriteuptype` classification are not suitable draft
stores. Additive Wave 19 now provides eight named Pre-Site proposal-core Memo
fields, exact generated/input snapshots, render/source identity, and
`akoya_request.wmkf_CurrentPreSiteVisit` plus
`akoya_request.wmkf_CurrentFinalWriteup`. The owner-approved metadata-only
Production apply completed on 2026-08-17; independent readback reports all 14
items exact and zero divergent. **[VERIFIED IN PRODUCTION 2026-08-17]** commit
`abfe5529` deployed the Request Document adapter and Pre-Site writer. Request
`1002379` created Ready/Draft row `aeb223a2-849a-f111-b8db-70a8a59cded0`,
governed v3 AI run `ba0f42b9-849a-f111-b8db-6045bd008868`, stable SharePoint
item `01G4GVMS3Q5BJ65S7DDZDKFTSQLIQAIPER`, and the then-current request pointer. Its
input manifest has exactly one Proposal Narrative source and no bibliography.
Exact retry reused the same row/run/item. The dated 2026-08-17 inventory
reported four rows. The 2026-08-23 post-reopen probe reports 10 rows: three
Initial Assessments and seven Pre Site Visits; nine Ready/one Failed and six
Draft/four Superseded. Request `1002379` now points to the Ready/Draft
successor identified below. There is
intentionally no Site Visit writeup pointer: staff observations remain direct
edits in the Pre-Site Word workspace.
Exact design and deployment boundary:
`docs/PRE_SITE_VISIT_DATAVERSE_SCHEMA_DESIGN.md` and
`docs/WORKBENCH_WRITEUP_LIFECYCLE_PLAN.md`.

**[PRODUCTION-PROVED 2026-08-23.]** Guarded reopen
adds the Production-live Wave 20 fields `wmkf_ReopenCycleId` (String
36), `wmkf_ReopenReasonCode` (String 50), and `wmkf_ReopenReasonNote` (Memo
2000). The successor row itself is the append-only correction event when
combined with its existing source lookup/version/hash. Source service,
superuser route, status/history projection, Site Visit
dialog, exact-operation dedupe, post-upload recovery, ETag changeset, and
correction-cycle generation salting are focused-test covered. The approved
Production apply created exactly those three attributes; delayed typed-metadata
readback reported 3 exact, 0 absent, 0 divergent. The non-sensitive readiness
flag is literal `on`, and merge `af986d92` is Ready in deployment
`dpl_BbtmRghhSYa7EPiQkWxsmdkgRozp`. Signed-in Request `1002788` exercised the
extended read-only Pre-Site status path without application errors or writes.
After exact owner approval, signed-in Request `1002379` preserved and
superseded source `76a0d4b2-8b9a-f111-b8db-7ced8d3d15a6`, created current
Ready/Draft successor `888982b6-0a9f-f111-b8dc-7ced8d3d15a6` plus one distinct
SharePoint copy, and left no Final pointer or cleanup work. Exact retry reused
that same row/item; postcheck found one cycle row and matching governed bytes.
The adapter's base projection excludes the Wave 20 fields while the literal-on
`GUARDED_REOPEN_SCHEMA_READY` interlock is disabled, and the reopen route then
fails closed with 503. The generation create payload also omits the Wave 20
property while off. After schema apply/readback, enabling that non-sensitive
flag exposes the fields. Failed attempts remain append-only evidence but do not
block a distinct later operation; unchanged retry reclaims the same row/item.
A competing generation blocks reopen only under a live lease. Expired reopen
claims are marked Failed, with any retained copy recorded by stable identity as
cleanup work, before a new operation proceeds. Generation activation rechecks
exact correction-cycle equality against the current Draft pointer. Reopen
history, nested correction details, and actor attribution are returned only to
superusers on GET, generation, and Site Visit handoff responses; a pending reason-bearing reopen
attempt is omitted entirely for other roles. A Failed row remains available to
its exact operation retry, but a later distinct operation records any resolvable
retained copy as cleanup work.

**[CORRECTED 2026-08-31 via the owner-run Request Document attribution
census; WAVE 24 PRE-SITE CREATION PROVED, GUARDED-REOPEN PROOF PENDING.]** Standard `createdby` on the reason-bearing successor names the
service principal after the impersonated write falls back; the current
superuser-only projection therefore does not prove the human reopen actor.
Commit `b5eeda7b` source-builds immutable explicit row-origin actor/time fields,
replacement of that projection, and a Site Visit milestone actor behind
`REQUEST_DOCUMENT_EXPLICIT_ACTOR_SCHEMA_READY`. After owner approval, the
creation-only Production apply created all three artifacts; independent
readback reported 3 exact / 0 absent / 0 divergent. The Production-only
readiness flag is exact `on`, and commit
`8ff4205a0ad43337cd987a4fc76639f936bab4bc` first reached Ready deployment
`dpl_D94J9aRcfLfK81iBDsVYARVhZFPb`. Signed-in health passed. Naturally
generated Request `1002874` then proved one Ready/Draft Pre-Site row with
explicit Justin Gallivan origin actor/time, application built-in creator, exact
current pointer, no missing-attribution event, and a deployment-boundary census
of 1 attributed / 0 event-backed unattributed / 0 violations. The next natural
guarded reopen should receive its path-specific readback; do not manufacture a
row. See `docs/REQUEST_DOCUMENT_EXPLICIT_ACTOR_PLAN.md`.

**[PRODUCTION-DEPLOYED 2026-08-23 via merge `76a93a41` / Ready deployment
`dpl_A8naatyxM3vcXaG4vgt79GcL5TpR`; SOURCE/TEST VERIFIED; FULL DISTRIBUTION
PATH NOT LIVE-PROVED.]** Migration 034 is live and empty. An authenticated
Production smoke loaded Request `1002379` lifecycle state without a write; its
current Draft state correctly kept the distribution panel unavailable.
Frozen informational distribution creates or reuses one
retained DOCX snapshot row linked to the exact editable Pre-Site row/version/
hash. PDF or both mode adds a second row derived from the retained DOCX; the
outgoing Dynamics email may attach DOCX, PDF, or both. Snapshot rows use the
existing `Pre Site Visit` artifact type, `Board Ready` lifecycle, representation-
specific producer/template/content type, and stable Graph identities. They do
not become the Request's current Pre-Site pointer. Production read-only email
metadata and sandbox raw-recipient transport/repeat probes passed, but the full
Workbench prepare/history/send path remains unexercised outside tests. No new
Production Request Document row was created by this release smoke.

## Ownership

- SharePoint owns editable Word bytes and native version history.
- External reader (2026-09-10, briefing plan D19): the deliberation briefing
  page (`lib/services/deliberation-briefing/briefing-page-service.js`) reads
  this registry live for the request's Ready, non-Superseded, non-snapshot
  Applicant Slides / Other Applicant Materials / Recording / Transcript /
  Transcript Summary rows and serves their bytes to a verified briefing-link
  holder by member `material:<requestdocumentid>`. Read-only; never the
  Pre-Site Visit writeup row (served from the distribution ledger's pinned
  snapshot instead).
- External presentation reader (source-built/offline-tested 2026-09-25):
  `lib/services/post-presentation-materials/presentation-page-service.js`
  exposes only Ready, non-Superseded file-backed Applicant Slides / Other
  Applicant Materials from the exact `site-visit-materials-portal` producer,
  plus the latest Recording / Transcript / Transcript Summary winners from
  `meeting-tracker-post-presentation`. Every member is re-proved against the
  token-bound request before a fresh HTTPS Graph redirect; Zoom is watch-only,
  SharePoint MP4 Watch has no 50 MiB application cap, and no file bytes traverse
  the application. **Stage 1 (Production-live 2026-10-05) changes
  both outside readers to serve the bound Presentation Transcript and the
  Transcript Summary only; see "Presentation Transcript contract" below.**
- Applicant materials writer (`lib/services/site-visit-materials/contributor-service.js`
  `finalizeMaterialUpload`): the applicant contributor link writes Applicant
  Slides / Other Applicant Materials rows under `EXTERNAL_CONTRIBUTOR` (no
  actor). **[PRODUCTION-LIVE 2026-10-05; PR #441 merge `b4fa78819`;
  owner-accepted on 1003222]** A coordinator can also upload a file the PI sent, through
  `.../materials/staff-upload-token` and `.../staff-finalize`. That path:
  - runs inline only;
  - may fill a waived slot;
  - keeps producer `site-visit-materials-portal`, the folder, the canonical
    filename and the supersede step, so every reader above and the summary
    slides reader see it unchanged;
  - writes under `REQUIRED` with the session's Dynamics system user, so
    `_wmkf_initiatedby_value` marks a staff upload;
  - ends `wmkf_name` in "(staff upload)" instead of "(applicant upload)".

  See `docs/plans/STAFF_APPLICANT_MATERIALS_REPLACEMENT_PLAN_2026-10-05.md`.
- Recording producers (post-presentation `RECORDING`, producer
  `meeting-tracker-post-presentation`). **[Second path built on branch
  `claude/zoom-copy`, merged 2026-10-09 (`780fab218`, Production deployment 6965242102); `ZOOM_VIDEO_COPY_ACCESS=on` since 2026-10-09 (owner, after one Mode D copy on 1003222); migration 076 applied 2026-10-09; live.]**
  Besides the Zoom link and the staff-browser MP4 upload, Stage 3b adds a
  server copy of the Zoom meeting MP4: staff-only, started from the Meeting
  Tracker card, moved by the every-minute `drain-zoom-video-copies` worker into
  the request's `Post Site Visit Materials` folder through a Graph upload
  session, then registered by the same shared `finalizeClaimedMp4Upload` that the
  browser path uses. The registry row therefore has the same shape as a browser
  MP4 Recording (file-backed, Ready, slot-versioned, signature- and
  malware-validated, supersedes the captured predecessor) and no new writer row.
  The only added rule is decision 8: when the current Recording winner is a
  SharePoint MP4, staff must confirm replacing it; the copy stores that winner's
  document id and slot version and aborts at finalize with
  `zoom_video_recording_replaced` if a newer non-Zoom-link winner appeared. The
  actor is the staff member who started the copy (`REQUIRED`). The Recording is
  never served to outside pages. State, leases and receipt identities live in
  [postgres-zoom-video-copies.md](postgres-zoom-video-copies.md).
- `wmkf_requestdocument` owns the request/cycle relationship, typed artifact and
  lifecycle state, producer operation state, stable Graph site/drive/item
  identity, upload/finalization eTag/version snapshot, and
  prompt/run/input/template/content provenance.
- `akoya_request.wmkf_CurrentInitialAssessment` is the request-level canonical
  pointer and shared concurrency fence for Initial Assessment activation.
- Initial Assessment Board snapshot rows use the exact
  `request-workbench-board-snapshot` producer, Ready operation state, Board
  Ready lifecycle, and existing source row/version/hash plus stable Graph
  identity fields. They never become `wmkf_CurrentInitialAssessment`, never
  supersede or are superseded by editable Initial Assessment generations, and
  are returned as retained milestones rather than working artifacts. A
  missing/lookalike producer does not receive these exclusions.
- `akoya_request.wmkf_CurrentPreSiteVisit` is a live optional lookup and the
  Production writer/transition use it as the current-pointer/fence. Request
  `1002379` now resolves through that pointer to Ready/Draft guarded-reopen
  successor `888982b6-0a9f-f111-b8dc-7ced8d3d15a6`; the prior Ready/Review row
  is preserved as Superseded.
- `akoya_request.wmkf_CurrentFinalWriteup` is a live optional lookup for the
  Final lineage row. **[PRODUCTION-PROVED 2026-08-30 PT / 2026-08-31 UTC]**
  the Slice 1 writer records the exact source Pre-Site row/version/hash while
  reusing the same stable SharePoint drive/item identity. Request `1002788`
  now points to Final row `b6d6220b-f0a4-f111-b8dd-70a8a59cded0`; its source
  row, stable SharePoint identity, version `1.0`, 38,273-byte size, and governed
  hash were independently read back. Wave 22 is exact and readiness is literal
  `on` in Production.
- Site Visit has no current writeup pointer. The current Pre-Site Word item
  remains the workspace during that stage and SharePoint versions preserve PD
  observations.
- Frozen distribution snapshot rows own durable file lineage only. Postgres
  `pre_site_distribution_attempts` owns exact preview/send orchestration, while
  Dynamics owns the email activity and transport status. A DOCX snapshot uses
  the governed `gdc1:` content hash; a PDF row uses raw SHA-256 bytes in the
  same generic `wmkf_contenthash` field. The exact distribution producer
  namespace is excluded from editable Pre-Site status, activation cardinality,
  supersession, and guarded-reopen downstream/competing-generation checks;
  missing or lookalike producers retain ordinary fail-closed lifecycle behavior.
- **[DEPLOYED via PR #315 `8d3ad3a7670220f09ebd7828bfd7ea14d2ac3942`, deployment `6535352663`; production verification is recorded in the lifecycle smoke receipt.]** The Stage1–8 decomposition owner paths below are deployed source state; the compatibility facade and registry behavior remain the documented public contract.
- **[DEPLOYED via PR #315 `8d3ad3a7670220f09ebd7828bfd7ea14d2ac3942`, deployment `6535352663`; production verification is recorded in the lifecycle smoke receipt]** Distribution
  snapshot creation and review-bundle retention are physically owned by
  `lib/services/pre-site-visit/distribution/retained-snapshot.js`. The writer
  registry points to its single create call with the unchanged REQUIRED actor
  policy and bounded actor context; the one adapter binding remains in
  `distribution/dependencies.js`. The distribution leaves (`distribution/prepare.js`, `send.js`, `history.js`, `email-recovery.js`, `model.js`, `composition.js`, `context.js`, `dependencies.js`, and `retained-snapshot.js`) own the decomposed implementation. The existing `distribution-service.js` facade
  retains the public `retainReviewBundle` entry point and positional actor argument
  used by the briefing-page rebuild consumer. No row/file identity or schema changed.
- **[PRODUCTION-PROVED 2026-08-21]** the Site Visit transition
  resolves that current pointer, requires Ready/Draft Word state and a matching
  expected artifact id, verifies one stable SharePoint publication version
  around DOCX download/hash, then ETag-conditionally sets lifecycle Review and
  writes `wmkf_milestoneversionid`, `wmkf_milestonecontenthash`, and
  `wmkf_milestonecreatedat` on the same row. Exact completed retries are
  idempotent; no SharePoint copy or mutation occurs.
- Workbench and the pilot locator consume the same registry row; neither joins
  by filename. The Final writeups dashboard reuses this identity contract
  today; the planned Slice 6 cycle scoping and filters keep it.

- **J27 later-phase facts (built on `claude/j27-cycle-page`, 2026-11-10; not
  promoted).** `lib/services/workbench/j27-later-facts.js` reads Pre-Site
  Visit and Final Writeup rows read-only (`findByRequests` with
  `listFactsOnly`) for the Workbench request list feed and for request
  resolution, and classifies them with the transition model's own functions
  (`findCurrentFinal`, `committedFinal`, `resolveSource`,
  `assertEligibleSource`, `pendingFinalForSource`). The list-facts field set
  gained `wmkf_sourceversionid`, `wmkf_sourcecontenthash`,
  `wmkf_sharepointetag` and `wmkf_contenthash`, which the committed-Final and
  leadership-checkpoint rules require; none carries document text. Final rows
  are read only where the Final Writeup transition schema is on; draft rows
  always. `[VERIFIED via source and tests on the branch]`

## Initial Assessment pilot contract

- Artifact type: `Initial Assessment`.
- SharePoint library: the request's single Dynamics-tracked active
  `akoya_request` drive.
- Proposal input: exactly one active
  `AI Materials/ProposalNarrative_{Request#}.pdf` (D26 naming; J27 Research step 5 is reported to write `AI Materials/Narrative-Bibliography_<num>.pdf` instead, live [owner, 2026-11-30; present on J27 test request 1003542 via owner-run `scripts/probe-staff-version-match.mjs`] [REPORTED by Connor 2026-11-20; `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` section 7]). The outbound reviewer
  package, Phase I display documents, archive-only matches, neighboring PDFs,
  and ambiguous active matches do not satisfy the producer contract.
- Request-relative destination: `Artifacts/Initial Assessment/`.
- Prompt: `initial-assessment.generate`, version 1.
- Template: `initial-assessment-standard-business-brief`, version `1.0.0`.
- AI-authored fields: Summary, Significance & Impact, Research Plan, Team
  Expertise.
- Staff-owned field: Foundation Opportunity. It is absent from the prompt
  output schema and visibly marked `STAFF INPUT REQUIRED` by the DOCX template.

## Production Pre-Site Visit runtime contract

- Artifact type: `Pre Site Visit` (already live in the Wave 16 option set).
- Artifact type option `Consultant Feedback = 100000008` added to the production
  `wmkf_artifacttype` picklist on 2026-09-14 (S512) via
  `scripts/extend-requestdocument-artifacttype.mjs` (InsertOptionValue inside the
  app solution; owner-run; verified by re-read). Mirrored in
  `shared/config/requestDocument.js` and the Wave 16 schema record. [VERIFIED
  via the script's dry-run output listing nine values.] Emitted by
  `lib/services/consultant-feedback-attachment-service.js`'s `finalizeAttachmentUpload`
  (`docs/plans/CONSULTANT_FEEDBACK_PLAN_2026-09-14.md` §4 "Slice 2 registry
  contract"; registered writer #8 in `scripts/check-request-document-writers.js`,
  `ALLOW_UNATTRIBUTED` — staff identity is captured on the Postgres
  `consultant_feedback` row's `created_by`/`updated_by`, not on this registry
  row): `wmkf_producer = 'consultant-feedback'`; SharePoint target is the
  request's active bucket (`getRequestSharePointBuckets`), subfolder
  `Consultant Feedback`; `wmkf_generationkey` = SHA-256 over
  `<request id>|100000008|<portal_upload_staging.id>|<content sha256>` — the
  staging id (not the future `consultant_feedback` row id) closes the circular
  dependency for an attachment-only entry that doesn't exist yet at upload
  time (Codex AR-1 finding 1). `findByGenerationKey` first makes a finalize
  retry a no-op; a losing bind (another finalize or a delete racing this one)
  supersedes the just-created row and discards its Graph item before the
  route returns 409 `attachment_conflict`. Filename:
  `Consultant Feedback-<Request#>-<consultant name>-<received_on><ext>`.
- One Word file per versioned draft row; the row carries all eight named
  proposal-core fields and the exact validated Claude/input snapshots.
- The source proposal is exactly
  `AI Materials/ProposalNarrative_{Request#}.pdf`, with its stable Graph
  identity, version, and content hash captured in the immutable input snapshot.
  The bibliography is excluded from PSV generation identity and is reserved
  for next-cycle Reviewer Finder.
- The governed prompt remains admin-configured through
  `pre-site-visit.proposal-core.generate`; `wmkf_ai_run` remains the execution
  audit rather than the editable business record.
- Informational distribution retains a Word snapshot row linked through
  `wmkf_SourceDocument` to the exact editable Word row/version/hash. PDF
  selection adds a second row linked to that retained DOCX, and the exact email
  may attach DOCX, PDF, or both.
- SharePoint Word becomes authoritative for staff prose once the row is Ready;
  no automatic Word-to-Dataverse section synchronization is claimed.
- The Site Visit tab reuses that stable Word item for staff observations while
  registering supporting files separately. The built handoff changes Draft to
  Review, records the exact current version/hash/time, and locks ordinary Pre-Site
  generation before any AI or write side effects. The owner-approved Final
  handoff creates/reuses a Final lineage row over that same item, pins the exact
  Pre-Site row/version/hash, retains the Pre-Site pointer, and sets the separate
  current-Final pointer. This contract is Production-proved on Request `1002788`. This addition (released 2026-10-15, PR #491; one owner-run production regeneration) permits a distinct `request-workbench-regenerate` successor during post-visit drafting (Pre-Site Review, no current Final) or group review (Pre-Site Final paired with Final Writeup Review); leadership review remains locked. The operation key binds the request, both expected source rows, and client UUID. Post-visit activation changes the Pre-Site pointer; group-review activation creates a fresh Pre-Site/Final pair and changes both pointers atomically under ETags. Old Word items, sign-offs, distribution snapshots/history, and sent notices remain attached to predecessors. `wmkf_reopencycleid` is not used. Active duplicate operations return 202; frozen-core/upload retry does not depend on live narrative/prompt state. Previous-version UI links retain the existing lead-PD/PC/superuser privacy boundary. No schema or migration is added.
- **Slice 4 (Reviews Tab Phase II; Production-live 2026-09-15 UTC via PR #296
  merge `b9ad64eb` and Ready deployment `wmkfresearchapps-adp2hh965`,
  docs/plans/REVIEWS_TAB_WRITEUP_PARAGRAPHS_PLAN_2026-09-14.md §4.5):**
  `wmkf_presiteinputsnapshotjson` gains snapshot **v4** (`request.refereeSection:
  {text, names} | null`), following the v3 precedent
  (`institutionalFundingHistory`); `wmkf_presiteproposalcorejson` is bumped to
  schemaVersion 4 in lockstep, though its own content shape is unchanged — this
  is purely a version-lockstep bump. `[[STAFF:RefereeSection]]` in the Word
  template becomes a CONDITIONAL placeholder (moved out of
  `MANUAL_PLACEHOLDERS`): filled with the deterministic count/reviewer/
  expertise sentences (`shared/utils/review-writeup-paragraphs.js`'s
  `composeRefereeSection`, reusing the request-scoped
  `reviewers-service.js#getWriteupRoster`) when at least one review is
  submitted at generation time, left exactly as-is (asserted to survive
  exactly once) otherwise. `docx-renderer.js#renderPreSiteVisitDocx` now
  returns `{docx, diagnostics}` rather than a bare Buffer — `diagnostics`
  carries `referee_name_not_matched` for any supplied reviewer name with zero
  underlines in the rendered paragraph (underlined ONLY there, never joined
  into `personnelNames`, so it can never trigger `personnel_name_not_matched`).
  New diagnostic codes readable from the stored envelope: `referee_section_manual`
  (v2/v3 snapshot, or a v4 snapshot with no composed section — zero submitted
  reviews at generation), `referee_name_not_matched`, and
  `referee_blocker_unnamed` (an unresolved reviewer invitation whose blocker
  reason isn't the allowlisted `active_invitation`+accepted case). A genuine
  reviewer-roster read failure at generation time fails closed
  (`pre_site_visit_referee_roster_unavailable`), and a composer failure fails
  closed separately (`pre_site_visit_referee_compose_failed`), same posture as
  the existing funding-history read failure. `renderPreSiteVisitDocx` treats a
  supplied `refereeSection` with blank/whitespace-only `text` identically to
  `null` (token preserved, not filled with an empty paragraph). A submitted
  review whose rating falls outside the current form scale is tallied as an
  unlabelled `referee_rating_unlabelled` diagnostic rather than silently
  dropped from the score sentence. A submitted reviewer whose person row has
  neither `wmkf_keywords` nor `wmkf_areaofexpertise` emits a named
  `referee_expertise_missing` diagnostic (2026-09-21) rather than silently
  dropping out of the expertise sentence — the applicant-recommended case,
  whose ingestion path writes neither field. The reviewer sentence's
  institution is reduced from a free-text byline to the institution name(s)
  by `institutionNameOf` (2026-09-21; self-confirmed `wmkf_maininstitution`
  is reduced only when byline-shaped, Codex round 4 finding, 2026-09-21 —
  a clean comma-bearing confirmed name is shown verbatim); a
  `refereeSection.text` stored in a v4 snapshot before that change keeps its
  longer form until the document is regenerated.
  [RECHECKED after lib/services/pre-site-visit/docx-renderer.js change:
  2026-09-14 wrap-up — blank-text normalization added.]

The persistence schema and writer are live in Production. **[VERIFIED IN
PRODUCTION 2026-08-17]** the runtime writer required the exact narrative,
persisted the eight named fields and immutable snapshots under its claim,
rendered only from Dataverse readback, uploaded one Word file to
`Artifacts/Pre-Site Visit/`, and atomically activated the current Ready row for
Request `1002379`. Exact Ready retry returned the same row/run/item without
another model call or upload. The first long client request displayed `Failed
to fetch` after durable server completion. **[DEPLOYED TO PRODUCTION
2026-08-17; SIGNED-IN FEATURE SMOKE OPEN]** GET status reads the current pointer plus the newest later
pending operation without mutation, and the tab performs bounded GET polling
after a lost POST response without repeating POST. Production template v2 added
Recommendation-cell padding under a new generation identity and created Ready
artifact `76a0d4b2-8b9a-f111-b8db-7ced8d3d15a6`, leaving the v1 row/file
untouched. Its exact SharePoint file exposed a width-sensitive Word Online
alignment defect in the Recommendation label. **[INFERRED FROM SCREENSHOT +
OOXML WIDTH]** implicit wrapping was the remaining layout variable. **[DEPLOYED TO
PRODUCTION 2026-08-17; SIGNED-IN FEATURE SMOKE OPEN]** template v3 makes that
label explicitly non-wrapping under another generation identity. Signed-in
current-status, compact actions/download, and Word Online v3 proof remain open;
this was never a registry consistency failure.

## Pre-Research Presentation Brief contract (schema live; code built on `claude/pre-rp-brief`, slices 1-5)

`[VERIFIED LIVE 2026-09-16 — owner-run insert and re-read; preflight --target=prod 43 exact / 0 absent / 0 divergent]`
`docs/plans/PRE_RESEARCH_PRESENTATION_BRIEF_PLAN_2026-09-16.md` §3, §5
slices 1-2. Artifact type option `Pre-Research Presentation Brief =
100000009` is added by the sibling script
`scripts/extend-requestdocument-artifacttype-pre-rp-brief.mjs` (same
dry-run-default/`--execute`/re-read-verify shape as the Consultant Feedback
insert above; owner-run against Production). The picklist script's dry run
was run once, 2026-09-16, as a read-only Production Dataverse metadata read
(no `--execute`; confirmed value `100000009` free, no write made) — see
`feedback-never-self-authorize-prod-dataverse-reads.md` on not repeating
that read without asking first. The pointer record's own dry-run apply
(`apply-dataverse-schema.js --wave=16-request-document-registry`) was not
run; it goes through the target/write interlock, which correctly refused
without `DATAVERSE_ALLOW_PROD_READS=yes`, and that flag was not set.
Mirrored in `shared/config/requestDocument.js`
(`REQUEST_DOCUMENT_ARTIFACT_TYPE.PRE_RESEARCH_PRESENTATION_BRIEF` +
`PRE_RP_BRIEF_CONTRACT`) and in the Wave 16 schema record
(`lib/dataverse/schema/wave16-request-document-registry/wmkf_requestdocument.json`).

A second, independent Wave 16 schema-as-code record,
`zz_akoya_request_pre_rp_brief_pointer.json`, adds
`akoya_request.wmkf_CurrentPreRPBrief` (N:1 lookup to `wmkf_requestdocument`,
relationship `wmkf_request_currentprerpbrief`) — the request-level canonical
pointer for the brief, shaped exactly like
`wmkf_currentinitialassessment`/`wmkf_request_currentinitialassessment`
above. Both records were applied to Production by the owner on 2026-09-16 (picklist value inserted and re-read; relationship created under `DATAVERSE_PROD_WRITE_ACK`) via
`node scripts/apply-dataverse-schema.js --target=<target>
--wave=16-request-document-registry --execute`, same as every other file in
this directory.

Brief rows reuse the Pre-Site Visit registry's write-once
`wmkf_presiteinputsnapshotjson` / `wmkf_inputfingerprint` fields (§ above) for
their own self-describing envelope
`{ schemaVersion: 1, artifactType: 'pre-rp-brief', request, reviews }` rather
than adding a third Dataverse field — safe because every current raw-field
reader of that snapshot column asserts/filters `PRE_SITE_VISIT` before
parsing (plan §7 finding, `lib/services/pre-site-visit/artifact-service.js`).
Canonical/pending pointer-resolution and generation code is built on
`claude/pre-rp-brief` **[BUILT on claude/pre-rp-brief — not merged, not deployed]** (the schema above is live):
`lib/services/pre-rp-brief/input-service.js` (request/roster -> envelope,
fails closed with "Add the abstract on the Reviews tab first." when
`wmkf_abstract` is empty), `lib/services/pre-rp-brief/artifact-service.js`
(`getPreRpBriefStatus`/`generatePreRpBrief`, mirroring
`lib/services/pre-site-visit/artifact-service.js`'s claim/render/upload/
activate lineage but with no prompt/AI phase — rendering is synchronous and
deterministic), and `lib/services/pre-rp-brief/share-lock-service.js`
(`lockPreRpBriefForShare`, mirroring
`lib/services/pre-site-visit/site-visit-transition-service.js`'s one-time
Draft-to-Review lock; no review gate — that is slice 4's prepare-time gate).
Routes `pages/api/workbench/pre-rp-brief.js` (GET status, POST generate) and
`pages/api/workbench/pre-rp-brief/lock-for-share.js` (POST) are registered
in `docs/API_ROUTE_SECURITY_MATRIX.md` as source-built, deployment pending.
Slice 4 (built, same branch) swaps the distribution source to the current
brief (`akoya_request._wmkf_currentprerpbrief_value`; distribution snapshot
rows created by `ensureSnapshot` now carry artifact type `100000009`) and adds
the prepare-time gate in `lib/services/pre-site-visit/distribution/prepare.js` (entered through the `distribution-service.js` compatibility facade):
zero received reviews in the stored generation snapshot fails closed as
`brief_reviews_required`; live-input drift returns 409 `brief_inputs_stale`
with both fingerprints and a bounded delta, retryable only with
`acknowledgeStaleInputs` equal to the returned live fingerprint; both
fingerprints, the delta, and the acknowledgement are bound into `draftHash`
and `previewHash`. The acknowledgement persists on the Postgres attempt row
via migration `052_pre_site_distribution_brief_inputs.sql`
**[VERIFIED LIVE 2026-09-16 — applied to the shared Production/Preview
database by the owner via `node scripts/apply-migrations.js`; readback exact]**. Slice 5 (built, same
branch) adds the brief card, explicit Start Site Visit action, composite stage
projection, cycle-list union, drift-confirmation retry UI, and the timestamp-only
Board notice on the briefing page. Guarded regeneration of a brief already sent
to the Board (owner decision 2026-09-16, plan §10, `claude/pre-rp-brief-guarded-regen`,
built, source-only) writes the same three reopen audit fields the Pre-Site
guarded reopen uses (`wmkf_reopencycleid`, `wmkf_reopenreasoncode`,
`wmkf_reopenreasonnote`) onto the new Draft successor row.

The DOCX template — `shared/templates/pre-research-presentation-brief/brief-v1.docx`
(tracked, six single-occurrence placeholders: `[[DV:InstitutionName]]`,
`[[DV:ProjectTitle]]`, `[[DV:PrincipalInvestigator]]`, `[[DV:ProgramDirector]]`,
`[[DV:Abstract]]`, `[[STAFF:RefereeSentences]]`, no header/footer parts per
B6) — is derived reproducibly from the owner's untracked example file by
`scripts/build-pre-rp-brief-template.mjs`. The renderer,
`lib/services/pre-rp-brief/docx-renderer.js`, fills those placeholders and
composes the referee paragraph from the same deterministic
`composeScoreSentence`/`composeReviewerSentence`/`composeExpertiseSentence`
composers the Reviews tab and Pre-Site writeup use
(`shared/utils/review-writeup-paragraphs.js`) — the expertise sentence added
2026-09-21 (owner decision, reversing the 2026-09-16 plan's "two sentences
only"; `renderVersion` moved `'4'` → `'5'` alongside it); it also
exports `briefInputFingerprint`, a pure sha256-over-stable-keys function of
that same envelope with reviews ordered by `compareReviewersByName`, for the
prepare-time drift gate (plan §3.4b). `REVIEW_FINGERPRINT_FIELDS` includes
`lastName`/`keywords`/`areaOfExpertise` (the expertise composer's inputs) so
the fingerprint moves when a reviewer's expertise data changes — for v2
snapshots (written since phase 2, 2026-09-21, PR #324); rows written by the phase-1
deployment are compared as v1, so an expertise-only change does not move
their fingerprint. A reclaimed generation
row renders from its own verified stored snapshot, never from fresher inputs
(`storedBriefEnvelopeForRender`), so the document and its frozen provenance
cannot disagree. Because that
widened the field list every existing brief row's `wmkf_inputfingerprint` was
computed under, the readers accept snapshot schemaVersion `1` and `2` (phase 1, main `90b6c6838`,
kept writing v1 so the prior deployment stayed a safe rollback target; phase 2,
2026-09-21, PR #324, flipped the writer to `2`):
a v1 stored row is re-verified, and compared against a live envelope, with
the frozen 8-field `LEGACY_REVIEW_FINGERPRINT_FIELDS_V1` list (the exact
pre-2026-09-21 list) instead of the current 11-field list; new snapshots get
schemaVersion 2. Every reader that re-hashes a stored snapshot
(`receivedReviewCountOf` in `artifact-service.js`, `assertBriefInputsReady`
in `lib/services/pre-site-visit/distribution/context.js`) picks the field
list from the row's own `schemaVersion`, and the live fingerprint the UI
echoes back as `acknowledgeStaleInputs` is likewise computed under the
stored row's schema version.

## Presentation Transcript contract (Stage 1, Production-live 2026-10-05)

`docs/plans/SITE_VISIT_SUMMARIES_AND_BOARD_SHARING_PLAN_2026-10-04.md` §4.1,
§4.2, §4.7, §4.8, §5 Stage 1. **[PRODUCTION-LIVE: PR #434 merge `32664485b`, Production deployment 6863898521 success; migration 068 applied and picklist 100000012 inserted (owner-run, re-read verified) 2026-10-05. Acceptance on
test request 1003222 run by the owner 2026-10-05 and reported working; the
proposal's foundation rule is still unconfirmed.]** One Zoom recording holds the research presentation and,
after the applicants leave, the staff discussion (owner decision 1). The
outside Board presentation link and the deliberation briefing link therefore
must never serve the full `TRANSCRIPT` or `RECORDING` rows.

- **Artifact type `Presentation Transcript = 100000012`** (mirrored in
  `shared/config/requestDocument.js` and the Wave 16 record). Inserted by the
  owner-run, dry-run-default sibling script
  `scripts/extend-requestdocument-artifacttype-presentation-transcript.mjs`.
  Values `100000010` (Staff Discussion Summary, paired summaries Stage 2; see
  below; inserted in Production 2026-10-09 by its owner-run script) and
  `100000011` (Presentation Video, Stage 4; see the Presentation Video writer below; **not inserted** in any environment).
  Postgres migration `068_presentation_transcript_boundary.sql` admits all three
  in the shared slot-lease and upload `artifact_type` CHECKs (the fresh-install
  bootstrap runs manifest migrations for real, so there is no inline mirror).
- **Bundle schema/formatter version 4** (`lib/services/meeting-tracker-transcription/bundle.js`,
  `lib/services/transcription-pilot/transcript-format.js`): same turn layout as
  v3; the `wmkf_transcriptbundlejson` manifest and the uploaded source envelope
  carry `presentationEnd: null | { endMs, confirmedBy, confirmedAt }`, which is
  part of the frozen identity hash (`wmkf_inputfingerprint`). A v1-v3 bundle
  still rebuilds byte-identical; a pre-v4 identity cannot carry a boundary. The
  publication receipt (`meeting_transcript_publications.presentation_end_ms`,
  `_confirmed_by`, `_confirmed_at`, migration 068) freezes the same three
  values before uploads start so recovery can compare them with the parsed
  source. Every new publish is v4 (null boundary until confirmed); the boundary
  is confirmed on the correction draft (`PATCH .../corrections/[operationId]`
  with `presentationEndMs`, which must equal an utterance end) and published
  as a new revision through the normal supersede path, never in place.
- **The derivative row**: one file-backed `.txt` (turn layout, utterances ending
  at or before the boundary) under `Site Visit - Presentation Transcript/`,
  `wmkf_producer = 'meeting-tracker-post-presentation'`, written by
  `lib/services/post-presentation-materials/presentation-transcript-service.js`
  (registered writer, `REQUIRED` actor policy) from
  `POST /api/meeting-tracker/visits/[requestId]/transcriptions/presentation-transcript`.
  No manifest memo on this row. `wmkf_generationkey` = SHA-256 over
  `meeting-tracker-post-presentation:<request id>:100000012:<source bundle revisionId>:<endMs>`
  (`presentationTranscriptGenerationKey` in
  `lib/services/post-presentation-materials/presentation-transcript-binding.js`).
  This key is the binding: both outside readers recompute it from the current
  `TRANSCRIPT` winner's verified v4 manifest at context time and again at open
  time, and serve the derivative only on an exact match
  (`bindPresentationTranscript`). Moving or clearing the boundary, or
  publishing a bundle from new audio, hides the derivative until it is
  regenerated; supersession alone is not relied on (plan §4.2, Codex §10
  finding 1). The key binds the row; the bytes are bound by the SharePoint
  eTag the writer pinned on the row: both outside `open` resolvers also require
  the live item eTag (now returned by `resolveMediaDownloadUrl`) to equal
  `wmkf_sharepointetag`, so a replaced file is never served (Codex review of
  the build, plan §12). Readers must opt into `includeMeetingTranscriptBundle: true`;
  with the bundle readiness flag off the binding fails closed and nothing is
  served outside.
- **Outside projection after Stage 1**: the Board presentation page and the
  briefing page serve only the bound `Presentation Transcript` row and the
  bound `Transcript Summary` (see the next item); `TRANSCRIPT` and `RECORDING` are never served
  (no recording appears outside until Stage 4's Board recording type). Staff
  surfaces (the Recording and transcript card, the Staff Deliberations feed)
  keep the full files.
- **Formatter/bundle version 5** (Production-live 2026-10-05: PR #438 merge
  `1e2a798fd`, deployment 6865646088 success): identical to v4 except
  that the published TXT starts with a UTF-8 byte-order mark (EF BB BF).
  Without it, SharePoint and browsers opening the file directly read UTF-8
  punctuation as Windows-1252 ("—" shown as "â€”"; owner report on 1003222).
  v1–v4 TXT rebuild byte-identical; VTT and the source JSON never carry a
  BOM. The Presentation and Staff Discussion Transcript TXTs are
  BOM-prefixed by their writer; rows already written keep their bytes until
  regenerated.
- **Staff Discussion Transcript** (`100000013`, owner decision 2026-10-05,
  plan §7 decision 7, §13; **[PRODUCTION-LIVE: PR #435 merge `700702ee9`, Production deployment 6864926345 success, 2026-10-05; migration 069 applied and picklist 100000013 inserted by the owner ahead of the merge. Acceptance on test request 1003222 not yet run.]**): the exact
  complement of the presentation cut (utterances ending after the boundary),
  written by the same `POST .../presentation-transcript` action under its own
  slot lease into `Site Visit - Staff Discussion Transcript/`, generation key
  over `meeting-tracker-post-presentation:<request id>:100000013:<revisionId>:<endMs>`
  (`staffDiscussionTranscriptGenerationKey`). Staff-only: listed on Staff
  Deliberations; neither outside page's allowlist names it, and it sits in the
  shared `POST_PRESENTATION_ARTIFACT_TYPES` set only because both outside
  pages select explicitly. A boundary at the last utterance yields a one-line
  "no discussion recorded" file rather than no row. The Staff Deliberations
  feed (`lib/services/site-visit/logistics-service.js`) reads bundle metadata
  and shows only the presentation and discussion rows bound to the current
  revision and boundary (`withoutUnboundDerivatives`), so a stale half is
  hidden rather than shown beside a newer one (Codex review 2026-10-05); the
  full TRANSCRIPT stays listed.
- **Transcript Summary writer** (`100000007`; Stage 2 of the Site Visit
  summaries plan §4.3, §16; **[PRODUCTION-LIVE 2026-10-05; PR #440
  merge `11ff96467`; owner-accepted on 1003222]**): `lib/services/post-presentation-materials/transcript-summary-service.js`
  (registered writer, `REQUIRED` actor policy) publishes a program
  coordinator's reviewed draft (Postgres `meeting_transcript_summary_drafts`,
  migration 070) as a BOM-prefixed TXT under `Site Visit - Transcript Summary/`,
  `wmkf_producer = 'meeting-tracker-post-presentation'`, with the prompt name,
  version, prompt and AI run bound like the Initial Assessment. The binding is
  `wmkf_inputfingerprint` = SHA-256 over
  `meeting-tracker-post-presentation:<request id>:100000007:<revisionId>:<endMs>`
  (`transcriptSummaryBindingFingerprint`), not the generation key, because a
  summary can be republished at the same revision and boundary;
  `wmkf_generationkey` is unique per publish (draft id + content SHA-256) and
  stable across retries of one publish. Both outside readers serve the summary
  only when `bindTranscriptSummary` finds that fingerprint equal to the current
  `TRANSCRIPT` winner's revision and confirmed boundary; a missing fingerprint
  fails closed, so any republish (including a names edit) hides it outside until
  re-summarized (owner decision, plan §16 decision A). Staff surfaces keep
  showing a stale summary with a note. The eTag pin above applies.
- **Staff Discussion Summary writer** (`100000010`;
  `docs/plans/PAIRED_SUMMARIES_PLAN_2026-10-08.md` D1, D3, D7, D8;
  **[PRODUCTION-LIVE 2026-10-09: merge `5b8225ed8`, Production deployment 6952181551 success; picklist value,
  prompt v1 and migration 075 provisioned 2026-10-09 by the owner. Acceptance on
  1003222 2026-10-09: both outside routes 404 the discussion row.]**): the same service publishes a reviewed draft
  of the discussion kind (`SUMMARY_KINDS.discussion`) from the bound Staff
  Discussion Transcript, never slides, as a BOM-prefixed TXT under
  `Site Visit - Staff Discussion Summary/`, prompt
  `meeting-transcript.staff-discussion-summary`. The binding is
  `wmkf_inputfingerprint` over
  `meeting-tracker-post-presentation:<request id>:100000010:<revisionId>:<endMs>`
  (`staffDiscussionSummaryBindingFingerprint`, `bindStaffDiscussionSummary`);
  the generation key and stale handling follow the Transcript Summary above.
  A draft is published only as its own stored kind (`summary_draft_kind_unsupported`
  otherwise), so a discussion draft can never become a Board-visible Transcript
  Summary. Staff-only: it is in `POST_PRESENTATION_ARTIFACT_TYPES`
  (`material-model.js`), but neither outside allowlist names it
  (`presentation-page-service` `OUTSIDE_POST_PRESENTATION_TYPES`,
  `briefing-page-service` `outsidePostPresentationRows`). Staff readers: the
  Meeting Tracker collection DTO (`staffDiscussionSummary`), the Recording and
  transcript card, and the Workbench logistics feed shown on Staff
  Deliberations (inline with Read more, owner decision 5). The value is added by
  the owner-run, dry-run-default
  `scripts/extend-requestdocument-artifacttype-staff-discussion-summary.mjs`
  and mirrored in `shared/config/requestDocument.js` and the Wave 16 record.
- **Presentation Video writer** (`100000011`, Stage 4 slice 4, **[Merged 2026-10-10; picklist value 100000011 inserted and migration 080 applied by the owner 2026-10-10]**; plan `docs/plans/STAGE4_BUILD_PLAN_2026-10-10.md`): one row per approved cut of the copied Zoom MP4 at the confirmed presentation end. The only writer is `approvePresentationVideoSplit` (`lib/services/meeting-tracker-recordings/presentation-video-approval-service.js`, `REQUIRED` actor policy, registered in `scripts/check-request-document-writers.js`), run by a staff approval, never by the cron. The row is `DRAFT` / `READY` with `wmkf_producer` `meeting-tracker-post-presentation`, the unique-per-split `wmkf_generationkey` (`presentationVideoGenerationKey`: SHA-256 over `<producer>:<request id>:100000011:split:<split id>`), the binding on `wmkf_inputfingerprint` (`presentationVideoFingerprint`: SHA-256 over the versioned string of producer, request, type, transcript revision, `endMs`, source Recording document id and SharePoint eTag), the SharePoint identity of the cut (`Post Site Visit Materials/`, `video/mp4`) and the slot fence for the type. An unapproved cut has no row. Readers: both outside pages (`presentation-page-service`, `briefing-page-service`) list and open it only when `bindPresentationVideo` returns `bound` (current transcript revision, boundary and RECORDING winner id and eTag all match; no current TRANSCRIPT means `stale`, the Stage 5 fail-closed rule), serve `video/mp4` for this type only, allow `watch` for this type only, and bind the live bytes to the approved cut's size and quickXorHash at open (not the eTag, since 2026-10-11); the buffering briefing document route still refuses producer rows. Staff readers: `POST_PRESENTATION_ARTIFACT_TYPES` (`material-model.js`) and the Workbench logistics feed (`MATERIAL_TYPES`), which with `includePresentationVideoState` also reports `presentationVideoPlayable` (the same `bindPresentationVideo` rule); the Workbench play route `/api/workbench/site-visit/presentation-video` (`resolveStaffPresentationVideo`, same binding and approved-cut byte check; live since 2026-10-11, merge `b9d0d0ff2`). The staff reading page's text route `/api/workbench/site-visit/presentation-text` (`staff-text-service.js`) reads the TXT bytes of the current staff Transcript, the two bound halves and the two summaries, checked against `wmkf_filesize` and `wmkf_contenthash` (same merge). It is never a RECORDING: no reader maps it to type 100000005, and the pre-site distribution `MATERIAL_TYPES` excludes it. Stage 5 must add an authorized-retirement transition before deleting a TRANSCRIPT or RECORDING row an approved video depends on.
- **Boundary proposal, stray-line guard** (Production-live 2026-10-05: PR #437
  merge `9dfec5479`, deployment 6865805766 success): a short applicant
  line (three words or fewer) that starts more than two minutes after the
  previous longer applicant line is skipped as a likely diarization
  misattribution and reported in `proposed.skipped`; the editor shows each
  skipped line with "Use this line instead". Found on 1003222: "Same."
  attributed to the PI more than ten minutes into the staff discussion.
- **Boundary proposal**: advisory, computed from the applied speaker names and
  the name candidates (`presentation-boundary.js`): `pi`/`co_pi` and manual
  attendees are outside the foundation; saved staff and roster attendees are
  inside; the proposal is the end of the last named outside turn. The
  roster-as-inside rule is unconfirmed on a real visit (handoff S575 §9).

## Retry and partial-success behavior

`wmkf_generationkey` is a SHA-256 alternate key over request, artifact type,
authoritative input fingerprint, prompt identity/version, and template
identity/version. A Ready row returns without another model call or SharePoint
upload. A failed/stale operation can reclaim by ETag. If SharePoint upload
succeeded but the final registry PATCH failed, the row retains the expected
scheme-tagged governed-DOCX content hash and deterministic target. The intended
retry downloads the item, verifies normalized Word content, and finalizes
stable identity without rerunning AI. Recovery-stage errors transition an
owned claim to Failed immediately rather than leaving a misleading Generating
lease. Request `1003109` production-proved this branch by reusing the same
registry row, AI run, and SharePoint item/version while restoring the request
pointer. If the existing item's bytes no longer match, the producer retains
its exact drive/item identity for operator cleanup and generates to a fresh
claim-specific filename instead of overwriting the changed file or
dead-ending every retry.

Changed authoritative inputs or cycle create a distinct generation row. Its
Ready transition, the supersession of prior Ready rows, and the
`akoya_request.wmkf_CurrentInitialAssessment` pointer commit atomically in one
ETag-guarded Dataverse changeset. The request ETag is the shared fence across
different generation rows, so concurrent first-time activations cannot both
become canonical. If authoritative inputs revert, the exact earlier Ready
artifact is atomically reactivated rather than returned as Superseded.
Workbench/pilot-locator reads resolve the current Ready artifact through that
pointer
while exposing a newer pending/failed replacement separately. A claimant that
loses ownership after uploading deletes its exact claim-specific item; if
Graph deletion fails, exact drive/item cleanup work is retained in bounded
registry JSON and surfaced by the read model. The queue has no automated drain
yet. If its primary field reaches capacity, the exact new identity is written
to a dedicated overflow field and further generation for that deterministic
artifact is blocked until an operator resolves the cleanup; unresolved
identifiers are never silently evicted. Ordinary post-upload registry failures
retain their item for normalized governed-content recovery.

The governed writer requires positive resolution of the Dynamics-tracked
`akoya_request` parent library; it does not inherit the shared read helper's
best-effort library fallback. The route never returns success until a registry
read-back confirms `Ready`, stable drive/item IDs, and the atomic lineage
transition.

The Production-deployed Board-freeze writer uses a deterministic generation key and
`Board Milestones` path, a 15-minute ETag-fenced claim lease, and create-only
Graph upload of the exact selected source buffer. Post-ingestion readback uses
the normalized governed-DOCX hash instead of ZIP-container byte equality, so
SharePoint repackaging is accepted while changed or invalid Word content fails
closed. Publication version/eTag metadata comes from stable-ID Graph reads
before and after the retained-file download, never an upload/path `cTag`.
Exact Ready retry returns the same row/item and may ETag-reconcile benign
metadata drift only after stable governed-content verification; changed content
or metadata that changes during verification fails closed. An interrupted
upload is recovered only when the deterministic file has governed content
equivalent to the selected source. Successful publication removes that live
drive/item from both cleanup queues while preserving unrelated cleanup work.
Only an item uploaded by the owned attempt can be recorded as orphan cleanup;
a pre-existing path collision is never claimed as owned, and an ETag-contested
claim is surfaced as a retryable conflict.
The restore writer narrows stale edits with two current-metadata
reads and verifies the post-restore governed content. Native Graph restore has
no conditional-write header, so the final-call interval remains a disclosed
race; all versions, including any concurrent intermediate edit, remain
preserved.

## Deployment/probe sequence

1. **Completed 2026-07-30:** name Production as the schema/prompt target.
2. **Completed 2026-07-30:** run
   `node scripts/preflight-request-document-table.mjs --target=prod`.
3. **Completed 2026-07-30:** with every artifact absent, run
   `node scripts/apply-dataverse-schema.js --target=<target> --wave=16-request-document-registry --execute`.
4. **Completed 2026-07-30:** re-run the preflight and verify the expected entity-set name
   `wmkf_requestdocuments` and request lookup
   `akoya_request.wmkf_CurrentInitialAssessment`.
5. **Completed 2026-07-30:** seed `initial-assessment.generate` with
   `node scripts/seed-initial-assessment-prompt.js --execute`.
6. **Completed 2026-07-30:** merge PR #102 and verify production deployment
   `dpl_AxxroabhpXLX1pz75MW6486fB4ci` Ready.
7. **Partially completed 2026-07-30:** Request `1002788` generation, lineage,
   both consumers, Word opening/version creation, and same-input retry passed
   for mechanics. The old Phase I source invalidates approved-input semantic
   proof. Request `1003109` then passed canonical-input generation,
   exact-input reuse, new-run request lineage, and interrupted-finalization
   recovery using the same row/run/SharePoint item and version. An attributed
   substantive edit on the stable item then passed through both consumers.
   Response-only current-version refresh and display in both consumers are
   deployed and live-verified on Request `1003109` via deployment
   `dpl_HhiYXVFAtsGMwjU9UDcKz22AfvR2`. Native version restore and first-stage
   recycle recovery also pass. Workbench version-history display shipped S413
   (2026-08-10, read-only). Administrator restore and retained Board snapshot
   copies are Production-deployed through PR #138 (`c519daf6`); signed-in
   Request `1003109` passed the artifact/control/version-history read smoke.
   Restore and first-snapshot writes remain unexercised and require separate
   explicit owner authorization. The separate
   Pre-Site→Site Visit lifecycle milestone writer is deployed and the first
   controlled signed-in Draft→Review transition passed on Request `1002379`.
   The same exact SharePoint Edit/Download identity remained current, a fresh
   authenticated load returned the handoff time and Review state, and the
   service post-write reread required the exact version/hash/time milestone.

No live command in this sequence is authorized merely by this page.

Wave 22's read-only preflight, explicit owner-approved additive apply, exact Production readback, literal-on readiness, deliberate runtime promotion, and authorized controlled transition proof completed 2026-08-30 PT / 2026-08-31 UTC. The bounded postcheck found one Final row/pointer, retained Pre-Site pointer, explicit actor/time, identical drive/item/version/hash/size, and no new SharePoint file; the 30-minute Production error/5xx scan was clean. Acknowledgement, dashboard, and explicit persona lenses are now separately Production-live; the Leadership-stage transition is built (S493) and awaits its own deliberate promotion and owner-run smoke; backward-stage work remains absent. None of it is authorized merely by this Atlas entry.

Wave 20's Production sequence completed 2026-08-23: clean absent-only
preflight, approved additive apply, exact typed readback, literal-on readiness
flag, and Ready runtime promotion. The remaining controlled proof is a durable
superuser reopen plus exact retry/readback on a separately approved test row.
Once the environment contains a correction cycle, retain both the schema and
flag during rollback so generation continues to see the cycle identity.
