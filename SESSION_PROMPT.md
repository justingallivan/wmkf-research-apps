# Session 720 Prompt — J27 PD ask model: owner questions, then decide how PRs #724/#725 fit

## Session 719 summary (Claude, 2026-12-08)

The owner went through the phase-list UI plan's questions, Claude built part D and the
"Good but not great" reason on branches, and then, at the owner's request, stepped back
from row-by-row patching to a whole model of what each request asks of a PD.

### What Was Completed

1. **Phase-list UI plan decisions** recorded on `main` (`bac2d70a9`): order D, then A+C, then B;
   scope counts follow the tab ("All in program" counted only while selected); one labelled PI/PD line.
2. **PR #724** (`claude/phase-list-counts`, unmerged, CI green): plan part D. Per-tab scope counts;
   badge reads "N need(s) a staff step"; a Scored proposal in Initial Assessment with no lead-PD
   recommendation owes `record-scoring` ("Recommend Save for now or Triage"); a Scored proposal with
   one shows "Waiting for the next triage meeting". The rationale stays owed only for Recommended
   Invite. D86 added to the alignment log **on that branch only**.
3. **PR #725** (`claude/good-not-great-reason`, unmerged, CI green): triage reason "Good but not
   great" (682090008), offered only once the Dataverse option exists (5-minute cache, 60 s on failure).
   Owner emailed the CSO about the option and its wording.
4. **Preview for #724** repointed to `wmkfresearchapps-preview.vercel.app`, with a branch-scoped
   `DATAVERSE_ALLOW_PROD_READS=yes` (owner-authorized). **Still in place; see Verify Before Acting.**
5. **J27 PD ask model** (`docs/plans/J27_PD_ASK_MODEL_2026-12-08.md`, `b7f5c186d`, draft): Fable
   drafted; Codex and Neon reviewed adversarially in two rounds; three revisions. Three layers:
   standing (Dynamics + meeting band), owned obligations (who, what, before which event, who may act,
   gate, completion), viewer projection (mine amber, others muted, site limits stated). No separate
   "needs sorting out" group; recovery is ordinary obligations clearing from live state. Owner summary
   at the top. Review outputs were in the session scratchpad and are not durable.
6. **Neon reviewer memory** (`f3601c2f4`, `a99fbbd48`).

### Commits
- `bac2d70a9` phase-list plan owner decisions
- `f3601c2f4`, `a99fbbd48` Neon reviewer memory
- `b7f5c186d` J27 PD ask model, draft revision 3
- This commit: Session 720 prompt, pilot observation row

## Next Items

### Owner Decision Needed (ask these first; recommendations from the ask model)

1. **Does a PD's recommendation carry across meetings** (including the about-50 and final closes,
   and a lead reassigned back)? *Recommend: yes, shown with its date.* The model depends on this most.
2. **Does the personal badge count only what the viewer can act on, on this site?** *Recommend: yes.*
3. **Who owns "record the drop reason" and "start the integrity screen"?** *Recommend: the lead PD.*
4. **Is an integrity disposition owed only on flagged screens?** *Recommend: yes, as today.*
5. **Confirm the six closed Phase I statuses;** any other value shows as "cannot tell". *Recommend: yes.*
6. **Should a Deliberations row before its presentation name what is still open?** Reverses D65.
   *Recommend: yes.*
7. **Can wait for the build:** an integrity hold blocking new invitations on the server; when
   Peer Review follow-up becomes owed; who owns the staff review summary; a received / ready / on the
   agenda / closed reconciliation; marking the phase-list plan's "Scored owes a rationale" item superseded.
   Evidence for all: `docs/plans/J27_PD_ASK_MODEL_2026-12-08.md` owner summary and section 7.
8. **How #724 and #725 relate to the ask model:** merge #724 as an interim fix, or rebuild part D on
   the model. #725 waits on the CSO's wording. Also open: the F2 "Needs a step" filter (fold into
   part A?), and whether to run `/contract-reconcile` on #724/#725 before merge.

### Verify Before Acting

1. **Preview cleanup when the owner is done with it:** remove the branch-scoped
   `DATAVERSE_ALLOW_PROD_READS` (Preview, `claude/phase-list-counts`); restore the alias with
   `vercel alias set wmkfresearchapps-azx58jr3q-justin-gallivans-projects.vercel.app wmkfresearchapps-preview.vercel.app`
   (prior target `dpl_8C5J3QpUy5uaPA1VLPAk12FprrRX`); check with `vercel inspect`.
2. **Stale F6 rule on `main`:** `docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md:118` still
   records "a Scored request with no staff rationale owes a step". The #724 branch replaces it; it lands
   on merge. Do not build from the `main` text.
3. Carried from Session 718 (not rechecked): Chairs dropdown save is sandbox-only
   (`scoring-service.js:74-76`); watch the first live proposals; worktree and branch cleanup with the
   preservation preflight (keep `outputs/j27-staff-release`).

