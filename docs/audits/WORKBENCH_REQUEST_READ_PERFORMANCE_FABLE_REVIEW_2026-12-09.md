---
title: Claude Fable review of Workbench request read performance plan
domain: architecture
kind: audit
status: historical
canonical: false
owner: product-engineering
summary: "Independent review of plan revision 06cbb1469. Revise the production-read baseline before testing and measure the smaller full-reader change before implementation."
---

Reviewed plan: [Workbench request read performance migration](../plans/WORKBENCH_REQUEST_READ_PERFORMANCE_2026-12-09.md) at commit `06cbb14693857a5d8b44ceb45d925d67a2ae22e0`. Host authentication reported Claude Team subscription OAuth and first-party API provider. The review CLI used an allowlisted environment with no provider keys, read-only tools, no MCP servers and no fallback model. CLI receipt: `claude-fable-5-2`, success, 49 turns, zero permission denials.

**Follow-up verification by Codex.** The field-readiness predicate and the request-page render gate confirm finding 1. This corrects the earlier suggestion that two production-data Previews could measure the J27 phase UI. The performance rankings, archive hit rates and proposed sample thresholds below are reviewer hypotheses or design suggestions. Concurrent walks require checking throttling, deterministic reduction and shared filter behavior. Existing request-ID fencing alone does not establish identity isolation or protection against overlapping permission denials.

# Review of the Workbench request read performance plan (`06cbb1469`)

## Verdict

- **Stage 0: revise before running.** The production-sample recipe cannot measure the J27 journey as written (finding 1), and the stability rules are too loose for a cheaper model to execute.
- **Implementation (Stages 1–4): do not start.** The main recommendation is attributed to a cost that a much smaller change probably removes (finding 2). Stages 3 and 4 target reads that are not on the visible critical path (finding 5).

I read source, tests and the plan only; I ran nothing.

## Ranked findings

### 1. A Preview pointed at Production renders the legacy layout, so the Stage 0 sample measures none of the target paths

- `reviewSummaryFieldsReady()` is true only for non-production deployment plus sandbox target, or Production deployment plus Production target (`lib/utils/workbench-field-readiness.js:23-39,55-57`).
- On a Preview reading Production, `staffReviewSummary` is therefore false (`pages/workbench/[requestId].js:603`) and `phaseLayout` is false (`:159`).
- `loadPhaseAdmission` also returns `NONE` (`lib/services/workbench/phase-admission.js:133`).
- With the phase layout off, the Overview documents read never starts (`shared/components/workbench/OverviewTab.js:99,184`), and `J27Overview`, `ProposalReadLine` (`[requestId].js:461-465`) and the Supporting evidence disclosure (`:540`) never mount.

**Smallest correction:** split Stage 0 into three parts and say what each can and cannot show.

- **0a, server probe (the stable baseline).** A local read-only probe modelled on `scripts/probe-workbench-load-timing.js` and `scripts/lib/workbench-timing-entry.js`. It calls the real `listProposalDocuments`, `boardReferences` and the download re-list for 5–6 fixed J27 Production request IDs, outputting durations and counts only. It needs no deployment and gives a same-process A/B.
- **0b, owner-run Production trace.** One browser trace of the real phase-layout journey on the same requests, baseline only, GET-only.
- **0c, sandbox Preview.** UI A/B and all edits.

### 2. The archive cost is removable without a projection, and Stage 1 keeps the likely dominant cost

- Buckets are walked sequentially (`lib/services/workbench-proposal-documents.js:122-125`). Board references are awaited after listing (`lib/services/workbench/proposal-documents-service.js:41-42`).
- For a J27 request each archive is one children GET that 404s (`lib/services/graph/files.js:116-132`), plus a `/drives` lookup on a cold instance (`lib/services/graph/resolution.js:82-93`).
- The active walk is recursive and sequential per subfolder (`files.js:191-199`). Stage 1 "deliberately retains" it.

