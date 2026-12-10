# Session 723 Prompt — J27: PD Notes live; pick the owner's next change

## Session 722 summary (Claude, 2026-12-09 to 12-10)

### What Was Completed

1. **Production check of #729–#733 (owner):** Initial Assessment looks good, Group by
   discipline works, and the first visit opens Overview. The other tabs had no requests to
   check. Recorded in `8683c8653`.
2. **Dependabot:** #152 (unzipper) fixed by moving exceljs's unzipper to 0.12.5 (#734,
   `dddfb8553`); the alert is closed. #151 (glob) stays parked (owner, again this session).
3. **PD Notes, planned, built and live (D92):**
   - One shared, staff-only note per J27 request, `wmkf_pdnotes` (Memo, 100,000 characters),
     workbook column Y and the cycle plan's D1 staff notes. No entry history; never shown to
     the Chairs or Board.
   - Editable on the request page's Overview and Initial Assessment tabs and, closed behind a
     caret, on each triage meeting card. Any Workbench staff member may save, as themselves.
   - A save compares the stored notes' SHA-256 hash with the version the editor loaded, then
     PATCHes with a fresh ETag (one retry on 412). A browser store keeps drafts across card
     remounts, and drafts of requests that leave the meeting go to an "Unsaved PD Notes" panel.
   - Plan: five revisions, three Codex reviews, and an owner exception with no rehearsal
     allowlist. Code: one Codex review (request changes; all 8 findings fixed).
   - Merged as #736 (`75ca5ea74`). The owner applied wave 44 to Production only on
     2026-12-10 UTC. Claude set `WORKBENCH_PD_NOTES_READY=on` (Config) with the Vercel CLI and
     redeployed Production. The owner tested and reports it working fine.
4. **Docs:** route matrix, service catalog, canonical counts, Atlas, alignment log D92, the
   cycle plan, the workbook field map, and a `DEVELOPMENT_LOG.md` milestone entry.

