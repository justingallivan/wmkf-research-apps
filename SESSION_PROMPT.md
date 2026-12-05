# Session 713 Prompt — Factory J27 clones proven live; pick the next J27 item

## Session 712 summary (Claude, 2026-12-03 to 2026-12-05)

### What Was Completed

1. **Advisor emails** built, merged (`867af8791`) and live in Production; the owner's rehearsal
   passed (`52e0fa72c`). Migration 118 applied. Migration 114 in Production traced to Codex Find work
   (`9f83e3302`, `78e9a00f0`). Plan status: shipped.
2. **Staff-version copy script** `scripts/copy-staff-version-to-test-requests.mjs` (`1cb334ea7`), run
   2026-12-03 for 1003456, 1003517 and 1003528 from 1003546.
3. **Factory J27 clones** merged (`7edeaca0b`): J27 intake sources, the staff version and other J27
   files, intake request fields copied verbatim, one test PI row and up to five test reviewer
   suggestions. Ledger migrations 119 and 120 applied by the owner (both ledgers and the Production app
   database). The owner created the four new Production test reviewers (all five verified).
4. **Factory verify fixes** merged (`c658521ae`): verify tolerates SharePoint image eTag bumps and the
   vendor's GoVerify PDF refresh (Foundation baseline version 2).
5. **Program Director picker** on the Factory form merged (`c599f8cdd`): "You" or any enabled staff
   user who is PD on a real Research request (one list for every cycle). Five Codex review rounds.
6. **Live proof, Request 1003700** (cloned from 1003543; run `e9df1ee3-44ba-5304-b45e-74d11fdc2ef0`,
   managed-ledger/ledger_prod, ready 2026-12-05): eight files copied and verified, one PI row
   ("TEST · Factory PI", line 1), five active applicant-recommended unselected suggestions, PD = the
   owner (the "You" default), all confirmed by a direct Production read. Docs updated to "proven live".

### Commits
- `867af8791` Merge claude/advisor-emails; `52e0fa72c` docs: advisor emails live
- `1cb334ea7` Script: copy a test request's staff version
- `7edeaca0b` Merge claude/factory-j27-people (Factory J27 clones); `3b42e7db1`, `6e7457b54` docs
- `c658521ae` Merge claude/factory-verify-fixes; `030f26291` docs
- `c599f8cdd` Merge claude/factory-pd-picker
- This commit: 1003700 recorded as the live proof; Session 713 prompt

## Next Items

### Verified Open

1. **PD picker, other director**: only the "You" default has run live. A clone that picks another
   director proves the choice. That person can get internal app email about the test Request (the
   allowlist admits Foundation addresses). Evidence: runbook "Program Director" entry.
2. **Triage sliding cards and Share Proposals tabs**: not yet checked by the owner (Session 709).
3. **Slice 2a rehearsal remainder** and **slice 2b** before the about-50 meeting. Evidence:
   `docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md`.
4. **Connor's Word check** of the HTML intake prompts on the next Power Automate run. Evidence:
   `docs/plans/STAFF_NARRATIVE_HTML_PLAN_2026-12-03.md`.
5. Carried from Session 706, not rechecked: consultant-input label after the first triage meeting;
   ask-to-read (D83 (7)); Previous / Next on the recommendation block.

### Owner Decision Needed

1. Session 705 carryovers: J27 Find enablement, tracking summary approvals, offramped proposals in
   Proposal Ranking, stage 9 review, keyword suggestions, Sonnet Find promotion.

### Blocked

1. Discipline editor (`origin/claude/discipline-editor-on-main`) waits on Connor's
   `prvAppendTowmkf_ProgramLevel3`. Not rechecked.

### Verify Before Acting

1. **Dependabot**: 4 open alerts on `main` (1 critical, 1 high, 2 moderate), reported at push. Not
   looked at.
2. **Worktree cleanup** (preservation preflight first): merged Claude worktrees
   `WMKF_Apps-pd-picker`, `-verify-fixes`, `-factory-people`, `-factory-fields`, `-factory-j27`,
   `-advisor-emails`, `-triage-meeting`; many `/private/tmp/wmkf-*` Codex worktrees show as prunable.
   Keep `outputs/j27-staff-release`.
3. Known limit, not on any branch: the Factory Confirm route has no overall deadline, so a timeout
   elsewhere can leave the source half-saved.
4. Factory clone people: `wmkf_assignmentkey` is left unset on the PI row (accepted by the API in the
   1003700 run); reviewer display names carry a space at each end (Dataverse's name field, cosmetic).

## Gotchas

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
| Test Request Factory J27 clones (Claude) | `docs/TEST_REQUEST_FACTORY_FORM_RUNBOOK.md` | Proven live (1003700); other-director pick untried |
| Advisor emails (Claude) | `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | Shipped and live |
| J27 triage (D83) | `docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md` | Sliding cards live; slice 2b next |
| Staff text formatting (Codex) | `docs/plans/STAFF_NARRATIVE_HTML_PLAN_2026-12-03.md` | HTML prompts live; Connor's Word check pending |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness` | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |

Previous handoff: `git show 5e93cabf2:SESSION_PROMPT.md`.
