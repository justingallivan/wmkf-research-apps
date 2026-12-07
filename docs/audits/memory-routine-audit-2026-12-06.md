---
title: Memory Routine Audit — 2026-12-06
summary: "Baseline reproduced. Worktree setup repaired. Atlas attribution of lifetime field history conflicts with the cited probe’s evidence limits."
canonical: false
owner: product-engineering
last_verified: 2026-12-06
---

Status: point-in-time evidence report. Re-run the named checks before relying on these counts.
Repo baseline: codex/memory-hygiene-2026-12-06 @ 12076730d.

## Scope

Routine §6 discovery and §10 router diet. The requested sibling worktree and branch were absent and were created at the specified base. Discovery resumed after the owner authorized both missing symlinks, then stopped under §14 during source/Atlas triage. Production reads and drift refresh were outside scope.

## Commands run

| Command | Measured output |
|---|---|
| `git status --short --branch` | Clean audit branch before discovery |
| `npm run check:memory-router` | 7,996 B, 61 lines, 56 direct leaves, 320 topics |
| `npm run check:memory-health -- --json` | 18 distinct files among 320. Flags overlap |
| `npm run check:memory-drift` | Stale committed report generated 2026-08-24 UTC. Five recorded findings, zero spec/entity blockers, large row-count drifts, doc collisions or probe errors |
| §6.B composition and §6.C frontmatter census | 38 hub/doc references. 284 active, 28 closed, 4 stale, 4 superseded |
| `npm run check:agent-invariants` | Initially exit 1. After setup, exit 0: all three symlinks passed |

The first exploratory census split on every triple dash and missed indented keys. The §6.C frontmatter expression produced the counts above.

## Findings

| File or claim | Classification | Evidence | Disposition |
|---|---|---|---|
| Worktree prerequisites | Resolved | Owner authorized both links; the full invariant gate passed | Resume discovery |
| `project-empty-dataverse-field-means-never-written.md` | real-defect / STALE as a universal rule | The Request Atlas documents saving, clearing and reloading a previously blank Executive Summary. The riskflags script queries current non-null rows separately from retained audit history. | Escalated under §14. Owner’s description of Connor’s retirement practice is narrower than a guarantee about every writer. Historical riskflags writes remain UNKNOWN. |
| Remaining 17 flagged files | Pending | Full JSON worklist reproducible above. Original flags: 11 shadow-atlas, 5 weak-basis, 2 no-recall-rule, 2 oversize-routed. | 1/18 classified; remaining triage is deep-audit scope. |

## Falsification

The counterexample is on `docs/atlas/dataverse-akoya-request.md` lines 123–126: the owner’s November smoke exercised a save, clear and reload and restored the original blank value. An all-null column can therefore have had writes. This does not establish any prior riskflags write.

On lines 120–121 and 173, the Atlas labels the lifetime riskflags conclusion verified by the November 29 probe. In `scripts/probe-riskflags-ever-written.cjs`, the first query counts current values, the second checks retained audit history and explicitly reports an unavailable search as inconclusive, and the third searches AI outputs. The memory records an HTTP 403 for the history query. A zero current count and the owner’s account of Connor’s practice support an operational inference; the cited probe does not verify lifetime absence. The same attribution appears in `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` near line 260 and `docs/plans/J27_WORKBOOK_FIELD_MAP_2026-11-16.md` near line 54. The router also gives the inference general scope.

## Fixes applied

The two approved local setup links now resolve. No memory files changed. Discovery was committed as `6a6dacdb6`; this follow-up records the evidence conflict.

## Unknowns and owner decisions

- Decide whether to scope the rule to Connor’s field-retirement practice and label the November riskflags conclusion as an owner inference from a dated zero count. Align the Atlas, intake-flow document and workbook field map in a separately authorized pass.
- Historical write coverage remains UNKNOWN. If independent evidence is needed, the exact owner-only command is `node scripts/probe-riskflags-ever-written.cjs --target=prod`. Its audit result is bounded by access, enablement and retention. Re-running with the same access may still be inconclusive.
- Remaining deep-audit scope: 17 dispositions, five-leaf sample, router diet, recall rules, demotion review and oversize splits. The full fix-pass gate battery remains pending. No live probes ran.

## Metrics row

The §18 row records the baseline and unchanged memory surfaces at the stop.

## Verdict

AUDIT INCOMPLETE. Worktree setup passed. §14 halted the memory fix pass at the Atlas/probe disagreement.
