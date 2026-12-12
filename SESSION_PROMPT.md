# Session 727 Prompt — Workbench Stage 3 shipped; June Board directory live

## Session 726 summary (Claude and Justin, December 11, 2026)

[VERIFIED via merged PRs, Production deploys and Chrome checks on Production] Workbench critique
Stage 3 (Initial Assessment decision panel) is complete: four PRs, each built by Codex
(`gpt-6.3-astra`, medium, worktree `/Users/gallivan/Code/WMKF_Apps-codex-stage3`) and reviewed by
Claude before the owner's go. Plan: `docs/plans/WORKBENCH_STAGE3_DECISION_PANEL_BUILD_PLAN_2026-12-11.md`
(status complete; each PR section records its Production check).

1. **PR #744 save contract** (Tier 2, merge `aa5ed2f25`): refresh keeps drafts; coded 409s;
   one guarded retry (observed on Production: 409, re-read, 200); distinct save outcomes.
2. **PR #746 leave guard** (merge `7cffa2e6d`): `useRequestLeaveGuard.js` registry; narratives and
   distribution no longer install router handlers.
3. **PR #748 save dates** (Tier 2, merge `843612859`): migration 125 `workbench_field_saves` applied
   to Production by Claude with owner approval before merge (only pending file; schema verified
   read-only); dates verified after reload. Claude fix `c177201e8` (empty PD Notes save confirms).
4. **PR #749 decision panel** (merge `6c5892eee`): "Your decision" panel, actionable strip
   sentences, Overview PD Notes line, Overview "Saved staff work" shows the lead's recommendation
   before the meeting (owner request this session).

Earlier this session: Stage 2 Next link merged (#742, `a73516de8`) and checked on Production.

### Commits (docs, on main)
- `3d808a53b` Stage 3 build plan revision 4 · `c8095e2d4`, `00a01d28a`, `42fb458eb`, `07f0180d0` per-PR status, migration renumbered 124 → 125, step 26, Stage 3 complete.

## Next items

### Owner check (not done by an agent)
1. **PR #749 layout at narrow width and 200% zoom, and the sticky panel on a request whose evidence
   is longer than the panel.** Evidence: Stage 3 plan, PR 4 section (the browser tool could not
   resize; both checked requests had short evidence). Also decide whether the panel's
   window-height cap (advisors reached by scrolling inside the panel) is acceptable.
2. **One unexplained "Staff rationale is unavailable."** (route admission 404) on a first load of
   #1003594; did not recur in three watched reloads. Evidence: Stage 3 plan, PR 3 section. Look at
   `phaseRouteAdmitted` only if staff report it.

### Owner decision needed (from Session 725, Codex)
1. **June Board directory links** — Justin controls timing and recipients for the two personal links
   and sends each from his own email. No authorization to issue, distribute or replace anything.
   Evidence: `git show 3263ec57f:SESSION_PROMPT.md`; `docs/atlas/postgres-board-directory.md`.

### Verify before acting
1. **Remaining critique stages** (filter chips and row height, polish, wording, minor layout) —
   `docs/plans/WORKBENCH_J27_FLOW_CRITIQUE_PLAN_2026-12-10.md`; verify against the plan before building.
2. **Codex worktree** `/Users/gallivan/Code/WMKF_Apps-codex-stage3` is on `codex/stage3-layout`
   (merged). Clean; reusable after the Preservation preflight. The default `../WMKF_Apps-codex`
   belongs to another Codex stream (`codex/coordinated-start-20261209`, 8 unmerged commits): do not reuse.
3. Earlier history (Workbench owner checks, Stage 6, D93, Preview safeguards): `git show 226dbf635:SESSION_PROMPT.md`.
   Do not remind the owner about the triage rehearsal.

### Gotchas from this session
- All worktrees share one git stash list: never `git stash` / `stash pop` in a worktree (a pop
  applied another session's stash; it conflicted and was kept, entry `codex-startup-reconciliation-report`).
- Codex's sandbox cannot write a linked worktree's index; it commits with isolated metadata and
  pushes. Reset the worktree to the pushed branch after checking the file diff matches.
- `scripts/apply-migrations.js` has no dry-run and applies every pending file: list pending
  files read-only first. `.env.local` POSTGRES_URL is the Production database (`ep-frosty-credit-afovxswa`).

## Session 725 summary (Codex and Justin, December 11, 2026) — compact

[VERIFIED in Session 725's handoff, `git show 3263ec57f:SESSION_PROMPT.md`] J27 Board directory shipped
(`09a5c6850`, `af9c3e625`, `5aec75d36`); migration 124 and BOARD_DIRECTORY_READY live; production check
508 ready, 3 pending, 28 tests excluded, zero PDF exceptions. Staff use Share Proposals → Board
directory. No links issued or email sent by Codex.

## Concurrent workstreams — verify carryovers before acting

| Stream | Owning reference | Resume boundary |
|---|---|---|
| Workbench Stage 3 decision panel (Claude) | `docs/plans/WORKBENCH_STAGE3_DECISION_PANEL_BUILD_PLAN_2026-12-11.md` | Complete (#744, #746, #748, #749); owner layout check open |
| Workbench J27 flow critique (Claude) | `docs/plans/WORKBENCH_J27_FLOW_CRITIQUE_PLAN_2026-12-10.md` | Stages 1–3 and the Stage 6 strip (#741) merged; rest open |
| June Board directory (Codex) | `docs/atlas/postgres-board-directory.md`; `docs/plans/J27_BOARD_PROPOSAL_DIRECTORY_2026-12-11.md` | Live; owner sends links |
| J27 PD ask model (Claude) | `docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md` | PR 1 and PR 2 merged; questions 7–10 answered (D93); Peer Review area needs its own short plan |
| Workbench phase-list UI (Claude) | `docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md` | Part B merged (#738); rest of C open |
| J27 list grouping and first visit (Claude) | D91; `docs/plans/J27_REQUEST_FIRST_VISIT_OVERVIEW_PLAN_2026-12-09.md` | Merged (#731–#733); checked on Production |
| J27 PD Notes (Claude) | `docs/plans/J27_PD_NOTES_PLAN_2026-12-09.md`; D92 | Live (#736, wave 44); now in the Stage 3 panel |
| J27 triage (D83) | `docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md` | Live; viewer mode, two windows and re-run untested |
| Test Request Factory J27 clones (Claude) | `docs/TEST_REQUEST_FACTORY_FORM_RUNBOOK.md` | Live |
| Advisor emails (Claude) | `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | Live |
| Memory hygiene (Codex) | `docs/audits/memory-routine-audit-2026-12-06.md` | Next audit when the router nears 8 KiB |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness`; PR #688 open | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |
