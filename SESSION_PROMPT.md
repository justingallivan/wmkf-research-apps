# Session 706 Prompt — J27 triage design recorded (D83); advisor picks bundle live

## Session 705 Summary (Claude, main checkout, 2026-12-01)

All startup gates were green. Two threads: a design conversation about the J27
Initial Assessment (after the owner talked with the CSO), and a shipped change
to Board and consultant advisor picks.

### What Was Completed

1. **Provisional decision D83 recorded** in
   `docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md` (not built, to be confirmed
   before any build). Points (1)–(11):
   - every proposal is alive by default; state = how far it got + alive/dead;
   - the lead PD recommends keep or triage with a reason; only a meeting kills;
   - meeting screen: above the line / middle tier (disagreement flag naming
     both PDs) / below the line, grouped by primary field or lead PD, one
     driver, moves up or down; closing a meeting confirms the bottom tier;
   - lead PD queue = "Assigned to me" (lead PD, or asked to read), triage
     reason pull-down with Other + text, Next/Previous;
   - every proposal ends with a disposition and rationale; a late
     "not recommended" rationale goes in the Staff rationale;
   - about 50 goes to the Chairs, then a separate meeting narrows to about 25;
     late meetings move toward tiers;
   - working-state storage is a later decision (owner leans Postgres).
   It conflicts with what is built: Scored / Not Scored writes straight to
   `wmkf_phaseistatus` today (`lib/services/workbench/assessment-service.js:44-51`).
2. **Advisor picks bundle shipped to Production** (D83 (11); branch
   `claude/advisor-picks-every-stage`, merge `c06606bdd`, Vercel deployment of
   `08cc5d306` completed):
   - picks open at any stage of a J27-or-later request, include consultants,
     and show who asked and when;
   - new roster setting "Offer for advisor picks" (Dataverse wave 43,
     `wmkf_AdvisorPicksHeld`); held people keep proposal lists and every other
     use;
   - Consultant Feedback accepts Board authors; a Board entry (new or
     reassigned) starts not shared; heading "Consultant and Board feedback";
     the section also shows under Initial Assessment → Assessment.
   - Codex adversarial review: reassignment-sharing finding fixed
     (`8659ede70`); two limits accepted and documented (consultant tick on a
     roster record later recategorized as Board; mid-upload navigation).
3. **Production steps done with the owner:**
   - wave 43 applied by the owner (dry run, then execute);
   - roster read with the new column verified by the owner-run
     `scripts/probe-board-advisor-roster.mjs` (9 Board members);
   - Claude, in the owner's signed-in Chrome, unticked "Offer for advisor
     picks" for roster #7, #34, #36, #37, #38; each save confirmed, #7
     re-checked after a reload. Offered Board members: #6, #8, #9, #10.

The full unit suite passed (1,559 suites, 28,057 tests); every gate green.

### Commits
- `7741b02cc`, `84deffc7f`, `a3d19bc4f`, `2c6e16d8f` D83 entries
- `9cd85d957` Board roster probe
- `f3b48e06b`, `96956d0a9`, `5980face3`, `1faeb7a5c`, `8659ede70` picks bundle
- `c06606bdd` merge; `08cc5d306` release-state docs
- This handoff

**Milestone determination:** no DEVELOPMENT_LOG entry. The picks work extends
existing features (advisor picks, Consultant Feedback); D83 is provisional and
unbuilt.

## Next Items

### Verified Open

1. **Signed-in check of the picks bundle** on a J27 test request
   (Initial Assessment → Assessment): picks appear before any decision, Board
   and Consultants listed apart, only #6/#8/#9/#10 among Board members,
   "Asked by … on …" after a tick (untick after), and choosing a Board member
   in "Consultant and Board feedback" unticks sharing. Then change the
   "Production deployment not yet verified" markers (Atlas
   `postgres-proposal-list-links.md`, `postgres-infra-tables.md`,
   `dataverse-wmkf-expertiseprofile.md`, route matrix, service catalog,
   proposal-list and consultant-feedback plans, D83) to verified.
   Also confirm Dataverse auditing is on for `wmkf_AdvisorPicksHeld`
   (the schema script does not set it) [ASSUMED default on].
