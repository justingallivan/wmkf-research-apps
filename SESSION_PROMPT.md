# Session 707 Prompt — J27 triage slice 2 (meeting screen) next; slice 1 live

## Session 706 Summary (Claude, main checkout, 2026-12-02)

All startup gates green; pulled 307 commits. Three threads: release follow-ups,
repo hygiene, and the J27 triage design through to a shipped first slice.

### What Was Completed

1. **J27 triage design confirmed (D83 (12)–(20))** in
   `docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md`.
   - Triage reasons: Too applied or translational; Limited impact or
     incremental; Unclear basic science question; Feasibility; Other.
     All eight Dataverse options stay; three are renamed in place, and
     Implementation/risk becomes Feasibility (rename still to do, with slice 2).
   - Working state in Postgres. Dataverse is written only at meeting close.
     Bands are Above the line / Bubble / Below the line at every meeting, and
     they carry over between meetings.
   - Survivors become Scored when the about-50 meeting closes. The about-25
     meeting sets the Chairs recommendation (a later `wmkf_phaseistatus`
     value). Drops before 25 get a dropdown reason. The about 25 need a
     written Staff rationale, with a dashboard reminder.
   - Codex design review (thread `01a238bc-5069-7cc1-ad1d-f159b0ccfa1f`)
     answered in D83 (18). Simple safety only (D83 (19)): a move log and a
     close that is safe to re-run.
   - CSO summary doc "J27 Triage Workflow"
     (https://claude.ai/artifact/Yahq4Wve8ztLNeSPjVv47V). The owner: "Beth
     liked what she saw. Let's proceed."
2. **Slice 1 shipped** (merge `a9f2b118b`; Codex review fixes `893c88427`,
   review thread `01a23901-5fbf-7551-9ee6-86bd5ec887cc`).
   - Lead PD recommendation block on Initial Assessment → Assessment.
   - Postgres `triage_recommendations`, keyed by Dataverse host (migrations
     114 and 115, both applied to Production by the owner).
   - J27 Scored / Not Scored is superuser-only (assessment and scoring
     services, both Scoring cards).
   - The lead PD task reads "Recommend Save for now or Triage".
   - Initial Assessment standings: No recommendation yet / Save for now /
     Triage / Scored / Recommended to Chairs.
   - Signed-in check passed. A test "Save for now" row remains on 1003528.
3. **Release follow-ups.** Advisor picks verified in Production; the four
   offered Board members match the roster; auditing on `wmkf_AdvisorPicksHeld`
   confirmed by the owner-run `scripts/probe-advisor-picks-held-audit.mjs`.
   Session 704's DOI links, runner-up chip and Objects of study verified on
   1003542. The duplicate-runner-up case did not occur there.
4. **Repo hygiene.**
   - Dependabot alert 145 fixed: Jest's glob moved to 14.0.6 (`f20fdce83`).
   - The E2E test for the Executive Summary editor was fixed after being red
     on main since Dec 1.
   - The Postgres integration job runs in band (`c9c815b09`).
   - npm 11 and 12 both drop workflow's nested chokidar/readdirp entries from
     the lockfile (memory `project-ci-npm10-lockfile-parity`).
   - Old `/usr/local` global CLIs removed (Codex, Vercel, npm).

Unit suite: 1,560 suites pass. `admin-overview-section` flaked once under
full-suite load and passed three times alone.

**Milestone:** DEVELOPMENT_LOG entry "J27 triage: lead PDs recommend, meetings
decide (Session 706)".

## Next Items

### Verified Open

1. **Slice 2: triage meeting screen**, needed by about Jan 6. Evidence: D83
   (4)–(6), (13)–(15), (17)–(19).
   - Bands; one driver; anyone can take over.
   - Counts per band, field and institution.
   - A driver-supplied reason when moving a row down.
   - The close writes Dataverse: Not Scored + `wmkf_declinereason` /
     `wmkf_denialnotes`, Scored at the about-50 close, the Chairs
     recommendation at the about-25 close.
   - The final close is blocked by a non-empty Bubble or an unrecommended
     proposal.
   - Move log; a close that is safe to re-run; rename the Dataverse reason
     option labels in the same release (the Not Scored reason save checks
     exact labels, `lib/services/workbench/not-scored-reason-service.js:31-32`).
2. **Consultant-input label after the first triage meeting.** The owner wants
   this ready soon (D83 (19)). Alerting the CSO or advisor is undecided.
3. **Ask-to-read** (D83 (7)). The owner: "We need to remember to build" it.
   The table key already allows reader rows.
4. **Previous / Next on the recommendation block** (D83 (16)). Not built.
5. **Staff text formatting step 5, remainder.** Carried from Session 705, not
   rechecked. Evidence: `docs/plans/STAFF_TEXT_FORMATTING_PLAN_2026-11-30.md`.
6. **CSO workflow builds**: PD certify/agree; Advance questions (D68, about
   Mar 25); PD-added concerns; Field Primer renamed Field Analysis. Reweigh
   against D83. The consultant-needed flag is now item 2.

### Owner Decision Needed

1. Should the app alert the CSO or the advisor when a PD ticks someone, or
   only record it as today? Ties to item 2 above.
2. Carried from Session 705, not rechecked: J27 Find enablement vs the parked
   branch; tracking summary approvals; offramped proposals in Proposal
   Ranking; stage 9 award/report review; keyword suggestions; Sonnet Find
   promotion.

### Blocked

1. Discipline editor (`claude/discipline-editor-on-main`): waits on Connor's
   `prvAppendTowmkf_ProgramLevel3`. Not rechecked.

### Verify Before Acting

1. **Branch and worktree cleanup**: merged branches now include
   `claude/j27-pd-recommendations`. Unmerged `claude/one-page-summary-editing`
   (Nov 29) touches the Assessment form and service; it is likely stale but
   unverified. Run the preservation preflight first. Do not delete
   `outputs/j27-staff-release` (live Codex worktree).
2. The old root-owned Gemini package at `/usr/local/lib/node_modules/@google`
   (about 490 MB) needs the owner's `sudo rm -rf`. Optional; nothing uses it.

## Gotchas

- `scripts/apply-migrations.js` from the owner's shell targets the shared
  Production Postgres. Preview can share it, hence `target_host` on triage rows.
- Any `npm install` drops workflow's nested chokidar 5 / readdirp 5 from the
  lockfile. Restore them before committing (memory
  `project-ci-npm10-lockfile-parity`).
- A project hook blocks review-shaped `codex-rescue` prompts. For a diff review,
  use `node ~/.claude/plugins/cache/openai-codex/codex/1.0.4/scripts/codex-companion.mjs review --wait --base main --scope branch`.
  For a design review, use rescue with `[INTENTIONAL-RESCUE: …]`,
  `[DELEGATED-DISCOVERY: …]` and the CODEX RESCUE HANDOFF line.
- Chrome sessions expire; "Sign in with Microsoft" passes straight through on
  the owner's machine.
- The git stash list is shared with other agents; use a temporary commit.

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| J27 triage (D83) | `docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md` D83 | Slice 1 live; slice 2 next |
| Advisor picks / Board feedback | `docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md` | Live and verified |
| Staff text formatting | [Tested wording and results](docs/plans/STAFF_TEXT_CONNOR_PROMPT_GUIDE_2026-11-30.md#december-2-tested-candidate-unpublished) | Rationale v2 budget live; formatting unpublished. Disposable flow test and step 5 remainder pending. |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness` | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |
| Discipline editor (Claude) | branch `claude/discipline-editor-on-main` | Connor's privilege |
| PA intake flows (Connor) | `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` | Steps 1, 2, 3, 5 live |

Earlier handoffs are kept in Git: Session 705 at
`git show 27b523794:SESSION_PROMPT.md`; Session 704 at
`git show 52ccfcc4b:SESSION_PROMPT.md`.

## Key Files Reference

| File | Purpose |
|------|---------|
| `lib/services/workbench/triage-recommendation-service.js` | Lead PD recommendations (Postgres) |
| `shared/components/workbench/TriageRecommendation.js` | Recommendation block |
| `shared/config/triageRecommendationReasons.js` | Five reasons → existing option values |
| `lib/db/migrations/114_*`, `115_*` | Recommendation table and host key |

## Testing

```bash
npx jest tests/unit/triage-recommendation-service.test.js tests/unit/workbench-triage-recommendation.test.js tests/unit/j27-read-model.test.js
```