**Smallest correction:** measure a concurrency-only candidate in 0a before any projection work.

- Run the bucket walks with `Promise.all` and merge results in bucket order. Dedupe keys, the `errors` order and all slots stay identical.
- Start `boardReferences` alongside listing, keeping listing-error precedence.
- Wall time becomes roughly the maximum of the active walk and the archive probes, which is what the projection would deliver.
- It also speeds the View click, which the projection does not: the download re-runs the full reader (`lib/services/workbench/download-proposal-document-service.js:61`).
- It needs no wire contract, no hook changes and no version-skew handling.

If this lands within noise of an active-only walk, **omit the `view=primary` contract and all of Stage 2.**

### 3. The Proposal link is serialized behind request context, and the plan's milestones do not isolate that

- The documents GET cannot start until `resolve-request` returns, because `j27Handoffs` depends on `visibleContext` (`[requestId].js:132,159,436`; `OverviewTab.js:99`).
- The resolver does a base read and then eight joined branches (`lib/services/workbench/resolve-request-service.js:130,154-169`).

**Smallest correction:** record four marks per run, so the removable part is the documents GET alone.

- Click to context response end.
- Documents GET start.
- Documents GET end.
- Link painted.

If context dominates, the plan's own stop rule applies.

### 4. Production read safety is asserted, not specified

- The Dataverse interlock defaults to `off` when its flag is unset (`lib/dataverse/core/interlock.js:77-79`). It covers Dataverse only; Graph and Postgres writes are outside it.
- Production reads from a non-production process need `DATAVERSE_ALLOW_PROD_READS=yes` (`:346-351`).
- The client `previewReadOnly` flag disables only the reviewer surfaces and two forms (`[requestId].js:219,566,580`). Other editors stay live.
- The resolver's Postgres facts are keyed by Dataverse host (`lib/services/workbench/j27-read-model-inputs.js:109-123`). A non-production database will not reproduce Production facts or timing.

**Smallest correction:** add a Stage 0 precondition block.

- Evidence of `[dataverse-interlock] active: mode=on` (`interlock.js:403-409`).
- A GET-only journey list for Production requests: no Generate, Save, offramp, or Proposal Ranking edit.
- A statement of which Postgres each environment reads.
- Sample GUIDs kept out of the repository and out of exports.

### 5. Stages 3 and 4 remove reads that are not on the visible critical path

- **Stage 4.** The handoff heading waits on `Promise.allSettled` over all four reads and on the reviewer rollup (`shared/components/workbench/J27Overview.js:99-113`). Seeding the memo reads gains nothing unless a memo GET is the slowest of the five. The memo GETs are single-row reads (`staff-visit-assessment-service.js:9-20`). The freshness machinery it needs is the riskiest work in the plan.
- **Stage 3.** The three evidence GETs run alongside `FinalWriteupTab`'s own reads (`[requestId].js:526-547`) and do not gate its render.

**Smallest correction:** decide both from the 0b trace with no code.

- Stage 4: compare the five response-end times.
- Stage 3: re-run Final Assessment with the three evidence URLs blocked in devtools.

**Default: omit Stage 4. Keep Stage 3 only if the blocked-URL run shows a gain above noise.**

### 6. Sample stability rules are not executable and miss two confounders

- **Download cache.** Downloads are sent with `Cache-Control: private, max-age=300` (`pages/api/workbench/download-proposal-document.js:103`). A repeat View within five minutes measures the browser cache.
- **Server warmth.** A cold instance adds token, site and per-library drive lookups (`resolution.js:19-20,37,83`). The plan controls only browser cache.
- **Sample categories.** "Archive-heavy" and "pre-J27" cases never reach the Proposal link path; keep pre-J27 only as a resolver control. Missing or ambiguous proposals cannot be found in Production without enumerating, so use fixtures.
- **p95.** With a handful of requests, p95 and the ">10% p95" gate are meaningless.

