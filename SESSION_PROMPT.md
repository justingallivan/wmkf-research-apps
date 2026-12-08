# Session 718 Prompt — J27 triage meeting UI/UX (the rehearsal's confusion points)

## Session 717 summary (Claude, 2026-12-08)

Slice 2b is finished and both late closes were rehearsed on Production. The owner wants the next
session on the triage meeting UI/UX (Verified Open item 3).

### What Was Completed

1. **Slice 2b item 5** (#719): Scored / Not Scored writers retired; PD read-only status line;
   Recommended Do Not Invite reason save.
2. **Slice 2b item 6** (#720, `ad3b65d28`): "Rationale needed" marker and filter.
3. **Production rehearsal** of the about-50 and final closes on clones 1004070, 1004090, 1004091
   (plan section 6): all outcomes, four refusals, one paid screen.
4. **`AUTOMATIC_INTEGRITY_SCREENING=on`** added to Vercel Production by CLI (it did not exist;
   stored as a hidden Secret) and redeployed. Owner: leave it on for January.
5. **#721** (`b5dd6e7e5`): Dynamics names in the lists ("Recommended Invite", "Recommended Do Not
   Invite"); band headings read "(N + M test)" while tests are shown; read-only probe
   `scripts/probe-j27-final-close-rehearsal.mjs`. Six Codex review rounds.
6. **Email rehearsal** (#722, `5a3d4bfb1`) on fresh clones 1004092 and 1004093, with
   `wmkf_request_type` and `wmkf_type` set by a one-off owner-authorized script: one unsent invite
   and one decline draft, all recipients on icloud.com, screen ran on 1004092.
   Factory runs were started from the Production admin page, so they wrote to the Production
   ledger (`TEST_REQUEST_LEDGER_URL`); the host label and run ids were not read.

### Commits (merges on `main`)
- #719 · `ad3b65d28` #720 · `b5dd6e7e5` #721 · `5a3d4bfb1` #722
- This commit: DEVELOPMENT_LOG milestone, Session 718 prompt

## Next Items

### Verified Open

1. **Done in Session 717, do not repeat:** slice 2b items 5 (#719) and 6 (#720) are deployed, and
   the about-50 and final closes were rehearsed on Production test requests 2026-12-08 (results in
   `docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md` section 6). Another rehearsal would
   repeat Production writes, and a test Recommended Invite runs another paid screen.
2. **Draft emails rehearsed 2026-12-08** on 1004092 (invite) and 1004093 (decline): one
   unsent draft each, all recipients test contacts on icloud.com (plan section 6). Clones
   need `wmkf_request_type` and `wmkf_type` set by hand for this. Body text not checked.
3. **Driver confusion from the rehearsal (owner, 2026-12-08), not yet decided:** "could not be
   read" for hand-made test requests; the close defaults to Ordinary; several labels for one
   action; a drag snaps back silently while the close panel is open; a move Below waits for a
   separate button and locks the board.
4. Slice 2a rehearsal remainder: viewer mode, two-window conflict and the close re-run were not
   exercised (the reason picker and Move to menu were used in the 2026-12-08 rehearsal).
5. Carried from Session 706, not rechecked: consultant-input label; ask-to-read (D83 (7));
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
   this session; a Codex submission-report prompt covers the counts (table below).
3. **Worktree and branch cleanup** (preservation preflight first): merged
   `.claude/worktrees/triage-integrity-real` (branch `claude/triage-final-close`); remote branches
   `claude/triage-integrity-real`, `claude/triage-final-close`; the older Claude worktrees listed in
   `git worktree list`; many prunable `/private/tmp/wmkf-*` Codex worktrees. Keep
   `outputs/j27-staff-release` and `/private/tmp/wmkf-j27-count-dec07` (active Codex work).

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
| J27 triage (D83) | `docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md` | Slice 2b live (#714–#720); late closes and drafts rehearsed on Production 2026-12-08; UI/UX next |
| J27 submission report (Codex) | `docs/plans/J27_MORNING_REANALYSIS_PROMPT_2026-12-08.md`; worktree `/private/tmp/wmkf-j27-count-dec07` | Morning refresh prompt written 2026-12-07 |
| Test Request Factory J27 clones (Claude) | `docs/TEST_REQUEST_FACTORY_FORM_RUNBOOK.md` | Live; readiness at the clone's current phase (#716) |
| Advisor emails (Claude) | `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | Live; three groups since #711 |
| J27 staff UI review (Claude) | `.impeccable/critique/2026-12-07T02-39-21Z__shared-components-workbench-workbenchshell-js.md` | #704–#712 live; after-launch decisions listed above |
| Memory hygiene (Codex) | `docs/audits/memory-routine-audit-2026-12-06.md` | Next audit when the router nears 8 KiB |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness` | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |

Previous handoff: `git show 5a3d4bfb1:SESSION_PROMPT.md`.

## Testing

```bash
npx jest tests/unit/triage-meeting-service.test.js tests/unit/workbench-triage-meeting.test.js
TEST_REQUEST_LEDGER_REQUIRE=1 TEST_REQUEST_LEDGER_TEST_URL=postgres://postgres:ledger@127.0.0.1:5433/ledger \
  npx jest tests/integration/triage-close.pg.test.js tests/integration/j27-integrity --runInBand
```
