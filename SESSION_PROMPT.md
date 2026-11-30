# Session 702 Prompt — One-page summary and Overview live; discipline editor waits on Connor

Two Claude sessions ran at the same time on 2026-11-29. Session 701 (this
section) ran in worktree `WMKF_Apps-claude-2026-11-28`. Session 700's handoff
follows unchanged below.

## Concurrent Find handoff (Codex, November 29)

Find contact lookup is parked on `codex/coordinated-start-20261129`. The implementation is `750fd7af2` and the full branch handoff is `46ccd1f56`. Production promotion requires a separate owner decision.

Find uses Sonnet to look up public reviewer contact information. When a PD chooses a mailbox with evidence at least five years old, Find shows what was dated and lets the PD cancel. A staff verification of the same mailbox within the previous 12 months suppresses the warning.

The branch passed 510 focused tests, type checks and the production build. In the Marc Caffee smoke test, Sonnet found the Purdue faculty profile and Find’s page reader verified the address. The undated profile produced no age warning in the committed PD dialog. Replaying a Fall 2021 listing for a different mailbox triggered the warning, and canceling stopped the save. The smoke test wrote no reviewer contact or invitation records.

## Session 701 handoff (Claude, worktree `WMKF_Apps-claude-2026-11-28`)

### What Was Completed

1. **CSO PD workflow compared with the build.**
   - The CSO's nine-stage workflow document isn't stored in the repo.
   - Owner rulings D73–D76 in `docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md`:
     - keep the current stage labels;
     - no proposed-offramp state; the PD undoes an offramp if the Chairs object;
     - no per-meeting triage record;
     - Lead PD assignment is fixed in AkoyaGO.
   - The remaining gaps are under Next Items.
2. **One-page Chairs summary editing: Production-live** (`42af0a2fc`, Vercel
   `wmkfresearchapps-j2mqh8wkd`; plan
   `docs/plans/ONE_PAGE_SUMMARY_EDITING_PLAN_2026-11-29.md`; decisions D77–D80;
   DEVELOPMENT_LOG entry added).
   - Overview card "Summary for the Program Chairs": Executive Summary,
     Methodology, Personnel.
   - The Staff rationale is the one-page rationale, with a "Start from Claude's
     draft" button.
   - All four fields are lead PD or superuser only, with soft word-count targets.
   - Pre-2027 requests show no Executive Summary card (D80).
   - Rehearsed on test request 1003544 (save, stale 409, restore verified; the
     record is in the plan).
   - Codex reviewed the plan (needs-attention, revised) and the code (approve).
   - Field metadata [VERIFIED owner-run `scripts/probe-one-page-summary-fields.cjs`]:
     Methodology and Personnel hold 1,000,000 characters, and audit is on.
3. **Overview proposal links: Production-live** (`1c910660a`, `d907771c7`;
   Vercel `wmkfresearchapps-hj6qh254d`; D81).
   - The snapshot ends with a Proposal row: the staff version's View and
     Download links, or the Project Narrative "(staff version not built yet)".
   - Documents is folded, with Individual files (staff version first) above
     Reviewer Materials.
   - Correction 2026-11-30: Connor's steps 3 (AI review) and 5 (staff version)
     are live for real J27 requests. Test request 1003542 has a staff version
     that the app finds, and its step-3 fields are filled apart from the injection
     notes. Connor's injection screen is a phrase-list check (no AI) that notifies
     the check-in team; a test this cycle (owner-run probes
     `scripts/probe-staff-version-match.mjs`, `scripts/probe-intake-step3-outputs.cjs`).

### Commits (on `main`)
- `869d8b45c`, `0d4519081`: D73–D79
- `ec040682e` … `b9e8baee0`: plan, revisions, metadata probe
- `76477e19b` … `42af0a2fc`: one-page build, rehearsal record, merge
- `573043e41`: D80 (no card on earlier cycles)
- `1d7d8aab4`: docs marked live
- `1c910660a`, `129dd594e`, `d907771c7`: Overview proposal links (D81)
- This handoff: `DEVELOPMENT_LOG.md` entry and this file

