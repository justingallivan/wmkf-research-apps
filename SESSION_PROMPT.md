# Session 730 Prompt — D26 Board writeups archived; carry J27 Workbench streams forward

## Session 729 summary (Claude and Justin, December 14, 2026)

[VERIFIED via merged PRs and the owner-received completion email] The first real Board
archive finished for cycle D26: 23 of 23 writeups released and archived, none excluded.
The 2:00 p.m. Pacific hourly run archived the last 12 after #770 deployed. Prior handoff:
`git show c1467d092:SESSION_PROMPT.md`.

### Shipped (all merged to main and deployed)

| PR | Merge | Changes |
|---|---|---|
| #766 | `0bfa9c820` | Confirm, missing and failure emails link to `/board-cycle-setup` (opens `#after-board`); setup page separates archive-confirmation and cleanup reminder wording |
| #767 | `284f5e8ee` | Board archive status section on setup, per-row archive state on the dashboard, Confirm button hidden once archival starts |
| #768 | `e110542de` | **Confirm current versions for unchanged writeups** (`refreezeUnchangedVersions` in `lib/services/board-writeups/recovery.js`); three owner-run read-only probes; Atlas "D26 first real archival" section |
| #769 | `b23eae8eb` | Archive cutoffs separated from release pacing |
| #770 | `8b534bb6d` | Board cron `maxDuration` 800 s (Pro Fluid ceiling); archive start cutoff 690 s, write cutoff 720 s; test pins route literal to `CRON_MAX_DURATION_MS` |

### What happened and why

- 22 of 23 archives were held with `board_source_changed`. SharePoint rewrote the files in place
  (eTag +1, new cTag, +3 to 3.6 KB) with unchanged versionId and lastModified, and no user edits
  since Nov 4 [VERIFIED via `scripts/probe-board-folder-modifications.mjs` and
  `scripts/probe-board-archive-source-drift.mjs`]. Trigger unconfirmed (Document ID or a column/label
  are candidates). The bulk confirm re-freezes only items whose versionId and lastModified still match.
- Throughput was budget-bound (300 s, SharePoint PUTs up to 37 s). The 800 s limit lets a cycle fit in one run.
- Amy Rowat was missing from Final writeup staffing because her Dynamics user lacked
  **WMKF Final Writeup Reviewer**. The owner assigned it with
  `scripts/apply-security-role.js --role=wave23-final-writeup-reviewer` [VERIFIED by owner].
  The owner still needs to publish her responsibilities on the Staffing page if not done.
- Connor asked whether **WMKF Research Review App Suite - Staff** is required for app access: no.
  It grants Dynamics-side access to settings, app access and prefs tables, which the app does not
  write under impersonation. Advised not to grant it to Amy.

## Next items

### Owner decision needed
1. **Archive record attribution.** Every D26 `wmkf_requestdocument` create fell back from the
   owner's impersonation to the service principal (`0x80040220`, no Request Document create).
   Evidence: production logs on 2026-12-14; `docs/REQUEST_DOCUMENT_ATTRIBUTION_ROLE_PLAN.md`.
2. **Staff role on the original 7 staff accounts.** Not needed for app access; decide with Connor
   whether to keep it.

### Parked
1. **Redesign the `board_source_changed` check** to compare version and content, not raw bytes/eTag.
   Evidence: Atlas `docs/atlas/postgres-board-writeup-runs.md` (D26 section). Re-open before the next
   Board cycle, or sooner if metadata rewrites recur. The bulk confirm button is the workaround.

### Verify before acting
- J27 items carried from Session 728 (UX check of Research June 2027 after #762, Preview alias
  hygiene, Peer Review focus, v1 fallback retention) are unchanged: see `git show c1467d092:SESSION_PROMPT.md`.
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
| Proposal discussions (separate Codex stream) | `docs/plans/WORKBENCH_CLAUDE_OAUTH_PILOT_2026-12-12.md` | #763 merged as `a2591a0c8` after the toolbar. Staged disabled. No pilot activation authorized here. |
