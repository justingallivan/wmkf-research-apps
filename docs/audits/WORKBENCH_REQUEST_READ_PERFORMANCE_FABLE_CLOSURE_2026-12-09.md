---
title: Claude Fable verification of the Workbench performance decision rules
domain: architecture
kind: audit
status: historical
canonical: false
owner: product-engineering
summary: "Fable closed S1, S2, D1, D2 and D3 at be04f97b4. Specify which noise value applies after a successful repeat before running calibration."
---

Reviewed [migration plan](../plans/WORKBENCH_REQUEST_READ_PERFORMANCE_2026-12-09.md) at commit `be04f97b4a6fd21dbdd4a1939dc7263912416c85` against the [five findings](WORKBENCH_REQUEST_READ_PERFORMANCE_FABLE_REREVIEW_2026-12-09.md). First-party Claude Team subscription OAuth was verified on the host. The fresh read-only CLI process received no API keys and used no fallback model or MCP servers. CLI receipt: `claude-fable-5-2`, success, 12 turns, zero permission denials. All numerical cases below are illustrative.

**Conclusion: all five findings (S1, S2, D1, D2, D3) are CLOSED at plan level; no blocker remains.** One residual ambiguity can change an outcome and deserves a one-clause fix before Stage 1 calibration runs.

I read the plan, the re-review audit and the document-path source only, and ran nothing. I could not run git, so I rely on the session snapshot (HEAD `be04f97b4`, clean tree) for the plan revision. Line numbers below refer to the plan file.

## Verdicts

| Finding | Verdict | Plan anchor | Check |
|---|---|---|---|
| S1 | CLOSED | L59, L61–63 | 1,600/1,765 fails in both orders (165 > 160). 1,200/1,490 fails (290 > 150), gets one repeat, then is excluded for that metric. Three stable aliases make the metric inconclusive. |
| S2 | CLOSED | L47, L54, row 1 at L93 | Both flags are named and owner-confirmed; unknown or mismatched values fail preflight and discard timings. Any misreading of "match" fails closed, never a false pass. |
| D1 | CLOSED | L89, rows L93–96, L98 | Audit cases 3 and 4 now both land on "Keep A, no qualifying change" (walk below). |
| D2 | CLOSED | L87 | Medians 300, 280, 260, 240, −400 veto B despite a cohort median of 260. Two bad rounds of six do not veto; three do. |
| D3 | CLOSED | L83, L87 | A/A is repeated in the same process immediately before the matched rounds, and Stage 0 numbers are never reused. A/B link-ready is `full_list_total`. |

**Source checks for S2:**
- Both gates are exact `=== 'on'` comparisons (`lib/services/board-writeups/reader.js:6`, `lib/utils/site-visit-materials-background-readiness.js:5`).
- The Site Visit filter reads only the schema-ready flag (`lib/services/site-visit-materials/recursive-reader-filter.js:79,95`).
- The listing and bucket code read no other environment flag, so two-flag parity is sufficient for this path. The admission-enabled flag is not on it.
- The sequential reads and the download re-list are as the plan describes (`lib/services/workbench-proposal-documents.js:122`, `lib/services/workbench/proposal-documents-service.js:41–42`, `lib/services/workbench/download-proposal-document-service.js:61`).

## Decision matrix walk

Rows apply top to bottom (L98), with T = 200 unless stated.

- **Stop:** Stage 0 exits to re-scope if the browser trace shows discovery is off the critical path (L65). An unsafe run is stopped and gives no positive verdict (L62, row 1).
- **Inconclusive, whole comparison:** preflight failure, a stopped run, or fewer than four stable aliases on `full_list_total` gives row 1.
- **Keep A:** 150/180/330 fails row 2 (180 < 200 against safe B) and row 3 (150 < 200), so row 4. 260 server with 140 paint fails row 3 on paint, so row 4.
- **Ship B:** 205/160/365 with paint 210 fails row 2 and passes row 3.
- **Investigate C:** 250/300/550 passes row 2, and B is decided independently on its own gates.
- **Eligibility versus authorization:** row 2 "permits a prototype only". Row 3 still passes through Gate G, Tier 2 approval and rehearsal (L158). L15 and L47 state that the plan records no authorization and that production sampling needs a separate owner go-ahead. Qualifying never authorizes.
- **Missing evidence scoped to one action:**
  - Unstable `relist_total` or browser noise blocks B only; a supported C investigation survives (row 2, last sentence).
  - Missing C headroom or parity blocks C only; B can still ship with C recorded as deferred (row 3).
  - Unknown B safety makes C inconclusive and fails B, so row 4 reports both as inconclusive.
- **Repeated regressions:** a veto blocks only "that comparison". A B timing regression does not remove B as C's comparator, because timing and functional safety are separated (L89).
- **Numeric equality:** a saving equal to T qualifies (L85). Noise equal to the limit passes (≤, L61). A saving exactly at −noise is not a regression (strictly below, L87). Even-count medians are defined.
- **Unsafe B:** a parity, ordering or cap failure on a completed run means C is compared to A alone (L89). A throttle stops the run, and row 1 takes precedence by row order. Both paths are determinate.

## Residual ambiguity that changes an outcome

L61 says an alias that fails gets "one new pair of batches" and to "keep the original result". It does not say which pair's noise feeds T and that alias's veto boundary when the repeat passes.

For example, alias D has noise 290 on the first pair and 100 on the repeat, and the cohort saving is 250. Using the original pair gives T = 290 and no qualification. Using the repeat gives T = 200 and qualification.

This is outside what S1 literally required, so it does not reopen S1. The smallest correction is to append to L61: "An alias that passes on the repeat uses the larger of its two noise values for T and for its veto boundary; the original pair stays in the report."

## Optional improvements

None of these changes which row applies; where a reading is unclear, the plan fails closed.

- **Veto boundary has no floor.** An alias whose two batch medians happen to differ by 5 ms is vetoed by three rounds at −6 ms. This is faithful to the audit's D2 wording and errs toward keeping A. A floor such as max(noise, 150 ms) would cut false vetoes.
- **Sandbox cohort size is unstated** (L41, L87). The four-of-five rule read strictly makes a smaller fixture set always inconclusive for B. Say "five sandbox fixtures".
- **A/C-only rounds are unspecified.** If B fails fixtures before production rounds, the six ABC orders no longer apply. The outcome (compare C to A) is already fixed by L89.
- **"Claimed incremental cohort saving"** (L94) could name its comparator explicitly: the safe full reader, or A if B is unsafe.
- **"Match" for flags** (L47) could say whether `off` and unset count as equal, since the code treats them identically.
