---
title: Claude Fable re-review of the revised Workbench performance plan
domain: architecture
kind: audit
status: historical
canonical: false
owner: product-engineering
summary: "Review of 7ac2bbbf5. Probe design can proceed. Production sampling and the decision between the full reader and a projection need five clarifications."
---

Reviewed [migration plan](../plans/WORKBENCH_REQUEST_READ_PERFORMANCE_2026-12-09.md) at `7ac2bbbf5b8c9e074316908d2d27e1e2ba62204a`. Fresh subscription OAuth session, Claude Team, first-party provider; the process received no API keys. CLI receipt: `claude-fable-5-2`, success, 32 turns, zero permission denials. Read-only tools, empty MCP configuration and no fallback model.

**Editor’s note.** The five proposed orders place A last twice, not three times as stated below. The orders are still unbalanced; using all six permutations puts every treatment in each position twice. External call volume depends on folder depth, pagination and cache warmth, and was not measured. All timing examples are hypothetical.

# Re-review of the Workbench read-performance plan at `7ac2bbbf5`

The plan is ready for probe development, but not yet for production sampling or for the B-versus-C decision; five wording changes close the gaps. I read the plan, the prior audit and the document-path source only, and ran nothing.

## Verdicts

| Area | Verdict | Reason |
|---|---|---|
| Stage 0 planning and probe development | **Pass, proceed** | Lanes, labels, redaction, fixture-first order and Gate G are executable. |
| Actual production sampling | **Revise (2 blockers); not authorized** | The stability rule and local flag parity are under-specified. The plan correctly says it records no authorization, so a passing review is not a go-ahead. |
| B-versus-C decision rule | **Revise (3 blockers)** | The table has a gap, "repeated regression" is undefined, and the Stage 1 noise source is unspecified. |

## Source checks that held

- **Sequential reads:** buckets are walked one at a time and Board references are awaited after listing (`lib/services/workbench-proposal-documents.js:122`, `lib/services/workbench/proposal-documents-service.js:41`).
- **Download re-list:** View/Download re-runs the full reader (`lib/services/workbench/download-proposal-document-service.js:61`).
- **Throttling:** `listFiles` has no 429 retry, so a throttle appears as an `errors` entry and breaks parity rather than hiding (`lib/services/graph/files.js:120`).
- **Archive misses:** the swallow matches `(404)` in the message, not the `graph_folder_not_found` code, so the plan's "root miss by code" versus "other archive 404" split is real (`lib/services/workbench-proposal-documents.js:49`).
- **Redaction:** the failure log prints library and folder, so the redaction requirement is needed (`lib/services/workbench-proposal-documents.js:135`).
- **Read-only path:** Graph telemetry on this path is described as a console line, not a database write (`lib/observability/request-correlation.js:12`).
- **Timing labels:** the label filter is `^[a-z_]+$`, and steps are lost when the operation rejects (`lib/services/workbench/load-timing.js:28`, `:10`).
- **Preview layout mismatch:** the readiness predicate matches the plan (`lib/utils/workbench-field-readiness.js:23`).
- **Cache header and suites:** the download sends `private, max-age=300`, and all 17 named suites exist.

## Blockers for production sampling

**S1. The stability rule does not say which metrics gate, or what one failing request does.**
- "Primary metric" is never defined.
- Request D at 1,200 then 1,490 ms fails twice. The plan does not say whether to drop D or stop the cohort.
- The limit depends on batch order. Medians of 1,600 then 1,765 fail (165 > 160); the same pair reversed passes (165 < 176.5).

Replace "Require the median difference to be at most the larger of 150 ms and 10% of the first median" with:

> Primary metrics are `full_list_total` and `relist_total`; component spans are attribution only and do not gate. Require the difference to be at most the larger of 150 ms and 10% of the smaller batch median. A request that fails after the one permitted repeat is excluded and reported. If fewer than four requests are stable for a primary metric, that metric is inconclusive for the cohort and Stage 1 does not run on it.

