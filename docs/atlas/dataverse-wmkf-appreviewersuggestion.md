# Atlas: `wmkf_appreviewersuggestion` (Dataverse)

<!-- drain-table:file-purpose=atlas-state-page -->

**Last verified:** Stage 6A generic recorded-status outcomes (source `5b9964c8`) and Stage 1D generic invitation/response protection (source `c51fa34d`) shipped in Production at `c19a16d8` on 2026-09-05. [VERIFIED via exact source/deployment association, READY and authenticated read-smoke; see the release receipt](../audits/REVIEWER_LIFECYCLE_RELEASE_2026-09-05.md). Live lifecycle mutation is not claimed by that smoke. Review-DOCX retention runtime and exact D26 backfill reconciled 2026-09-04 UTC: 22 created, zero failed, and a clean post-write survey. Wave 5 automatic filing is active for exact D26 in Ready activation-proof deployment `dpl_E6VKW5Wi8zDTfU1ZRhNsbH9yg9oM`; the authenticated enabled boundary made no filing attempt or document/pointer mutation and surfaced only known test Request `1003223` as `invalid_snapshot`. Reviewer-reminder token-liveness remediation exists in runtime source at commit `4dd57369`. Incident-session operations observed Ready deployment `dpl_89s9MzdUnDST6Jm9Vs3cnMLPmUDu` and authenticated Workbench smoke, but the deployment metadata exposed no source SHA and no tracked smoke artifact was retained. The post-deploy read-only D26 audit found all 51 never-reminded sweep candidates active and reminder-eligible with zero blocked; already-reminded rows were outside the population (2026-09-01). Row count re-probed 2026-08-15 PT (`2026-08-16T04:47:14Z`) via a direct read-only Dataverse `/$count` request; capped request-link context read verified in feature-branch source/tests 2026-08-21 (deployment pending at that dated checkpoint; present hosted state not checked); reviewer-reminder marker and schedule-hold contract reconciled 2026-09-01; decline-referral per-row dismissal contract reconciled 2026-08-14 via source and focused tests; Wave 18 review-due override provisioned and runtime promoted 2026-08-11 / 2026-08-12 UTC [VERIFIED via production create, entity-scoped publish, typed metadata EXACT, successful entity-set `$select` of `wmkf_reviewduedateoverride`, non-clobbering settings seed, main `8647af33`, Vercel `dpl_AbTvWvMYb5inwPnYKTK2mkrkNXZz`, and live HTTP checks]; acceptance-time affiliation→Contact parent-Account contract reconciled 2026-08-10; **implementation promoted to production 2026-08-10 (S412, merge `42abd72a`)** [VERIFIED via `origin/main`: `reviewer-acceptance-drain.js:611`, no env/feature gate]; runtime decline-referral reader/writer contract originally reconciled 2026-08-01; Wave 13 metadata/population and M1.3 lifecycle/source aggregates refreshed 2026-07-14 via `node scripts/preflight-reviewer-identity-binding-fields.mjs --target=prod --include-population` and the explicit-target read-only `scripts/probe-reviewer-channel-baseline.js`. Prior live metadata probe: 2026-05-31 (S208 — `wmkf_applicantdisposition` deployed; 77 `wmkf_`-prefixed attrs, 108 total).
**Review-DOCX test-row follow-up (verified 2026-09-04 UTC):** the sole
suggestion for test Request `1003223` was ETag-conditionally changed only from
`wmkf_selected=true` to `false`. Its request/reviewer links, received timestamp,
Review Received status, D26 stamp, and empty SharePoint pointers were preserved.
The immediate authenticated enabled filing sweep returned HTTP 200 with zero
candidates and zero attempts.

**Live row count:** 793 (dated snapshot; rows are expected to change with normal reviewer activity)
**Entity set:** `wmkf_appreviewersuggestions`
**Adapter:** `lib/dataverse/adapters/reviewer-suggestion.js`
**Extension manifests:** base entity in `lib/dataverse/schema/wave2/wmkf_app_reviewer_suggestion.json`; extensions in `lib/dataverse/schema/wave2-existing/wmkf_appreviewersuggestion-extensions.json` (S128–S130 additions) + `lib/dataverse/schema/wave3/04_wmkf_appreviewersuggestion_stage2a.json` (S143 Stage 2a slice 1 additions) + `lib/dataverse/schema/wave5/01_wmkf_appreviewersuggestion_workbench.json` (S196 Workbench prep) + `lib/dataverse/schema/wave6/01_wmkf_appreviewersuggestion_applicant_disposition.json` (S208 applicant disposition) + `lib/dataverse/schema/wave13-reviewer-identity-binding/02_wmkf_appreviewersuggestion_identity_coi.json` + `lib/dataverse/schema/wave18-reviewer-due-date-override/01_wmkf_appreviewersuggestion_due_date_override.json` (**production run and verified 2026-08-11 / 2026-08-12 UTC**) + `lib/dataverse/schema/wave26-reviewer-closeout/01_wmkf_appreviewersuggestion_honorarium_eligibility.json` (source baseline for the manually created Production field; September 4 runtime-pending checkpoint superseded by the Session 479 release record below) + `lib/dataverse/schema/wave27-reviewer-due-date-extension-event/01_wmkf_appreviewersuggestion_due_date_extension_event.json` (source-built; deployment pending). Existing-picklist extension artifact: `scripts/extend-reviewstatus-picklist-terminal.mjs` (**production run and verified 2026-07-23**). Relevance-score range widen artifact: `scripts/widen-relevancescore-max.mjs`.
**Native entity audit:** ENABLED (S143). Field-level before/after on the engagement-scope correction fields below is captured by Dataverse's native audit log; no parallel audit entity built. See `scripts/enable-suggestion-audit.mjs`.

**Deployed extension manifest and runtime:** `lib/dataverse/schema/wave18-reviewer-due-date-override/01_wmkf_appreviewersuggestion_due_date_override.json`. The creation-only apply, entity-scoped publish, typed metadata verification (EXACT), and an entity-set `$select` all succeeded in production on 2026-08-11 / 2026-08-12 UTC. The non-clobbering `email.reviewer_extension.body` seed and runtime promotion completed in main `8647af33` / Vercel `dpl_AbTvWvMYb5inwPnYKTK2mkrkNXZz`.

## Source of truth

**Active.** Per-(reviewer, request) suggestion + outreach lifecycle. Reviewer Finder writes here on save-candidates; Review Manager updates lifecycle here on send/receive/thank-you. **Second writer (J27 Research):** Power Automate step 1 (LIVE) writes one row per request + applicant-suggested reviewer (5 per application, never deleted or rebuilt): `wmkf_request`, `wmkf_potentialreviewer`, denormalized `wmkf_reviewerfirstname` / `lastname` / `title` / `affiliation` / `email`, `wmkf_notes` = stated expertise, `wmkf_sources` = `"applicant"`, `wmkf_suggestionlabel` = `"{title} — {first} {last}"` [REPORTED by Connor 2026-11-20; `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` section 3; not probed by the Vercel side]. Step 1 also sets `wmkf_applicantdisposition` = Recommended (`100000000`) on those rows for every request from now on; test requests written before that change have a blank disposition [REPORTED by Connor 2026-11-20; not yet seen on a J27 row, so `findApplicantRecommendedByRequest` coverage of J27 rows is unverified until the first new test request is read]. The Find tab's applicant ingestion (`applicant-reviewers-service.js`) also lists these rows read-only and returns each unengaged row's `wmkf_revieweremail` / `wmkf_revieweraffiliation` as `applicantListed` for the card's display-only "Applicant listed" column (`applicantListedFromSuggestionRow`; omitted once a reviewer has responded, because Stage 2a and the review form overwrite those columns; `wmkf_notes` is excluded because staff lifecycle writes share it), and promotion (`selectIfUnengaged`) stamps `wmkf_grantcyclecode` when empty in its ETag-guarded selection PATCH (flow map section 9 item 7). Step 1 does not write `wmkf_selected` (the app's applicant path writes `false`). App readers must treat the rows as shared with the app's own `ensureApplicantRecommended` writer. Postgres `reviewer_suggestions` was the 337-row legacy mirror before its 2026-06-04 drop; the ~97.6% parity figure is an S136 historical probe.

## Schema (52 documented custom attrs as of 2026-05-09; +`wmkf_completedat` (S196) +`wmkf_applicantdisposition` (S208) added since — live probe 2026-05-31 shows 77 `wmkf_`-prefixed attrs incl. virtual `*name` denorms)

