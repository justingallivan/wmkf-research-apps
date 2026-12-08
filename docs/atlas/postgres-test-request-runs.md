---
title: Test Request Factory Run Ledger
domain: test-request-factory
kind: atlas
status: active
summary: "Durable test Request ledger, written by the owner-run CLI and, since 2026-10-02, by the deployed admin form in Production. Current copy: managed Neon ledgers (054 + 058 + 094 + 098 verified 2026-11-14; operational data loaded 2026-09-30) behind a tracked host registry and schema fingerprint check. Shared Production app DB has 054 + 058 + 094 tables and the 098 function (empty; never the ledger; 094 added 2026-11-03, 098 on 2026-11-14); Preview unverified."
canonical: false
cataloged: 2026-09-23
last_verified: 2026-11-14
owner: product-engineering
related:
  - docs/plans/TEST_REQUEST_FACTORY_DESIGN_2026-09-19.md
  - lib/db/migrations/054_test_request_runs.sql
  - lib/db/migrations/058_test_request_cast_slot_bindings.sql
  - lib/db/migrations/098_test_request_j27_file_names.sql
  - lib/db/migrations/099_test_request_narrative_bibliography.sql
  - lib/services/test-requests/foundation-transition.js
  - docs/plans/TEST_REQUEST_FACTORY_PRODUCTION_PLAN_2026-09-27.md
---

# Atlas: Test Request Factory Postgres ledger

Tables: `test_request_runs`, `test_request_run_resources`,
`test_request_run_reviewer_assignments`, `test_request_status_changes`,
`test_request_cast_members`, `test_request_cast_bindings`,
`test_request_cast_slot_bindings`, and `test_request_readiness_finalizations`.
[VERIFIED 2026-11-03 via the ledger migration runner and fingerprint check]
Migration 094 is applied to both managed ledgers (`ledger_prod` and `ledger`).
[VERIFIED 2026-11-03 via read-only `schema_migrations` and `to_regclass` readback]
It is also applied to the shared Production app database (owner-run
`node scripts/apply-migrations.js`, tracker `applied_at`
2026-11-03T23:18:49Z), keeping the existing convention that the app database
carries the Factory ledger tables (as with 054 and 058) as empty schema, never
as the ledger. The app runner `scripts/apply-migrations.js` applies every
numbered migration, ledger-only ones included; the "Operational Factory
ledger only" header in the 094 SQL describes where its data lives, not which
databases receive the schema. The SQL file is left unchanged because the
ledger runner checks migration-file checksums (Codex, 2026-11-03).

**[APPLIED 2026-11-14, owner-run; code merged as `3e382029a`]** [VERIFIED via
owner-run `ledger:apply` output (`[apply ok] 098`, `1 applied`) on `ledger` and
`ledger_prod`, owner-run `apply-migrations.js` on the Production app database
(`1 applied, 95 skipped, 96 total`), then `check:factory-ledger`: both ledgers
match the 054+058+094+098 fingerprint] Migration 098 (`098_test_request_j27_file_names.sql`) replaces
`test_request_receipt_ok` so receipts also accept the `Submission-Documents`
folder and the `Project-Narrative_<n>.pdf` and `Bibliography_<n>.pdf` names
(J27 Factory file destinations; runbook "Prepared J27 reviewer fixtures"). It
only widens the validator, so stored rows still pass. The schema guard
(`lib/db/ledger-guard.js`) refuses a DIFFERING function body, so the Factory
pauses between applying 098 and deploying the matching code, in either order
(as with 094). The JS mirror is
`run-ledger.js` `SUBFOLDER`/`FILENAME`; the fresh-install copy is
`scripts/setup-database.js`. The tracked fingerprint changes only in that
function's body hash [VERIFIED via a disposable local PostgreSQL 16 and
`check:factory-ledger` against both managed ledgers before 098, which reported
the pre-098 hash `f2d697a6`]. Release order used: owner-run `ledger:apply` on
both managed ledgers and `apply-migrations.js` on the Production app database,
then the merge.

