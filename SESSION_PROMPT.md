# Session 705 Prompt — Workbench Overview display fixes shipped; next UI change pending

## Session 704 Summary (Claude, main checkout, 2026-12-01)

All startup gates were green. Three small Workbench Overview display changes
were merged to `main` (Production auto-deploy), each from its own branch. All
are in `shared/components/workbench/IntakeFields.js`, with tests in
`tests/unit/workbench-intake-fields.test.js`. Display only: no stored data,
prompt or route changed.

### What Was Completed

1. **DOIs in the applicant's summary answers are links** (merge `0ea46005e`).
   - Text shaped `10.nnnn/suffix` in any answer opens `https://doi.org/<doi>`
     in a new tab, styled like the Integrity tab's DOI links.
   - Trailing sentence punctuation and an unmatched closing bracket stay
     outside the link; brackets inside a DOI stay in it.
   - Intake answers are strings or null (`loadIntakeFields`, [VERIFIED]).
2. **Field runner-up shown once** (`0a359e032`, `3dbe2cc53`).
   - The runner-up was printed beside the primary and again as a Secondary chip
     when the keyword prompt listed it in both. It is now the first Secondary
     chip, without a label (owner's choice), and a matching Secondary entry is
     dropped. A runner-up not in Secondary still leads the chips.
3. **Objects of study and Other terms moved under Methods keywords**
   (`a94366e14`). They still come from the field keywords JSON. Merged with item
   2 as `7b7f10f7a`.

Workbench unit tests: 96 suites, 1,254 tests, all passing; `check:types` green.
Production rendering of these changes was not checked this session.

### Commits
- `724c13b37` DOI links; merged `0ea46005e`
- `0a359e032`, `3dbe2cc53`, `a94366e14` Keywords card; merged `7b7f10f7a`
- This handoff

No milestone entry was required: contained display fixes.

## Next Items

### Verified Open

1. **Next Workbench UI change (owner, not yet described).** The owner said it is
   more complex than Session 704's changes and deferred it to Session 705.
   Ask what it is before planning.
2. **After-deploy look at Session 704's changes.** Not yet checked in
   Production. On a J27 request: DOIs in "Applicant's summary answers" are
   doi.org links; the runner-up is the first Secondary chip and appears once;
   Objects of study and Other terms sit under Methods keywords.
3. **Staff text formatting step 5, remainder.** Evidence: status line of
   `docs/plans/STAFF_TEXT_FORMATTING_PLAN_2026-11-30.md`. Still to do on a
   request already Scored (1003542 works): formatted text, the rationale-only
   save mode, and a raw-value comparison by probe. Connor's prompt change is
   also pending.
4. **Next builds from the CSO workflow (not started).** Evidence: Session 701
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
   `WMKF_Apps-claude-2026-11-28`). Add the merged branches
   `claude/workbench-invalid-request-link`, `claude/applicant-answers-doi-links`
   and `claude/keywords-runner-up-chip`. Run the preservation preflight first.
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

Earlier handoffs are kept in Git: Session 703 at
`git show 8c062480c:SESSION_PROMPT.md`; Sessions 700–701 at
`git show 54c805b0f:SESSION_PROMPT.md`; the Session 702 branch handoff at
`git show 977de71f4:SESSION_PROMPT.md`. Recheck carried items before acting.
