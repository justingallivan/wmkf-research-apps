# Session 735 Prompt — Share Proposals live; Claude rollout review deferred

## Session 734 summary (Justin and Claude, 2026-12-17 to 2026-12-19)

- **Shipped** [VERIFIED via merged PRs and production deploy] Share Proposals, plan `docs/plans/SCORED_PROPOSALS_SHARING_PLAN_2026-12-17.md`:
  - All proposals links open to any cycle and can be emailed from the app (CSO or superuser, once per link, or Sent by hand): PR #780 (`29b2c8ccb`), migration 131.
  - Scored lists tab on the same workflow (step B): one live link per Board member; the page shows Recommended to invite and Recommended not to invite (owner decisions 41 to 46): PR #783 (`824fd6343`). Migration 132 applied to Production and `BOARD_SCORED_READY=on` (Config) in Production, both 2026-12-19. Docs `85d0c61eb`, `aaa0e7208`.
- **Shipped** [VERIFIED via merged PRs] Institutions' common name (AKA) instead of the formal name across Board pages, staff screens, AI inputs and emails: PR #781 (`3704a39e1`), PR #782 (`15f8e21e8`), plan `docs/plans/INSTITUTION_AKA_DISPLAY_PLAN_2026-12-19.md`. Owner rule: apps use the AKA; the apps are not used for payments.
- **Milestone** entry added to `DEVELOPMENT_LOG.md`.
- **Checkout** [VERIFIED via Git] Claude worked in worktree `/Users/gallivan/Code/WMKF_Apps-claude-2026-12-17` (branch `claude/scored-live-docs`, all commits on main). Local `main` in the shared checkout still holds Codex's unpublished commits `6f52be36c` and merge `530a0d1f4`; Claude did not touch them. Prior handoff: `git show aaa0e7208:SESSION_PROMPT.md`.

## Next items — Share Proposals (Claude)

1. **Release check — waiting on staff** [VERIFIED via plan "Step B as built"]. Once staff record Recommended Invite / Do Not Invite in Dynamics (Phase I status, decision 45; the Workbench control still saves only on sandbox test requests), run Check on Share Proposals → Scored lists. It is the first live read of `wmkf_phaseistatus` and readiness through this path; "Scoring status is missing" or "Readiness is missing" means a field is not returned. Approval is held while any ready proposal is Pending/blank, Scored without a recommendation, or unrecognised; any Invited/Not Invited freezes the cycle (revoke links to withdraw). Scored email wording (`SCORED_EMAIL_SEED`) is a draft for the owner.
2. **Step C — parked by owner (2026-12-19)** until a real Scored link has been sent and opened, PDF included. Read-only Production counts (owner-approved): `proposal_list_links` 3 rehearsal links, 1 still unrevoked (created 2026-11-20, expires 2027-06-11; owner said leave it), `proposal_list_items` 6. Before acting: grep live callers again; keep advisor picks, links, emails and shared helpers (`buildKeywordIndex`, `sectionForRequest`; `isScoredRow` is now used only by the old screen).
3. **Feedback requests — planned, not built** (decision 33): one link per consultant or Board member showing only ticked proposals. Plan section "Feedback requests (Advisors to consult)".

## Session 734 summary (Justin and Codex, December 2026)

- **Merged** [VERIFIED via Git and GitHub Actions] #776 semver 6.3.2 (`d8353fae2`), test repair (`b58bf5d78`) and #778 Playwright 1.66.0 (`fcd627ce3`). See package.json and package-lock.json. Inline focus editors also matched broad dialog and label selectors. In tests/unit/ the awardee-tab, distribution-defaults-panel, pre-site-distribution-panel and prompt-templates-descriptions suites now select named dialogs and textboxes. Reproduced 32 failures on the base, then 262/262 passed locally and all 14 refreshed PR checks passed. No runtime UI edits.
- **Closed** [VERIFIED via Justin] Entra credential rotated. Justin reports no archive audit requirement. [VERIFIED via read-only production Dataverse] All 23 D26 Board archive records have the application as Created By, Justin as Initiated By and an initiation time. Keep explicit attribution. The earlier role proposal is superseded. Amy Rowat’s published Final Writeup assignment is Program Director for Research.
- **Checkout caution** [VERIFIED via Git] Local main contains unpublished synthetic probes `6f52be36c` and local merge `530a0d1f4`. Do not push them or promote work based on them. Use clean origin/main for new work. The docs branch is codex/session-734-handoff. Previous handoff available via `git show b4b445b13:SESSION_PROMPT.md`.

## Next items

