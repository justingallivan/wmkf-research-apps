# Session 715 Prompt — J27 staff screens ready for launch; after-launch UI decisions waiting

## Session 714 summary (Claude, 2026-12-06)

Live proposals start arriving 2026-12-07. Staff use these apps twice a year, so the owner's rule
for this work was: keep the UI simple and consistent (owner, 2026-12-06).

### What Was Completed

1. **Factory PI row naming** (#703, `a15e1cba6`): proven live on 1003712 (see Verify Before Acting 3).
2. **J27 launch UI fixes** (#704, `91a707c03`): proposal line on Initial Assessment, one
   next-step wording, triage meeting bar, Board date in Share Proposals, truthful document states.
3. **Test requests hidden by default on every staff list** (#705 `ccd723500`, #706 `3fc7d4324`,
   #707 `effdd7756`, #709 `9b46856e5`, #710 `5b9176424`). One link ("N test requests hidden" /
   "Hide test requests", `shared/components/workbench/TestRequestsToggle.js`), remembered per
   browser in localStorage `wmkf.showTestRequests` (`useShowTestRequests`). Covers the Workbench
   lists and panels, triage meeting, Share Proposals Advisors tab, Meeting Tracker, Final
   Writeups and the Review Panel. Close, launch and send act only on listed rows. Exceptions by
   design: the admin test-request page, a request opened by link, lookup by exact number.
   **Board lists tab left as is** with its own test mode (owner, 2026-12-06). #708 auto-closed when
   #707's base branch was deleted and was replaced by #709 (do not stack PRs).
4. **Share Proposals fixes** (#711, `df83d9ad9`): advisors grouped Needs an email / Can't send
   yet / Up to date (plan decision 8 amended); cycles read "June 2027"; tab title "Share Proposals";
   nothing counts as new after the Board meeting; off-roster test picks are Can't send yet.
5. **Polish pass** (#712, `7ecf56a39`, Vercel production success): triage band hints, "Start
   driving" when no one drives, "June 2027" in the triage title, advisor links open in a new tab,
   one CSO setup wording (Admin → People → Staffing), standard pill size.
6. **Critique re-run**: `.impeccable/critique/2026-12-07T02-39-21Z__shared-components-workbench-workbenchshell-js.md`,
   26/40. Source-based only (production redirected the reviewer to sign-in), so not directly
   comparable to the earlier 23/40. The 2026-12-06T22-11-08Z snapshot stays open (its P2 is unfixed).
7. Codex adversarial review ran on each PR; every accepted finding has a regression test.
   Declined with rationale in the PR: a server-side test opt-in for Review Panel launches; the
   pre-existing `Math.max(1)` estimate.

### Commits
- Merges: `a15e1cba6` #703, `91a707c03` #704, `ccd723500` #705, `3fc7d4324` #706, `effdd7756` #707,
  `9b46856e5` #709, `5b9176424` #710, `df83d9ad9` #711, `7ecf56a39` #712
- This commit: Session 715 prompt

## Next Items

### Verified Open

1. **Watch the first live proposals** (from 2026-12-07) on the Workbench lists and the triage
   meeting; confirm ordinary proposals show and Connor's intake tests stay hidden.
2. **Slice 2a rehearsal remainder** and **slice 2b** before the about-50 meeting. Evidence:
   `docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md`. Slice 2b now also owns who sets
   Scored for Above the line (Owner Decision 2).
3. **Connor's Word check** of the HTML intake prompts on the next Power Automate run. Evidence:
   `docs/plans/STAFF_NARRATIVE_HTML_PLAN_2026-12-03.md`.
4. Carried from Session 706, not rechecked: consultant-input label after the first triage meeting;
   ask-to-read (D83 (7)); Previous / Next on the recommendation block.

### Owner Decision Needed (after launch, owner 2026-12-06)

1. **One vocabulary** for proposal status across the J27 screens (critique P1).
2. **Initial Assessment layout**: the PD decision is buried and the Scoring select is disabled
   (critique P1).
3. **Who sets Scored for Above the line**: the meeting does not mark it, and
   `AssessmentForm.js:111` says it does (critique P1; parked to slice 2b).
4. Smaller: "← Back to Workbench" loses the view; Take over has no confirmation; Close sits among
   the view filters; `ReviewerStatusIndicator.js:54` uses 10px text.
5. Session 705 carryovers: J27 Find enablement, tracking summary approvals, offramped proposals in
   Proposal Ranking, stage 9 review, keyword suggestions, Sonnet Find promotion.

### Blocked

1. Discipline editor (`origin/claude/discipline-editor-on-main`) waits on Connor's
   `prvAppendTowmkf_ProgramLevel3`. Not rechecked.

### Verify Before Acting

1. **Dependabot** #151 (glob <= 14.0.5, through exceljs's glob 7 and test-exclude's glob 10): owner
   2026-12-06: leave open, low risk.
2. **Worktree cleanup** (preservation preflight first): merged Claude worktrees
   `WMKF_Apps-pd-picker`, `-verify-fixes`, `-factory-people`, `-factory-fields`, `-factory-j27`,
   `-advisor-emails`, `-triage-meeting`; many `/private/tmp/wmkf-*` Codex worktrees show as prunable.
   Keep `outputs/j27-staff-release`. Session 714 added merged local branches `claude/hide-test-requests*`,
   `claude/share-proposals-fixes`, `claude/j27-polish` (remote branches deleted on merge).
3. Factory clone people: the PI row's `wmkf_assignmentkey` is `<number>-KP-1` since #703
   (merged 2026-12-06, proven live by 1003712; intake's format read on 1003542).
   Reviewer display names with a space at each end: owner 2026-12-06, leave.

## Gotchas

- Dataverse audit: read the `audits` table with `objecttypecode eq '<table>' and _objectid_value eq <id>`
  (without the type condition it 403s); `RetrieveRecordChangeHistory` may not return the calling
  user. Connor's flows write under his own account, the same as his manual edits.

- `scripts/apply-migrations.js` reads migrations from its own directory and applies every untracked
  file to the shared Production Postgres (no dry run). Run it from a checkout of current `main`.
- Interlock env for owner-run Production scripts: `DATAVERSE_ALLOW_PROD_READS=yes`; writes also need
  `DATAVERSE_PROD_WRITE_ACK="<purpose> <UTC date>"`.
- Codex plugin path is **1.0.6**:
  `node ~/.claude/plugins/cache/openai-codex/codex/1.0.6/scripts/codex-companion.mjs task --fresh --effort high "<read-only review prompt>"`
  (plan review) or `adversarial-review --wait --base main --scope branch "<focus>"` (branch review).
- Any `npm install` drops workflow's nested chokidar 5 / readdirp 5 from the lockfile (memory
  `project-ci-npm10-lockfile-parity`).
- The git stash list is shared with other agents; use a temporary commit.

- Hidden test requests: a new staff list must use `useShowTestRequests` + `TestRequestsToggle`
  (inside `WorkbenchShell`, take the shell's props, do not call the hook again) and act only on
  the listed rows.
- Do not stack PRs: deleting the base branch on merge auto-closes the PR above it.

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| Test Request Factory J27 clones (Claude) | `docs/TEST_REQUEST_FACTORY_FORM_RUNBOOK.md` | Proven live (1003700), including a director chosen from the list |
| Advisor emails (Claude) | `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | Live; three groups since #711 |
| J27 triage (D83) | `docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md` | Sliding cards, band hints, hidden tests live; slice 2b next |
| J27 staff UI review (Claude) | `.impeccable/critique/2026-12-07T02-39-21Z__shared-components-workbench-workbenchshell-js.md` | #704–#712 live; after-launch decisions listed above |
| Staff text formatting (Codex) | `docs/plans/STAFF_NARRATIVE_HTML_PLAN_2026-12-03.md` | HTML prompts live; Connor's Word check pending |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness` | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |

Previous handoff: `git show c192e0c0d:SESSION_PROMPT.md`.
