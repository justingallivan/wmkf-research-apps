# Session 717 Prompt — Triage slice 2b items 5–6; rehearse the late closes

## Session 716 summary (Claude, 2026-12-07)

Launch day. The triage slice 2b build plan was written, reviewed and built through items 1–4. All
four items are merged to `main` and deployed, and their migrations (121, 122, 123) were applied to
Production by the owner. No Production about-50 or final close has run yet.

### What Was Completed

1. **Slice 2b build plan** (`docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md`): drafted,
   owner answers Q1–Q10 recorded, contract-reconcile and a Codex plan review folded in. Owner
   decisions: rehearse on Production test requests (each test Recommended Invite runs a real paid
   screen); build order in section 8a; close scope ships first.
2. **Decline reason with Recommended Do Not Invite** [VERIFIED via sandbox probe, plan line ~221]:
   resolved the previous handoff's open question.
3. **Item 1, close scope** (#714, migration 121): real-only or test-only closes, enforced on the server.
4. **Item 2, manifest close engine and the about-50 close** (#715, migration 122).
5. **Factory readiness at the clone's current phase** (#716) and Q10 answered: the Chairs value
   creates a draft email Sarah sends.
6. **Item 3, integrity screening for real requests** (#717, `306fb412a`): real requests and
   Production Factory test requests; every screening read is scoped to the screening target's host.
7. **Item 4, the final close** (#718, `cab2b4e54`, migration 123): Scored + Above → Recommended
   Invite (reserves and starts the integrity screen before writing); Scored + Below → Recommended
   Do Not Invite with the reason, read back; never scored + Below → Not Scored. Refused while
   anything in scope is in the Bubble, has no lead PD recommendation, is Above but not Scored, or
   when screening is off. Two Codex review rounds; every safeguard mutation-checked.
   Owner decisions (2026-12-07): retry a screen job that was never claimed **or was skipped**;
   proposals that join after the final close starts are named as undecided, not blocking.
8. **Owner-facing wording**: use the Dynamics labels (Recommended Invite / Recommended Do Not
   Invite), never plan shorthand like "Chairs yes"
   (`.claude-memory/feedback-no-item-codes-in-owner-facing-text.md`).
9. **psql installed** on this Mac (Homebrew `libpq` 19, PATH in `~/.bash_profile`).

### Commits (merges on `main`)
- `db3377ba6` #714 close scope · `61425e03e` #715 close engine · `9ad58aa92` #716 Factory readiness
- `306fb412a` #717 integrity for real requests · `cab2b4e54` #718 final close
- This commit: merge-status reconciliation (plan, Atlas, catalog, route matrix), DEVELOPMENT_LOG
  milestone, claim-evidence pilot row, Session 717 prompt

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

1. **`AUTOMATIC_INTEGRITY_SCREENING=on` in Production: resolved 2026-12-08 (Session 717).** It did
   not exist (screening was off); it was added by CLI with the owner's go and Production redeployed.
   The owner chose to leave it on for the January final close. See the rehearsal results in
   `docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md` section 6.
2. After-launch J27 UI items (owner 2026-12-06): one status vocabulary; Initial Assessment layout;
   "← Back to Workbench" loses the view; Take over has no confirmation; Close among the view
   filters; `ReviewerStatusIndicator.js:54` 10px text.
3. Session 705 carryovers: J27 Find enablement, tracking summary approvals, offramped proposals in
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

1. Dependabot #151 (glob): owner 2026-12-06, leave open, low risk.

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
- Codex plugin path is **1.0.6**; a Codex rescue delegation needs the "CODEX RESCUE HANDOFF"
  preface plus traced file:line evidence (a hook enforces it). Codex cannot commit.
- Any `npm install` drops workflow's nested chokidar 5 / readdirp 5 from the lockfile (memory
  `project-ci-npm10-lockfile-parity`).
- The git stash list is shared with other agents; use a temporary commit.
- Hidden test requests: a new staff list must use `useShowTestRequests` + `TestRequestsToggle`.
- Memory router routes working norms through `.claude-memory/reference-working-norms.md`.

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| J27 triage (D83) | `docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md` | Items 1–4 live (#714–#718); items 5–6 next; no Production late close yet |
| J27 submission report (Codex) | `docs/plans/J27_MORNING_REANALYSIS_PROMPT_2026-12-08.md`; worktree `/private/tmp/wmkf-j27-count-dec07` | Morning refresh prompt written 2026-12-07 |
| Test Request Factory J27 clones (Claude) | `docs/TEST_REQUEST_FACTORY_FORM_RUNBOOK.md` | Live; readiness at the clone's current phase (#716) |
| Advisor emails (Claude) | `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | Live; three groups since #711 |
| J27 staff UI review (Claude) | `.impeccable/critique/2026-12-07T02-39-21Z__shared-components-workbench-workbenchshell-js.md` | #704–#712 live; after-launch decisions listed above |
| Memory hygiene (Codex) | `docs/audits/memory-routine-audit-2026-12-06.md` | Next audit when the router nears 8 KiB |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness` | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |

Previous handoff: `git show dcbf57336:SESSION_PROMPT.md`.

## Testing

```bash
npx jest tests/unit/triage-meeting-service.test.js tests/unit/workbench-triage-meeting.test.js
TEST_REQUEST_LEDGER_REQUIRE=1 TEST_REQUEST_LEDGER_TEST_URL=postgres://postgres:ledger@127.0.0.1:5433/ledger \
  npx jest tests/integration/triage-close.pg.test.js tests/integration/j27-integrity --runInBand
```
