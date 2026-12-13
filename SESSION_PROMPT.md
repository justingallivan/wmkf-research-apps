# Session 729 Prompt — Wait for IT before enabling Workbench proposal discussions

## Session 728 summary (Codex and Justin, December 13, 2026)

[VERIFIED via PR #763, Vercel and production probes] The existing Workbench at applications.wmkeck.org runs merge `a2591a0c8` with the Claude pilot **disabled**. Migrations 126 and 127 ran once. Both feature flags were absent and all three tables were empty. Connector GET and POST returned 404 without a challenge. Signed-out Workbench redirected to sign-in. No proposal was sent. The milestone is in DEVELOPMENT_LOG.md.

- Commits on `codex/coordinated-start-20261212` include synthetic testing `0553aaafd`, `821c25e22`, connector and plan `a480ed4dc`, `96d43f116`, authorization `a4cde3bd1`, `96fc83a1a`, handoff UX and release evidence `e4badf36f`, `52cae1876`, cleanup tests `4a46640b0`. Runtime merged to main. Stop docs stay on the pilot branch.
- Key files include `lib/services/workbench/discussion/`, `shared/components/workbench/ProposalDiscussion.js`, `pages/api/external/proposal-mcp.js`, `pages/api/workbench/proposal-discussion.js` and `docs/atlas/postgres-proposal-discussions.md`.
- [VERIFIED via CI] 30,224 Jest tests passed, 439 skipped. PostgreSQL integration, build and security checks passed. Playwright passed 75/77. Distribution back-navigation and Integrity button ambiguity also failed on pre-merge main (run 49160257998). Fable reviewed through WMKF Team OAuth. The local claim-evidence report was unavailable.

## Next items

1. **Blocked on IT.** Justin sent the request for tenant-wide delegated Proposal.Discuss consent. Wait for his update. Do not use the earlier individual consent script. After IT responds verify the precise grant from WMKF Claude Workbench Client to WMKF Workbench Proposal API and confirm both enterprise apps still require assignment with Justin alone assigned.
2. **Owner decision before activation.** Follow `docs/plans/WORKBENCH_CLAUDE_OAUTH_PILOT_2026-12-12.md`. Verify the current deployment, staff grant, retention and connector settings. Never paste secrets into chat. No client secret or Team connector was created. Keep the policy disabled until approved. Test discovery, claims, tool listing, renewal and shutdown. Do not repeat migrations.
3. **Parked until verified.** Justin alone may confirm an eligible real proposal after sign-in checks. Verify the private draft and explicit PD Notes save. Named PDs need separate approval and a policy change. No API billing fallback, new project or additional hostname.

## Concurrent handoff boundaries

[HISTORICAL] Full preceding handoff retrievable with `git show a2591a0c8:SESSION_PROMPT.md`. Recheck the J27 layout and queue work against #760–762 before acting. Preserve the old layout fallback and any Preview settings pending owner approval. Keep one PD Notes editor. June Board links remain owner-sent. Do not reuse another agent's checkout or stash.

## Concurrent workstreams — verify carryovers before acting

| Stream | Owning reference | Resume boundary |
|---|---|---|
| J27 request layout v2 (Claude) | `docs/plans/WORKBENCH_REQUEST_LAYOUT_V2_PLAN_2026-12-11.md` | PRs 1–4 merged (#751–#756); Production `on`; verify queue progress after #760–762 |
| Workbench Stage 3 decision panel (Claude) | `docs/plans/WORKBENCH_STAGE3_DECISION_PANEL_BUILD_PLAN_2026-12-11.md` | Complete (#744–#750); superseded on Production by layout v2 |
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
