# Session 703 Prompt — Formatted summary text live; waiting on Connor's prompt change

## Concurrent Find handoff (Codex, November 29)

Find contact lookup is parked on `codex/coordinated-start-20261129`. The implementation is `750fd7af2` and the full branch handoff is `46ccd1f56`. Production promotion requires a separate owner decision.

Find uses Sonnet to look up public reviewer contact information. When a PD chooses a mailbox with evidence at least five years old, Find shows what was dated and lets the PD cancel. A staff verification of the same mailbox within the previous 12 months suppresses the warning.

The branch passed 510 focused tests, type checks and the production build. In the Marc Caffee smoke test, Sonnet found the Purdue faculty profile and Find’s page reader verified the address. The undated profile produced no age warning in the committed PD dialog. Replaying a Fall 2021 listing for a different mailbox triggered the warning, and canceling stopped the save. The smoke test wrote no reviewer contact or invitation records.

## Session 702 handoff (Claude, worktree `WMKF_Apps-claude-2026-11-30`, 2026-11-30)

### What Was Completed

1. **Connor's intake flows: status corrected.**
   - The AI review step and the staff-version step are live for real J27 requests.
   - Test request 1003542 has all step-3 fields, and the app finds its staff
     version [VERIFIED via owner-run `scripts/probe-intake-step3-outputs.cjs`
     and `scripts/probe-staff-version-match.mjs`].
   - The MR/SE Program field stays empty; the owner will set it later, by a means
     to be decided (alignment log C5).
2. **Grantee short-title cron retired** (`6a823de29`, D82). Connor's AI review
   writes `wmkf_wmkfprojectdescription`. The Admin "Used by" text for the title
   prompt is plain-worded (`baa98afa8`, also changed live in Admin).
3. **Answers from Connor recorded** in intake flow map section 10:
   - the methods prompt doesn't matter;
   - submission acceptance is always manual;
   - he wraps his prompts against injection, and the injection screen is a
     phrase list (no AI) that notifies the check-in team, run as a test this
     cycle;
   - the keyword-change flow is still under discussion (the staff version
     evolves, e.g. it gains a budget later);
   - the reviewer copy isn't built yet; he will build it.
4. **The staff version is display-only, never AI input** (owner rule,
   `8bc7615e9`). Code check: only the Workbench documents and the proposal-list
   PDF read it.
5. **Formatted text in the Workbench: Production-live.**
   - Commit `a453eb528`, Vercel `wmkfresearchapps-5bh3ia7qc`; rollback
     `wmkfresearchapps-3r6f9w3q3`.
   - **Plan:** `docs/plans/STAFF_TEXT_FORMATTING_PLAN_2026-11-30.md`.
   - **Where:** bold, italic, underline, subscript and superscript in the Overview
     "Summary for the Program Chairs" fields and the Staff rationale. Claude's
     draft rationale displays formatted.
   - **Storage:** a Markdown subset, not HTML:
     - `shared/utils/staff-text.js` (the format);
     - `StaffText.js` (the display);
     - `StaffTextEditor.js` (the editor; Markdown input and paste rules are off).
   - **Reviews:** Codex reviewed the plan twice and the code three times; all 16
     findings are fixed. A final advisor check fixed punctuation after exponents.
   - **Checks:** 28,026 unit tests, the type check and the build pass.
   - **Rehearsal:** the owner ran it on 1003544 in a real browser, including
     paste, then restored the original text [VERIFIED via owner-run
     `scripts/probe-staff-text-values.cjs`].
   - **Data check:** no existing J27 value contained the format's symbols
     [VERIFIED via owner-run `scripts/probe-staff-text-collisions.cjs`].
6. **Connor guide sent.** The owner emailed Connor
   `docs/plans/STAFF_TEXT_CONNOR_PROMPT_GUIDE_2026-11-30.md`. It holds the format
   blocks for the four `intake.*` prompts, plus a Personnel block with
   `++underlined names++` (owner chose the prompt-only option).

### Commits (all on `main`)
- `375af12ab`, `3a4136562`, `cb3b69d99`: steps 3 and 5 live; probes
- `6a823de29`, `e9c8c0960`: cron retired; rollback record
- `2a544b45a` … `36c76c223`: injection answers, Admin wording, MR/SE
- `778194c1a`, `8bc7615e9`, `8e09c177a`: Connor answers, staff-version rule, injection screen
- `9fdbeeedb` … `b32927eb1`: formatting plan, reviews, data check
- `9c2858ab3` … `446fe7de4`: formatting build and review fixes
- `85ad113e2` … `a453eb528`: rehearsal probe and record, merge
- `62937ff2c`, `ea333be5d`: Personnel block; Connor guide
- This handoff: `DEVELOPMENT_LOG.md` entry, memory note, this file

