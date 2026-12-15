# Session 730 Prompt — Reviewer identity and contact research

## Session 729 summary (December 14, 2026)

Branch handoff only for `codex/reviewer-agent-experiments`. Previous Workbench handoff
verified at `git show aee74e670:SESSION_PROMPT.md`. Recheck concurrent work before acting.

**Completed** [VERIFIED via archived Luna Medium results and offline replay]
Commit `aee74e670` added `scripts/reviewer-contact-replay/` with frozen schemas, validator,
replay CLI and synthetic tests. No production integration or writebacks. Run
`node --test scripts/reviewer-contact-replay/validator.test.cjs` for the unit checks.
Private artifacts are temporary and machine-local. The prior comparison is in
`/private/tmp/luna106.FvG0sIv8/paired.csv` and routing in `/private/tmp/replay136/routing.csv`.

| Cases | Existing address batch | New address batch | Individual incl. stops |
|---|---:|---:|---:|
| Difficult D26 | 3 | 2 | 21 |
| Random D26 | 10 | 1 | 39 |
| Adversarial | 2 | 0 | 58 |

The earlier human-informed screen passed 58/76 D26 rows. All 42 lost rows had supported
addresses and direct citations under that rubric. Page checks accounted for 27 first failures.
A cited address alone does not establish identity or permission to invite. Cases overlap.
The stress set informed tuning. No prospective time savings or delivery results yet.

## Next items

- **Resume discussion** [VERIFIED via session close] Reduce PD research using agent evidence,
  objective contract checks and PD confirmation of both retained and newly supplied addresses.
  Surface concrete conflicts and uncertainty individually. Keep identity, address ownership,
  eligibility and PD attestation separate. No automatic send, overwrite or attestation.
- **Parked** Further benchmark runs, Carbon escalation and tuning the strict validator as an
  identity gate. No new metered runs authorized. No production rollout approved here.
- **Coordinate first** The other Codex thread owns Peer Review UI, shortlist, confirmation,
  Find/Invite/Manage and prototypes. Agree on enrichment interfaces before shared edits,
  especially useReviewerPromotion and useReviewerSearchController.
- **Preserve** Prior Workbench fallback and layout switch pending owner decision. Reverify
  historical read-only UX checks before resuming. Board links remain owner-sent.

## Concurrent workstreams — verify carryovers before acting

| Stream | Owning reference | Resume boundary |
|---|---|---|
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
| Proposal discussions (separate Codex stream) | `docs/plans/WORKBENCH_CLAUDE_OAUTH_PILOT_2026-12-12.md` | #763 merged as `a2591a0c8` after the toolbar. Staged disabled. No pilot activation authorized here. |