**Smallest correction:**

- Fix 5–6 owner-chosen J27 requests.
- Discard one warm-up run, then take five alternating runs per request and condition.
- Report median and max.
- Take noise as the difference between two baseline batches, and require it to be under the larger of 150 ms and 10% before comparing.
- Disable cache for the PDF step.
- Drop p95.

### 7. Instrumentation traps

- `workbenchServerTiming` silently drops labels that do not match `^[a-z_]+$` (`lib/services/workbench/load-timing.js:28`). A label like `archive_1` vanishes.
- Timings are lost when the operation rejects (`:10-11`), so failure paths emit nothing.
- Only the dashboard and staff-deliberations routes emit the header today (`pages/api/workbench/dashboard.js:56-65`).

**Smallest correction:** name the labels in the plan (for example `scope_lookup`, `bucket_lookup`, `active_walk`, `archive_a`, `archive_b`, `archive_c`, `board_refs`), and add a test that each one appears in the header.

### 8. Allowlist parity can pass falsely

- The download service test mocks `listProposalDocuments` entirely (`tests/unit/workbench-download-proposal-document-service.test.js:21-24`).
- The listing test mocks the Site Visit filter and the buckets (`tests/unit/workbench-proposal-document-listing.test.js:11,16`).
- A refactored reader can therefore drift from the allowlist with both suites green.

**Smallest correction:** add one entry test that runs the real reader and the real download service over a mocked `GraphService`. It should assert that every rendered href triple is accepted and that a suppressed active file is rejected. Also assert the filter factory is created once per read (`workbench-proposal-documents.js:117`).

### 9. Scope accretion in Stage 0

Item 4 (cycle list, Meeting Tracker, Proposal Ranking edit and readback, "another high-volume app") exceeds the small-sample brief and includes a write.

**Smallest correction:** replace it with one dashboard `Server-Timing` reading. Let the owner state journey frequency rather than derive it.

### 10. Rollback detail

Stage 1's rollback reverts the helper extraction together with the route option. The extraction touches the reader shared by the download allowlist, advisor email and list page (`advisor-email-service.js:61`, `list-page-service.js:27`).

**Smallest correction:** make the extraction its own commit and keep it on rollback.

## Work to omit

- Stage 4, by default.
- The `view=primary` contract and Stage 2, if the concurrency candidate matches it.
- Stage 0 item 4.
- p95 gates.
- The legacy-shape validation and session binding in Stage 2. The hook already fences by request ID (`shared/components/workbench/ProposalTab.js:550-565`), and the renderer accepts the full shape.

## What held up

- The link selects only from the single active root (`workbench-proposal-documents.js:187-230`), and the renderer needs only `layout`, `staffVersion`, the narrative slot, `libraries` and `errors` (`ProposalTab.js:573-619`).
- An active-only walk yields the same allowlist triples for those files as the full reader.
- Stage 3's GET counts are right (three, or two with the roster off), and the evidence summary reports no stage fact (`[requestId].js:544`).
- Server and client memo-presence rules match (`j27-read-model-inputs.js:84-91`; `J27Overview.js:8-10`).
- The opened-request benchmark hazard is real (`shared/utils/useOpenedRequests.js:70-85`).
- Gate G's `lint`, `check:types`, `build` and `test:ci` scripts exist in `package.json`.
- Both shared full-reader consumers are correctly identified.

## Review limits

- No tests, build, git or timing were run. The 290-test claim and the revision identity are unverified.
- Deployment environment values were not read, by instruction. Flag states such as `BOARD_WRITEUP_SCHEMA_READY`, the interlock mode and the Postgres targets are unknown.
- I did not trace the `meeting-roster` and `reviewer-rollup` services or `requireAppAccess` for side effects beyond a pattern search.
- I did not check `toggle` event support in the test environment, which Stage 3's tests depend on.
- I did not open the Meeting Tracker and Proposal Ranking sources the plan cites.