### Next Items

**Verified open (owner):**
1. **Staff rationale check after deploy.**
   - On a test request already scored "yes", open Initial Assessment, format a
     few words in the Staff rationale, save, check the display, then restore.
   - Before and after, run
     `DATAVERSE_ALLOW_PROD_READS=yes node scripts/probe-staff-text-values.cjs <request>`.
   - Evidence: plan Rollout step 5.
2. **Connor's reply** on whether his flow loads prompts by name with the current
   version.
   - If yes, the owner (or Claude, with approval) publishes the new prompt
     versions from Workbench Admin, then reruns the AI review on a test request.
   - If no, Connor edits the prompts.
   - Ideally done before real J27 submissions arrive.

**Optional:**
- A fourth Codex pass on the final fixes (paste handling, the punctuation rule).
  They're live and were never re-reviewed.

**Blocked on Connor:**
1. **Discipline editor** (branch `claude/discipline-editor-on-main`) waits for
   staff to get the Keywords "Append To" privilege; the owner asked Connor
   2026-11-30. Then: retest on 1003544, merge newer `main`, rerun the gates,
   merge.
2. **Reviewer copy** `Reviewer Materials/Proposal_<num>.pdf`: not built. J27
   reviewer invitations need it from the 2027-02-24 Chairs meeting.

**Owner decision needed (carried):**
1. Tracking summary approvals (CSO, President, Sarah publishing).
2. Whether offramped proposals leave the Proposal Ranking pool.
3. Award letter and interim/final report review: nothing is built.
4. Keyword suggestions plan (on the discipline branch).
5. MR/SE Program field: how it will be set (C5).

**Parked:**
- Proposal-list check: waits for real J27 proposals. Test request 1003542 has
  no Factory run ID, so lists exclude it as an anomaly.

**Verify before acting:**
- **Session 701 after-deploy checks.** One-page card on 1003544, no Executive
  Summary on D26 request 1002852. Ask the owner whether these were done.
- **Cleanup (after the preservation preflight):**
  - merged branches `claude/plain-title-prompt-usedby`,
    `claude/staff-text-formatting` and the Session 701 branches;
  - worktrees `WMKF_Apps-claude-2026-11-28` and `WMKF_Apps-claude-2026-11-30`.

**Gotchas:**
- **Screen tests stub the editor.** Card, Scoring-form and page tests replace
  `StaffTextEditor` with a text box. The real editor is tested in
  `tests/unit/staff-text-editor.test.js` and
  `request-narratives-card-real-editor.test.js`.
- **jsdom needs Range rectangles** for Tiptap focus; see the `beforeAll`
  polyfill in those tests.
- **Full-suite load flakes** happen in unrelated T5-matrix suites. Rerun them
  alone before treating one as a failure.

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| Staff text formatting (Claude) | `docs/plans/STAFF_TEXT_FORMATTING_PLAN_2026-11-30.md` | Live; Staff rationale check after deploy; Connor's prompts |
| Discipline editor (Claude) | branch `claude/discipline-editor-on-main` | Connor's Keywords privilege, then retest |
| Keyword suggestions (Claude, plan only) | plan on the discipline branch | Owner decision |
| One-page summary editing / Overview proposal links (D77–D81) | `docs/plans/ONE_PAGE_SUMMARY_EDITING_PLAN_2026-11-29.md` | Live; owner after-deploy checks unconfirmed |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness`; `docs/plans/J27_FIND_CONTACT_OWNERSHIP_PLAN.md` | Check branch and deployed state before resuming |
| Parked: recent Keck awards on Find cards | `docs/REVIEWER_EXISTING_RECORD_CONTEXT_PLAN.md` | New owner request only |
| D26 reviewer baseline | private `outputs/d26-invitation-baseline/` (main checkout) | Done; reference only |
| Reviewer-finding direction | `outputs/reviewer-finding-review-2026-11-21/comparison-2026-11-26.md` (private) | Owner decision after Codex |
| Applicant reviewer identity (W2) | `docs/plans/APPLICANT_REVIEWER_IDENTITY_W2_PLAN_2026-11-21.md` | Shadow live; pilot on hold |
| PA intake flows (Connor) | `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` | Steps 1, 2, 3 and 5 live; injection phrase check as a test; steps 6–7 planned |

Earlier handoffs are kept in Git:
- Sessions 701 and 700: `git show ea333be5d:SESSION_PROMPT.md`
- Session 699: `git show bda265af4:SESSION_PROMPT.md`
- Session 698: `git show 2b3d58f24:SESSION_PROMPT.md`

Recheck those workstreams with their owners before acting.
