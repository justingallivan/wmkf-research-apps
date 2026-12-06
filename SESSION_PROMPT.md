# Session 714 Prompt — Staff-removal follow-ups closed; pick the next J27 item

## Session 713 summary (Claude, 2026-12-05 to 2026-12-06)

### What Was Completed

1. **Applicant ingestion keeps staff removals** (#698, `1e888e225`): ingestion never takes a
   staff-removed reviewer (unselected, blank disposition, not declined) off Removed.
2. **Find: outdated applicant cards** (#699, `8c0ccd151`, live): a Find roster card anchored to a
   staff-removed row is handled ("Open Removed"), Reconsider refuses with 409, bulk Add/Export count
   only visible cards, and a failed roster reload blocks search behind Retry.
3. **Repair check, nothing to repair**: read-only report `scripts/report-applicant-retagged-removals.mjs`
   (#700, fixed in #702 `449049173`), owner-run 2026-12-06: 904 rows, 902 legitimate, 2 protected,
   0 proven. No repair script needed. Report: `outputs/applicant-retag-repair/report-2026-12-06T19-03-00-439Z.json`.
4. **Connor step-1 guard: not pursued** (owner decision 2026-12-06, `cb3b1a36c`): intake finishes
   before reviewer work and a reappearing nominee would be noticed by the PD. Flow map section 9
   item 7 and section 10 question 11 record it; the interim no-rerun rule is gone.
5. **D26 intake-writer probes** (`56489b2a6`, owner-run): the `audits` table separates app writes
   (staff "via # WMK: Research Review App Suite", or the app user) from Connor's account and staff
   edits (no calling user). On the 202 D26 Research requests, Connor's account wrote AI-review fields
   on 201 (369 passes, mostly bulk sweeps 26 Apr to 4 May 2026), the staff-version flag once on 199;
   every write to the 443 D26 suggestion rows came through the app. Owner: not a concern. Lesson: the
   first probe counted a J27-only stage field and was wrong; calibrate the writer signal first.
6. Also merged since the Session 712 handoff (see commit messages): Dependabot patches (`63eea5661`),
   J27 Peer Review waits for the Chairs invite (`e0ee83765`, D85 `00c4277bb`), reviewer merge keeps
   selection (`17b5cbe57`).

### Commits
- `1e888e225` #698; `8c0ccd151` #699; `5004bb38d` #700; `e9e882da1` #701; `449049173` #702
- `56489b2a6` D26 probes; `cb3b1a36c` flow map decision
- This commit: Session 714 prompt

## Next Items

### Verified Open

1. **Triage sliding cards and Share Proposals tabs**: cards slide on Production test requests (owner, 2026-12-06); Share Proposals tabs not yet checked; owner 2026-12-06: needed within the week, so include it in the pre-launch UI/UX review. The meeting screen is reachable only from Workbench → J27 → Initial Assessment → Open triage meeting (owner: hard to find).
2. **Slice 2a rehearsal remainder** and **slice 2b** before the about-50 meeting. Evidence:
   `docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md`.
3. **Connor's Word check** of the HTML intake prompts on the next Power Automate run. Evidence:
   `docs/plans/STAFF_NARRATIVE_HTML_PLAN_2026-12-03.md`.
4. Carried from Session 706, not rechecked: consultant-input label after the first triage meeting;
   ask-to-read (D83 (7)); Previous / Next on the recommendation block.

5. **J27 staff workflow review, 2026-12-06** (critique snapshot `.impeccable/critique/2026-12-06T22-11-08Z__shared-components-workbench-workbenchshell-js.md`, 23/40). Shipped in #704 (`91a707c03`, seen live): proposal line on Initial Assessment, one next-step wording, triage meeting bar, Board date in Share Proposals, truthful proposal-document states. Next, owner-chosen: hide test requests by default on every staff screen that lists proposals (Workbench lists and tab counts, triage meeting, Share Proposals Advisors tab; Board lists already has "Show test requests"), with one "Show test requests" option whose choice is remembered in the browser (owner, 2026-12-06); Share Proposals fixes (a "Can't send yet" group for unsendable advisor proposals, "June 2027" not "J27", browser tab title "Share Proposals"), then a polish pass and a re-run of the critique. PD scoring display is parked to slice 2b (triage plan).

### Owner Decision Needed

1. Session 705 carryovers: J27 Find enablement, tracking summary approvals, offramped proposals in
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
   Keep `outputs/j27-staff-release`.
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

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| Test Request Factory J27 clones (Claude) | `docs/TEST_REQUEST_FACTORY_FORM_RUNBOOK.md` | Proven live (1003700), including a director chosen from the list |
| Advisor emails (Claude) | `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | Shipped and live |
| J27 triage (D83) | `docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md` | Sliding cards live; slice 2b next |
| Staff-removal follow-ups (Claude) | `docs/agent-wiki/topics/reviewer-find-applicant-flow.md` | Closed: #699 live, no repair, no Connor guard |
| Staff text formatting (Codex) | `docs/plans/STAFF_NARRATIVE_HTML_PLAN_2026-12-03.md` | HTML prompts live; Connor's Word check pending |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness` | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |

Previous handoff: `git show c4c23fc71:SESSION_PROMPT.md`.