### Next Items

**Verified open (owner, quick):**
1. After-deploy checks on https://applications.wmkeck.org:
   - 1003544's Overview shows the one-page card;
   - D26 request 1002852 shows no Executive Summary card;
   - on 1003544's Initial Assessment, edit and restore the Staff rationale, and
     check that "Start from Claude's draft" appears only when the box is empty.

   The Staff rationale route couldn't be rehearsed locally, because it opens
   only on a production deployment.

   Rollback points:
   - one-page summary: `wmkfresearchapps-bv0km39wr` (`4dfd904e3`);
   - Overview links: `wmkfresearchapps-rk0mn6x98` (`1d7d8aab4`).

**Verified open (next builds from the CSO workflow; not started):**
1. Ready and sign-off flags (stages 3–4):
   - the Lead PD certifies the text is ready;
   - all PDs confirm they've read it and agree.

   The Final Writeup "reviewed by" roster is a model. The field map lists
   "Certified by / date" as missing.
2. Advance questions (D68, decided, not built): needed by about Mar 25.
3. Smaller items:
   - a consultant-needed flag;
   - PD-added concerns;
   - the Field Primer runs automatically and is named Field Analysis.

**Owner decision needed:**
1. Tracking summary approvals (CSO and President approval, Sarah publishing).
2. Whether offramped proposals should leave the Proposal Ranking pool. The pool
   is Phase II Pending proposals, and an offramp doesn't change that status
   (unverified against data).
3. Award letter and interim/final report review (stage 9): nothing is built.

**Gotchas:**
- Branch Previews can't load data: Preview lacks `DATAVERSE_ALLOW_PROD_READS`,
  so the interlock refuses production reads. Display-only changes were checked
  in production with a recorded rollback instead. The stable alias
  `wmkfresearchapps-preview.vercel.app` was restored to
  `dpl_8C5J3QpUy5uaPA1VLPAk12FprrRX`.
- `resolve-request-service.js` `loadIntakeFields` still reads Methodology and
  Personnel, though nothing displays them now. It's harmless; it could be
  trimmed.
- Remote `claude/one-page-summary-editing` is stale (pre-rebase; force-push
  not allowed).

**Verify before acting (cleanup, after the preservation preflight):**
- Merged, no longer needed: branches `claude/session-2026-11-28`,
  `claude/one-page-summary-editing`, `claude/overview-proposal-links`,
  `claude/session-stop-2026-11-29`, and worktree `WMKF_Apps-claude-2026-11-28`.
  Its `.env.local` is a copy of the main checkout's.


## Session 700 handoff (Claude, worktree `WMKF_Apps-claude-2026-11-29`)

**AI risk flags: closed.** `wmkf_ai_riskflags` has never held a value in
Production [VERIFIED 2026-11-29 via owner-run `scripts/probe-riskflags-ever-written.cjs`:
0 Requests]. Per the owner, an empty Production field means it was never written,
because Connor deactivates fields rather than clearing them. Connor says his
`intake.fit-assessment` prompt writes the workbook's intake flags to
`wmkf_ai_fitassessment` + `wmkf_ai_fitrationale`. The Workbench's always-empty
Flags item is gone, and Fit check is unchanged. Production-live on `main`
(`3dcef5a3a`); CI green on `4dfd904e3`. Workbook flag storage (decision 2 in
`docs/plans/J27_WORKBOOK_FIELD_MAP_2026-11-16.md`) is still open.

**Owner decision:** the step-3 injection screen, compliance check and PD scores
run before a PD opens the Workbench. Don't build Workbench displays for them
(recorded in `.claude-memory/project-connor-intake-flow-map.md`).

