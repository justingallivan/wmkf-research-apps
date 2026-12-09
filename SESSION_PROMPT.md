# Session 721 Prompt — J27 PD ask model: build PR 1 (invisible foundation, Tier 2)

## Session 720 summary (Claude, 2026-12-09)

The owner answered the ask model's questions (D87). Claude merged the interim fixes,
fixed the triage meeting screen from the 2026-12-08 rehearsal, and wrote, reviewed and
got approval for the ask model build plan (D88).

### What Was Completed

1. **Ask model owner answers (D87)** recorded in `docs/plans/J27_PD_ASK_MODEL_2026-12-08.md`
   and the alignment log. D65 is reversed: a Deliberations row names open work before its
   presentation (deferred to a later plan).
2. **PR #724 merged** (phase-list part D: per-tab counts, the badge, and "Waiting for the next
   triage meeting"). **PR #726 merged**: a failed recommendation read degrades the basis
   while a meeting places the request. The rule now lives in `deriveJ27Stage`, so the
   request page follows it too. **PR #725 merged**: triage reason 682090008 is named
   "Solid not spectacular"; the CSO has the wording.
   - The #724 Preview cleanup is done; the owner finished with the Preview.
3. **PR #727 merged** (triage meeting fixes from the rehearsal, owner decisions):
   - The close has no default kind. The kinds are named "Triage", "Semifinal" and "Final".
   - "Rehearsal" is now "test close", with a Test mode line on the board.
   - Several cards can wait Below for a reason without locking the board.
   - The start button counts what it will write; the reason picker's button reads "Save reason".
4. **Build plan approved (D88):** `docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md`.
   - One Codex review (10 findings, all accepted) and an advisor second pass, which stood
     in for `/contract-reconcile` Mode A (not run as a skill).
   - Initial Assessment ships in two PRs. PR 1 is invisible and Tier 2 (cross-layer, writes
     nothing). PR 2 is the list switch, released between two triage meetings with a note to PDs.
   - Every request has a lead PD in AkoyaGO, so `assign-lead` counts in no badge.
   - An integrity hold stays out of the integrity inbox.
   - Integrity, the Overview, Deliberations (D87 (6)), Peer Review and the meeting cards are
     deferred to their own short plans.

### Commits
- `00b7ccad9`…`9110a35f3`, merge `ab691262d`: PR #724
- `a8fc65a8c`, `7807788d2`, `6fa5bc08b`, merge `3a43cd08b`: PR #725
- `0f0bc944a`, merge `379fd4566`: PR #726
- `a07e9e2df`…`47b1245be`, merge `32f1d7a0b`: PR #727
- `3e402b2f1`, `87c910f16`, `1b5996481`, `a03b2cb57`: docs for D87 and the merges
- `9241a46b3`, `35874eb4d`, `9e7a665f5`, `388bc9929`: build plan, draft → approved (D88)
- This commit: the Session 721 prompt and the claim-evidence pilot row

## Next Items

### Verified Open

1. **Build PR 1 of the ask model build plan** (section 3). Evidence:
   `docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md`, approved in D88.
   - Branch from `main` and write the `/contract-reconcile` Mode B invariant table first.
   - Files:
     - `lib/services/workbench/j27-obligations.js` (new)
     - `j27-read-model-inputs.js`: three separate batch reads (band, drop reason, integrity),
       each failing only for its own key
     - `j27-integrity-jobs.js`: a request-id-driven query with effective job state and
       `latestDecision` beside `reviewed`
     - `dashboard-service.js`: `viewerIsLead` per row plus a `viewer` object
     - `resolve-request.js` and its service: pass the caller's mapped identity
     - `phase-admission.js`: an admission diagnostic
     - `useJ27CycleRows.js`: keep `viewer`, tolerate it missing
     - `j27PageStage.js`
   - Tier 2 before merge:
     - characterization tests and integration parity tests with each new read failing;
     - a Preview check that nothing looks different;
     - the last good Production deployment recorded;
     - the owner's go.
2. **PR 2** (section 4) after PR 1: ship it between two triage meetings with a note to PDs.
3. Triage meeting rehearsal remainder, not yet tried: viewer mode, two windows at once, and
   re-running a close.

### Owner Decision Needed

1. Ask model questions 7–10 (integrity hold blocking invitations; Peer Review follow-up timing;
   the staff review summary owner; a reconciliation line). Each waits for its later plan
   (build plan section 5).