**S2. Local flags decide whether the probe measures the Production path.**
- `BOARD_WRITEUP_SCHEMA_READY` and `SITE_VISIT_MATERIALS_BACKGROUND_SCHEMA_READY` are plain environment flags (`lib/services/board-writeups/reader.js:6`, `lib/utils/site-visit-materials-background-readiness.js:4`).
- With either off locally, `board_refs` is zero or the filter's registry read is skipped. Treatment B's Board overlap would then show a false null.
- "Preserve real flags" does not say whose values.

Add to preflight step 1:

> Lane A must run with both flags equal to the values the owner attests are deployed in Production. A mismatch invalidates lane A.

## Blockers for the decision rule

Worked numbers assume the largest request noise is 120 ms, so the threshold is 200 ms.

| Case | A–B | B–C | A–C | Outcome under current text |
|---|---|---|---|---|
| 1 | 205 | 160 | 365 | Ship B, pending browser gate. Clear. |
| 2 | 250 | 300 | 550 | Investigate C and keep B. Clear. |
| 3 | 150 | 180 | 330 | **No row matches.** |
| 4 | 260 server, 140 sandbox link-paint | – | – | **No row matches.** |
| 5 | Per-request 300, 280, 260, 240, −400 | – | – | Median 260 passes; blocked only if "repeated" covers request E. |
| 6 | 260, with a 3,000 ms request at 280 noise | – | – | Threshold becomes 280; keep A. Clear and conservative. |

**D1. The table is not exhaustive and "best safe full reader" is undefined (cases 3 and 4).** In case 3, B is not material, C is material over A, and C is not material over B. Whether row 3 applies depends on whether "best" means A or B. Add one definition and one row:

> "Best safe full reader" is B when B passes parity, cap and error checks, whether or not its saving is material; otherwise A.

> | Any other combination, including a server gain not confirmed by the sandbox browser gate | Keep A. Report as "no qualifying candidate", with the numbers. |

Also split row 2: unstable results are **"Inconclusive; A remains; do not report as no gain"**, separate from "neither candidate is material".

**D2. "Repeated per-request regression" is undefined (case 5).** If request E's rounds are +300, +250, +280, −450, −400, the median is +250 with two bad rounds, and the plan does not say whether that blocks. Replace with:

> A request regresses when its median paired saving is below minus its own A/A noise, or when three of its rounds are.

**D3. The Stage 1 noise source and metric identity are unspecified.**
- Stage 1 has no A/A runs, so "measured A/A noise" can only come from the Stage 0 session, a different process and network day.
- For A and B the link-ready milestone is the full service return, which the plan never states.

Add:

> Before the matched rounds, in the same process, repeat the two-batch A/A check on A and use that session's noise; if it fails, the result is inconclusive. For A and B, link-ready equals `full_list_total`.

## Should-fix, not blocking

- **Ordering bias:** in the five listed orders A runs last three times and first once, while B and C are balanced against each other. This biases A–B and A–C, not B–C. Using six rounds with all six orders removes it and matters at 205 versus 200.
- **"Sufficient observed time" for admitting C:** define it, for example as the Production `proposal-documents` start-to-end time being at least the claimed saving on four of five requests. The risk is low because shipping still needs the browser gate.
- **Browser noise:** A/A noise from one Preview build does not capture differences between builds. Say so as a stated limit.
- **Span capture:** say spans come from wrapping seams in the harness, since Stage 0 forbids changing application behavior.
- **Authorization:** add an explicit line that production reads need a recorded owner go-ahead naming the SHA and date.
- **Call budget:** state the expected total Graph calls. The run is serial with at most two walks in flight, so load is small.

## Prior findings

- **Resolved (1–3, 5, 7–10):** lane split, B before projection, four browser marks, Stage 4 gating with memo reuse parked, labels, sensitive cross-layer fixture, scope trim, and separate extraction commit.
- **Finding 4, mostly resolved:** the residual is S2. The existing probe also does not check that the write acknowledgement and rehearsal grant are absent; the plan requires the new one to, under test.
- **Finding 6, mostly resolved:** the residual is S1 and D3.

## Limits

I did not open the Dataverse adapters, browser components, or the interlock decision code beyond a pattern search. The 290-test count and all flag states are unverified.
