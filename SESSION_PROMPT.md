# Session 732 Prompt — local Claude fixture round trip verified

## Session 731 summary (Justin and Codex, December 15, 2026)

- [VERIFIED via Justin's observation and the local fixture return receipt] Justin opened actual Claude Desktop from a local request with a synthetic stream-monitoring PDF already attached. The fixture-only stdio connector read page 1 directly and returned the answer to the local PD Notes preview. No manual PDF upload was needed.
- [VERIFIED via Justin's December 15 report] Separately, Justin signed in to the production WMKF Workbench connector in Claude Team and saw both proposal tools listed. That test ended at discovery. Production proposal reads, draft returns and the end-to-end workflow remain unverified. December 14 policy and discussion counts are historical.
- **Parked at Justin's request:** the handoff between Workbench, Claude and PD Notes felt clunky. Revisit UI/UX when Justin reopens the discussion. No production sharing or assignment changes were made.
- The preview and its fixture connector were temporary local files outside the repository. Claude Desktop has a local registration pointing to the temporary connector. No application release or development-log milestone.
- **Operator follow-up:** the Entra client credential was visible during browser inspection. Rotation was flagged to Justin. Verify rotation status with the credential owner before further production testing.

Prior Peer Review handoff and verification history: `git show c3064e4af:SESSION_PROMPT.md`.

## Next items

### Owner decision needed
1. **Peer Review pilot.** Decide whether to admit a limited staff cohort. Check the
   development/test gates above before planning rollout. Keep the existing workflow available
   and follow `docs/CAMPAIGN_RELEASE_AND_DATAVERSE_TEST_STRATEGY.md`. No live sends authorized.

### Prior owner decisions pending recheck
1. **Archive record attribution.** Every D26 `wmkf_requestdocument` create fell back from the
   owner's impersonation to the service principal (`0x80040220`, no Request Document create).
   Evidence: production logs on 2026-12-14; `docs/REQUEST_DOCUMENT_ATTRIBUTION_ROLE_PLAN.md`.
2. **Staff role on the original 7 staff accounts.** Not needed for app access; decide with Connor
   whether to keep it.

### Parked
- Justin deferred further withdrawal work. Reopen only on request.
1. **Redesign the `board_source_changed` check** to compare version and content, not raw bytes/eTag.
   Evidence: Atlas `docs/atlas/postgres-board-writeup-runs.md` (D26 section). Re-open before the next
   Board cycle, or sooner if metadata rewrites recur. The bulk confirm button is the workaround.

### Verify before acting
- Check whether Amy’s staffing responsibilities were published before taking further action.
  See the D26 handoff at `3be79f5c6` for the last recorded state.
- J27 items carried from Session 728 (UX check of Research June 2027 after #762, Preview alias
  hygiene, v1 fallback retention) need a fresh check. See `git show c1467d092:SESSION_PROMPT.md`.
  #765 (Codex, J27 request tab memory and centered navigation) merged as `639417610` before this session.

## Concurrent workstreams — verify carryovers before acting

| Stream | Owning reference | Resume boundary |
|---|---|---|
| Board writeups release and archive (Claude) | `docs/plans/RESEARCH_WRITEUP_RELEASE_AND_BOARD_ARCHIVE_PLAN_2026-10-16.md`; `docs/atlas/postgres-board-writeup-runs.md` | D26 archived 23/23 (#766–#770); source-change check redesign parked |
| J27 request layout v2 (Claude) | `docs/plans/WORKBENCH_REQUEST_LAYOUT_V2_PLAN_2026-12-11.md` | All five steps shipped through #757. Queue refinements through #762 |
| Workbench Stage 3 decision panel (Claude) | `docs/plans/WORKBENCH_STAGE3_DECISION_PANEL_BUILD_PLAN_2026-12-11.md` | Complete (#744–#750); superseded on Production by layout v2 |
| Workbench J27 flow critique (Claude) | `docs/plans/WORKBENCH_J27_FLOW_CRITIQUE_PLAN_2026-12-10.md` | Historical stage list. Compare with #757–#762 before proposing more work |
| June Board directory (Codex) | `docs/atlas/postgres-board-directory.md`; `docs/plans/J27_BOARD_PROPOSAL_DIRECTORY_2026-12-11.md` | Live; owner sends links |
| J27 PD ask model (Claude) | `docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md` | PR 1 and PR 2 merged; questions 7–10 answered (D93); Peer Review scope awaits owner direction |
| Workbench phase-list UI (Claude) | `docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md` | Historical plan. Compare with phase search, row and toolbar changes in #757–#762 |
| J27 list grouping and first visit (Claude) | D91; `docs/plans/J27_REQUEST_FIRST_VISIT_OVERVIEW_PLAN_2026-12-09.md` | Merged (#731–#733); checked on Production |
| J27 PD Notes (Claude) | `docs/plans/J27_PD_NOTES_PLAN_2026-12-09.md`; D92 | Live (#736, wave 44); also in the v2 Initial Assessment workspace |
| J27 triage (D83) | `docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md` | Live; viewer mode, two windows and re-run untested |
| Test Request Factory J27 clones (Claude) | `docs/TEST_REQUEST_FACTORY_FORM_RUNBOOK.md` | Live |
| Advisor emails (Claude) | `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | Live |
| Memory hygiene (Codex) | `docs/audits/memory-routine-audit-2026-12-06.md` | Next audit when the router nears 8 KiB |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness`; PR #688 open | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |
| Proposal discussions (separate Codex stream) | `docs/plans/WORKBENCH_CLAUDE_OAUTH_PILOT_2026-12-12.md` | December 15: Team sign-in and tool discovery reported. Local fixture read and return verified separately. UI/UX parked. Production proposal sharing remains out of scope. |
