# Session 704 Prompt — After-deploy checks passed; invalid Workbench links fixed

## Session 703 Summary (Claude, main checkout, 2026-12-01)

The session started on branch `codex/pre-j27-find-pdf-readiness`, then moved to
`main` with the owner's agreement. All startup gates were green on both.

### What Was Completed

1. **Parked J27 Find branch recorded, not merged.**
   - `codex/pre-j27-find-pdf-readiness` (34 commits, Nov 23–30) is pushed at
     `977de71f4` and unmerged. `main` took a separate path on Nov 26
     (`ce85d56a4`, `54ac79f92`). A trial merge conflicts in 13 files.
   - Local `main` held that branch's first 6 commits. It was reset to
     `origin/main`; the commits remain on the pushed branch.
   - Memory: `.claude-memory/project-j27-find-branch-divergence.md` (`54c805b0f`).
2. **After-deploy checks: all passed in Production** (records in
   `docs/plans/ONE_PAGE_SUMMARY_EDITING_PLAN_2026-11-29.md`, the Atlas and the
   route matrix).
   - 1003544's Overview shows "Summary for the Program Chairs".
   - D26 request 1002852 shows no Executive Summary card (D80).
   - On 1003544 "Start from Claude's draft" showed for an empty box and hid with
     text. Nothing was saved there: 1003544 has no scoring decision, and saving
     would record "Scored" with no way back to blank.
   - The Staff rationale save and restore ran on test request 1003542 (already
     Scored), through Save assessment, with plain text. After restore the box is
     empty, the button is back and the "Record the staff rationale" reminder shows.
3. **Invalid Workbench links: Production-live** (merge `8c9f6e523`).
   - `/workbench/<anything not a record id>`, such as a typed request number, now
     shows one card: "This link doesn't open a request." It makes no server calls
     and shows no "GUID" text. IDs with surrounding spaces count as invalid.
   - Two Codex reviews; both findings fixed (`88a2f1026`, `40bdb73cc`).
   - Page tests now use GUID-shaped ids.
   - Verified in Production after deploy: `/workbench/1003544` shows the
     message; 1003544 by its record id still opens with the Chairs card.
   - Vercel: new `6ktNFNHUv8eTQ6ti2vbg6U78U3va` (`8c9f6e523`); rollback point
     `JDDdHYMC9iMHRxs7xKanNHRSY6vd` (`54c805b0f`).
4. **Jest no longer scans `outputs/`** (`fc504305b`). `outputs/j27-staff-release`
   is a Codex worktree (`codex/j27-self-service-contact`, clean, pushed). Its
   `vendor/` copy broke `test-request-dynamics-explorer-visibility`. Full unit
   run after the fix: 1,558 suites, 28,026 tests, all passing.

### Commits
- `54c805b0f` memory: parked J27 Find branch divergence
- `071b8dcc3`, `88a2f1026`, `40bdb73cc` invalid-link message (branch
  `claude/workbench-invalid-request-link`), merged as `8c9f6e523`
- `fc504305b` Jest ignores `outputs/`
- This handoff: after-deploy records in plans, Atlas, route matrix; this file

No milestone entry was required: a contained UI fix and test tooling.

## Next Items

### Verified Open

1. **Staff text formatting step 5, remainder.** Evidence: status line of
   `docs/plans/STAFF_TEXT_FORMATTING_PLAN_2026-11-30.md`. Still to do on a
   request already Scored (1003542 works): formatted text, the rationale-only
   save mode, and a raw-value comparison by probe. Connor's prompt change is
   also pending.
2. **Next builds from the CSO workflow (not started).** Evidence: Session 701
   handoff (`git show 54c805b0f:SESSION_PROMPT.md`).
   - Lead PD certifies the text is ready; all PDs confirm they've read it and
     agree. The Final Writeup "reviewed by" roster is a model.
   - Advance questions (D68, decided, not built), needed by about Mar 25.
   - Smaller: consultant-needed flag; PD-added concerns; Field Primer runs
     automatically and is named Field Analysis.

### Owner Decision Needed

1. **J27 Find:** does `main`'s "enable staff-confirmed Find contacts on all J27
   Research requests" match or contradict the branch's "park the pilot until
   the first J27 submission"? Evidence:
   `.claude-memory/project-j27-find-branch-divergence.md`. Settle before any
   merge of `codex/pre-j27-find-pdf-readiness`.
2. Tracking summary approvals (CSO and President approval, Sarah publishing).
3. Whether offramped proposals leave the Proposal Ranking pool (unverified
   against data).
4. Award letter and interim/final report review (stage 9): nothing is built.
5. Keyword suggestions plan (on the discipline branch, not built).
6. Sonnet Find contact lookup on `codex/coordinated-start-20261129`: production
   promotion.

### Blocked

1. **Discipline editor** on `claude/discipline-editor-on-main` (`fc01c2769`,
   pushed, not deployed). Waits on Connor's `prvAppendTowmkf_ProgramLevel3`
   privilege, then a Preview retry on 1003544. Not rechecked this session.

### Verify Before Acting

1. **Branch and worktree cleanup** listed in the Session 701 handoff
   (`claude/session-2026-11-28`, `claude/one-page-summary-editing`,
   `claude/overview-proposal-links`, `claude/session-stop-2026-11-29`, worktree
   `WMKF_Apps-claude-2026-11-28`). Add `claude/workbench-invalid-request-link`
   (merged). Run the preservation preflight first.
2. Do not delete `outputs/j27-staff-release`; it is a live Codex worktree.

## Gotchas

- Workbench links need the record id. `/workbench/<request number>` now shows
  the invalid-link card by design.
- After a deploy, the browser may serve the previous build until a fresh URL or
  hard reload.
- Branch Previews can't read production data (no `DATAVERSE_ALLOW_PROD_READS`).
- The git stash list is shared with other agents; set work aside with a
  temporary commit instead.

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| Staff text formatting | `docs/plans/STAFF_TEXT_FORMATTING_PLAN_2026-11-30.md` | On `main`; step 5 remainder and Connor's prompt |
| One-page summary / Overview links (D77–D81) | `docs/plans/ONE_PAGE_SUMMARY_EDITING_PLAN_2026-11-29.md` | Production-live; after-deploy checks passed |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness`; `project-j27-find-branch-divergence` memory | Owner decision, then reconcile with `main` |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` on `codex/j27-self-service-contact` | Check with Codex before touching |
| Discipline editor (Claude) | branch `claude/discipline-editor-on-main` | Connor's privilege, then Preview retest |
| PA intake flows (Connor) | `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` | Steps 1, 2, 3 and 5 live; 6–7 planned |
| Applicant reviewer identity (W2) | `docs/plans/APPLICANT_REVIEWER_IDENTITY_W2_PLAN_2026-11-21.md` | Shadow live; pilot on hold |

Earlier handoffs are kept in Git: Sessions 700–701 at
`git show 54c805b0f:SESSION_PROMPT.md`; the Session 702 branch handoff at
`git show 977de71f4:SESSION_PROMPT.md`. Recheck carried items before acting.