2. Older: making `AUTOMATIC_INTEGRITY_SCREENING` a readable Vercel variable; draft addressing
   differs between invite and decline (owner or Connor to check in Dynamics).

### Verify Before Acting

1. Worktree and merged-branch cleanup: run the preservation preflight first
   (`docs/PARALLEL_AGENT_WORKTREE_RUNBOOK.md`). Keep `outputs/j27-staff-release`.
2. Carried from Session 718 (not rechecked):
   - The Chairs dropdown save is sandbox-only (`scoring-service.js:74-76`).
   - Watch the first live proposals.

### Parked

1. Dependabot #151 (glob): owner, 2026-12-06, leave open. Two other alerts on `main` not looked at.

### Blocked

1. The discipline editor waits on Connor's `prvAppendTowmkf_ProgramLevel3` (not rechecked).

### Do Not Reopen Without New Decision

1. Retrying a skipped integrity screen at the Final close (owner, 2026-12-07).
2. The close kind has no default; the names are Triage, Semifinal and Final; "test close", not
   "rehearsal" (owner, 2026-12-09, #727).
3. "Assign a lead PD" counts in no badge, and an integrity hold stays out of the inbox (D88).
4. Slice 2b late closes and draft emails were rehearsed on Production 2026-12-08; do not repeat.

## Gotchas

- **Owner-run Production Postgres reads:** worktrees are not linked to Vercel, so pull env from
  the main checkout:
  `cd ~/Code/WMKF_Apps && vercel env pull --environment=production <scratch>/prod.env`, then
  `PGOPTIONS='-c default_transaction_read_only=on' psql "$POSTGRES_URL" -c "<query>"`. Delete
  the file afterwards. Never run Production reads yourself; hand the owner the command.
- **Run every `npm run` step in `.github/workflows/test.yml` before opening a PR.**
- In a worktree, `node_modules` is a symlink. A chained `rm node_modules && …` can stop a commit
  silently (Session 720, #725); check `git log` after committing.
- The Codex plugin on this machine is **1.0.4**:
  `node ~/.claude/plugins/cache/openai-codex/codex/1.0.4/scripts/codex-companion.mjs task --fresh --effort high "<brief>"`
  runs a read-only review. Codex cannot commit.
- A plan doc that names a source file must have read it this session; a hook blocks the write
  otherwise.
- **The build plan's viewer flags are computed on the server.** Do not send a system user id to
  the browser. `canManage` and `programDirector` already ride on each row
  (`dashboard-service.js:414-437`).
- A Preview reading Production shows no `recommend` step: `rationaleFieldReady()` is false there.
- Stacked PRs: keep the base branch when merging the lower PR, then `gh pr edit <n> --base main`.
- Interlock env for owner-run Production scripts: `DATAVERSE_ALLOW_PROD_READS=yes`. Writes also
  need `DATAVERSE_PROD_WRITE_ACK="<purpose> <UTC date>"`.
- Any `npm install` drops workflow's nested chokidar 5 / readdirp 5 from the lockfile (memory
  `project-ci-npm10-lockfile-parity`).
- The git stash list is shared with other agents; use a temporary commit.
- Hidden test requests: a new staff list must use `useShowTestRequests` + `TestRequestsToggle`.

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| J27 PD ask model (Claude) | `docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md` | Approved (D88); PR 1 not started |
| Workbench phase-list UI (Claude) | `docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md` | Part D merged (#724); parts A and C go into ask model PR 2; part B after it |
| J27 triage (D83) | `docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md` | Live; rehearsal fixes merged (#727); viewer mode, two windows and re-run untested |
| J27 submission report (Codex) | [December 8 analysis and presentation handoff](docs/plans/J27_SUBMISSION_ANALYSIS_HANDOFF_2026-12-08.md) | Complete |
| Test Request Factory J27 clones (Claude) | `docs/TEST_REQUEST_FACTORY_FORM_RUNBOOK.md` | Live |
| Advisor emails (Claude) | `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | Live |
| Memory hygiene (Codex) | `docs/audits/memory-routine-audit-2026-12-06.md` | Next audit when the router nears 8 KiB |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness`; PR #688 open | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |

Previous handoff: `git show 267bf0eca:SESSION_PROMPT.md`.

## Testing

```bash
npx jest tests/unit/j27-read-model.test.js tests/unit/j27-read-model-inputs.test.js tests/unit/j27-cycle-rows.test.js
npx jest tests/unit/triage-meeting-service.test.js tests/unit/workbench-triage-meeting.test.js
```