### Commits
- `8683c8653`: Production check of #729–#733 recorded
- `e0f774166`, merge `dddfb8553` (#734): unzipper override
- Plan: `f3c99ebc8`, `611c084da`, `67760444d`, `76a4123ab`, `271ae42ed`, `0962e7470`
- Build: `9a182ae8b`, `7ce93a84a`, `047e3909c`; merge `75ca5ea74` (#736)
- `61ac3eee5`, `7e8e440bb`: merge and live state recorded
- This commit: the owner's test result, the plan's release section, the milestone entry and
  this handoff

## Next Items

### Verified Open

1. **The owner's next Initial Assessment change.** Their list had grouping, All requests
   grouping, first visit and PD Notes; ask what is next.
2. **PD Notes leftovers (small):** confirm with the owner that test notes were cleared after
   their test (not reported). The plan's rehearsal list is in section 2, step 5.
3. **Ask model next areas** (`docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md` section 5,
   each with its own short plan): Peer Review (waits on questions 8 and 9), integrity
   obligations (question 7 and new question 2), Deliberations before the presentation,
   Overview, and the meeting cards.
4. **Small, no decision needed:** phase-list part B leftovers (the amber left edge, the
   selected-chip fill, rounded-md tags); the Integrity tab refreshing the request page strip
   after a decision (Codex PR 2 finding).
5. **Personnel surname-only underlines** (owner and Connor): correct 1003594 and 1003926 by
   hand; decide on the proposed `intake.personnel` wording
   (`docs/plans/STAFF_NARRATIVE_HTML_PLAN_2026-12-03.md`, last section); recheck the other
   intake prompt versions in Admin.
6. Triage meeting rehearsal remainder: viewer mode, two windows at once, re-running a close.
   With PD Notes on, avoid saving notes on a request while its close runs (plan section 5).

### Owner Decision Needed

1. Ask model questions 7–10 (build plan section 5).
2. Older: making `AUTOMATIC_INTEGRITY_SCREENING` a readable Vercel variable; draft addressing
   differs between invite and decline.

### Verify Before Acting

1. Whether triage reason 682090008 "Solid not spectacular" exists as a live Dynamics option is
   unchecked; the code (#725) offers it only once it exists.
2. Worktree and merged-branch cleanup: run the preservation preflight first
   (`docs/PARALLEL_AGENT_WORKTREE_RUNBOOK.md`). Merged branches include
   `claude/j27-ask-model-pr1`, `-pr2`, `j27-chip-colour`, `j27-group-by-discipline`,
   `j27-group-all-requests`, `j27-first-visit-overview`, `dependabot-unzipper` and
   `j27-pd-notes`. Keep `outputs/j27-staff-release`.
3. Carried from Session 718 (not rechecked): the Chairs dropdown save is sandbox-only
   (`scoring-service.js:74-76`).

### Parked

1. Dependabot #151 (glob): owner, 2026-12-06 and again 2026-12-09. No patched glob 7.x or
   10.x; not reachable from app input.

### Blocked

1. The discipline editor waits on Connor's `prvAppendTowmkf_ProgramLevel3` (not rechecked).

### Do Not Reopen Without New Decision

1. PD Notes scope (D92): one field, no history, staff only; Overview and Initial Assessment
   plus meeting cards, not later phases; no sandbox step; no rehearsal allowlist.
2. The note to PDs about the ask model is dropped (D89).
3. Chip colours (D90), discipline grouping (D91), first visit opening Overview.
4. Retrying a skipped integrity screen at the Final close (owner, 2026-12-07).
5. "Assign a lead PD" counts in no badge; an integrity hold stays out of the inbox (D88).

## Gotchas

- **Owner-run Production Postgres reads:** worktrees are not linked to Vercel, so pull env from
  the main checkout:
  `cd ~/Code/WMKF_Apps && vercel env pull --environment=production <scratch>/prod.env`, then
  `PGOPTIONS='-c default_transaction_read_only=on' psql "$POSTGRES_URL" -c "<query>"`. Delete
  the file afterwards. Never run Production reads yourself; hand the owner the command.
- **Run every `npm run` step in `.github/workflows/test.yml` before opening a PR.**
- In a worktree, `node_modules` is a symlink. A chained `rm node_modules && …` can stop a commit
  silently (Session 720, #725); check `git log` after committing.
- The Codex plugin on this machine is **1.0.6** (was 1.0.4):
  `node ~/.claude/plugins/cache/openai-codex/codex/1.0.6/scripts/codex-companion.mjs task --fresh --effort high "<brief>"`
  runs a read-only review. Codex cannot commit.
- A plan doc that names a source file must have read it this session; a hook blocks the write
  otherwise.
- **The build plan's viewer flags are computed on the server.** Do not send a system user id to
  the browser. `canManage` and `programDirector` already ride on each row
  (`dashboard-service.js:414-437`).
- A Preview reading Production shows `recommend` as "cannot be recorded on this site": `rationaleFieldReady()` is false there, so amber and counted rows can only be seen on Production.
- Stacked PRs: keep the base branch when merging the lower PR, then `gh pr edit <n> --base main`.
- Interlock env for owner-run Production scripts: `DATAVERSE_TARGET_INTERLOCK=on DATAVERSE_ALLOW_PROD_READS=yes`, inline on the
  command. Writes also need `DATAVERSE_PROD_WRITE_ACK="<purpose> <UTC date>"`; the UTC date rolls
  over in the Pacific afternoon (`date -u +%F`).
- Any `npm install` drops workflow's nested chokidar 5 / readdirp 5 from the lockfile (memory
  `project-ci-npm10-lockfile-parity`).
- The git stash list is shared with other agents; use a temporary commit.
- Hidden test requests: a new staff list must use `useShowTestRequests` + `TestRequestsToggle`.

- **Codex reviews:** run the companion script from Bash with `dangerouslyDisableSandbox`. The
  repo's review guard blocks starting Codex as a `codex:codex-rescue` agent for a review.
- **Don't poll deploys** unless the owner asks for a step that needs the deploy (Session 722
  waited on the merge deploy before the env switch).
- **`vercel env add` defaults Production variables to a hidden secret.** For a readiness switch
  pass `--no-sensitive` (`--value on --no-sensitive --force --yes`) so its value stays readable,
  like `WORKBENCH_OFFRAMP_READY`. Check a value without `vercel env pull` writing every secret
  to disk.
- **The local full `test:ci` run exceeds 10 minutes** and unrelated suites time out under load,
  differently each run; run it in the background and rely on CI's Jest for the clean result.
- `gh pr merge --match-head-commit` needs the full SHA: `$(git rev-parse origin/<branch>)`.
- Browser-remembered choices on the J27 lists: `wmkf.showTestRequests`, `wmkf.groupByDiscipline`,
  `wmkf.openedRequests` (localStorage). Tests that render the list should clear localStorage.

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| J27 PD ask model (Claude) | `docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md` | PR 1 and PR 2 merged and checked on Production (Initial Assessment only); next areas in section 5 |
| Workbench phase-list UI (Claude) | `docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md` | D, A, C's PI/PD line, chip colour merged; rest of B and C open |
| J27 list grouping and first visit (Claude) | D91; `docs/plans/J27_REQUEST_FIRST_VISIT_OVERVIEW_PLAN_2026-12-09.md` | Merged (#731–#733); grouping and first visit checked on Production |
| J27 PD Notes (Claude) | `docs/plans/J27_PD_NOTES_PLAN_2026-12-09.md`; D92 | Live in Production (#736, wave 44, switch on); owner test passed |
| J27 triage (D83) | `docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md` | Live; viewer mode, two windows and re-run untested |
| Test Request Factory J27 clones (Claude) | `docs/TEST_REQUEST_FACTORY_FORM_RUNBOOK.md` | Live |
| Advisor emails (Claude) | `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | Live |
| Memory hygiene (Codex) | `docs/audits/memory-routine-audit-2026-12-06.md` | Next audit when the router nears 8 KiB |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness`; PR #688 open | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |

Previous handoff: `git show 7e8e440bb:SESSION_PROMPT.md`.

## Testing

```bash
npx jest tests/unit/workbench-pd-notes tests/unit/workbench-triage-meeting-pd-notes.test.js tests/unit/workbench-request-page-pd-notes.test.js tests/unit/execute-prompt-pd-notes-staff-only.test.js
npx jest tests/unit/j27-ask-view.test.js tests/unit/j27-ask-list.test.js tests/unit/j27-ask-model-parity.test.js
```