- **Parked by Justin** — Wait for coworker feedback on J27 Overview and Initial Assessment. Justin used both for a week and is happy with them. No proactive walkthrough or redesign. Retain the v1 fallback. Verify callers and ownership before considering any Preview alias or local Claude fixture cleanup.
- **Owner decision deferred** — Leave the Staff role unchanged. [VERIFIED via read-only production role lookup] Seven enabled humans and the application hold it directly. If reopened, check effective privileges against lib/dataverse/schema/roles/wave1-staff.json and verify direct Dynamics, automation and impersonation dependencies with Connor before any changes. Separate from the Final Writeup Reviewer role.
- **Prior decisions** — Separate Peer Review cohort awaits direction. Withdrawals remain parked. Recheck Board source-change detection before the next cycle or if metadata rewrites recur. Historical context at `git show 76644ea37:SESSION_PROMPT.md`. Prior permissions do not carry forward.

**Deferred by Justin — review before inviting another PD.** On request, review access, ownership and onboarding. No expansion, migration, outreach or new Claude usage is authorized by this handoff.

1. [VERIFIED via read-only production policy and constraint query, migration 127 and access.js] The pilot allows one staff account across eligible requests. All-request mode requires exactly one account. Compare a shared explicit request list for two named testers with a migration for broader J27 access. Policy edits invalidate active references. Confirm scope with Justin first.
2. [VERIFIED via migration 129 and store.js] Links are per owner and proposal. Decide whether independent PD analyses should remain separate. Test two-way draft and reference isolation, artifact view versus edit rights, exact returns, concurrent edits and preservation of independent PD Notes on synthetic records. Confirm expiry, revocation and rollback before real use.
3. **Verify before acting.** Check active profiles and reviewers grants, Entra assignments, both staff allowlists, connector and Workbench Buttons distribution, WMKF folder permissions, retention and included Team usage. Prepare a short onboarding guide and propose one additional PD for an uncoached trial. Recheck source against the dated OAuth plan and proposal discussion Atlas page, which still describe earlier page-by-page behavior.

**J27 Reviewer Coordinator — parked by Justin.** Give PDs time to learn earlier stages. Resume only on request, potentially six to eight weeks before invitations. Recheck J27 dates and current recruitment behavior then. All lead PDs may opt in per proposal. Every send requires approval. Keep 5/4/2, day-five replacement eligibility, seven days to reply, no withdrawal, no eight-person ceiling, linked reissues and one applicant nominee even if independently found. Replay D26 and test safely before considering live use. No autonomous sending.

## Concurrent workstreams — verify carryovers before acting

| Stream | Owning reference | Resume boundary |
|---|---|---|
| Board writeups release and archive (Claude) | `docs/plans/RESEARCH_WRITEUP_RELEASE_AND_BOARD_ARCHIVE_PLAN_2026-10-16.md`; `docs/atlas/postgres-board-writeup-runs.md` | D26 archived 23/23 (#766–#770); source-change check redesign parked |
| J27 request layout v2 (Claude) | `docs/plans/WORKBENCH_REQUEST_LAYOUT_V2_PLAN_2026-12-11.md` | All five steps shipped through #757. Queue refinements through #762 |
| Workbench Stage 3 decision panel (Claude) | `docs/plans/WORKBENCH_STAGE3_DECISION_PANEL_BUILD_PLAN_2026-12-11.md` | Complete (#744–#750); superseded on Production by layout v2 |
| Workbench J27 flow critique (Claude) | `docs/plans/WORKBENCH_J27_FLOW_CRITIQUE_PLAN_2026-12-10.md` | Historical stage list. Compare with #757–#762 before proposing more work |
| Share Proposals: All proposals, Scored, emails (Claude) | `docs/plans/SCORED_PROPOSALS_SHARING_PLAN_2026-12-17.md`; `docs/atlas/postgres-board-directory.md` | Steps A and B live (#780, #783); release check waits on recommendations; step C parked |
| Institution AKA display (Claude) | `docs/plans/INSTITUTION_AKA_DISPLAY_PLAN_2026-12-19.md` | Live (#781, #782) |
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
| Proposal discussions (separate Codex stream) | `docs/plans/WORKBENCH_CLAUDE_OAUTH_PILOT_2026-12-12.md` | Single-account J27 Research pilot live. Multi-PD review deferred by Justin. See above before using the original plan. |
| J27 Reviewer Coordinator | [Pilot plan](docs/plans/J27_REVIEWER_COORDINATOR_2026-12-17.md) | Parked pending Justin’s direction. No staff announcement. |
