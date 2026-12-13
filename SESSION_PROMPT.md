# Session 729 Prompt — J27 Workbench personal queue and compact toolbar

## Session 728 summary (Codex and Justin, December 12–13, 2026)

[VERIFIED via Git history and Vercel at release] The J27 queue shipped on main through #762.
The final feature branch was `codex/j27-compact-toolbar`. This docs-only handoff lands
on main after the independently merged #763. Prior handoff and historical checks are
retrievable with `git show ec3c99ba2:SESSION_PROMPT.md`.

### Shipped commits

| PR | Merge | Changes |
|---|---|---|
| #757 | `420af0d96` | Queue progress, phase search and standing filters (`b07a3c98c`, `84a109951`) |
| #758 | `e82c335a0` | Needs work, integrity confirmation and loading announcement (`acc3d4356`, `6ee8b16a5`) |
| #759 | `4fb1bcebb` | Personal tasks, keyboard focus, save recovery and resume (`d0bb3df93`, `190a23e06`, `4ee6aeab4`) |
| #760 | `1835d6ccc` | All requests shortcuts, navigation context and fallback states (`efb4f287b`, `58d257554`) |
| #761 | `b5269c9f4` | Queue scope, test labels, tighter frame and Overview PDF controls (`adb3259ee`) |
| #762 | `d5438576f` | Owner-approved compact toolbar, search totals and disclosure accessibility (`cf2fde498`, `89a500cfd`) |

### Working behavior and evidence

- `shared/components/workbench/J27RequestList.js`, `WorkbenchViewsNav.js`, `ScopeSegment.js` and
  `WorkbenchShell.js` implement numeric badges and conditional result counts. Initial Assessment
  has direct **Needs work** for one task type and a menu for several. Under 380 px use the native
  filter. Keep the personal shortcuts on All requests and the separate Needs attention filter.
- View options holds grouping, shared test visibility and eligible phase closed rows. All requests
  keeps Showing. Clear filters retains scope and display choices. Keep **Save for now** and follow
  displayed order for Previous and Next.
- `shared/utils/listSnapshots.js` and `pages/workbench/[requestId].js` use v2 snapshots.
  Keep names, titles and request numbers out of persisted snapshots.
- [VERIFIED via #762 CI and local runs] All 13 checks passed. Local Workbench/J27 suites
  passed 2,244 tests. Chromium fixtures covered six widths from 320 to 1,250 px.
  Escape without trigger focus was regression-tested, not separately exercised in Safari.
- [VERIFIED via Chrome before #762] The signed-in production assessment scored 32/40
  after #761. This is the baseline for the compact toolbar, not its score.

## Next items

### Verify before acting
- If continuing UX review, check Research June 2027 in signed-in production Chrome after #762.
  Compare the same read-only flow from All requests through Initial Assessment, Next, Previous
  and Back. Check single and multiple task types where available. Do not save or change records.
- For Preview use a branch-scoped sandbox target and the exact registered callback in
  `docs/AUTHENTICATION_SETUP.md`. Restore the previous alias after the review. The #761 alias
  was restored. Verify old branch settings before any cleanup and obtain owner approval.
- Historical #749 zoom and rationale checks may be superseded. Check the v2 UI first.
  Do not reuse another session’s worktree or treat historical approvals as current permission.

### Owner decisions and parked work
- Peer Review assessment is a possible next focus. No redesign approved. Recheck earlier
  critique items against the live UI before carrying any forward.
- Retain the v1 fallback and layout switch unless the owner decides otherwise. Check live callers
  before removal. June Board directory links remain owner-sent. No agent outreach.
- The prior session's Board directory and other historical boundaries remain in the Git reference above.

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
