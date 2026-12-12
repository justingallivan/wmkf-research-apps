# Session 726 Prompt — June Board directory and concurrent Workbench work

## Session 725 summary (Codex and Justin, December 11, 2026)

[VERIFIED via merged PRs #743, #745 and #747, production staff check and owner screenshot] J27 Board directory shipped on main (`09a5c6850`, `af9c3e625`, `5aec75d36`). Migration 124 and BOARD_DIRECTORY_READY are live. The production check showed 508 ready, 3 pending, 28 tests excluded and zero PDF exceptions. Justin's 3:47 PM screenshot shows 508 approved. Codex issued no links and sent no email. Check current status before inferring subsequent recipient activity.

Staff use Share Proposals → Board directory. Selecting a member opens flag review and a personalized preview. Flagged proposals remain accessible. Check again prepares a private replacement after approval. Approval updates all active links on their next load. The database retains only the current edition. Corrected staff PDFs resolve on open.

- Staff UI and services in `shared/components/proposal-lists/DirectoryStaff.js` and `lib/services/board-directory/`. See `docs/atlas/postgres-board-directory.md` for current behavior and `docs/plans/J27_BOARD_PROPOSAL_DIRECTORY_2026-12-11.md` for original decisions.
- Verification included 38 directory tests, isolated PostgreSQL, simulated tablet and laptop flows, all 13 PR #747 checks and production review. No external recipient rehearsal.

## Next items

- **Owner decision needed** — Justin controls timing and recipients for the two personal links and sends each from his own email. No authorization to issue, distribute or replace anything during handoff.
- **Verify before acting** — prior Workbench owner checks, Stage 6 regrouping, Peer Review and integrity decisions (D93), Preview safeguards and earlier history are preserved in `git show 226dbf635:SESSION_PROMPT.md`. Check current ownership and plans first. Do not remind the owner about the triage rehearsal.

## Concurrent workstreams — verify carryovers before acting

| Stream | Owning reference | Resume boundary |
|---|---|---|
| J27 PD ask model (Claude) | `docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md` | PR 1 and PR 2 merged; questions 7–10 answered (D93); Peer Review area needs its own short plan |
| Workbench phase-list UI (Claude) | `docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md` | Part B merged (#738); rest of C open |
| Workbench J27 flow critique (Claude) | `docs/plans/WORKBENCH_J27_FLOW_CRITIQUE_PLAN_2026-12-10.md` | See Stage 3 plan below. Verify remaining stages against current plan. |
| J27 list grouping and first visit (Claude) | D91; `docs/plans/J27_REQUEST_FIRST_VISIT_OVERVIEW_PLAN_2026-12-09.md` | Merged (#731–#733); grouping and first visit checked on Production |
| J27 PD Notes (Claude) | `docs/plans/J27_PD_NOTES_PLAN_2026-12-09.md`; D92 | Live in Production (#736, wave 44, switch on); owner test passed |
| J27 triage (D83) | `docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md` | Live; viewer mode, two windows and re-run untested |
| Test Request Factory J27 clones (Claude) | `docs/TEST_REQUEST_FACTORY_FORM_RUNBOOK.md` | Live |
| Advisor emails (Claude) | `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | Live |
| Memory hygiene (Codex) | `docs/audits/memory-routine-audit-2026-12-06.md` | Next audit when the router nears 8 KiB |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness`; PR #688 open | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |
| Workbench Stage 3 (Claude) | `docs/plans/WORKBENCH_STAGE3_DECISION_PANEL_BUILD_PLAN_2026-12-11.md` | At `42fb458eb`, #744, #746 and #748 merged. Coordinate PR 4 with owner. |