**[APPLIED 2026-11-15, owner-run; code merged to `main` (`c7ebedc1f`, `6a3c2f20c`; verified 2026-11-20)]** [VERIFIED via owner-run `ledger:apply` output (`[apply ok] 099`, `1 applied`) on `ledger_prod` and `ledger`, owner-run `apply-migrations.js` on the Production app database (`1 applied, 96 skipped, 97 total`), then `check:factory-ledger` on the branch: both ledgers match the 054+058+094+098+099 fingerprint] Migration 099
(`099_test_request_narrative_bibliography.sql`) replaces `test_request_receipt_ok`
again, adding only the `Narrative-Bibliography_<n>.pdf` name (the `AI Materials`
folder was already accepted): a J27 Factory run also builds the combined
narrative-plus-bibliography PDF (alignment log D60; runbook "Prepared J27
reviewer fixtures"). Same mirrors and the same guard pause as 098. The tracked
fingerprint changes only in that function's body hash, now `d290103f`
[VERIFIED via a disposable local PostgreSQL 17 scratch schema, 2026-11-15; the
pg ledger and runner suites pass on 099]. Release order: owner-run
`ledger:apply` on both managed ledgers and `apply-migrations.js` on the
Production app database, then the merge. Until the merge, `main` and other
checkouts' `check:factory-ledger` is red, and the deployed Factory form pauses on
the ledger guard.

**[BUILT 2026-12-03; applied to both ledgers and the Production app database and merged 2026-12-04 (`7edeaca0b`), deployed; proven live 2026-12-05 by Request 1003700, managed-ledger/ledger_prod]**
Migration 119 (`119_test_request_j27_intake_files.sql`) replaces
`test_request_receipt_ok` again, adding only the J27 intake names a clone of a
J27 intake request writes (runbook "Prepared J27 reviewer fixtures", 2026-12-03):
`TEST_Staff-Version_<n>.pdf` (at the bare request folder, already accepted),
`Biosketches_<n>.pdf`, `Other-Support_<n>.pdf`, `Collaboration-Letters_<n>.pdf`
and `Graphical-Abstract_<n>.(png|jpg|jpeg)`. A built reviewer copy uses the
already-accepted `Proposal_<n>.pdf`. It only widens the validator. Same mirrors
(`run-ledger.js` `FILENAME`, `scripts/setup-database.js`) and the same guard
pause as 098 and 099. The tracked fingerprint changes only in that function's
body hash, now `365e8a24` [VERIFIED via the local `wmkf-ledger-pg` scratch
database, 2026-12-03; the pg ledger, runner and fingerprint suites pass on 119].
Release order: owner-run `ledger:apply` on both managed ledgers and
`apply-migrations.js` on the Production app database, then the merge.

**[BUILT 2026-12-04; applied to both ledgers and the Production app database and merged 2026-12-04 (`7edeaca0b`), deployed; proven live 2026-12-05 by Request 1003700, managed-ledger/ledger_prod]**
Migration 120 (`120_test_request_clone_people.sql`) supports the people a form
clone of a J27 request gets (owner, 2026-12-04; runbook "Clone people"). It
replaces `test_request_receipt_ok` with 119's body plus one GUID key,
`requestPersonId`; adds four cast roles `suggested_reviewer_2` to
`suggested_reviewer_5` (still one member per role per environment, and every
`suggested_reviewer%` role is a `wmkf_potentialreviewers` person, every other
role a contact); adds the `attach_people` step to both step enums; and adds the
`dataverse_request_person` resource kind. Every statement is idempotent (DROP
IF EXISTS, then ADD). `scripts/setup-database.js` V55 carries the new function
body and appends the same ALTERs; 054's CREATE TABLE text is unchanged. The
tracked fingerprint changes in those four constraints and the function body
hash, now `db20372a` [VERIFIED via the local `wmkf-ledger-pg` scratch database,
2026-12-04; the pg ledger, runner and fingerprint suites pass on 120]. Same
guard pause as 119; release order as 119, after it.

**Where the ledger lives (2026-09-30, S553; `docs/plans/TEST_REQUEST_LEDGER_PORTABILITY_PLAN_2026-09-30.md`).** The operational ledger for production test Requests has lived only in `ledger_prod` inside the `wmkf-ledger-pg` Docker container on the owner's home Mac (sandbox counterpart `ledger`), hand-built and never dumped [VERIFIED S553: the office Mac holds no `ledger_prod`]. Owner decision D1 moved it to Neon project `wmkf-factory-ledger` (Vercel Marketplace, connected to no Vercel project, us-east-1), databases `ledger_prod` and `ledger`, with 054 + 058 applied and the local tracker `ledger_schema_migrations` recording 054; the home-Mac operational data was loaded into both on 2026-09-30 and the managed ledger is now the current copy [VERIFIED via `docs/plans/evidence/test-request-factory/ledger-snapshot-2026-09-30.md`]. Merged in PR #374: `lib/db/ledger-registry.js` is the tracked host allowlist the CLI's `requireLedgerUrl(target)` enforces (managed host requires `ledger_prod` for `--target=production`, `ledger` otherwise; the app's `POSTGRES_URL` is always refused), `lib/db/ledger-schema.js` + `lib/db/ledger-schema-fingerprint.json` are the structural schema check every ledger-driven CLI mode runs first (`check:factory-ledger` gate, `--ledger-check`), and `scripts/apply-ledger-migrations.js` is the ledger's own migration runner. Connection strings are `.env.local` variables for the CLI; since 2026-10-02 the production URL is also a hand-set Vercel Production variable for the admin form (`docs/CREDENTIALS_RUNBOOK.md`; see *Second writer: the deployed admin form*).

**[VERIFIED via source, 2026-09-29]** Migration 054 and its fresh-install
mirror (scripts/setup-database.js, V55) define the durable run ledger for
the Test Request Factory's "basic clone" stage
(docs/plans/TEST_REQUEST_FACTORY_DESIGN_2026-09-19.md, "Operation contract
and recovery" and the "3. Basic clone" build-stage row). The owner-run record
names the local `ledger_prod` as the ledger for the production cast creation
[VERIFIED via `docs/plans/TEST_REQUEST_FACTORY_CAST_AND_STATUS_PLAN_2026-09-28.md`,
*Order* 4]. For the first cast-bound clone (run `e33fa857`, Request 1003303)
and its `--bind-reviewer`, *Order* 5 does not name the ledger. The CLI
structurally requires an operator-supplied `TEST_REQUEST_LEDGER_URL` for those
modes and refuses one that is unset, equals a shared `POSTGRES_URL*` /
`DATABASE_URL` value, or names a neon.tech host [VERIFIED via
`scripts/rehearse-test-request-sandbox.mjs:750-760,1283-1341`]. That rules out
the configured shared URLs and neon.tech hosts, but does not independently
prove the supplied URL is local or which database was used; the
exact owner-run target for that clone and binding is unverified (no direct
record) [ASSUMED unknown].
Migration 054 is applied to the shared Production Postgres (2026-09-26 06:54Z,
`applied_by` `codex-feature-request-2026-09-26`) [VERIFIED via an owner-run
read-only `schema_migrations` query, S552], but from `codex/feature-request`, whose
last committed 054 at that time was `af65a24bd` (2026-09-24), before the cast tables; the
installed shape was not read. Preview's database is unverified. Existing
shared databases use `node scripts/apply-migrations.js`; the owner retains
control of any shared-database application. The local ledgers took 054 and
its in-place amendments by owner-run `psql` (cast plan, *Order* 1 and 4), and
the B4 plan forbids pointing that runner at them (cast plan, *Order* 6, §6).

## Contract

- **Writer:** `lib/services/test-requests/run-ledger.js` (`createRunLedger`),
  called by the bounded resumable runner
  `lib/services/test-requests/run-runner.js` (`advanceRun`, one step per
  call) through the CLI modes `--reserve` / `--advance` / `--run-inspect`
  (and the production `--set-status` / `--status-recheck` / `--status-abandon`, `--create-cast` /
  `--bind-reviewer` and `--run-recheck` modes, which use the same ledger URL
  check [VERIFIED via `scripts/rehearse-test-request-sandbox.mjs:1283-1341`])
  of `scripts/rehearse-test-request-sandbox.mjs`, which connect only to
  the operator-supplied `TEST_REQUEST_LEDGER_URL` (refused when unset, outside the tracked host registry, or equal to any shared `POSTGRES_URL*` / `DATABASE_URL` value). The deployed admin routes also call the ledger through `admin-run-service.js` (see Second writer below); no new worker is introduced by prepared readiness.
- **Reader:** the same run-ledger store (`getRun`, `listRunResources`,
  `listRuns`) and the deployed admin Test Requests panel for actor-scoped list/detail, clone advancement and status operations. Retirement remains deferred.
- **Cleanup:** none yet. Retirement (`status = 'retiring' → 'retired'`) is a
  planned admin action (design-doc stage 5); no automatic row deletion
  exists or is planned — the ledger is a durable audit trail of clone runs,
  not a transient queue.
- **Privacy:** the schema and the store enforce the design doc's rule that
  the ledger never carries credentials, bearer links, document bodies,
  purpose text, create request bodies, or bundle contents. Only identities
  (source/destination request, location, app-user, organization, Graph
  site/drive GUIDs; the run's own `run_id`), hashes/digests (`bundle_sha256`,
  `copy_policy_digest`, `plan_digest`, `create_body_sha256`, and per-resource
  provenance hashes inside `source_provenance`/`readback` JSONB), sizes,
  timestamps, and structured error codes are stored. `last_error`,
  `needs_attention_reason` and resource `error` never hold upstream message
  text: `ledgerReasonOrThrow` accepts only a member of the finite exported `LEDGER_REASON_CODES` set (or an
  Error, which `describeLedgerError` reduces to an internal code or a
  classification such as `upstream_http (http 401)`, `timeout`, `network`,
  `unknown_error`) and rejects prose. Full messages belong in the operator's
  private receipt or log, never in Postgres. Every JSONB write
  (`planned_identity`, `source_provenance`, `readback`) is validated by
  `assertLedgerReceipt` BEFORE any SQL: an allowlist of receipt keys
  (`LEDGER_RECEIPT_KEYS`: identities, hashes, sizes, statuses, timestamps),
  flat objects only, bounded string lengths, no URLs, line breaks or
  credential-shaped values (recognized token prefixes are rejected
  outright), SHA-256 shape for `*Hash`, digits for `requestNumber`, and
  exact Microsoft Graph shapes for site, drive and item identifiers. The
  same grammars are CHECK constraints in migration 054 for every text
  column, and the SQL function `test_request_receipt_ok(jsonb)` applies
  the receipt allowlist and per-key grammars to `planned_identity`,
  `source_provenance` and `readback`, so a writer that bypasses the JS
  validators cannot store a URL, token, body or prose in any column. Unknown keys and unsafe values are rejected with
  `400 test_request_ledger_unsafe_value`, never redacted, so a Dataverse
  response body, purpose text or Graph download URL cannot land in the
  ledger. `ready` additionally requires `destination_request_number`
  (validator in `markReady` plus the `test_request_runs_ready_request_number`
  CHECK). The live PostgreSQL suite is a required CI job
  (`.github/workflows/test.yml` `ledger-postgres`, fails rather than skips).
- **Text columns:** `current_step` and resource `step` accept only members
  of `LEDGER_STEPS`; resource kind/system/outcome are checked against their
  enums before SQL; every text column written by `reserveRun` is validated
  by `assertReservePlan` (bounded identifiers, hostnames, digests, dates and
  `test_label` derived server-side from validated fields, `idempotency_key` stored as the SHA-256 of the caller's key, and `actor_id` an authenticated principal GUID or a `cli:` digest of the OS username). No column stores caller-typed text.
- **Trust:** `test_request_runs` is keyed by a caller-supplied
  `(actor_id, idempotency_key)` unique pair so a retried confirm cannot
  create a second run or a second destination GUID (see
  `reserveRun` in run-ledger.js: `INSERT ... ON CONFLICT DO NOTHING` followed
  by a `SELECT` inside the same transaction, so the first-reserved row's
  `destination_request_id`/`destination_location_id` always wins on retry).
  Every subsequent mutation is fenced by `lease_token` + `lease_generation`
  (+ `version` + `locked_until` on step/status writes), matching the
  convention in `lib/services/scheduled-email-store.js`. A run-row fence
  miss returns `null`; a resource-journal write whose run-row fence fails
  throws `409 test_request_run_fenced` (lease expiry judged by the database
  clock). `needs_attention` runs are re-claimable: `advanceStep` (which may
  only set `creating`) and `markReady` clear `needs_attention_reason`, and
  `markReady` and `markNeedsAttention` both clear `lease_token`/`locked_until`
  so Resume is never held to lease expiry (a worker's stale token is then a
  fence miss and it must re-claim). `advanceStep` may record the
  server-assigned `destination_request_number` as soon as it is read back,
  so a run that stalls after Create keeps the number on the run row. The `completed_at`
  CHECK requires it for `ready`, forbids it before `ready`, and admits
  either for `retiring`/`retired` (reachable from `ready` or
  `needs_attention`).
- **Authority:** Dataverse remains the request and document-registry
  authority; SharePoint remains file authority. This ledger never becomes a
  second source of truth for either — `destination_request_number` is a
  server-assigned readback recorded for display/lookup convenience, not a
  value the ledger originates.
- **Production Foundation baseline (MVP item 5, 2026-09-28):** a production
  `basic` run journals one `foundation_transition` resource at
  `fence_source`, before the create: digests of the Foundation account's
  protected projection, its Tax Status/BMF 509 pair, its four non-audited
  GuideStar columns and its Contacts' versions (`foundationProjectionSha256`,
  `foundationGoverifyResultSha256`, `foundationGuidestarSha256`,
  `foundationContactsSha256`), the pre-run `akoya_countofrequests` (`count`),
  the two GoVerify timestamps and `capturedAt`. No other account value is
  stored. `verify` evaluates the account against it
  (`lib/services/test-requests/foundation-transition.js`) and, on a pass,
  journals a second `foundation_transition` row at `verify` whose `outcome`
  is `refreshed` or `not_refreshed`. Sandbox runs write neither row. The
  read-only CLI mode `--target=production --run-recheck=<runId>` re-reads the
  account and evaluates it against the same baseline (no ledger write).
  The protected projection digest remains unchanged and stores no account
  values. A narrowly bounded GoVerify PDF transition requires substituting
  only that field to reproduce the original whole-projection digest. By default
  the substituted value is null. Deployed 2026-11-03 owner CLI assistance
  (`--previous-goverify-pdf-file=<absolute private file>`) can instead supply
  the exact prior generated URL, whose valid filename timestamp must predate
  capture. The current generated URL must match the tracked host/site/path and
  have a valid timestamp inside the run window; the GoVerify trigger must move
  within its existing window. No fallback to null follows a wrong supplied value.
  The baseline is never changed and neither URL enters the ledger. All other
  account, contact, result and rollup checks remain mandatory. The admin form
  supplies no such evidence, so its recheck may still refuse these replacements.
  **[Built 2026-12-04; merged 2026-12-04 (`c658521ae`), deployed; first later run, Request 1003700, passed verify]** Baseline
  version 2: every new run journals the same resource with `kind`
  `foundation_transition_v2` (no schema change; the receipt grammar accepts it).
  Its projection digest reads the GoVerify PDF link as "generated" (any link in
  a tracked generated shape on the vendor's GoVerify library:
  `GOverify_<32 hex>/GOverifyUpdate_<timestamp>.pdf` or
  `GOverify_<32 hex>/GOverify_<32 hex>.pdf`) or as "raw" with the value. Each
  refresh writes a new folder (Production: `GOverify_5F4B…` on 2026-11-14,
  `GOverify_BAF1…` on 2026-12-04, run `2d72cf2c-c1ea-5e82-999b-cbdab63003ba`,
  Request 1003680), so the folder is not pinned. A vendor refresh that swaps
  one generated link for another passes with no prior-link evidence; a first
  generated link needs the trigger to move inside the run window and, for a
  dated name, a date inside it; any other change (a cleared link, another host
  or path, a query, or a typed value) still fails. What it gives up: a swap of
  one generated link for another, in any folder, passes without proof that the
  trigger fired. Detecting that would need a new receipt key (a migration).
  The prior-PDF CLI evidence above only ever worked for dated names. Version 1 runs keep the rule
  above, and a repeated `fence_source` re-captures in the recorded version.

## Second writer: the deployed admin form (2026-10-02)

**[VERIFIED via `lib/services/test-requests/admin-run-service.js`, `lib/services/test-requests/factory-artifact-store.js`, `pages/api/cron/maintenance.js`, `vercel env ls production` (names only) and owner-run `--run-inspect`, 2026-10-02]**

- **Writer:** `createAdminRunService` (`lib/services/test-requests/admin-run-service.js`), behind the eight superuser routes under `pages/api/admin/test-requests/runs/`. It calls the same `createRunLedger`, `advanceRun` and status runner as the CLI: `confirmRun` reserves a run, `advance` advances one step per request, `changeStatus` / `statusRecheck` journal status changes. Recipe: `basic` only.
- **Which ledger:** the deployment picks the target (`targetFromDeployment`): Vercel Production opens `ledger_prod` through `TEST_REQUEST_LEDGER_URL`; any other deployment opens `ledger` through `TEST_REQUEST_SANDBOX_LEDGER_URL` and never falls back to the production variable (`ledgerUrlFor`). Both go through `requireLedgerUrl`, so the registry and the "never the app database" rule apply unchanged. Production holds only the production URL. Preview holds neither as a standing variable; the 2026-10-02 rehearsal set the sandbox URL branch-scoped and removed it.
- **Actor:** `admin:<UUIDv5 of the staff profile>`; a run is visible only to the actor that reserved it. A CLI run reserved under a different actor (`cli:<digest>` by default, or `user:<guid>`) is not listed by the form. The CLI's `--advance` takes the manifest and bundle as local files (`--manifest`, `--bundle`), so advancing a form run from the CLI needs them downloaded first (below).
- **Grant Cycle (meeting-date retirement step 5; PR #556, deployed 2026-10-30):** the source lookup returns the destination calendar's J/D rows (`listDestinationGrantCycles`, read through the target client) and the source's own linked code as the default; Confirm takes a `cycleCode`, resolves that row in the destination (`resolveDestinationGrantCycle`) and writes the run's `fiscal_year` ("December 2026") and `meeting_date` from the row's Board date. The row id and code are not ledger columns (no migration): they live in the manifest's `values` and the create body's `wmkf_GrantCycle@odata.bind`, which `create_body_sha256` pins. A run reserved before this change has no cycle in its manifest; its clone is unlinked, so the IA and review steps that read the clone's cycle refuse it.
- **Switch:** `TEST_REQUEST_FACTORY_FORM=on` gates source lookup, Confirm, advance, status change and status recheck (`requireWritable`); list, detail, artifacts, Foundation recheck and status options are not gated. On in Production since 2026-10-02.
- **Historical 2026-10-02 form-run checkpoint (not a current census):** `20407283-c279-5e0c-b396-210ad6842482` (Request 1003308, `needs_attention`, `file_journal_unverified`, not resumable) and `a5161f47-7b02-5ad3-8f20-3f645ec3c254` (Request 1003310, `ready`, one status change).

### Factory artifact Blob store

- **Store:** private Vercel Blob store `wmkf-factory-private` (`store_I7EbkXANJL0zeaby`), token `FACTORY_BLOB_RW_TOKEN` (Production only). The ledger holds no source text; the form keeps the source bundle and the run manifest here.
- **Factory source bundle v5 (2026-10-03):** [DEPLOYED via PR #425 (`14e90a4`); the later prepared J27 clone and reviewer rehearsal passed on 2026-11-03, linked below.] The private bundle includes the source Request's applicant `wmkf_abstract` for ordinary basic clones. The compiler copies it to the new Request and source fencing/readback verify it; only bundle/body digests enter the ledger. This does not include `wmkf_abstractformatted` or `wmkf_abstractapproved`. Separately, the owner-authorized abstract-only repair of Request 1003303 returned HTTP 204 and its exact 2,476-character readback matched the pinned source; receipt: `/tmp/factory-abstract-repair-receipt.json`.
- **Pathnames** (minted only by `factory-artifact-store.js`): `<target>/drafts/<actorId>/<draftId>/bundle.json` at source lookup; `<target>/runs/<runId>/{bundle,manifest}.json` at Confirm, written create-only before the ledger row is reserved.
- **Reader:** `advance` (manifest, and the bundle checked against the run's `bundleSha256`), the artifacts route, and the owner-run `scripts/factory-artifacts-download.mjs`.
- **Deletion:** only `sweepFactoryArtifacts`, run by the daily maintenance cron (`pages/api/cron/maintenance.js`), and only when both `TEST_REQUEST_LEDGER_URL` and `FACTORY_BLOB_RW_TOKEN` are set, which is now true in Production. It deletes drafts older than 6 hours; a run's two objects when its ledger row is `ready` (except a prepared J27+ run, kept until its readiness journal reads `complete` or for at most 30 days [DEPLOYED 2bdf62b5d]; the rule keys only on that journal status, so on branch `claude/factory-ready-default`, not on `main`, where readiness completes at the landing phase, the files become sweepable then: later phase changes need no manifest); and objects with no ledger row once all are older than 24 hours. It never deletes for a `prepared`, `creating` or `needs_attention` run, so the artifacts of a parked run (today: `20407283`) stay until someone removes them by hand. Caps: 1,000 objects scanned per prefix and 200 deletions per sweep. Aggregate execution observed in the 2026-10-03 03:00 UTC daily maintenance record: 4 deleted, 2 kept, no errors or truncation. Exact object identities were not independently verified; see `docs/audits/OPEN_ITEMS_FOLLOWUP_2026-10-03.md`.
- **Consequence:** once a `ready` run's artifacts are swept, its manifest and bundle exist nowhere unless the owner downloaded them first.

## `test_request_run_reviewer_assignments` (slice 6c-i, D-R2 owner decision, 2026-09-25)

**[VERIFIED via lib/db/migrations/054_test_request_runs.sql and lib/services/test-requests/run-ledger.js, 2026-09-25]**
A third table, added in place to migration 054 (and its
`scripts/setup-database.js` V55 mirror): one row per reviewer assignment
reserved for a `reviews` recipe run (`run_id`, `sequence`,
`source_person_id`, `destination_person_id`, `reused`, `address`,
`address_sha256`, `created_at`). `sequence` is unique per run;
`source_person_id` and `address` are each unique per run.

- **The one sanctioned exception:** `address` is plain text — the ONE
  column in this ledger that is not a finite grammar or a digest. Decision 4
  makes the per-run address assignment the recipient-confinement authority,
  and D-R2 accepted this exception rather than dropping the address
  entirely; every other surface (JSONB receipts, `needs_attention_reason`,
  `--run-inspect` output) carries only `address_sha256`.
- **Writer:** `createRunLedger(db).reserveRun` writes every assignment row
  in the same transaction as the run reservation, only on the very first
  reservation of a given `(actor_id, idempotency_key)` (`created === true`);
  there is no UPDATE path anywhere in run-ledger.js, so a row is immutable
  once written. `assertReviewerAssignments` (private to run-ledger.js)
  validates before any SQL: non-empty when `recipeSeedsReviewers(recipe)` is
  true (`reviews` and every later cumulative recipe — slice 4a,
  `lib/services/test-requests/recipe-capabilities.js`), none otherwise, no
  two assignments sharing a source reviewer or a normalized
  (trim+lowercase) address. The CLI's `--reserve --recipe=reviews` is the only
  caller today; each bundle reviewer's address comes from its
  `--reviewer-address=<sourcePersonGuid>=<address>` flag, else its synthetic
  bundle address, else the local `TEST_REQUEST_DEFAULT_REVIEWER_ADDRESS` base
  plus-tagged per source reviewer. An address already naming an owned
  synthetic person bound to the same source reuses it (`reused: true`);
  otherwise a fresh destination GUID is preallocated. It binds the sorted address digests plus the assignment
  count into the reservation's `plan_digest`, so a same-key retry naming
  different addresses conflicts (`409 test_request_run_conflict`) instead of
  silently reusing the first reservation's assignments.
- **Reader:** `listRunReviewerAssignments(runId)`, used by
  `--run-inspect`. Its SELECT list never names the `address` column, only
  `address_sha256` — the redaction contract is structural (nothing to scrub)
  rather than a post-hoc scrub of a fetched value.
- **Resolving an address to an existing synthetic person** (the `reused:
  true` reuse path, provenance checks, and the seeder that actually creates
  the Dataverse rows) is 6c-ii, not built yet; this slice is the
  ledger/runner/CLI/migration dimension only. The four Reviews-only ledger
  steps (`seed_reviewers`, `copy_review_file`, `seed_review_answers`,
  `verify_reviews`) stop cleanly with `needs_attention` /
  `recipe_step_not_built` until then.

## Recipe tokens (slice 4a, 2026-09-26)

**[VERIFIED via source, 2026-09-26]** `test_request_runs.recipe`'s CHECK
(migration 054 and its `scripts/setup-database.js` mirror) and
`LEDGER_RECIPES` (now defined in
`lib/services/test-requests/recipe-capabilities.js`, re-exported unchanged
from `run-ledger.js`) both accept three additional cumulative tokens:
`pre_site_visit`, `final_writeup`, `site_visit_materials` (recipes 4, 5 and 3
of the Recipes 3-5 plan, in that build order). `LEDGER_RECIPES` is ordered
(`basic`, `initial_assessment`, `reviews`, `pre_site_visit`,
`final_writeup`, `site_visit_materials`); `recipeSeedsReviewers(recipe)` and
`recipeSeedsPreSite(recipe)` (same module) are rank-based capability
predicates over that order, replacing every `recipe === 'reviews'` /
`!== 'reviews'` comparison across the Factory. Both throw on an
unrecognized recipe.

**The ledger's own enum accepts these three tokens; `RECIPE_STEP_ORDER`
(`lib/services/test-requests/run-runner.js`) does NOT yet have an entry for
`final_writeup`/`site_visit_materials`** (built in 5/3). `pre_site_visit`
gained its step order in slice 4b (below). `stepOrderForRecipe`/`nextStepFor`
fail closed (throw) on a recipe with no step order, so the CLI's `--recipe`
validation (`scripts/rehearse-test-request-sandbox.mjs`) accepts only a
recipe that BOTH is in `LEDGER_RECIPES` AND has a `RECIPE_STEP_ORDER` entry,
refusing `final_writeup`/`site_visit_materials` before any Dataverse read or
ledger write, not merely before their (not-yet-built) steps run.

## Recipe 4 — `pre_site_visit` (slice 4b, 2026-09-26)

**[VERIFIED via source]** `RECIPE_STEP_ORDER.pre_site_visit` is the `reviews`
order plus four new steps: `seed_presite_ai_run`, `seed_presite_draft`,
`render_presite`, `verify_presite` (`run-runner.js`). `verify_reviews`
advances rather than marks ready for this recipe (its own
`nextStepFor(...) === null ? markReady : advance` branch, built in 4a);
`verify_presite` is the recipe's only `markReady`.

New ledger dimension additions (migration 054, edited in place, and its
`scripts/setup-database.js` mirror stay byte-parallel):
- `LEDGER_STEPS`: the four steps above.
- `LEDGER_RESOURCE_KINDS`: `dataverse_ai_run` (the stub `wmkf_ai_run` bound at
  `seed_presite_ai_run`; `seed_presite_draft`'s registry row reuses the
  existing `dataverse_request_document` kind). `render_presite` (Opus round
  1 P2a fix) also journals its own `dataverse_request_document`-kind
  resource marking the step's own start (journal-before-write), keyed by
  `step: 'render_presite'` so it never collides with `seed_presite_draft`'s
  same-kind resource in `summarizePresiteResources` (CLI), which filters by
  `step` in addition to `resourceKind`.
- `LEDGER_REASON_CODES`: `presite_claim_lost`, `presite_pointer_mismatch`,
  `presite_upload_ambiguous`, `presite_snapshot_stale`,
  `presite_verification_failed`, `presite_promotion_uncharacterized`,
  `presite_ai_run_ambiguous`.
- `LEDGER_RECEIPT_KEYS` (`KEY_RULES`/`NUMERIC_KEYS`): `promptId`,
  `confirmedRunId` (GUID — the stub AI-run id re-asserted by
  `stepSeedPresiteAiRun`'s I3 exact-id recovery; a distinct key from `runId`
  because a resource can carry both, planned vs. confirmed),
  `inputFingerprint`/`renderInputFingerprint` (HEX64), `promptVersion`
  (numeric) — the `test_request_receipt_ok` SQL function's own enumerated
  grammar carries the same additions. [VERIFIED via
  lib/services/test-requests/run-ledger.js KEY_RULES and
  lib/db/migrations/054_test_request_runs.sql:53 / scripts/setup-database.js:1248,
  slice 4b follow-up 2026-09-26 — `confirmedRunId` was missing from all three
  before this pass, which would have rejected every real recovery/confirm
  write as an unsafe ledger value.]

`lib/services/test-requests/presite-sandbox-deps.js` is the sandbox-bound
dependency seam (mirrors `ia-sandbox-deps.js`/`reviews-sandbox-deps.js`;
exempt from `check:dataverse-access-layer` by name): `createPresiteSandboxDeps`
builds the COMPLETE, sandbox-bound dependency object for
`generatePreSiteVisitArtifact` (`lib/services/pre-site-visit/artifact-
service.js`) and `createPresiteInputDeps` the matching object for
`loadPreSiteVisitInputs` (`proposal-core-service.js`) — every key either
sandbox-bound or a throwing sentinel (`runProposalCore`, `getBuckets`,
`getExecutorBudget`, `runPrompt`), never a production `DEFAULT_DEPENDENCIES`
fallback. Owner decision P2 (design doc): the draft is copied from the
source bundle's `preSiteVisit` section, never regenerated, so a correctly
seeded row (FAILED, a factory-owned `wmkf_lasterrorcode` outside
`UNCHANGED_RETRY_BLOCKED_CODES`, the stub run bound) never reaches
`runProposalCore`. `--reserve --recipe=pre_site_visit` requires a bundle v5
`preSiteVisit` section (`assertBundleHasPreSiteSectionForRecipe`,
`source-bundle.js`), refused before any Dataverse read; reviewer-address
requirements are unchanged (`recipeSeedsReviewers(pre_site_visit)` is already
true by rank). `getCoPIs`/roster `blockers` are simplified to an empty,
deterministic result for the sandbox clone (documented in
`presite-sandbox-deps.js`) — this narrows the rendered Personnel roster and
referee diagnostics relative to a real staff generation, `[ASSUMED]`
acceptable for the sandbox rehearsal phase; revisit before any live-proof
claim about rendered content fidelity.

## `test_request_status_changes` (status setter, 2026-09-28)

**[VERIFIED via lib/db/migrations/054_test_request_runs.sql and lib/services/test-requests/run-ledger.js, 2026-09-28]**
A fourth table, added in place to migration 054 (and its `scripts/setup-database.js` V55 mirror): one row per Phase I or Phase II Status change the Factory makes on a ready production test Request (`docs/plans/TEST_REQUEST_FACTORY_CAST_AND_STATUS_PLAN_2026-09-28.md`, slice C).

- **Columns:** `change_id` (a GUID minted by the runner), `run_id`, per-run `sequence`, `field` (`wmkf_phaseistatus` or `wmkf_phaseiistatus`), `option_before`, `option_after`, `etag_before` (the row version the PATCH's `If-Match` carried), `status` (`planned` → `dispatched` → `applied` → `complete`, or `needs_attention`), `rerun`, `dispatched_at`, `effects` (a receipt under `test_request_receipt_ok`: effect IDs, a digest of the Request Status readback, counts), `error` (sanitized), timestamps.
- **Writer:** `createRunLedger(db)` `planStatusChange`, `markStatusChangeDispatched`, `markStatusChangeApplied`, `completeStatusChange`, `markStatusChangeNeedsAttention`, `recordLateStatusChangeEffects`. Callers: the status runner (`lib/services/test-requests/status-change-runner.js`), reached from the CLI `--set-status` / `--status-recheck` and, since the admin form's slice 2b (2026-10-01; enabled in Production 2026-10-02, first change that day on Request 1003310), from `admin-run-service.js` `changeStatus` / `statusRecheck`; and the CLI `--status-abandon`, which only closes a `dispatched` change. No lease: a partial unique index (`status IN ('planned','dispatched','applied')`) admits one open change per run, and exactly one PATCH per change is enforced by `markStatusChangeDispatched` being a `planned` → `dispatched` compare-and-set (only the caller that gets the row back sends). A `dispatched` change is never re-sent; `markStatusChangeNeedsAttention` takes an `onlyIf` status so no caller closes a change another caller has moved on. **[VERIFIED via lib/services/test-requests/run-ledger.js and status-change-runner.js, 2026-10-01, S562]**
- **Reader:** `listStatusChanges(runId)` (the runner's replay/resume checks and admin status history). CLI `--run-inspect` does not emit status changes.
- **Dataverse reads by the runner** (`lib/services/test-requests/status-change-runner.js`, read-only): `asyncoperations` regarding the Request (completion waits until every job since the write is terminal), `akoya_goapplystatustrackings` by `_akoya_request_value`, regarding `emails`, `akoya_requestpayments`, and the Request's own status fields. Its one write is the fenced `akoya_requests` status PATCH.

## `test_request_cast_members` / `test_request_cast_bindings` (synthetic cast, 2026-09-28)

**[VERIFIED via lib/db/migrations/054_test_request_runs.sql, lib/services/test-requests/run-ledger.js, and merge commit `75d58e331`, 2026-09-29]**
Two tables added in place to migration 054 (and the V55 mirror) for the cast plan's slices A + B (`docs/plans/TEST_REQUEST_FACTORY_CAST_AND_STATUS_PLAN_2026-09-28.md`).

- **`test_request_cast_members`:** the reused synthetic PI and Liaison contacts and suggested-reviewer person, one per `(environment, role)`. `member_id` is the preallocated Dataverse GUID (`contactid` or `wmkf_potentialreviewersid`), journaled before the create POST names it; `role` (`pi`, `liaison`, `suggested_reviewer`, `org_leader`, `research_leader`) fixes `entity` (`wmkf_potentialreviewers` for the suggested reviewer, `contact` otherwise, a CHECK); `first_name`/`last_name` (the Factory's synthetic defaults), `address_sha256` (digest only, never the address), `status` (`planned` → `dispatched` → `verified`, or `needs_attention`), `readback` (receipt), `error` (sanitized), timestamps.
- **Migration 120 (2026-12-04, applied and merged 2026-12-04):** four more roles, `suggested_reviewer_2` to `suggested_reviewer_5`, each a `wmkf_potentialreviewers` person (the entity CHECK is now `role LIKE 'suggested_reviewer%'`). The owner creates them once with `--create-cast`, which now takes all nine addresses; a form clone plans, at reservation, every verified, live-matching reviewer (`readCastReviewers`; each is checked again before its first write, and one that no longer matches stops the step) and writes those suggestions through its own `attach_people` step into `test_request_run_resources` (kind `dataverse_reviewer_suggestion`), not this table. The PI's personnel row is kind `dataverse_request_person`.
- **`test_request_cast_bindings`:** one suggested-reviewer suggestion per `(run_id, member_id)`; `binding_id` is the preallocated `wmkf_appreviewersuggestionid`; same status set, readback and error.
- **Writer:** `createRunLedger(db)` `planCastMember`, `markCastMemberDispatched`, `markCastMemberVerified`, `markCastMemberNeedsAttention`, `planCastBinding`, `markCastBindingDispatched`, `markCastBindingVerified`, `markCastBindingNeedsAttention`. Owner-run CLI, no lease; the unique constraints refuse a second plan.
- **Reader:** `listCastMembers({ environment })`, `getCastBinding({ runId, memberId })`.

## `test_request_cast_slot_bindings` (B4 branch build, 2026-09-29)

**[VERIFIED via branch source and disposable PostgreSQL test]** Migration 058 adds a separate typed journal for Potential Reviewer 1, one row per `(run_id, member_id)` with a composite foreign key to the verified suggestion's binding row. The row stores the expected Request/person GUIDs, a five-slot occupancy snapshot and concrete pre-PATCH ETag, dispatch and verification timestamps, constrained provenance and failure codes, and typed readback fields. A planned row can stop with `needs_attention` before a snapshot if the Request marker drifts; this is a journaled refusal, with no PATCH. Migration 058 restores the current cast tables and `test_request_receipt_ok` function when an earlier applied 054 lacks them; it repairs the earlier three-role cast-member CHECK and, on explicit replay, the stricter snapshot CHECK from the first B4 draft. It refuses conflicting table columns and required constraints. `scripts/setup-database.js` V57 mirrors the new table for fresh installs, after V56's post-presentation materials. The disposable PostgreSQL test applies current, earlier, and three-role 054→058, reruns 058 after recreating the old snapshot CHECK, verifies the pre-snapshot refusal and compares the installed receipt function with 054. Ledger state for 058: the managed Neon ledgers `ledger_prod` and `ledger` had 054 + 058 applied by hand on 2026-09-30 [VERIFIED S553, `check:factory-ledger` matches the 054 + 058 fingerprint]; the home Mac's local `ledger_prod`/`ledger` have not (`docs/plans/briefs/FACTORY_LEDGER_SNAPSHOT_BRIEF_2026-09-30.md`); the shared Production app database later also received 058; see the dated shared-database evidence under Limits. Preview remains unverified.

**[VERIFIED via branch source and disposable PostgreSQL test]** `createRunLedger` exposes `planCastSlotBinding`, snapshot, dispatch, verification, attention and read methods. `runCastSlotBinding` reads the ready run, verified suggestion and exact marked person; observes an already matching slot without a PATCH; otherwise records occupancy and ETag before one fenced PATCH, then reads back all five slots and the marker/run ID. A metadata read failure leaves the planned row retriable; no PATCH was dispatched. A dispatched row resumes by readback without resending. Unit and PostgreSQL tests cover the journal transitions, hand-set slot, occupancy, concrete ETag, response loss and 412 outcomes. Automatic approval review rejected silently extending the production-capable `--bind-reviewer` command with the live slot write. That command remains suggestion-only. A separate `--bind-reviewer-slot=<runId>` command previews the target and occupants read-only; only `--confirm-slot-request=<the previewed Request GUID>` calls the slot runner. [VERIFIED 2026-11-03 via the owner-authorized bounded rehearsal] The separate slot operation was exercised on the marked fixture, Request 1003456; this does not authorize future slot writes.

## Limits

- The owner-run CLI refuses a ledger URL matching the configured shared
  Production/Preview URLs or any host outside `lib/db/ledger-registry.js` for every
  ledger-driven mode (the blanket neon.tech refusal was replaced by the registry in PR #374); the local
  `ledger_prod` is recorded for the production cast creation (cast plan,
  *Order* 4). Which local ledger the 1003303 clone and binding used is not
  recorded (see the header). Shared Production has 054 applied (2026-09-26
  06:54Z, `codex-feature-request-2026-09-26`, early shape: `test_request_runs`
  and `test_request_run_resources` only) and 058 applied 2026-10-01 01:56Z by
  the owner's `npm run apply:migrations`, which added the three cast tables to
  clear the `migration_drift` alert. `test_request_run_reviewer_assignments` and
  `test_request_status_changes` remain absent there; all tables are empty and
  the CLI never uses that database [VERIFIED via owner-authorized read-only
  queries, 2026-09-30/10-01]. Preview's database is unverified.
- The current managed `ledger_prod` and `ledger` have 054+058+094 verified on 2026-11-03, and 098 on 2026-11-14. Every operation still requires the tracked schema preflight; new slot writes need fresh configuration/automation assessment. Use the dedicated ledger runner for future ledger migrations, never the shared app runner. Shared Production/Preview migration consistency is not a prerequisite for the managed slot journal.
- The JSONB resource receipts are checked by `test_request_receipt_ok` in
  PostgreSQL and by `assertLedgerReceipt` in JavaScript. They accept only
  bounded allowlisted keys and values; a writer bypassing JavaScript still
  cannot store arbitrary bodies or tokens in those columns.
- No cleanup/retention policy exists yet; row growth is unbounded until the
  design doc's stage 5 retirement/retention work lands.


## Prepared J27 readiness journal (deployed, 2026-11-03)

[VERIFIED via migration 094, local disposable PostgreSQL tests, and 2026-11-03 managed-ledger application/fingerprint checks] `test_request_readiness_finalizations` retains immutable
intents per completed Production Basic run (`run_id` foreign key plus `attempt`
composite primary key), with a partial unique index allowing one open attempt,
`etag_before`, nullable-false `ready_before`, typed `ready_after`, status,
dispatch/completion timestamps, allowlisted effect receipts, and sanitized error.
`readiness-journal.js` is the only writer. Its planned→dispatched conditional
UPDATE returns a row to exactly one sender; dispatched operations never resend.
`readiness-finalizer.js`, reached from owner CLI `--finalize-readiness` and
[DEPLOYED 2bdf62b5d] from the admin form's **Prepare for
review** (last step) (`POST /api/admin/test-requests/runs/[runId]/readiness`, superuser,
caller-owned run, stored manifest; owner 2026-11-15), reads it and corroborates the marked destination, reserved manifest/body/bundle,
J27+ cycle, phase pair, derived status, status journal, Foundation isolation and
copied destination files. **[Branch `claude/factory-ready-default`, not on `main`; owner decision 2026-12-07]** The phase pair and derived status no longer have to be Phase I Invited + Phase II Pending Committee Review + `Phase II Pending`: they must equal what the run itself left (`expectedFixtureState`): the end state of the run's complete status changes (both phase fields start unset and every before-value must match the running value), with the Request Status digest from the last complete change's census or, with no change, from `requestStatusSha256` on the prepared run's verify-step `foundation_transition` receipt (an existing receipt key; no migration). A run verified before that change has no landing digest and refuses unless its phases were advanced. The admin form now starts readiness alone when it has just finished a run, so a Phase I clone becomes ready at its landing phase. Verify records the landing digest only when the observed status is `PLATFORM_CREATE_REQUEST_STATUS` (Pending); exactly one verify receipt is required. Fixture readback and the post-PATCH census require the exact Request Status and its recorded digest. Two unset phases require `Pending`; Phase I Pending Committee Review alone (the triage-meeting state) requires `Phase I Pending` (owner-observed on 1004070, 2026-12-07); Invited alone requires `Proposal Invited`; Phase II Pending Committee Review with Phase I unset or Invited requires `Phase II Pending`. Every other pair refuses readiness. Readiness planning, dispatch and status planning lock the same run row. Readiness records the maximum sequence and count of complete status changes in its plan receipt and refuses unresolved or changed history (a no-write 412 is terminal and excluded from the watermark). A status change can supersede an unsent readiness plan, preventing its dispatch. Dispatched and applied readiness attempts block new status plans. Continue resumes those attempts with readiness alone at any phase, including when Phase II advancement is unavailable. Saved-source provenance and completed destination
byte/OOXML-attestation hashes are used after cloning; the real source can change
and export TTL does not expire a completed copy. A true-only ETag PATCH precedes readback and job/effect observation;
only then does applied→complete record success. Unknown states and ambiguous
non-landed writes stop without another PATCH. Owner-only `--recover-readiness`
requires exact destination confirmation and all possible senders stopped; when
readiness is still false/null it abandons the old attempt. Only the next
finalization, after its package check and fresh state read, appends a new intent. All transitions are attempt-bound, so a stale sender cannot mutate the
new journal attempt. Already-true unexpected effects remain needs_attention,
with observed IDs; recovery cannot clear them. No cleanup writer is added;
attempt history remains part of the retained audit trail.

The checked-in fingerprint includes 094 and both managed ledgers match it as of 2026-11-03. Justin authorized application before promotion and accepted the temporary interruption of the old Factory. Compatible code subsequently shipped in PR #617; that interruption is closed. Request 1003456 completed journaled readiness finalization and the later bounded reviewer rehearsal; see [receipt](../plans/evidence/test-request-factory/j27-reviewer-rehearsal-proof-2026-11-03.md). The fresh-install bootstrap executes the
numbered migration through the existing migration runner. As of the 2026-11-03
migration, no API route or recipe step was introduced; the 2026-11-15 form action
above [DEPLOYED 2bdf62b5d] adds one route and no migration. It never sets readiness back
to false.