**Discipline editor: merge-ready, blocked on Connor.** It's on branch
`claude/discipline-editor-on-main` at `fc01c2769`, pushed and not deployed.
That branch is the old `claude/ui-items-2026-11-27` (unchanged at `fd3b8b9c4`)
with `main` merged in twice. The merges resolved conflicts in the one-page Edit
button (main's label plus the branch's reload-before-edit), the route matrix
row, and the Overview Keywords/Documents lines. Workbench tests pass (1,332), and
so do the route, Atlas and doc gates and the type check. The edit runs as the
staff member's own Dynamics user and failed earlier for lack of
`prvAppendTowmkf_ProgramLevel3` (Append To on Keywords). Connor's change is
expected tomorrow at the earliest.

### Next Items

**Verified open (blocked on Connor):**
1. When Connor confirms the privilege, the owner retries the discipline change on
   1003544 (still Glaciology and Cryospheric Science) on a Preview deployment of
   the branch. If it saves, merge newer `main`, rerun the gates, merge to `main`,
   and change the "not deployed" notes in `docs/atlas/dataverse-akoya-request.md`
   and `docs/API_ROUTE_SECURITY_MATRIX.md` to live. Then the old branch and its
   worktree (`WMKF_Apps-claude-2026-11-27`) can go, after the preservation
   preflight.

**Owner decision needed:**
1. Keyword suggestions: the plan, `docs/plans/KEYWORD_SUGGESTIONS_PLAN_2026-11-27.md`,
   is on the discipline branch and is not built.

**Gotcha:** the full unit run had one failure,
`tests/unit/reviewer-rehearsal-launcher.test.js` (TERM→KILL timing). It passed 3
of 3 when run alone, and the branch doesn't touch it. Treat it as a load flake
unless it repeats.

### Commits (this session)
- `bbca264f1` probe for whether `wmkf_ai_riskflags` was ever written
- `bac5b6703` memory: an empty production field means never written
- `3dcef5a3a` remove the never-written Flags item; docs record Connor's answer
- `4dfd904e3` Atlas: J27 intake display is on `main`
- `2984d92e9` memory: pre-PD step-3 screens stay out of the Workbench
- Branch only: `7a0f9334f`, `fc01c2769` (merges of `main` into the discipline branch)

No milestone entry was required: the changes were small display cleanups and docs.

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| Discipline editor (Claude) | branch `claude/discipline-editor-on-main` | Connor's Keywords privilege, then Preview retest |
| Keyword suggestions (Claude, plan only) | plan on the discipline branch | Owner decision |
| One-page summary editing / Overview proposal links (D77–D81) | `docs/plans/ONE_PAGE_SUMMARY_EDITING_PLAN_2026-11-29.md` | Production-live (`42af0a2fc`, `d907771c7`); owner after-deploy checks pending |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness`; `docs/plans/J27_FIND_CONTACT_OWNERSHIP_PLAN.md` | Check branch and deployed state before resuming |
| Parked: recent Keck awards on Find cards | `docs/REVIEWER_EXISTING_RECORD_CONTEXT_PLAN.md` | New owner request only |
| D26 reviewer baseline | private `outputs/d26-invitation-baseline/` (main checkout) | Done; reference only |
| Reviewer-finding direction | `outputs/reviewer-finding-review-2026-11-21/comparison-2026-11-26.md` (private) | Owner decision after Codex |
| Applicant reviewer identity (W2) | `docs/plans/APPLICANT_REVIEWER_IDENTITY_W2_PLAN_2026-11-21.md` | Shadow live; pilot on hold |
| PA intake flows (Connor) | `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` | Steps 1, 2, 3 and 5 live (2026-11-30); steps 6–7 planned |

Earlier handoffs are kept in Git: Session 700 alone at `git show fe3ec495e:SESSION_PROMPT.md`, Session 699 at `git show bda265af4:SESSION_PROMPT.md`,
and Session 698 at `git show 2b3d58f24:SESSION_PROMPT.md`. Recheck those
workstreams with their owners before acting.
