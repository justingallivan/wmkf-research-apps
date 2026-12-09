# Session 719 Prompt — Workbench phase-list UI refinement (plan written, not started)

## Session 718 summary (Claude, 2026-12-08)

Short session. The owner started the triage UI/UX work on the Workbench Initial Assessment tab list.

### What Was Completed

1. **Impeccable critique** of the Initial Assessment list (`J27RequestList.js` and neighbours):
   dual-agent, 24/40, 17 findings (0 P0, 3 P1). Detector 0 findings. Snapshot:
   `.impeccable/critique/2026-12-08T22-04-26Z__shared-components-workbench-j27requestlist-js.md`.
2. **Owner opinion:** too much on screen, no colour to guide the eye, too many text treatments.
   Owner picked "numbers that disagree" first and the three P1s (F1 scope count, F2 tab badge,
   F6 Scored idle line) as scope.
3. **Plan written:** `docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md` (draft): A density cut,
   B status colour, C four text roles, D counts that agree. No code changed.

### Commits
- This commit: plan, critique snapshot, pilot observation row, Session 719 prompt

## Next Items

### Verified Open

1. **Done in Session 717, do not repeat:** slice 2b items 5 (#719) and 6 (#720) are deployed, and
   the about-50 and final closes were rehearsed on Production test requests 2026-12-08 (results in
   `docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md` section 6). Another rehearsal would
   repeat Production writes, and a test Recommended Invite runs another paid screen.
2. **Draft emails rehearsed 2026-12-08** on 1004092 (invite) and 1004093 (decline): one
   unsent draft each, all recipients test contacts on icloud.com (plan section 6). Clones
   need `wmkf_request_type` and `wmkf_type` set by hand for this. Body text not checked.
3. **Workbench phase-list UI plan** (`docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md`):
   owner answered section 4 on 2026-12-08 (order D, then A+C, then B; scope counts follow the tab;
   a Scored request without a stored rationale owes a step; one labelled PI/PD meta line). Build on
   a branch. Runtime UI: Tier 1+, not direct to `main`.
4. **Driver confusion from the rehearsal (owner, 2026-12-08), not yet decided:** "could not be
   read" for hand-made test requests; the close defaults to Ordinary; several labels for one
   action; a drag snaps back silently while the close panel is open; a move Below waits for a
   separate button and locks the board.
5. Slice 2a rehearsal remainder: viewer mode, two-window conflict and the close re-run were not
   exercised (the reason picker and Move to menu were used in the 2026-12-08 rehearsal).
6. Carried from Session 706, not rechecked: consultant-input label; ask-to-read (D83 (7));
   Previous / Next on the recommendation block.

### Owner Decision Needed

1. Optional: re-add `AUTOMATIC_INTEGRITY_SCREENING` as a readable (non-secret) Vercel variable so
   its value is auditable, as `DATAVERSE_DAL_ENFORCEMENT` was (S414). It is on, stored hidden.
2. Draft addressing differs: the invite goes To the org leader with three Cc; the decline goes To
   the Liaison, Cc the PI. Owner or Connor to confirm in Dynamics.
3. After-launch J27 UI items (owner 2026-12-06): one status vocabulary; Initial Assessment layout;
   "← Back to Workbench" loses the view; Take over has no confirmation; Close among the view
   filters; `ReviewerStatusIndicator.js:54` 10px text.
4. Session 705 carryovers: J27 Find enablement, tracking summary approvals, offramped proposals in
   Proposal Ranking, stage 9 review, keyword suggestions, Sonnet Find promotion.

### Verify Before Acting

1. **Chairs dropdown save is still sandbox-only** (`scoring-service.js:74-76` refuses anything but
   a ready sandbox factory request). The final close writes the Chairs values itself; check the plan
   before treating the dropdown as something to open.
2. **Watch the first live proposals** on the Workbench lists and the triage meeting. Not rechecked
   this session; the December 8 submission analysis covers the counts (table below).
3. **Worktree and branch cleanup** (preservation preflight first): merged
   `.claude/worktrees/triage-integrity-real` (branch `claude/triage-final-close`); remote branches
   `claude/triage-integrity-real`, `claude/triage-final-close`; the older Claude worktrees listed in
   `git worktree list`; many prunable `/private/tmp/wmkf-*` Codex worktrees. Keep
   `outputs/j27-staff-release` (active Codex work).

### Parked

1. Dependabot #151 (glob): owner 2026-12-06, leave open, low risk. GitHub reported 2 open alerts
   on `main` (1 high, 1 moderate) on 2026-12-08; not looked at.

### Blocked

1. Discipline editor (`origin/claude/discipline-editor-on-main`) waits on Connor's
   `prvAppendTowmkf_ProgramLevel3`. Not rechecked.

### Do Not Reopen Without New Decision

1. Retrying a skipped integrity screen at the final close (owner confirmed, 2026-12-07).
2. Connor's Word check of the HTML intake prompts: his to run (owner, 2026-12-06).
3. Board lists tab keeps its own test mode (owner, 2026-12-06).

## Gotchas

- **Owner-run Production Postgres reads**: worktrees are not linked to Vercel, so pull env from the
  main checkout. `POSTGRES_URL` pulls in clear text (most other secrets do not):
  `cd ~/Code/WMKF_Apps && vercel env pull --environment=production <scratch>/prod.env`, then
  `PGOPTIONS='-c default_transaction_read_only=on' psql "$POSTGRES_URL" -c "<query>"`; delete the file.
  Never run Production reads yourself; hand the owner the command.
- `scripts/apply-migrations.js` reads migrations from its own directory, applies every untracked
  file (no dry run) and only fills env vars that are unset. To apply a migration that is only on a
  branch, run that worktree's copy of the script with an explicit `POSTGRES_URL`.
- **Run every `npm run` step in `.github/workflows/test.yml` before opening a PR**:
  `check:model-override-warming` failed #718 on CI. A route that only queues the integrity workflow
  uses the `// model-override-warming:ignore reason=…` marker (as `scoring.js` does).
- Stacked PRs: keep the base branch when merging the lower PR, then `gh pr edit <n> --base main`.
  Deleting the base branch on merge auto-closes the PR above it.
- Dataverse audit: read the `audits` table with `objecttypecode eq '<table>' and _objectid_value eq <id>`
  (without the type condition it 403s).
- Interlock env for owner-run Production scripts: `DATAVERSE_ALLOW_PROD_READS=yes`; writes also need
  `DATAVERSE_PROD_WRITE_ACK="<purpose> <UTC date>"`.
- Codex plugin path is **1.0.4** (`~/.claude/plugins/cache/openai-codex/codex/1.0.4/scripts/codex-companion.mjs review --wait --base main`); a Codex rescue delegation needs the "CODEX RESCUE HANDOFF"
  preface plus traced file:line evidence (a hook enforces it). Codex cannot commit.
- Any `npm install` drops workflow's nested chokidar 5 / readdirp 5 from the lockfile (memory
  `project-ci-npm10-lockfile-parity`).
