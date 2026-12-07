# Session 716 Prompt — First live J27 proposals; write the triage slice 2b build plan

## Session 715 summary (Claude, 2026-12-06)

A short session on the eve of launch (live proposals start arriving 2026-12-07). No app code
changed; documents and memory only.

### What Was Completed

1. **Startup**: every `check:*` gate and self-test green, run one at a time; `main` up to date.
2. **Connor's Word check dropped from our list** (`12076730d`): owner, 2026-12-06: checks of
   what Connor's flows produce are his to run. Recorded in
   `.claude-memory/project-connor-intake-flow-map.md` (Ownership boundary).
3. **Triage meeting slice 2b decisions recorded** (`6626d80d8`): both late closes ship together
   in early January (meetings assumed done by end of January 2027); after the about-50 close a PD
   sees one read-only line instead of the Scoring select; reasons for about 26–50 go in Dataverse
   (`wmkf_declinereason`, Other text in `wmkf_denialnotes`) with Chairs No; the about-25 close
   starts the integrity screen for each Chairs Yes; Staff rationale reminders are a "Rationale
   needed" marker and filter on the lead PD's Initial Assessment list; close confirmations as
   proposed. Owner chose all of these. Plan: `docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md`
   ("Slice 2b decisions"); alignment log D83 (22).
4. **Codex memory-hygiene audit** (#713, merge `e352d4d79`; Claude read it after the merge):
   router 7,996 → 5,697 bytes via a new working-norms index (`.claude-memory/reference-working-norms.md`);
   all 18 memory-health findings dispositioned, no leaf deleted; runbook gained fresh-worktree
   setup, finding-level pauses and a two-commit budget; `wmkf_ai_riskflags` wording now says zero
   values on 2026-11-29 with earlier writes unknown (Atlas, intake flow map, workbook field map).
   Report: `docs/audits/memory-routine-audit-2026-12-06.md` (RECONCILED WITH EXPLICIT UNKNOWNS).
   Codex's worktree is already removed.

### Commits
- `12076730d` Drop Connor's Word check from our open items
- `6626d80d8` Record slice 2b owner decisions
- `e352d4d79` Merge #713 (Codex memory audit)
- This commit: Session 716 prompt and claim-evidence pilot row

## Next Items

### Verified Open

1. **Watch the first live proposals** (from 2026-12-07) on the Workbench lists and the triage
   meeting; confirm ordinary proposals show and Connor's intake tests stay hidden.
2. **Write the slice 2b build plan** on a branch, then contract-reconcile and a Codex plan review
   before code. Scope is the six decisions in the plan's "Slice 2b decisions" list plus the
   final-close rules (empty Bubble, every proposal recommended; D83 (17), (18e)). Ship before the
   first about-50 meeting (triage meetings begin about 2027-01-06).
   - Opening the Chairs recommendation to real proposals is part of 2b: today the save refuses
     anything but a sandbox factory test request (`scoring-service.js:70-76`) and needs
     `CHAIRS_RECOMMENDATION_ENABLED=on`. Claude read the owner's "ok to start the screens" as
     covering this; confirm with the owner when presenting the plan.
   - `AssessmentForm.js:111` comment says the meeting sets Scored; fix with the read-only line.
3. **Slice 2a rehearsal remainder**: reason picker, Move to menu, viewer mode, two-window
   conflict and the close re-run were not reported on (plan, "First real drag").
4. Carried from Session 706, not rechecked: consultant-input label after the first triage meeting;
   ask-to-read (D83 (7)); Previous / Next on the recommendation block.

### Verify Before Acting

1. **Decline reason with Chairs No** [UNKNOWN]: whether Dynamics saves `wmkf_declinereason` while
   `wmkf_phaseistatus` is Chairs No. Test on a sandbox factory request before building decision 3;
   ask the owner first (sandbox write).
2. **Worktree cleanup** (preservation preflight first): merged Claude worktrees
   `WMKF_Apps-pd-picker`, `-verify-fixes`, `-factory-people`, `-factory-fields`, `-factory-j27`,
   `-advisor-emails`, `-triage-meeting`; many `/private/tmp/wmkf-*` Codex worktrees show as prunable.
   Keep `outputs/j27-staff-release`. Merged local branches `claude/hide-test-requests*`,
   `claude/share-proposals-fixes`, `claude/j27-polish`.
3. **Dependabot** #151 (glob): owner 2026-12-06: leave open, low risk.
4. Factory clone people: the PI row's `wmkf_assignmentkey` is `<number>-KP-1` since #703.
   Reviewer display names with a space at each end: owner 2026-12-06, leave.

### Owner Decision Needed (after launch, owner 2026-12-06)

1. **One vocabulary** for proposal status across the J27 screens (critique P1).
2. **Initial Assessment layout**: the PD decision is buried (critique P1). The disabled Scoring
   select is replaced by a read-only line in slice 2b (owner, 2026-12-06).
3. Smaller: "← Back to Workbench" loses the view; Take over has no confirmation; Close sits among
   the view filters; `ReviewerStatusIndicator.js:54` uses 10px text.
4. Session 705 carryovers: J27 Find enablement, tracking summary approvals, offramped proposals in
   Proposal Ranking, stage 9 review, keyword suggestions, Sonnet Find promotion.

### Blocked

1. Discipline editor (`origin/claude/discipline-editor-on-main`) waits on Connor's
   `prvAppendTowmkf_ProgramLevel3`. Not rechecked.

### Do Not Reopen Without New Decision

1. Connor's Word check of the HTML intake prompts: his to run, not tracked here (owner, 2026-12-06).
2. Board lists tab keeps its own test mode (owner, 2026-12-06).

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
- Memory router now routes working norms through `.claude-memory/reference-working-norms.md`; add
  new norm pointers there, not to `MEMORY.md`.

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| Test Request Factory J27 clones (Claude) | `docs/TEST_REQUEST_FACTORY_FORM_RUNBOOK.md` | Proven live (1003700), including a director chosen from the list |
| Advisor emails (Claude) | `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | Live; three groups since #711 |
| J27 triage (D83) | `docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md` | Slice 2a live; slice 2b decisions recorded, build plan next |
| J27 staff UI review (Claude) | `.impeccable/critique/2026-12-07T02-39-21Z__shared-components-workbench-workbenchshell-js.md` | #704–#712 live; after-launch decisions listed above |
| Memory hygiene (Codex) | `docs/audits/memory-routine-audit-2026-12-06.md` | Routine audit merged (#713); next audit when the router nears 8 KiB |
| Staff text formatting (Codex) | `docs/plans/STAFF_NARRATIVE_HTML_PLAN_2026-12-03.md` | HTML prompts live; Word rendering is Connor's to check |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness` | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |

Previous handoff: `git show 28551bb86:SESSION_PROMPT.md`.
