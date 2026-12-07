---
title: Memory Routine Audit — 2026-12-06
summary: "Baseline reproduced. Missing worktree-local setup triggered the §14 gate stop before triage."
canonical: false
owner: product-engineering
last_verified: 2026-12-06
---

Status: point-in-time evidence report. Re-run the named checks before relying on these counts.
Repo baseline: codex/memory-hygiene-2026-12-06 @ 12076730d.

## Scope

Routine §6 discovery and §10 router diet. The requested sibling worktree and branch were absent and were created at the specified base. Discovery stopped before source/Atlas triage under §14. Production reads and drift refresh were outside scope.

## Commands run

| Command | Measured output |
|---|---|
| `git status --short --branch` | Clean audit branch before discovery |
| `npm run check:memory-router` | 7,996 B, 61 lines, 56 direct leaves, 320 topics |
| `npm run check:memory-health -- --json` | 18 distinct files among 320. Flags overlap |
| `npm run check:memory-drift` | Stale committed report generated 2026-08-24 UTC. Five recorded findings, zero spec/entity blockers, large row-count drifts, doc collisions or probe errors |
| §6.B composition and §6.C frontmatter census | 38 hub/doc references. 284 active, 28 closed, 4 stale, 4 superseded |
| `npm run check:agent-invariants` | Exit 1. Both untracked setup links failed |

The first exploratory census split on every triple dash and missed indented keys. The §6.C frontmatter expression produced the counts above.

## Findings

| File or claim | Classification | Evidence | Disposition |
|---|---|---|---|
| Worktree prerequisites | P0, §14 gate stop | The invariant gate reported missing or invalid links for both the skills directory and Claude memory store | Owner setup required |
| 18 health-flagged files | Pending | 11 shadow-atlas, 5 weak-basis, 2 no-recall-rule, 2 oversize-routed | 0/18 dispositioned. Reproduce the exact worklist with the JSON command above |

## Falsification

`AGENTS.md` resolves to `CLAUDE.md`. Direct path inspection confirmed that both the worktree’s `.agents/skills` and the external Claude memory link were absent. The clean tracked checkout alone does not satisfy the full gate.

## Fixes applied

Discovery report and metrics only. Router, leaf status and health counts are unchanged.

## Unknowns and owner decisions

Provision the worktree’s ignored `.agents/skills` link to `../.claude/skills` and the per-worktree Claude memory link at `~/.claude/projects/-Users-gallivan-Code-WMKF-Apps-memory-hygiene/memory` to the audit worktree’s `.claude-memory`, or authorize those two setup changes. Re-run `npm run check:agent-invariants` before resuming. Current external drift remains UNKNOWN. The committed report only describes its August snapshot.

## Metrics row

The §18 row records the baseline and unchanged memory surfaces at the stop.

## Verdict

AUDIT INCOMPLETE. Outstanding work includes the 18 source-backed dispositions, five-leaf sample, router review and diet, bounded memory fixes, sequential gate battery and PR.