Identity / linkage:
- `wmkf_appreviewersuggestionid` (PK)
- `wmkf_potentialreviewer` (Lookup → `wmkf_potentialreviewers`) + `wmkf_potentialreviewername` (virtual denorm)
- `wmkf_request` (Lookup → `akoya_requests`) + `wmkf_requestname` (virtual)
- alt-key `(wmkf_potentialreviewer, wmkf_request)` (per adapter `findByPotentialReviewerAndRequest`)

Suggestion content:
- `wmkf_suggestionlabel` (String, primary name attr)
- `wmkf_grantcyclecode` (String, e.g. `J26`) — stamped at save time from the request's Grant Cycle link (`linkedCycleCode`; the Reviewer Finder save read the code from the wrong level and stamped null from 2026-09-08 until meeting-date retirement build step 2, 2026-10-30); no write path accepts it from a client. `my-candidates` no longer returns cycle fields (no screen read them; meeting-date retirement step 3). Existing stamped values are not backfilled (owner, 2026-10-29)
- `wmkf_programarea` (String)
- `wmkf_relevancescore` (Double, MinValue 0, MaxValue 100, Precision 4) — stores the 0-100 composite `relevanceScore` used for ranking. The save adapter clamps writes to `[0,100]`; the one-time metadata widen artifact is `scripts/widen-relevancescore-max.mjs`.
- `wmkf_matchreason` (Memo)
- `wmkf_sources` (String, comma-joined provenance only; referral closure reuses the existing `referred` token on the candidate row rather than adding operational state here). Writers include Power Automate step 1 for J27 Research, which writes `"applicant"` (appended to an existing row's sources) [REPORTED by Connor 2026-11-20; `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` section 3]
- `wmkf_notes` (Memo)

### Additive identity-COI currency — deployed, not authoritative

`lib/dataverse/schema/wave13-reviewer-identity-binding/02_wmkf_appreviewersuggestion_identity_coi.json`
defines four live nullable fields: `wmkf_identitycoistatus`,
`wmkf_identitycoibindingversion`, `wmkf_identitycoicontexthash`, and
`wmkf_identitycoicheckedat`. Together they can later prove that a structured
proposal-specific COI result was computed for both the current person-binding
generation and the current canonical proposal/rule context. The owner-approved
production-only apply completed 2026-07-12. **[VERIFIED 2026-07-13 via the
command in Last verified]** typed metadata reported all four EXACT. No live
application reader or writer uses these names, so the columns are
non-authoritative; the 2026-07-14 population refresh still returned zero rows
with any Wave 13 suggestion value. The earlier dated output is captured in
`docs/audits/reviewer-identity-binding-prod-preflight-2026-07-13.md` and must be
refreshed before schema-adjacent work. Missing/unknown
status, generation mismatch, or missing/context-hash mismatch is designed to
mean stale; `stale` and action eligibility are computed, not stored.

Lifecycle bools (each has a `*name` virtual):
- `wmkf_selected`, `wmkf_invited`, `wmkf_accepted`, `wmkf_declined`
- A reviewer decline atomically sets `wmkf_selected=false`; this archives the
  engagement from active proposal lists/counts while retaining the row in the
  Invite Reviewers panel's Removed section. A pre-materials change back to
  accept restores `wmkf_selected=true`.

Outreach timestamps:
- `wmkf_emailsentat`, `wmkf_emailopenedat`
- `wmkf_responsereceivedat`, `wmkf_responsetype` (Picklist: `accepted=100000000 | declined=100000001 | no_response=100000002`)
- `wmkf_materialssentat`, `wmkf_remindersentat`, `wmkf_remindercount`
- `wmkf_reviewreceivedat`, `wmkf_thankyousentat`, `wmkf_completedat` (S196 — Workbench closeout stamp)

### Operational review-due override (Wave 18 production-live)

- [VERIFIED via main source/tests] `wmkf_reviewduedateoverride` is a
  nullable DateTime DateOnly column on one reviewer/request engagement. Null
  means use `akoya_request.wmkf_reviewduedate`; it does not copy the request
  value and existing rows retain proposal-wide behavior. The dedicated
  accepted-reviewer writer permits only a current/future date strictly after
  the request default, evaluated in the Foundation's Pacific time zone, with
  no fixed calendar maximum; null remains the supported restore value. For a
  non-null override save with a stored token hash, preflight rejects a
  revoked token and requires an active token to cover the requested date;
  otherwise the route returns `token_recovery_required` before the date write.
  With no stored hash, the token check is skipped; null restore also skips this
  preflight. Saving an override does not rotate token authority; email dispatch
  follows the write and can report partial success.
- [VERIFIED via source/tests on `codex/reviewer-ui-surfacing`] `wmkf_reviewduedateextensiongrantedat`
  is a nullable current-engagement DateTime event timestamp. The dedicated
  writer sets it atomically with a non-null override and clears it when the
  override is restored; reviewer history consumes it for a dated extension
  event. Historical extensions written before this field exists require an
  exact owner-authorized backfill.
- [VERIFIED via main source/tests]
  `/api/review-manager/review-due-extension` is the sole staff writer. Track
  Reviewers exposes Grant/Change extension for eligible accepted rows; Invite
  Reviewers has no editor and generic `my-candidates` PATCH rejects the field.
  The writer first validates the admin body, Dynamics impersonation setting,
  assigned sender, confirmed recipient, signature, and calendar; it then
  ETag-commits the date and
  automatically dispatches the fixed-subject email. Only an actual Dynamics
  dispatch failure preserves the date without the notice. The open modal
  supports a retry that re-reads durable state, and an existing extension always
  offers Resend deadline email without another date write. There is no durable
  notification-owed marker for a failed restore send.
  A fresh re-add of a removed engagement clears a stale override with the other
  engagement stamps.
- [VERIFIED via main source/tests] `resolveEffectiveReviewDueDate()`
  supplies one override-first date to staff DTOs, external portal context,
  acceptance email/calendar output, composed email placeholders, review-due
  reminder eligibility/content, and every normal token mint/regeneration path.
  Invitation response timing remains independently derived from
  `wmkf_emailsentat + wmkf_respondoffsetdays`.
- Saving the mutable override does not rotate an already-delivered live token.
  Link-bearing Materials/respond sends, acceptance-time mints, and explicit
  regeneration use the effective date. Link-free review-due reminders preserve
  the current token and require its expiry to cover that effective date before
  claiming the reminder marker. Accepted-reviewer tokens intentionally
  remain valid until 90 days after that date to cover the Board meeting, so a
  normal roughly two-week extension does not need token rotation. If the
  request due-date read fails while minting, `ensureToken` falls back to the
  established now + 90d window instead of suppressing the token. This
  operational field is not append-only evidence of which deadline was
  communicated; the dispatch-ledger design remains separate.
- [VERIFIED via production create/publish/exact/runtime-select probes, the
  non-clobbering settings seed, main `8647af33`, Vercel
  `dpl_AbTvWvMYb5inwPnYKTK2mkrkNXZz`, and live HTTP checks on 2026-08-11 /
  2026-08-12 UTC] Production contains the exact DateOnly field, seeded admin
  body, and live runtime.

Review status: `wmkf_reviewstatus` (Picklist live in production: `accepted=100000000 | materials_sent=100000001 | under_review=100000002 | review_received=100000003 | complete=100000004 | withdrew=100000005 | released=100000006 | did_not_submit=100000007`; withdrew/released provisioned and post-publish verified 2026-07-23, did_not_submit 2026-10-31).
- `complete` (S196 claim; dedicated closeout source-built 2026-09-04): a lead PD or superuser closes an already-received review through `/api/review-manager/close-review`. One ETag-conditional suggestion write sets Complete, `wmkf_completedat`, one recognized eligibility value, and request-scoped closeout notes. Notes are optional for Eligible/Not applicable and required/nonblank for Not eligible. Exact repeats write nothing; explicit corrections update only changed eligibility/notes fields without restamping completion. Completed rows remain visible.
- `did_not_submit` (2026-10-31, `docs/plans/INVITED_REVIEWER_OUTCOMES_PLAN_2026-10-31.md`): a terminal status written only by `applyStaffReviewerDidNotSubmit` through the explicit branch in `lib/services/reviewer-engagement/terminal-transition.js` (Track Reviewers "Record that the review was not submitted"). Same source states, ETag binding, honorarium handling (kept and marked `Withdrawn`) and acceptance-job cancellation as `withdrew`; sets Declined, clears the decline reason fields, writes `wmkf_endedby` = Reviewer after accepting, revokes the token, and keeps `wmkf_responsereceivedat` (the acceptance time). Every reader of the terminal set treats it as ended.
- `withdrew` / `released` are post-accept terminal outcomes that stamp neither `wmkf_reviewreceivedat` nor `wmkf_completedat`. They are excluded from work-remaining, cannot be written through the generic reviewers PATCH, and use a fresh-read + ETag dedicated transition service. `withdrew` also sets `wmkf_selected=false`; `released` leaves selection unchanged. The shared values in `shared/config/reviewerStatus.js` are accepted only if the owner-gated provisioning script proves they are the next free live values and Dataverse returns the exact requested `NewOptionValue`.

Applicant disposition (S208, wave6 — deployed 2026-05-31):
- `wmkf_applicantdisposition` (Picklist, local optionset: `Recommended=100000000 | Excluded=100000001`; **null = staff/Claude-discovered, the normal case**). Tags an applicant-sourced engagement row. **Per-request only** — lives solely on this junction, never on the global `wmkf_potentialreviewer` person, so a reviewer excluded by one applicant stays eligible for every other request. `excluded` rows are also written `wmkf_selected=false`.
- **Candidate-read convention:** every list/count reader of candidates must drop `excluded` rows. The adapter exposes `notExcludedFilter()` → `(wmkf_applicantdisposition eq null or wmkf_applicantdisposition ne 100000001)`. The `eq null or` is **load-bearing**: Dataverse omits rows whose `$filter` evaluates to null, and `field ne X` is null when the field is null, so a bare `ne` would silently hide every normal (null) candidate. Applied in `findByRequest`/`findByPD`/`findAcceptedByPD` (adapter), `fetchReviewerCounts` (`my-proposals.js`), `fetchCounts` aggregate (`grant-cycles-dataverse.js`, inlined), and `reviewer-suggestion-sweep.js`.
- **Action chokepoints (fail closed):** four layers, tightened after the S208 Codex review.
  - `updateLifecycle` (adapter) reads + THROWS on an excluded row for **every** lifecycle write (not just complete transitions) — covers single/batch PATCH, send-emails, my-candidates, future callers.
  - `findById` (adapter) THROWS on an excluded row — covers email render/send paths that resolve rows through it.
  - `ensureToken` / `regenerate-token` refuse to mint a magic link for an excluded row.
  - `verifySuggestionToken` rejects an excluded row even with a previously-minted live token — the single chokepoint for all external context/respond/upload (reported as `revoked`).
  - **Phase-3 residual** (unreachable while ingestion hasn't written excluded rows; see `docs/REQUEST_WORKBENCH_BUILD_PLAN.md` § "Excluded-row fail-closed boundary"): `mintAndStore` sink self-guard, staff post-acceptance direct writes (`mark-received-no-file`, `review-upload` staff path, `download-review`), the legacy `generate-emails` `.eml` loop, and token-revocation when ingestion flips an existing row to excluded.

Honorarium linkage (BILL chunk 1, added by Connor 2026-05-28):
- `wmkf_honorariumrequest` (Lookup → `akoya_request`) + `wmkf_honorariumrequestname` (virtual denorm) — points at the honorarium `akoya_request` row created when the reviewer accepted. Optional; populated by the portal at honorarium-request create time. No backfill on historical engagements.
- **[PROVISIONED in Production 2026-10-31 (owner-run; preflight EXACT/READABLE); NOT in the sandbox]** `wmkf_endedby` (local Picklist, nullable; `Reviewer before accepting=100000000 | Reviewer after accepting=100000001 | Foundation=100000002`) — who initiated an invited reviewer's outcome, not who recorded it. Spec `lib/dataverse/schema/wave35-reviewer-outcomes/`, owner-run `scripts/preflight-reviewer-outcomes-schema.mjs`; runtime values `shared/config/reviewerOutcome.js`. Also provisioned in Production 2026-10-31 (not the sandbox): review status `did_not_submit=100000007` via owner-run `scripts/extend-reviewstatus-picklist-did-not-submit.mjs` (preview by default; `--execute` writes). Production rollout and test steps, including the one-row round trip on a marked test request (`scripts/roundtrip-reviewer-outcomes-test-row.mjs`), are in the plan's "Production schema rollout and test" section. Since slice 3b-1: `wmkf_endedby` and `wmkf_endedat` are in the shared suggestion select (`entity-registry.js`, so `FIELD_SELECT` reads fail against the sandbox, which lacks them) and in `ENGAGEMENT_STAMP_RESET_ENTRIES`; written by `applyStaffReviewerDidNotSubmit` and `applyStaffReviewerWithdrawal` (Reviewer after accepting) and `applyStaffReviewerRelease` (Foundation), each with `wmkf_endedat`; the reviewers DTO exposes `endedBy` (key) and `endedAt`. Slice 3b-2: the portal decline writes Reviewer before/after accepting (decided by `respond-service.js` from the same fresh row whose ETag binds the decline) with `wmkf_endedat` = the response time, and a portal re-accept clears both; the stale-invitation sweep (`expireInvitationResponse`) and a no-response release write them explicitly blank; a "no longer needed" release writes Foundation; staff corrections (`correct-response.js` `correctionOutcome`) clear them on a decline corrected to Accepted and attribute a correction that ends an open engagement. `updateLifecycle` takes these only through its server-side `outcome` option, never from the `updates` map that can carry browser-supplied fields. Slice 3b-3a: the Track Reviewers withdrawal dialog lets staff record a conflict of interest or an Other ending as raised by the Foundation, so `applyStaffReviewerWithdrawal` writes Reviewer after accepting or Foundation (route-validated by `normalizeStaffWithdrawal`); the reviewers DTO now also projects the already-selected `wmkf_declinereasonpicklist` / `wmkf_declinereason` as `declineReason` (key, via `DECLINE_REASON_BY_VALUE`) and `declineReasonText`, which activity history uses to label a staff-recorded conflict of interest or Foundation ending. Invite Reviewers "Record outcome…" (2026-10-31): `applyStaffPendingOutcome` writes Reviewer before accepting or Foundation with `wmkf_endedat` = `wmkf_responsereceivedat` for an invited reviewer who has not answered. Plan: `docs/plans/INVITED_REVIEWER_OUTCOMES_PLAN_2026-10-31.md`.
- **[PROVISIONED in Production 2026-10-31 (owner-run; preflight EXACT/READABLE); NOT in the sandbox]** `wmkf_endedat` (DateTime, DateAndTime/UserLocal, nullable) — when the engagement was ended, written beside `wmkf_endedby` (owner decision 2026-10-31, so activity history can date staff-recorded outcomes without overwriting the acceptance time). Spec `lib/dataverse/schema/wave35-reviewer-outcomes/02_wmkf_appreviewersuggestion_ended_at.json`; `scripts/preflight-reviewer-outcomes-schema.mjs` checks both Wave 35 fields. Written beside `wmkf_endedby` by the staff-ended writers above; activity history shows it as a dated "Recorded by staff: review not submitted" event for Did not submit (Withdrew and Released already have dated events).
- `wmkf_honorariumeligibility` (local Picklist, nullable; Production values `Eligible=100000000 | Not eligible=100000001 | Not applicable=100000002`) — engagement-level human closeout disposition. [VERIFIED via Production typed metadata and runtime `$select` 2026-09-04] the field is published/readable with the exact values, no default, and optional required level. The September 4 tracked schema preflight found a description divergence: the live description did not distinguish this disposition from Operations/Finance authority. That dated observation was not re-probed in this cleanup. The then-pending runtime/UI subsequently reached Ready Production deployment `dpl_2uJJQxY9TN4KcfHJGLRS2dW1QVge` at `5e101861`, as recorded in `DEVELOPMENT_LOG.md` Session 479; this is historical release evidence, not a current hosted-state check. No application closeout path writes `akoya_request.wmkf_authorizationtoremitpaymentflag`.

External-reviewer intake (S128–S130):
- `wmkf_externaltokenhash`, `wmkf_externaltokenissued`, `wmkf_externaltokenexpires`, `wmkf_externaltokenrevoked`
- `wmkf_proposalfirstaccessed`
- `wmkf_proposalurl`, `wmkf_proposalpassword`
- `wmkf_reviewbloburl`, `wmkf_reviewfilename`
- `wmkf_reviewsharepointfolder`
- `wmkf_reviewuploadedbystaff`

**Generated individual-review retention (Waves 1–4 Production-live; Wave 5
active for exact D26):** `main` commit `3ba2a6ad` / Ready deployment
`dpl_22wUzC1cCi4nhKTSFQftfaycucSh` introduced the dedicated CRON-secret route;
Ready activation-proof deployment `dpl_E6VKW5Wi8zDTfU1ZRhNsbH9yg9oM`
includes exact Production `WRITE=on` and `CYCLE=D26`. The route
`/api/cron/file-review-docx` can populate the two existing SharePoint pointer
fields only for a freshly revalidated full structured snapshot. Complete
pointers always win; partial pointers are reported and left untouched. The
writer uses an ETag conditional PATCH, one bounded pointer retry, and the
server-derived request-level
`Reviews/Review-<request>-<sanitized reviewer name>.docx` identity. There are
no generated or suggestion-GUID intermediate folders in the current target;
the old shape remains recognized for existing pointers. Scheduled discovery
requires the exact stamped cycle and processes
newest receipts first. The source-built Wave 3 operator backfill separately
unions exact stamps with request meeting-cycle fallback over unfinished pointer
rows, produces a redacted hash-bound manifest that includes the exact Production
Dataverse and SharePoint identities, and requires fresh population/source
agreement plus the same-day local Production-write acknowledgement before it
can call the same ensure service. Complete pointer pairs leave fresh backfill
manifests; they are not re-audited by this missing-file command. Claude's Wave 3
review returned APPROVE WITH NON-BLOCKING NOTES and the accepted hardening is
incorporated. The first read-only Production manifest found 23 eligible rows and
one invalid snapshot on owner-confirmed test Request `1003223`. The replacement
schema-v2 manifest retains that row visibly as a hash-bound, non-writing
`excluded_test_request` and reports zero blockers. The owner selected Request
`1002874` / Agnes Karasik for the one-file
proof; its fresh request-scoped schema-v2 manifest validates with one eligible
missing file, zero blockers, no existing item, and the exact Workbench request
GUID. A separate metadata-only Production read confirmed the sole suggestion's
reviewer identity. The manifest hash is
`8cc5c7821fa515828a2426cde6e800de131a4ab826c240881a97001899e41711`;
the owner separately approved it, and execution created SharePoint item
`01G4GVMSZ3RAXEKILFYRCISR6CGKHFVCQI` (`Review-1002874.docx`, 69,761 bytes,
version `1.0`) before ETag-committing the exact folder/filename pair to this
suggestion. Independent readback classified it `already_filed` and matched its
downloaded governed hash to the reviewed generation. The owner confirmed the
Workbench download succeeds. Opening the retained item through akoyaGO/Word for
the web exposed a tab-positioned title defect. The branch carries a
source-tested/rendered no-tab correction. The owner then authorized exact repair
manifest hash `c30c76e47281208b8b4cc25976360453eebbdc65ba3d4b203c19a6e0f1a5692d`.
Execution created item `01G4GVMSZZ25YPTP3RGFEK6LCT64W3JPX2` at
`Reviews/Review-1002874-Agnes Karasik.docx`, ETag-conditionally repointed this
suggestion, and independently matched the corrected semantic hash. The old item
was retained at that stage and later owner-deleted after read-only Graph and
Dataverse verification. Owner inspection of the new-path v2 item showed
that Word Online kept the title together but moved it below the floating logo.
The branch's v3 templates replace the behind-text logo's contradictory
`wrapTight` directive with explicit `wrapNone`. Exact content-repair manifest
hash `ab98b779b660c77719c317f73b8f1004b08a898f7159971d6f5c97f9bfb2295d`
then versioned the same current item/name from `1.0` to `2.0`, retained and
verified the prior version, and independently matched governed hash
`gdc1:E3KvF7rvlOaGoxps6DHihILCQlyDlSheguneB0F0ojw` with this suggestion's
pointers unchanged. Owner inspection still rejected the floating-logo
alignment, then supplied an edited text-only header. The v4 individual and
combined templates use that exact fixed two-column table and contain no
first-page drawing, anchor, or image relationship. Exact content-repair
manifest hash `18007d495f52ab7abb88c03e6d3099eadb953157e69051b0c4c96898881ef09e`
versioned the same item/name from `2.0` to `3.0`; independent readback matched
v4 governed hash `gdc1:fbIC8o5aWoe_rOjXNK6mAKR6kbNRQ_I6MU60R28Chi4` with
this suggestion's pointers unchanged. At the owner's explicit request, a
second guarded generation/upload advanced the same item to version `4.0` at
`2026-09-04T00:59:51Z`, retained versions `1.0`–`3.0`, and independently
reverified the same v4 hash with the pointers unchanged. The owner visually
confirmed version `4.0` in Word Online and approved the v4 header on 2026-09-03.
The owner-directed path/name simplification and approved v4 Word-web template
produced fresh population manifest hash
`9254df9e5e504c79007391efc85d189e89e8b8b2ff80b8e4f11990baca08f4f8`,
containing 22 eligible missing rows with unique destinations plus the visible
test exclusion, zero blockers, and no Request `1002874` candidate. Exact
comparison found no added or removed suggestion IDs versus the preceding
survey. The exact owner-approved manifest then executed 22 created / zero
failed. Row-by-row reconciliation matched all expected suggestion identities,
destinations, governed hashes, and unique SharePoint item identities. A fresh
post-write Production survey has zero eligible missing rows, zero reconcile
candidates, zero blockers, and only the visible test exclusion. An authenticated
enabled route probe returned HTTP 200 with exact cycle `D26`, scanned only known
test Request `1003223`, classified it `invalid_snapshot`, and attempted no
filing. Bounded logs showed only successful Graph/Dataverse reads, no Graph
mutation or Dataverse PATCH, and no runtime error. Enabled runs do write
maintenance telemetry and deduplicated actionable events. The local operator
backfill write path is Production-proved for the exact D26 set; the scheduled
route is active but its first natural create/pointer mutation remains unproved.
The `1003223` test suggestion is now `wmkf_selected=false`, with its received
review history and empty pointers preserved; the immediate enabled follow-up
sweep returned zero candidates and zero attempts.

Structured review fields (S130 schema additions):
- `wmkf_revieweraffiliation` (String) — parent identity column; still the read source for the review-context affiliation prefill.
- ~~`wmkf_reviewerimpact` / `wmkf_reviewerrisk` / `wmkf_revieweroverallrating` (Picklist)~~ — **DROPPED from Dataverse (Phase E2, S305).** Ratings now live solely in the `wmkf_appreviewanswer` snapshot (migrated to read in Phase D, write stopped in E1, columns deleted in E2 via `scripts/drop-reviewer-rating-columns.mjs`). Retired from schema-as-code so a re-apply can't recreate them. Forward constraint: never redeploy pre-E1 code (it would PATCH these missing columns).

Stage 2a slice 1 additions (S143, deployed 2026-05-09):

Engagement-scope contact corrections (written by reviewer at Stage 2a; downstream
propagation is field-specific, not all-or-nothing):
- `wmkf_reviewerfirstname` (String, max 100)
- `wmkf_reviewerlastname` (String, max 100)
- `wmkf_reviewernickname` (String, max 100)
- `wmkf_reviewertitle` (String, max 200)
- `wmkf_revieweremail` (String, max 200) — engagement-scope correspondence email; replaces prior plan's "write to `contact.emailaddress2/3`" routing
- `wmkf_reviewerorcid` (String, max 50)

The acceptance follow-up flow synchronizes reviewer-confirmed name, nickname,
and title to the linked contact through
`sync-reviewer-name-title-to-contact.js`; ORCID and board identity use their own
capture paths. Email differences remain engagement-scoped and drive mismatch
handling. Live in production since 2026-08-10 (S412), accepted affiliation
additionally fills an **empty** Contact `parentcustomerid` only when the complete active
Account population yields exactly one normalized exact match across Account
name/AKA/legal/DC-AKA labels. Existing parents, ambiguous matches, and misses
are never overwritten and continue to the affiliation-mismatch alert. A
capped/incomplete Account scan follows the same no-write residual-alert path
and raises one deduplicated operations warning rather than retrying the whole
acceptance job. Exact/already-correct links auto-resolve standing mismatch
warnings for that reviewer.

Decline structured capture:
- `wmkf_declinereasonpicklist` (Picklist: `too-busy=100000000 | conflict-of-interest=100000001 | outside-expertise=100000002 | bad-timing=100000003 | other=100000004`)
- `wmkf_declinereason` (String/Memo, max 2000) — legacy free-text follow-up; no longer solicited by the current portal
- `wmkf_declinereferral` (String/Memo, max 2000) — current portal writes a `wmkf-referrals:v1:` JSON envelope containing up to four `{name,institution,email}` rows. The staff reader expands those rows and treats non-envelope values as legacy display-only text. Staff may dismiss one structured row without creating a candidate: the adapter replaces the same-width `v1` prefix with `r<hex>`, whose four-bit mask identifies dismissed indexes while leaving the reviewer-submitted JSON payload byte-for-byte unchanged; module initialization fails if the four-row limit exceeds that persisted mask width. Legacy prose uses its separate resolved prefix when the marked value fits the field. This is a runtime encoding contract, not a schema change, and it never adds operational tokens to `wmkf_sources`.

Stage 2a state stamps:
- `wmkf_honorariumoptout` (Boolean, default false) — captured at accept
- `wmkf_withdrawnsufficientat` (DateTime) — the sufficient-reviews timestamp. **Pending writer (production-live, reviewer-engagement Phase 4, S275):** `POST /api/review-manager/withdraw-sufficient` sets this + `wmkf_responsetype=withdrawn_sufficient` and clears `wmkf_respondremindersentat`, only on still-pending rows. The same endpoint's `no_response` reason instead writes `wmkf_responsetype=no_response` + `wmkf_responsereceivedat`, clears the reminder stamp, and revokes the token. **Accepted writer (source-built 2026-09-16 at `1abc097a8`, with `87af339b3` follow-up; both are ancestors of current `HEAD`, verified 2026-10-22):** `POST /api/review-manager/terminal-transition` sets this when a PD releases an accepted, not-yet-submitted reviewer because enough reviews were received. That path also writes `reviewStatus=released`, revokes the token, derives the outcome “Review not received” from the guarded absence of receipt/completion, and may update the existing `wmkf_notes` after an expected-value check. Promotion was pending at the September 16 checkpoint; current hosted activation is unverified here.
- `wmkf_coiackedat` / `wmkf_aiuseackedat` (DateTime) — policy-acknowledgment timestamps

Policy-acknowledgment lookups (pin to the exact `wmkf_policyversion` row the reviewer saw — see `dataverse-wmkf-policy-and-policy-version.md`):
- `wmkf_coipolicyversion` (Lookup → `wmkf_policyversion`)
- `wmkf_aiusepolicyversion` (Lookup → `wmkf_policyversion`)

Picklist extension on existing `wmkf_responsetype`: added `withdrawn_sufficient=100000003`.

## Adapter contract (`lib/dataverse/adapters/reviewer-suggestion.js`)

Methods:
- `findByPotentialReviewerAndRequest` — upsert lookup; disposition-aware (returns excluded rows so `upsert` can honor "excluded wins", but does not throw)
- `findRequestLinksByPotentialReviewer` — request-lookup-only, newest-first,
  capped read for optional existing-record context; deliberately does not run
  the full merge/lifecycle projection or paginate beyond the presentation cap
- `findById` — **THROWS on an applicant-excluded row** (action chokepoint; see Applicant disposition above)
- `findEndedAfterAcceptanceByRequest(requestId)` — complete read of unselected Withdrew / Did not submit rows (both writers clear `wmkf_selected`/`wmkf_accepted`); `getReviewers` single-proposal scope appends them so Track Reviewers lists staff-ended reviewers (owner decision 2026-10-31). They stay out of synthesis readiness, and their terminal status keeps them out of release, reminders and work-remaining. Cross-proposal scopes do not include them.
- `findByRequest(requestId, { selectedOnly })` — used by Review Manager request views; carries `notExcludedFilter()`
- `findApplicantRecommendedByRequest(requestId)` — Workbench Find enrichment reader for applicant-suggested rows; filters by `_wmkf_request_value`, `wmkf_applicantdisposition=Recommended`, and `notExcludedFilter()` with **no** `wmkf_selected` constraint so unpromoted rows are enriched for PD review
- `findByPD(systemuserid, { cycleCode, selectedOnly })` — two-step: query `akoya_requests` by lead PD then suggestions by request OR-chain (chunks of 25); carries `notExcludedFilter()`
- `findAcceptedByPD` — same shape, `wmkf_accepted eq true` filter; carries `notExcludedFilter()`
- `upsert` — save-candidates path; accepts `applicantDisposition`; refuses to
  convert an existing excluded row into a selected candidate (returns
  `{ skippedExcluded: true }`) and converges after a lost alternate-key create
  race by re-reading the exact person/request junction. The save orchestrator
  treats `skippedExcluded` as named failure `applicant_excluded`, never success.
- `ensureApplicantRecommended({ potentialReviewerId, requestId, …, ifMatch })`
  — **Workbench ingestion** of the legacy `wmkf_potentialreviewer1..5` slots.
  Idempotently materializes a `disposition=recommended` row with
  `selected=false` on first create; an existing row's `wmkf_selected` is left
  untouched so lazy ingestion never promotes or resurrects a row. It **unions**
  `applicant` into existing `wmkf_sources` (no clobber), fills descriptive
  fields only when empty, honors "excluded wins", and is race-safe. Merge
  provenance union may require the current suggestion ETag; a missing/stale
  value forces a re-plan. Returns `{ id, created, selected }`.
- `ensureStaffManualCandidate({ potentialReviewerId, requestId, … })` — **Workbench manual reviewer add**. Idempotently materializes/reselects a non-excluded staff-added row, **unions** `staff_manual` into existing `wmkf_sources` (no clobber), preserves applicant recommendation state when an existing row already has it, honors "excluded wins" (`{ skippedExcluded: true }`), and catches a lost alternate-key create race. Unlike lazy applicant ingestion, this is an explicit staff action, so an existing soft-deleted non-excluded row is re-selected. **Re-add fresh start (S343):** when the re-selected row was *removed* (`wmkf_selected===false`), `ENGAGEMENT_STAMP_RESET` clears the stale engagement stamps (`wmkf_invited=false`; `wmkf_emailsentat`, `wmkf_respondremindersentat`, `wmkf_remindersentat`, `wmkf_remindercount`, `wmkf_materialssentat`, `wmkf_reviewreceivedat`, `wmkf_responsereceivedat`, `wmkf_thankyousentat`, `wmkf_completedat`, `wmkf_honorariumeligibility`, `wmkf_withdrawnsufficientat`, `wmkf_proposalfirstaccessed`, `wmkf_reviewduedateoverride` = `null`) so the row returns to a clean engagement lifecycle; an already-active row's stamps are left untouched. The re-select PATCHes are ETag-guarded from the fetched row; on 412 they re-fetch, source-union without reset if the row is now active, or retry the reset if it is still removed.
- `dismissDeclineReferral({ suggestionId, requestId, referralIndex?, referralVersion })` — validates the exact declined source row and requires the GET-issued identity of the underlying payload before ETag-conditionally marking either one structured index or the legacy prose note resolved. Structured dismissal writes a same-width prefix bitmask and preserves the JSON payload; legacy dismissal preserves the original text behind its compact prefix only when the result fits the 2,000-character field. Request-scoped and idempotent per target; one 412 retry may merge a mask-only race but rejects changed/reordered payloads. Structured closure may also be derived read-side from exact existing `referred` candidate evidence. Overlength legacy values and malformed/future reserved envelopes remain visible but non-dismissible.
- `updateLifecycle(id, updates, { actingUserSystemId, ifMatch })` — partial update with picklist mapping for `responseType`/`reviewStatus`/`applicantDisposition`/`honorariumEligibility`; supports `completedAt` and applies the sink-level today-or-future Foundation-Pacific validation to non-null `reviewDueDateOverride`. The dedicated extension service adds the stricter accepted-row and after-original-date contract. Reads the row once per write to reject applicant exclusion, refuse status changes out of `complete`/`withdrew`/`released`, and require existing receipt evidence plus a recognized eligibility disposition before Complete while stamping only `wmkf_completedat`. Eligibility cannot be cleared or written on a non-complete row; dedicated closeout corrections may change eligibility/notes on a complete row without restamping completion.
  **[VERIFIED in source at `c51fa34d`, Stage 1D; shipped in Production at `c19a16d8` per the release receipt above]** any payload containing `invited`, `accepted`, `declined`, `emailSentAt`, `responseType`, or `responseReceivedAt` additionally rejects a completed-at marker or closed source status, and permits only explicit null/accepted/materials-sent/under-review/review-received source status. Missing/unknown source status fails closed. These six fields require a concrete ETag: a supplied value always wins, including a stale one; an invalid supplied value is rejected rather than replaced with the newer guard-read version. When omitted, the guard-read ETag is required. Other fields retain their existing writer contracts; status writes still use the guard-read ETag when no caller version is supplied.
- `applyStaffReviewerWithdrawal(id, { ifMatch, actingUserSystemId, cancelHonorarium, reasonPicklist, reasonText, endedBy })` / `applyStaffReviewerDidNotSubmit(...)` — PD-recorded post-accept withdrawal / did not submit. Withdrawal reason, note and Ended by (Reviewer after accepting | Foundation; anything else throws) come from the Track withdrawal dialog via `shared/utils/reviewer-staff-outcome.js`; omitted, they default to Other / the standard PD note / Reviewer after accepting. Require the fresh row ETag; atomically write `accepted=false`, `declined=true`, declined response metadata, the terminal status and token revocation and, when an honorarium is linked, mark that exact `akoya_request` `Withdrawn` + `wmkf_datewithdrawalreceived` with its own ETag in one changeset. **Since 2026-10-31 (owner decision) staff-ended engagements keep the honorarium instead of deleting it;** the service refuses paid/authorized/non-Pending/unreadable/unversioned honoraria first, and passing the old `deleteHonorariumRequestId` throws. Without an honorarium link, one ETag-guarded PATCH.
- `applyStaffPendingOutcome(id, { ifMatch, actingUserSystemId, reasonPicklist, reasonText, endedBy })` — Invite Reviewers "Record outcome…" for an invited reviewer who has not answered (2026-10-31; service `reviewer-engagement/record-pending-outcome.js`, route `/api/review-manager/pending-outcome`). One ETag-guarded PATCH: `selected=false`, `accepted=false`, `declined=true`, declined response type + `wmkf_responsereceivedat`, reason picklist `conflict-of-interest` or `other` (anything else throws) + note, `wmkf_declinereferral=null`, Ended by Reviewer before accepting or Foundation (anything else throws) + Ended at, `wmkf_externaltokenrevoked=true`. Unlike the portal decline, the link is revoked, so the reviewer cannot answer afterward; review status is left alone. Restore and re-invite stay refused for the row (invited rows are not candidate-only).
- `applyStaffReviewerRelease(id, { ifMatch, actingUserSystemId, notes, cancelHonorarium })` — PD-recorded sufficient-reviews release of an accepted reviewer. Requires the fresh row ETag and writes `reviewStatus=released`, token revocation, `wmkf_withdrawnsufficientat`, and optional notes. When the server-read linked honorarium is `Pending`, unpaid, unauthorized, and ETag-bearing, the same changeset retains it and writes `akoya_requeststatus=Withdrawn` + `wmkf_datewithdrawalreceived`; paid/authorized/unexpected states fail before this adapter is called.
- `withdrawLinkedHonorariumForReleasedSuggestion(...)` — acceptance-worker race compensation. ETag-asserts that the suggestion remains released while atomically marking the exact late-linked honorarium `Withdrawn`; Foundation release never deletes that request.
- `withdrawLinkedHonorariumForEndedSuggestion(...)` — the same compensation for staff-ended Withdrew / Did not submit rows (`lib/services/reviewer-withdrawal.js` routes declined rows with those statuses here); the row PATCH re-asserts only the revoked token, leaving the status as written. A reviewer's own portal decline before materials still deletes through `deleteLinkedHonorariumForDeclinedSuggestion`.
- `softDelete(id)` — sets `wmkf_selected = false`. **[On branch `claude/invited-reviewer-outcomes`, not deployed]** refuses an invited reviewer (`wmkf_invited` or `wmkf_emailsentat` set) with code `invited_reviewer_not_removable` (409 from `DELETE my-candidates`); `restore(id)` refuses an invited row or one with a recorded outcome with `reinvite_unavailable`. Guards: `isInvitedRow` / `hasRecordedOutcome` in `shared/utils/reviewer-engagement-policy.js`, failing closed on unselected fields.
- `hardDeleteById(id)` — merge-support hard delete for an un-engaged colliding loser row (pre-existing, S289 merge)
- `bulkUpdateByRequest` — UI's "assign cycle/program area to whole proposal" action

**Permanent removal ("Remove entirely", S343; file safety hardened 2026-07-26):** `lib/services/reviewer-finder/remove-candidate-service.js` (`removeCandidateEntirely`) hard-deletes the suggestion row itself via a `DELETE` op inside an atomic Dataverse `$batch` changeset (`runChangeset`) alongside the linked `wmkf_appreviewanswer` snapshot rows and the honorarium `akoya_request` (via `wmkf_honorariumrequest`) — NOT via `hardDeleteById`, which is the pre-existing merge-only single-record delete. Cascades a Postgres `review_drafts` cleanup (`ReviewDraftService.deleteBySuggestion`, cross-store, ordered after the changeset commits) and a separately best-effort SharePoint cleanup. The SharePoint target set is resolved before any durable mutation: isolated current-generation `attempt_<32-hex>` folders delete all files from that upload attempt, while legacy folder shapes delete only the exact stored `wmkf_reviewfilename` and preserve other files. Internal operators may pass an exact drive-item `{id,name}` allowlist; drift aborts before the audit/changeset, and per-file delete results are retained in the audit. If Graph target resolution fails for the normal UI route, the engagement removal proceeds while all file cleanup is skipped and audited as partial; an explicit internal allowlist instead fails closed. Pre-delete `system_alerts` audit breadcrumb; no test/sandbox precondition (owner decision — high-trust, no blocks). Design: `docs/REVIEWER_REMOVE_ENTIRELY_BUILD_PLAN.md`.

**Accepted reviewer withdrawal (2026-07-24):** before review receipt, the
token-authenticated reviewer may use the ordinary decline reason/referral form,
or a PD may record the same withdrawal from Track Reviewers when the reviewer
communicates outside the portal. Both paths atomically PATCH this row to
`accepted=false`, `declined=true`, `responsetype=declined` and DELETE the exact
server-read `_wmkf_honorariumrequest_value` `akoya_request` in one
`runChangeset`. No contact, potential-reviewer, suggestion, or response-history
row is deleted. Rollups read the changed fields directly. Self-service asks for
alternate suggestions and notifies the assigned PD; the staff action skips that
form and cancels pending acceptance follow-up. Idempotent self-service repeats
do not re-stamp or re-notify, but do clean up a late linked honorarium left by
an acceptance-worker race.

Exported helpers (S208): `APPLICANT_DISPOSITION_MAP`, `APPLICANT_DISPOSITION_EXCLUDED`, `notExcludedFilter(field?)`, `isExcluded(row)`.

Picklist maps live in the adapter (`RESPONSE_TYPE_MAP`, `REVIEW_STATUS_MAP`, `APPLICANT_DISPOSITION_MAP`). Callers pass legacy Postgres string values; adapter translates.

## Read / write paths

Read:
- `lib/services/reviewer-contact-reconciliation.js` — for an exact
  receipt-bound Potential Reviewer, reads capped `_wmkf_request_value` links,
  unions them with the request entity's five legacy reviewer slots, and exposes
  only bounded request summaries. Association means “listed,” not invited or
  completed.
- `pages/api/review-manager/{render-emails,send-emails,reviewers,download-review,regenerate-token}.js` — `download-review.js` resolves the SharePoint folder; `regenerate-token.js` reads the suggestion before minting a replacement token
- `pages/api/reviewer-finder/{save-candidates,my-candidates}.js`
- `lib/external/verify-suggestion-token.js` — load-bearing for every `/external/review/*` endpoint; reads with `$expand=wmkf_Request($select=...),wmkf_PotentialReviewer($select=...)` to hydrate the reviewer landing page in one round trip
- `pages/api/external/review/[token]/context.js` — reader (via `verify-suggestion-token`) AND best-effort writer (`wmkf_proposalfirstaccessed` stamp on first access; non-fatal on failure)

Write (verified 2026-05-07; +Phase 3 ingestion S210):
- `pages/api/workbench/applicant-reviewers.js` — adapter
  `ensureApplicantRecommended` per populated legacy slot (lazy on Find-tab
  open). Writes only `disposition=recommended`, `wmkf_selected=false` rows;
  **writes NO `disposition=excluded` rows** (S210 option B — excluded names are
  parsed via `lib/services/reviewer-exclusion-parser.js` and returned for the
  search soft-block only, nothing global touched). After materialization, the
  service independently hydrates the exact linked person into the bounded
  `applicantKnownReviewer` response projection; a person-read failure does not
  roll back or relabel the suggestion result.
- `pages/api/workbench/enrich-recommended.js` — adapter
  `findApplicantRecommendedByRequest` reads applicant-recommended rows
  regardless of `wmkf_selected`; exact person data is re-read before external
  enrichment, stored affiliation/ORCID seed identity resolution, and the
  bounded email/source pair is persisted only in the existing Postgres roster.
  Writes deterministic COI tags to `wmkf_matchreason` through `setMatchReason`
  and per-person enrichment through the researcher adapter. Stored/enriched
  address disagreement is surfaced as `applicantContactMismatch` and cannot
  relabel the stored address with the enriched source; all-person read failure
  returns explicit unresolved rows rather than a false clean empty result.
- `pages/api/workbench/promote-applicant-reviewer.js` — requires the canonical
  roster row/key, freshly re-reads the suggestion and exact applicant-linked
  person, and rechecks active email ownership. It may reuse the canonical
  email/source pair without an email write; inactive, missing, conflicting, or
  stored/enriched-mismatch contact fails with a stable code. It then uses
  adapter `findById` and `updateLifecycle(suggestionId, { selected: true })`.
  Only after selection succeeds does the server finalize the exact roster key
  as `saved`; missing contact, identity conflict, absent roster authority, or
  roster-finalization failure never reports a clean promotion.
- `pages/api/workbench/manual-reviewer.js` — adapter `ensureStaffManualCandidate` for sparse staff-entered reviewers. Creates/reuses the person through the identity-safe manual-add path, then writes/reselects the per-request suggestion with `staff_manual` and, for reviewer referrals, `referred` in `wmkf_sources`. It does not carry or mutate decline-referral indexes.
- `pages/api/workbench/decline-referrals.js` — GET expands unresolved referral items and issues their exact-content `referralVersion`. Structured rows are omitted when their persisted prefix mask marks the exact index dismissed or exact request-scoped `referred` candidate evidence proves selection/engagement; legacy rows carrying the resolved memo prefix are omitted. PATCH calls `dismissDeclineReferral`, requiring that version and accepting an exact `referralIndex` for structured rows or no index for legacy prose.
- `pages/api/reviewer-finder/save-candidates.js` — canonical contact projection,
  v3 contact-binding or staff-confirmation authority, and applicable independent
  address-trust checks are applied before person/suggestion
  writes. Adapter `upsert` creates/converges the per-(reviewer,request)
  suggestion; the service returns exact per-key `saved`/`withheld`/`failed`
  results and performs the server-owned roster finalization. An
  applicant-excluded collision is stored as roster `blocked`, not counted as
  saved.
- `pages/api/reviewer-finder/my-candidates.js` — **[VERIFIED in source at `c51fa34d`, Stage 1D; shipped in Production at `c19a16d8` per the release receipt above]** generic single-suggestion PATCH supports only `invited`, `accepted`, `declined`, `emailSentAt`, `responseType`, and `responseReceivedAt` lifecycle corrections. The route passes the Request resolved by its lead-PD/superuser authorization separately from the body; the service freshly requires the same Request binding, a non-excluded row, no completed-at marker, explicit null or recognized open review status, and a concrete ETag before calling `updateLifecycle` with that exact version. Closed/unknown/missing state and version races fail before token follow-up or person edits; numeric 412 becomes `correction_conflict` and is never automatically retried. Only a successful `accepted:true` lifecycle write reaches the nonfatal `ensureToken` follow-up, before any person edits. Dedicated closeout owns eligibility/notes; `reviewDueDateOverride` remains outside this PATCH. Named manual-invite recording, restore, and person-only edits retain their separate contracts; the per-proposal cycle/program-area assignment branch was removed 2026-09-06 (owner decision D4) — `wmkf_grantcyclecode`/`wmkf_programarea` are written at save time (`save-candidates`; the cycle code is derived server-side from the request's `wmkf_meetingdate` since 2026-09-08, never taken from the body) and have no post-save correction path. DELETE uses `softDelete`; `DELETE {mode:'hard'}` dispatches to `removeCandidateEntirely` (see Permanent removal above).
- `pages/api/review-manager/reviewers.js` — **[VERIFIED in source at `5b9964c8`, Stage 6A; shipped in Production at `c19a16d8` per the release receipt above]** existing generic single/batch status writer through `reviewers-service.patchReviewers` → `updateLifecycle` → `wmkf_reviewstatus`. Every target receives lead-PD/superuser authorization before any write. Nonempty batches trim/lowercase GUIDs and deduplicate in first-occurrence order, then await adapter operations sequentially and stop at the first failure. The single path preserves the submitted ID and lifecycle object; the UI canonicalizes IDs for outcome comparison. HTTP 200 confirms every target in `savedIds`; any failure from an invoked adapter returns HTTP 500 with the confirmed `savedIds` prefix, one unconfirmed adapter operation in `failedIds`, and the `notAttemptedIds` suffix. This includes `mapPicklist` rejection before the lifecycle guard read/write, so `failedIds` does not prove a Dataverse HTTP write began or committed. Earlier saves remain applied, with no automatic retry or rollback. Route validation/authorization and the service's dedicated-target prechecks stay error-only. Complete/withdrew/released remain dedicated operations. Existing null/empty-string status clearing on open rows remains supported with closed-source protection; no new validation policy, schema or storage change is introduced.
- `pages/api/review-manager/review-due-extension.js` — dedicated accepted-row extension save/restore and retry seam. Freshly reads the suggestion/request, enforces after-original/no-maximum date semantics, requires the suggestion ETag, writes before notifying, and returns explicit partial success if the automatic confirmed-recipient email/calendar update fails.
- `pages/api/review-manager/render-emails.js` — read-only preview. It substitutes `SEND_TIME_TOKEN_PLACEHOLDER_JWT` through `buildSendTimeExternalUrlPlaceholder` and never calls `mintAndStore`; repeated/overlapping previews do not change `wmkf_externaltoken*` authority.
- `lib/services/reviewer-acceptance-drain.js` — **Merged PR #562 (`fcad0ad53`) and Production deployment succeeded 2026-10-31; migration 091 was applied before merge (Session 657 / `DEVELOPMENT_LOG.md`).** D46/D49 acceptance-job automatic materials release re-mints the token (`mintAndStore`, If-Match on the fresh row) and, only after a confirmed send, records `wmkf_materialssentat` / `materials_sent` through `recordDeliveredEmail`.
- `pages/api/review-manager/send-emails.js` — adapter `updateLifecycle`; materials sends retain the existing best-effort `wmkf_materialssentat` / `materials_sent` lifecycle update after dispatch. Thank-you sends write only `wmkf_thankyousentat`; they never set Complete/completion/eligibility, and retained `{{honorariumNote}}` tokens resolve to blank. **Send-time writer/authority (S404 v4):** `send-emails-service.js` extracts the final edited subject/body link, defense-in-depth verifies any real legacy/edited JWT, computes the unchanged per-recipient expiry, calls `mintAndStore`, and substitutes only the JWT path segment immediately before invoking Dynamics dispatch. Mint failures remain per-row `email_failed {code,error}` and do not stop healthy siblings.
- `pages/api/review-manager/close-review.js` — dedicated lead-PD/superuser human closeout. The service freshly requires selected + accepted + non-excluded + `review_received` + existing `wmkf_reviewreceivedat`; disposition-specific guards check opt-out/linkage. First closeout atomically writes status/completed-at/eligibility and bounded `wmkf_notes` under the fresh ETag; Not eligible requires a nonblank reason, while Eligible/Not applicable keep notes optional. Exact repeats are no-ops; corrections write only changed eligibility/notes fields. Track Reviewers no longer gives notes a dedicated table column or a separate write path; the closeout form preloads and owns the request-scoped note. The service never writes the linked honorarium request or payment authorization.
- `pages/api/review-manager/terminal-transition.js` — dedicated fresh-read/ETag service writes only `withdrew`, `released` or `did_not_submit` from accepted/materials-sent/under-review rows with no received/completed stamp. For `withdrew` and `did_not_submit`, it corrects accepted/declined response state and, like `released`, keeps a safely open linked honorarium and marks it `Withdrawn` (a paid/authorized/unexpected honorarium blocks the transition). For `released`, it requires the fixed sufficient-reviews reason, records the dated release and optional internal note, retains and marks a safely open honorarium `Withdrawn`, cancels acceptance follow-up, and only then sends optional reviewed thank-you copy. Generic `/reviewers` PATCH explicitly refuses both terminal values.
- `pages/api/review-manager/regenerate-token.js` — `mintAndStore` from `lib/external/token-lifecycle.js`; the production service derives expiry server-side from accepted state plus the effective reviewer due date, then sets `wmkf_externaltoken*` fields
- `pages/api/review-manager/revoke-token.js` — `revoke` from same; flips `wmkf_externaltokenrevoked`
- `pages/api/review-manager/manual-review-entry.js` — structured staff receipt sink; shared guard freshly rejects terminal/already-received/non-accepted rows and binds the complete parent/answer snapshot changeset to that authorizing ETag
- `pages/api/review-manager/mark-received-no-file.js` — partial/no-file staff receipt sink; the same shared guard and ETag protect both the bare parent PATCH and parent-plus-rating changeset
- `lib/services/review-upload.js` `writeReviewFiles` — shared staff/self-token file receipt sink; the same guard authorizes the pre-upload row, its ETag protects the later parent PATCH/changeset, and every attempt uploads into a unique `attempt_<uuid>` SharePoint subfolder whose exact path is persisted by the winner. A lost race cleans up only the losing attempt and excludes any item id visible in the winning persisted folder before deletion. After commit, the legacy `extendForPostSubmissionWindow` helper sets the stored token expiry to `now + 7 days` by default, an absolute assignment that can shorten a later stored expiry and does not alter the signed JWT expiry. This does not grant editing permission: the shared receipt guard rejects any later upload once the review is received.
- `pages/api/external/review/[token]/submit.js` — canonical structured external receipt sink; the verifier row (or the supported fresh missing-ETag fallback) passes the same shared guard and its ETag protects the atomic parent/answer changeset. The fallback selects `wmkf_reviewstatus`, so it cannot acquire a terminal row's fresh ETag blindly.
- `pages/api/external/review/[token]/context.js` — best-effort `wmkf_proposalfirstaccessed` stamp on first reviewer access (non-fatal on failure)
- `pages/api/cron/file-review-docx.js` — Production-active dedicated
  retention/repair sweep. **2026-10-29 (D44, PR #551, merge `caf318983`, Production-deployed 2026-10-29):** it files every cycle
  whose operations Grant Cycle Board Meeting Date is today or later (Pacific
  day) instead of one exact env cycle; per cycle it discovers exact-stamped rows newest-first, re-reads
  the row and ETag through
  `individual-file-service.js`, writes only the two existing pointer fields
  after create-only SharePoint reconciliation, and is not part of submission or
  thank-you delivery. Exact D26 activation and its no-document/pointer-mutation
  boundary are Production-proved; the former `1003223` test anomaly is now
  ineligible through `wmkf_selected=false`. Production maintenance run `70820`
  then naturally filed Manuel Müller's Request `1002959` review, creating the
  version `1.0`, 43,498-byte reviewer DOCX and matching complete Dataverse
  pointer without error.
- `scripts/backfill-review-docx-sharepoint.mjs` — source-built Wave 3 local
  operator entry point. Dry run is the default and writes a content-free
  manifest; `--execute` requires that reviewed manifest, exact source/population
  and Production Dataverse/SharePoint target agreement, the literal-on writer
  flag, enforcing target interlock, and a current
  `DATAVERSE_PROD_WRITE_ACK`. Artifacts are create-only; execution results use
  timestamped filenames. Dry-run-only `--exclude-test-request` records an
  owner-confirmed test request in the manifest; an unmatched exclusion blocks.
  The initial clean Production read-only run on 2026-09-03 reported 23 eligible
  rows, one visible test exclusion, and zero blockers. The exact approved
  Request `1002874` manifest later created one SharePoint file and Dataverse
  pointer pair; a fresh manifest now reports 22 eligible rows, the visible test
  exclusion, and zero blockers.
- `scripts/backfill-postgres-to-dataverse.js` — `suggestionAdapter.upsert` and `updateLifecycle` for Wave 2 backfill, preserving outreach/reminder timestamps

- **Test Request Factory (test Requests only).** Two writers create applicant-recommended rows (`wmkf_sources` = `applicant`, unselected, disposition Recommended, label "Applicant recommendation (test Request cast)", bound to a synthetic cast reviewer and a marked test Request), each through a write fence that admits only that row: the owner-run `--bind-reviewer` CLI (`lib/services/test-requests/cast-binding-runner.js`, one per run, journaled in `test_request_cast_bindings`), and **[BUILT 2026-12-04; merged 2026-12-04 (`7edeaca0b`), deployed; proven live 2026-12-05 by Request 1003700]** the form clone's `attach_people` step (`run-runner.js`), which writes one row per verified cast reviewer, up to five, with preallocated GUIDs fixed at reservation, journaled in `test_request_run_resources` and re-read by verify. Neither fills the Request's `wmkf_potentialreviewer1`–`5` slots (as intake step 1 does not).

## Cross-system

Postgres `reviewer_suggestions` had 337 rows at the historical S136 parity
probe. Migration `018_drop_reviewer_finder_postgres_tables.sql` dropped that
table on 2026-06-04; this Dataverse entity is the sole live suggestion ledger.

## Schema additions — DEPLOYED 2026-05-09 (S143 Stage 2a slice 1)

`wmkf_declinereason` (Memo, max 2000) — captures why a reviewer declined, replacing free-form `wmkf_notes` for that purpose. Deployed alongside the rest of the Stage 2a slice 1 additions (see the "Stage 2a slice 1 additions" section above for the full field list). The locked-S136 plan originally named two fields; `wmkf_responsereceivedat` turned out to already exist (R5 stress-test 2026-05-07), so only `wmkf_declinereason` was new.

## Schema additions — DEPLOYED 2026-06-21 (S275 reviewer-engagement)

`wmkf_respondremindersentat` (DateTime, DateAndTime/UserLocal) — Phase-3 fire-once marker for the per-reviewer respond-by reminder; separate from the review-due/follow-up marker (`wmkf_remindersentat`). **Mechanism implemented (S275), schedule paused (2026-09-01):** the `/api/cron/reviewer-reminders` respond sweep and the staff manual respond reminder can set it claim-before-send via If-Match; Re-invite clears it in the same write as the `emailSentAt` re-stamp. The route is absent from the Vercel cron registry under the token-incident hold. Manual reminders resumed after the production liveness remediation and D26 audit; automatic scheduling remains held. Provisioned in prod via `apply-dataverse-schema --target=prod --wave=7-reviewer-engagement --execute`; no Power Automate trigger. Schema spec: `lib/dataverse/schema/wave7-reviewer-engagement/wmkf_appreviewersuggestion-reviewer-engagement.json`. The per-request campaign-config half lives on `akoya_request`. The review-due reminder reuses `wmkf_remindersentat`, which limits ordinary duplication between automatic and manual sends, and now verifies the existing token without minting before that marker is claimed. `ReviewerManagePanel` no longer exposes the legacy generic follow-up composer; Track Reviewers and Reviews provide explicit row actions. If scheduling is restored, the known concurrency residual remains: the cron claims before send while the older manual followup path stamps after send, so a same-window manual followup or failed post-send stamp can still yield one extra nudge.

## Token lifecycle (live, per `project_external_reviewer_file_access.md`)

- **Mint expiry is per-recipient (reviewer-engagement Phase 2, S275; Wave 18 override-first extension live):** `computeReviewerTokenExpiry` (`lib/external/reviewer-token-ttl.js`) uses the effective review due instant at 23:59:59 UTC: accepted reviewers get +90 days and invitees/non-responders +2 days. If there is no sane future due date, expiry falls back to now +90 days. Link-bearing sends, respond-by reminder sends, `regenerate-token`, and `ensureToken` use the override-first effective date. Review-due reminders and ordinary follow-up/thank-you messages are link-free and do not mint or rotate token authority. An `ensureToken` request-read failure degrades to now +90 days. **Historical upload behavior:** after a successful upload, `extendForPostSubmissionWindow` sets stored expiry to now +7 days by default; this absolute assignment can shorten a later stored expiry and does not change JWT expiry. The shared receipt guard prevents permission to write after receipt.
- Token authority is **event-driven**: link-bearing sends mint latest-link-wins authority, explicit recovery can replace it, and revocation invalidates it. The legacy post-upload stored-expiry assignment does not extend the signed JWT and does not confer edit permission.
- `wmkf_reviewbloburl` retains historical Vercel Blob URLs for legacy rows but the active write target is `wmkf_reviewsharepointfolder` (Vercel Blob retired 2026-05-03 via commit `2277d23`).

## Migration disposition (post-W3-W6 cutover 2026-05-12)

**Cutover complete.** This entity is the live source of truth for reviewer
suggestions; Postgres `reviewer_suggestions` was dropped on 2026-06-04, so old
drain/orphan cleanup instructions are historical only. ~~Review Manager
`grant_cycles` Postgres dependency~~ **RESOLVED (verified 2026-05-18, S164):**
Review Manager reads grant cycles from Dataverse via
`lib/services/grant-cycles-dataverse`; no Postgres `grant_cycles` dependency
remains in `pages/api/review-manager/*`. See
`docs/REVIEWER_POSTGRES_TO_DATAVERSE_PLAN.md` for the migration log.