### Verified Open (carried from Session 718, not rechecked)

1. Driver confusion from the 2026-12-08 rehearsal: "could not be read" on hand-made test requests;
   close defaults to Ordinary; several labels for one action; silent drag snap-back while the close
   panel is open; a move Below locks the board.
2. Slice 2a rehearsal remainder: viewer mode, two-window conflict, close re-run.
3. Carried from Session 706: consultant-input label; ask-to-read (D83 (7)); Previous / Next on the
   recommendation block.
4. **Do not repeat:** slice 2b late closes and draft emails were rehearsed on Production 2026-12-08.

### Owner Decision Needed (older)

1. Optional: make `AUTOMATIC_INTEGRITY_SCREENING` a readable Vercel variable.
2. Draft addressing differs between invite and decline; owner or Connor to confirm in Dynamics.
3. After-launch J27 UI items (owner 2026-12-06), and Session 705 carryovers (see `git show 25e30e63b:SESSION_PROMPT.md`).

### Parked

1. Dependabot #151 (glob), owner 2026-12-06: leave open. 2 open alerts on `main` not looked at.

### Blocked

1. Discipline editor waits on Connor's `prvAppendTowmkf_ProgramLevel3`. Not rechecked.

### Do Not Reopen Without New Decision

1. Retrying a skipped integrity screen at the final close (owner, 2026-12-07).
2. Connor's Word check of the HTML intake prompts (owner, 2026-12-06).
3. Board lists tab keeps its own test mode (owner, 2026-12-06).
4. F6 as decided 2026-12-08: the rationale is owed only for Recommended Invite; a Scored proposal
   owes a recommendation (D86, on the #724 branch).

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
- Codex plugin path is **1.0.6** (`~/.claude/plugins/cache/openai-codex/codex/1.0.6/scripts/codex-companion.mjs`; `task --fresh --effort high "<brief>"` for a read-only review, `review --wait --base main` for a diff review); a Codex rescue delegation needs the "CODEX RESCUE HANDOFF"
  preface plus traced file:line evidence (a hook enforces it). Codex cannot commit.
- Any `npm install` drops workflow's nested chokidar 5 / readdirp 5 from the lockfile (memory
  `project-ci-npm10-lockfile-parity`).
- The git stash list is shared with other agents; use a temporary commit.
- Hidden test requests: a new staff list must use `useShowTestRequests` + `TestRequestsToggle`.
- Neon (Gemini 4 Neon in Antigravity, `agy`) reviews read-only only with the inline command allowlist and `--sandbox`, not `--mode plan`: `.claude-memory/reference-antigravity-neon-reviewer.md`.
- The Preview of #724 reads Production but shows no `record-scoring` step there: `rationaleFieldReady()` is false on a Preview reading Production, so the status is `not-provisioned`.
- Memory router routes working norms through `.claude-memory/reference-working-norms.md`.

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| Workbench phase-list UI (Claude) | `docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md` | Part D built in PR #724 (unmerged, CI green); A+C and B not started; may be reshaped by the ask model |
| J27 PD ask model (Claude) | `docs/plans/J27_PD_ASK_MODEL_2026-12-08.md` | Draft revision 3 on `main` (`b7f5c186d`); owner questions below; nothing built |
| Triage "Good but not great" reason (Claude) | PR #725 | Unmerged, CI green; waits on the CSO's wording reply and the Dataverse option |
| J27 triage (D83) | `docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md` | Slice 2b live (#714–#720); late closes and drafts rehearsed on Production 2026-12-08; UI/UX next |
| J27 submission report (Codex) | [December 8 analysis and presentation handoff](docs/plans/J27_SUBMISSION_ANALYSIS_HANDOFF_2026-12-08.md) | Complete. Resume edits in the saved 11-slide Spaces deck. |
| Test Request Factory J27 clones (Claude) | `docs/TEST_REQUEST_FACTORY_FORM_RUNBOOK.md` | Live; readiness at the clone's current phase (#716) |
| Advisor emails (Claude) | `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | Live; three groups since #711 |
| J27 staff UI review (Claude) | `.impeccable/critique/2026-12-07T02-39-21Z__shared-components-workbench-workbenchshell-js.md` | #704–#712 live; after-launch decisions listed above |
| Memory hygiene (Codex) | `docs/audits/memory-routine-audit-2026-12-06.md` | Next audit when the router nears 8 KiB |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness` | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |

Previous handoff: `git show b7f5c186d:SESSION_PROMPT.md`.

## Testing

```bash
npx jest tests/unit/triage-meeting-service.test.js tests/unit/workbench-triage-meeting.test.js
TEST_REQUEST_LEDGER_REQUIRE=1 TEST_REQUEST_LEDGER_TEST_URL=postgres://postgres:ledger@127.0.0.1:5433/ledger \
  npx jest tests/integration/triage-close.pg.test.js tests/integration/j27-integrity --runInBand
```
