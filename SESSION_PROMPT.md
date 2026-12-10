# Session 722 Prompt — J27 after the Initial Assessment switch: Production check, then the owner's next changes

## Session 721 summary (Claude, 2026-12-09)

The owner had Claude build and merge ask model PR 1 and PR 2, then four Initial Assessment
changes they asked for. No PD but the owner uses the app yet (D89), so each shipped when built.

### What Was Completed

1. **Ask model PR 1 (#728):** invisible foundation. A Codex review was run first. The Tier 2
   Preview check passed, as did the post-merge Production check (no visible change).
2. **Ask model PR 2 (#729):** the Initial Assessment list, badge, filters, closed rows and the
   request page strip run on the ask model. Layout B8 and part A are included. A Codex review
   found 1 blocker and 6 should-fix items; all were fixed except the Integrity tab not refreshing
   the strip, which predates PR 2 (build plan section 10). The note to PDs is dropped (D89).
3. **Chip colour (#730, D90):** green moving on, rose out or done, yellow needs work or
   undecided, grey otherwise, on every J27 tab. The row drops "Recommend Save or Triage" under a
   yellow chip. Phase-list plan section 9.
4. **Group by discipline (#731, #733, D91):** branch sections with group subheadings from the
   primary keyword (`_wmkf_programareaserved_value`). It's on every J27 list tab, off by
   default, and remembered in the browser. The dashboard reads the Keywords table once per list.
5. **First visit opens Overview (#732):** an unopened request's list link says `tab=overview`.
   The page remembers a request once its context loads. The plan had a Codex review (approve
   with changes, all taken). Plan:
   `docs/plans/J27_REQUEST_FIRST_VISIT_OVERVIEW_PLAN_2026-12-09.md`.
6. **Personnel underline investigation** (after the first handoff):
   - New owner-run probe `scripts/probe-personnel-underline.cjs` (`9727be725`, dates added in
     `6069c8717`). It prints request numbers and counts only.
   - Result: 2 of 499 underlined Personnel paragraphs mark only surnames, 1003594 and
     1003926. The model's `intake.personnel` v7 output already had it; no staff edit caused it.
   - 1003594 was submitted 2026-12-03, not 12/7, and intake ran that afternoon on current
     prompts.
   - The intake flow doc's prompt versions were updated (`82f40acb2`). The finding and the
     proposed prompt wording are in `docs/plans/STAFF_NARRATIVE_HTML_PLAN_2026-12-03.md`
     (last section).
7. **Docs:** #729–#733 are marked merged across the plans, the catalog, the Atlas and the
   cycle-page rules memory. A milestone entry is in `DEVELOPMENT_LOG.md`.

### Commits
- Merges: `180ccb1fe` (#728), `019d1cfef` (#729), `2e3d4a683` (#730), `cdc8c4cce` (#731),
  `5eab88eb8` (#732), `4a4bfd82f` (#733)
- `23c098cb4`: PR #728 Production check recorded
- `9727be725`, `6069c8717`: Personnel underline probe; `82f40acb2`: intake flow doc prompt versions
- This commit: the Personnel follow-up docs and handoff update
- `770474b60`: the Session 722 prompt, the merge reconciliation, the milestone entry and the
  claim-evidence pilot row

## Next Items

### Verified Open

1. **Post-merge Production check of #729–#733 (owner).** Not yet done; the owner said they'd
   check after deploy. Look at:
   - Initial Assessment: chip colours, no repeated recommend line, "N need you", "Needs a step"
     and "Needs attention";
   - "Group by discipline" on a phase tab and on All requests: real branch and group names, and
     "No discipline keyword";
   - first visit lands on Overview, and the second on the phase;
   - the other tabs' chips.

   Rollback: `wmkfresearchapps-m2rtjdy09`, the Production deployment from before #729. Record the
   result in build plan section 10 and the first-visit plan section 8.
2. **The owner's further Initial Assessment changes.** They had a list; three are done (grouping,
   All requests grouping, first visit). Ask for the next one.
3. **Ask model next areas** (build plan section 5, each with its own short plan):
   - Peer Review: waits on ask model questions 8 and 9;
   - integrity obligations: question 7 and new question 2;
   - Deliberations before the presentation;
   - Overview;
   - the meeting cards.
4. **Small, no decision needed:**
   - phase-list part B leftovers: the amber left edge, the selected-chip fill, rounded-md tags;
   - the Integrity tab refreshing the request page strip after a decision (Codex PR 2 finding,
     not fixed).
5. **Personnel surname-only underlines** (owner and Connor):
   - correct 1003594 and 1003926 by hand with Edit;
   - decide whether to publish the proposed `intake.personnel` wording (plan above, last
     section), after testing it on a test request;
   - recheck the other intake prompt versions in Admin; the intake flow doc lists the versions
     that ran on 2026-12-03, and only Personnel v7 is confirmed current.
6. Triage meeting rehearsal remainder: viewer mode, two windows at once, and re-running a close.

### Owner Decision Needed

1. Ask model questions 7–10 (build plan section 5).
2. Older: making `AUTOMATIC_INTEGRITY_SCREENING` a readable Vercel variable; draft addressing
   differs between invite and decline.

### Verify Before Acting

1. Whether triage reason 682090008 "Solid not spectacular" exists as a live Dynamics option is
   unchecked. The code (#725) offers it only once the option exists. The Atlas tag was corrected
   this session.
2. Worktree and merged-branch cleanup: run the preservation preflight first
   (`docs/PARALLEL_AGENT_WORKTREE_RUNBOOK.md`). Today's merged branches are
   `claude/j27-ask-model-pr1`, `-pr2`, `j27-chip-colour`, `j27-group-by-discipline`,
   `j27-group-all-requests` and `j27-first-visit-overview`. Keep `outputs/j27-staff-release`.
3. Carried from Session 718 (not rechecked): the Chairs dropdown save is sandbox-only
   (`scoring-service.js:74-76`).

### Parked

1. Dependabot #151 (glob): owner, 2026-12-06, leave open.

### Blocked

1. The discipline editor waits on Connor's `prvAppendTowmkf_ProgramLevel3` (not rechecked).

### Do Not Reopen Without New Decision

1. The note to PDs about the ask model is dropped (owner, D89).
2. Chip colours (D90), discipline grouping (D91), and first visit opening Overview with any
   successful open counting (owner, 2026-12-09).
3. Retrying a skipped integrity screen at the Final close (owner, 2026-12-07).
4. "Assign a lead PD" counts in no badge; an integrity hold stays out of the inbox (D88).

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
- A Preview reading Production shows `recommend` as "cannot be recorded on this site": `rationaleFieldReady()` is false there, so amber and counted rows can only be seen on Production.
- Stacked PRs: keep the base branch when merging the lower PR, then `gh pr edit <n> --base main`.
- Interlock env for owner-run Production scripts: `DATAVERSE_ALLOW_PROD_READS=yes`. Writes also
  need `DATAVERSE_PROD_WRITE_ACK="<purpose> <UTC date>"`.
- Any `npm install` drops workflow's nested chokidar 5 / readdirp 5 from the lockfile (memory
  `project-ci-npm10-lockfile-parity`).
- The git stash list is shared with other agents; use a temporary commit.
- Hidden test requests: a new staff list must use `useShowTestRequests` + `TestRequestsToggle`.

- **Codex reviews:** run the companion script from Bash with `dangerouslyDisableSandbox`. The
  repo's review guard blocks starting Codex as a `codex:codex-rescue` agent for a review.
- **Don't poll deploys.** The owner says when Vercel has deployed.
- `gh pr merge --match-head-commit` needs the full SHA: `$(git rev-parse origin/<branch>)`.
- Browser-remembered choices on the J27 lists: `wmkf.showTestRequests`, `wmkf.groupByDiscipline`,
  `wmkf.openedRequests` (localStorage). Tests that render the list should clear localStorage.

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| J27 PD ask model (Claude) | `docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md` | PR 1 and PR 2 merged; Production check of PR 2 pending; next areas in section 5 |
| Workbench phase-list UI (Claude) | `docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md` | D, A, C's PI/PD line, chip colour merged; rest of B and C open |
| J27 list grouping and first visit (Claude) | D91; `docs/plans/J27_REQUEST_FIRST_VISIT_OVERVIEW_PLAN_2026-12-09.md` | Merged (#731–#733); Production check pending |
| J27 triage (D83) | `docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md` | Live; viewer mode, two windows and re-run untested |
| Test Request Factory J27 clones (Claude) | `docs/TEST_REQUEST_FACTORY_FORM_RUNBOOK.md` | Live |
| Advisor emails (Claude) | `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | Live |
| Memory hygiene (Codex) | `docs/audits/memory-routine-audit-2026-12-06.md` | Next audit when the router nears 8 KiB |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness`; PR #688 open | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |

Previous handoff: `git show 26c841bd8:SESSION_PROMPT.md` (with the D89 edit in `e18f0c5d2`).

## Testing

```bash
npx jest tests/unit/j27-ask-view.test.js tests/unit/j27-ask-list.test.js tests/unit/j27-ask-model-parity.test.js
npx jest tests/unit/workbench-shell-j27-layout.test.js tests/unit/workbench-request-page-context.test.js tests/unit/j27-opened-requests.test.js tests/unit/j27-discipline-dashboard.test.js
```
