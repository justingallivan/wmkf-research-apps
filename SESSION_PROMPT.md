# Session 728 Prompt — J27 request page phase layout live for everyone

## Session 727 summary (Claude and Justin, December 11–12, 2026)

[VERIFIED via merged PRs, CI and the Production env value] The J27 request page redesign
(plan `docs/plans/WORKBENCH_REQUEST_LAYOUT_V2_PLAN_2026-12-11.md`) shipped and is on for everyone.
The owner approved every push, PR and merge and checked each PR on Production.

1. **#750** IA panel clarity (`aa719b854`, also tag `workbench-request-layout-v1`).
2. **#751** switch `WORKBENCH_REQUEST_LAYOUT` (off | testers | on), frame and plain status line.
3. **#752** Overview: answers open, intake findings on Overview only, PI in the title line (no budget).
4. **#753** "Where this request has been" as graphical phase steps (owner chose option A from a mockup).
5. **#754** Initial Assessment "What to do here" card: Recommend (required), PD Notes and Suggest
   advisors (optional); Save always visible; Change/Cancel; one PD Notes editor on the page.
6. **#755** polish: Applicant's answers heading at card size; no "No notes yet" beside an empty editor.
7. **#756** landing: phase lists and Next open the phase workspace; All requests opens Overview.
8. **Production `WORKBENCH_REQUEST_LAYOUT=on`** (owner, 2026-12-12), redeployed
   `wmkfresearchapps-btpm002r4`; no toggle. Revert: set `testers` or `off` and redeploy; the
   Current-layout code is kept.

### Commits (docs, on main)
- `1bb28718e`, `560eab2ba`, `9988a91bf`, `d47a40a25`, `414da6407`, `43c2ed226` plan/wiki/runbook status; this /stop commit (handoff, dev log entry, #750 marked merged in two plans).

## Next items

### Owner check (not done by an agent)
1. **Production after the switch to `on`.** Claude's browser was signed out of Production and did not
   sign in; the owner checked the layout under `testers` but not after `on`. Refresh any J27 request:
   new layout, no toggle in the header.

### Verified open
1. **Layout v2 PR 5: "N of M · K awaiting recommendation"** beside Next. Evidence: plan item 5
   ("Queue progress"), status line "PR 5 is not built". Needs a per-row recommended flag in the list
   snapshot (bump the `listSnapshots.js` contract `v`); the page counts live. Branch → PR, owner approves.
2. **Then re-sort critique stages 4–7** against what v2 already changed:
   `docs/plans/WORKBENCH_J27_FLOW_CRITIQUE_PLAN_2026-12-10.md`.

### Owner decision needed
1. **Remove the Current layout and the toggle code** once the owner is confident in v2. Not done;
   it removes the revert path. Verify live callers of `useRequestLayout` / `requestLayoutMode` first.
2. **June Board directory links** — the owner sends them; no agent action.
   Evidence: `docs/atlas/postgres-board-directory.md`.

### Verify before acting
1. **Leftover Preview env var** `WORKBENCH_REQUEST_LAYOUT=testers` scoped to branch
   `claude/layout-v2-overview` (merged). Harmless; remove only with the owner's OK.
2. **Session 726 owner checks** (PR #749 narrow width/200% zoom; one "Staff rationale is
   unavailable." on #1003594) may be moot under v2. Evidence: `git show 43c2ed226:SESSION_PROMPT.md`.
3. **Codex worktrees**: `/Users/gallivan/Code/WMKF_Apps-codex-stage3` (`codex/stage3-layout`, merged,
   reusable after the Preservation preflight); `../WMKF_Apps-codex` belongs to another Codex stream: do not reuse.

### Gotchas from this session
- The phase layout shows only on Production or a Preview with a sandbox target; a Preview reading
  Production shows the legacy tabs (`lib/utils/workbench-field-readiness.js`).
- PD Notes must have one editor on the page: `keepAssessment` stays true after visiting IA, so the
  card's notes step is gated `withNotes={phase!=='overview'}` (pinned by tests).
- `useAppAccess` throws without a provider: the layout hook lives in `pages/workbench.js`, not WorkbenchShell.
- `vercel ls --environment production` prints its header to stderr; don't parse line numbers with stderr hidden.
- Never `git stash` in a worktree (shared stash list).
- PDs are not onboarded yet; with `on`, any staff user who opens a J27 request sees v2.

## Session 725 summary (Codex and Justin, December 11, 2026) — compact

[VERIFIED in Session 725's handoff, `git show 3263ec57f:SESSION_PROMPT.md`] J27 Board directory shipped
(`09a5c6850`, `af9c3e625`, `5aec75d36`); migration 124 and BOARD_DIRECTORY_READY live; production check
508 ready, 3 pending, 28 tests excluded, zero PDF exceptions. Staff use Share Proposals → Board
directory. No links issued or email sent by Codex.

## Concurrent workstreams — verify carryovers before acting

| Stream | Owning reference | Resume boundary |
|---|---|---|
| J27 request layout v2 (Claude) | `docs/plans/WORKBENCH_REQUEST_LAYOUT_V2_PLAN_2026-12-11.md` | PRs 1–4 merged (#751–#756); Production `on`; PR 5 not built |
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
