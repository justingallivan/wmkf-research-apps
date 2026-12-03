---
name: feedback-ship-tolerant-code-before-owner-metadata-change
description: Before handing the owner an --execute command that changes live Dataverse metadata (labels, options), confirm the code that tolerates the change is already deployed on main
metadata:
  node_type: memory
  type: feedback
  status: active
---

Before giving the owner the `--execute` step of a script that changes live Dataverse metadata (option labels, option values, columns), check that the code tolerating both the old and the new state is already deployed on `main`. Code that exists only on a feature branch does not count.

**Why:** On 2026-12-02 (Session 708), the decline-reason label rename was run while the code accepting the new labels existed only on `claude/j27-triage-meeting`. Production's `getReasonMetadata` (`lib/services/workbench/not-scored-reason-service.js`) checks exact live labels. From the rename until the label commit was cherry-picked to `main` (`3e4dadfef`) and deployed, the four renamed reasons showed as unavailable in the Not Scored and Assessment editors. The plan had said the tolerant code must ship "no later than the rename", but the dry-run → execute hand-off skipped that check.

**How to apply:** When an owner-run script's dry run comes back clean, first check whether its runtime counterpart is on `origin/main` and deployed. If it is not, either ship that commit first (a cherry-pick of the tolerant change is usually Tier 0–1) or tell the owner the execute step must wait. Applies to any live-label or option-set check, not only triage reasons. Related: [[feedback-verify-external-platform-claims]].