- The git stash list is shared with other agents; use a temporary commit.
- Hidden test requests: a new staff list must use `useShowTestRequests` + `TestRequestsToggle`.
- Memory router routes working norms through `.claude-memory/reference-working-norms.md`.

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| Workbench phase-list UI (Claude) | `docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md` | Part D built on branch `claude/phase-list-counts` (PR open); then A+C, then B |
| J27 triage (D83) | `docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md` | Slice 2b live (#714–#720); late closes and drafts rehearsed on Production 2026-12-08; UI/UX next |
| J27 submission report (Codex) | [December 8 analysis and presentation handoff](docs/plans/J27_SUBMISSION_ANALYSIS_HANDOFF_2026-12-08.md) | Complete. Resume edits in the saved 11-slide Spaces deck. |
| Test Request Factory J27 clones (Claude) | `docs/TEST_REQUEST_FACTORY_FORM_RUNBOOK.md` | Live; readiness at the clone's current phase (#716) |
| Advisor emails (Claude) | `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | Live; three groups since #711 |
| J27 staff UI review (Claude) | `.impeccable/critique/2026-12-07T02-39-21Z__shared-components-workbench-workbenchshell-js.md` | #704–#712 live; after-launch decisions listed above |
| Memory hygiene (Codex) | `docs/audits/memory-routine-audit-2026-12-06.md` | Next audit when the router nears 8 KiB |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness` | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |

Previous handoff: `git show 8c32eec06:SESSION_PROMPT.md`.

## Testing

```bash
npx jest tests/unit/triage-meeting-service.test.js tests/unit/workbench-triage-meeting.test.js
TEST_REQUEST_LEDGER_REQUIRE=1 TEST_REQUEST_LEDGER_TEST_URL=postgres://postgres:ledger@127.0.0.1:5433/ledger \
  npx jest tests/integration/triage-close.pg.test.js tests/integration/j27-integrity --runInBand
```