2. **J27 triage design, continued** (D83). Open threads: the late tiers (how
   many, who places first, balance checks), which proposals each meeting covers,
   working-state storage. Then sketch the lead PD queue and the meeting screen.
3. **After-deploy look at Session 704's changes** (DOI links, runner-up chip,
   Objects of study under Methods). Not yet checked in Production.
4. **Staff text formatting step 5, remainder.** Evidence: status line of
   `docs/plans/STAFF_TEXT_FORMATTING_PLAN_2026-11-30.md`. Connor's prompt change
   also pending.
5. **CSO workflow builds (not started):** PD certify/agree flags; Advance
   questions (D68, needed by about Mar 25); consultant-needed flag; PD-added
   concerns; Field Primer renamed Field Analysis. Reweigh against D83 first.

### Owner Decision Needed

1. J27 Find: does `main`'s enablement contradict the branch's "park until first
   J27 submission"? Evidence: `.claude-memory/project-j27-find-branch-divergence.md`.
2. Tracking summary approvals (CSO and President approval, Sarah publishing).
3. Whether offramped proposals leave the Proposal Ranking pool (unverified).
4. Award letter and interim/final report review (stage 9): nothing built.
5. Keyword suggestions plan (discipline branch, not built).
6. Sonnet Find contact lookup on `codex/coordinated-start-20261129`: promotion.

### Blocked

1. **Discipline editor** on `claude/discipline-editor-on-main` (`fc01c2769`):
   waits on Connor's `prvAppendTowmkf_ProgramLevel3`, then Preview retry on
   1003544. Not rechecked this session.

### Verify Before Acting

1. **Branch and worktree cleanup** from the Session 701 handoff, plus merged
   branches `claude/workbench-invalid-request-link`,
   `claude/applicant-answers-doi-links`, `claude/keywords-runner-up-chip` and
   now `claude/advisor-picks-every-stage`. Run the preservation preflight first.
2. Do not delete `outputs/j27-staff-release`; it is a live Codex worktree.

## Gotchas

- The roster adapter selects `wmkf_advisorpicksheld`; any Dataverse target the
  roster adapter reads must have wave 43 (Production does).
- Preview cannot exercise the roster: the Dataverse roster accepts only
  Production hosts.
- Workbench links need the record id, not the request number.
- After a deploy, hard-reload; the browser may serve the previous build.
- The git stash list is shared with other agents; use a temporary commit.

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| J27 triage design (D83) | `docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md` D83 | Provisional; late tiers next |
| Advisor picks / Board feedback | `docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md`; `docs/plans/CONSULTANT_FEEDBACK_PLAN_2026-09-14.md` | Live; signed-in check pending |
| Staff text formatting | `docs/plans/STAFF_TEXT_FORMATTING_PLAN_2026-11-30.md` | Step 5 remainder; Connor's prompt |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness` | Owner decision, then reconcile |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex before touching |
| Discipline editor (Claude) | branch `claude/discipline-editor-on-main` | Connor's privilege, then Preview |
| PA intake flows (Connor) | `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` | Steps 1, 2, 3, 5 live; 6–7 planned |
| Applicant reviewer identity (W2) | `docs/plans/APPLICANT_REVIEWER_IDENTITY_W2_PLAN_2026-11-21.md` | Shadow live; pilot on hold |

Earlier handoffs are kept in Git: Session 704 at
`git show 52ccfcc4b:SESSION_PROMPT.md`; Session 703 at
`git show 8c062480c:SESSION_PROMPT.md`; Sessions 700–701 at
`git show 54c805b0f:SESSION_PROMPT.md`. Recheck carried items before acting.
