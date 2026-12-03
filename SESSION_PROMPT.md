# Session 708 Prompt — J27 triage meeting screen (slice 2a) build in progress

## Session 707 Summary (Claude, 2026-12-02)

All 41 startup gates and 31 self-tests green; `main` up to date. Codex worktree
`/private/tmp/wmkf-session-2026-12-02` (`codex/session-2026-12-02`) was clean
with nothing ahead of main.

### What Was Completed

1. **Slice 2 scoped with the owner (D83 (21))**: the Jan 6 build covers the
   early-meeting close only (Below the line → Not Scored with its reason). The
   about-50 close (Scored) and about-25 close (Chairs recommendation, which
   starts the integrity screen, `scoring-service.js:81-84`) follow in slice 2b.
   The driver picks the meeting kind at close. Anyone with Workbench access can
   drive.
2. **Plan written and reviewed** (`/contract-reconcile`, six findings folded
   in): `docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md`, commit
   `033931e55` on `main`.
3. **Build started** on branch `claude/j27-triage-meeting`, worktree
   `/Users/gallivan/Code/WMKF_Apps-triage-meeting` (its `node_modules` is a
   symlink to the main checkout's). WIP commit `b61853687`, pushed:
   - `lib/db/migrations/116_triage_meeting.sql`: `triage_meeting_driver`,
     `triage_placements`, `triage_moves`. **Not applied anywhere.**
   - `selectTriageMeetingRecords` in `lib/services/workbench/dashboard-service.js`
     (Research selection for a cycle, J27 stage rows only).
4. **Migration number**: owner-run `scripts/probe-meeting-migration-filenames.cjs`
   showed 114, 115 and an unknown `114_reviewer_find_relationship_checks.sql`
   recorded in Production; 116 is free.

No milestone: nothing shipped.

## Next Items

### Verified Open

1. **Finish slice 2a** on `claude/j27-triage-meeting`. Remaining, in order:
   - `lib/services/workbench/triage-meeting-service.js`: get state, take over,
     move, close batch. Design decided this session:
     - Living row = `deriveRecorded` scoring `unset` or `scored`, not unmapped,
       and `deriveOutcome(...) === 'none'` (`j27-read-model.js:108-142`); also
       phase admission via `loadPhaseAdmission()`.
     - Primary field = `_wmkf_programareaserved_value_formatted` (the primary
       discipline keyword; the dashboard calls it `programArea`).
     - Test requests show a Test badge (`testRequestVisibilityDto`) and stay
       out of counts (`testRequestCountsAsOrdinary`).
     - Move and its log in one SQL statement (data-modifying CTE), with the
       driver check and from-band check in its `WHERE`; 0 rows → 403 if not
       driver, else 409.
     - Close batch: driver only; about 20 per call; fresh `getById` + ETag;
       admission; `getReasonMetadata` availability; skip if already Not
       Scored; delete the placement on success; log every result. The browser
       passes the close start time so rows that failed in this run are not
       retried in a loop. When none remain, store placements for every
       surviving row.
     - Polling: GET returns a version (latest `triage_moves.id` + driver); the
       browser refetches the full list only when it changes.
     - Actor name from `access.session.user.name`.
   - Route `/api/workbench/triage-meeting`, modelled on
     `pages/api/workbench/initial-assessment-rationale.js`
     (`requireAppAccess('reviewers')`, `withDalContext`, impersonation for the
     close).
   - Page `/workbench/triage-meeting` and a link from the Initial Assessment list.
   - `TRIAGE_REASONS`: show the new labels and accept the old (`previousLabel`)
     in `getReasonMetadata` until the rename is verified; owner-run rename
     script modelled on `scripts/extend-request-decline-reasons.mjs`.
   - Tests, API route security matrix row, Postgres Atlas page, gates, Codex
     review, then owner applies migration 116 and a Production test-request
     rehearsal.
2. **Slice 2b** before the about-50 meeting (plan, last section).
3. Carried from Session 706, not rechecked: consultant-input label after the
   first triage meeting; ask-to-read (D83 (7)); Previous / Next on the
   recommendation block; Staff text formatting step 5 remainder; CSO workflow
   builds.

### Owner Decision Needed

1. Unchanged from Session 706: whether to alert the CSO or advisor when a PD
   ticks someone; the Session 705 carryovers (J27 Find enablement, tracking
   summary approvals, offramped proposals in Proposal Ranking, stage 9 review,
   keyword suggestions, Sonnet Find promotion).
2. **Unknown migration in Production**: `114_reviewer_find_relationship_checks.sql`
   is recorded in `schema_migrations` but exists on no branch, in no Git
   history, worktree or doc on this machine. Probably applied from another
   machine or a Codex cloud session. Ask Codex / check the other Mac.

### Blocked

1. Discipline editor (`origin/claude/discipline-editor-on-main`, remote only):
   waits on Connor's `prvAppendTowmkf_ProgramLevel3`. Not rechecked.

### Verify Before Acting

1. Branch and worktree cleanup (Session 706 item, unchanged): run the
   preservation preflight first; keep `outputs/j27-staff-release`.
2. Old root-owned Gemini package in `/usr/local/lib/node_modules/@google`:
   owner `sudo rm -rf`, optional.
3. **Dependabot**: the push on 2026-12-02 reported 3 open alerts on `main`
   (1 critical, 1 high, 1 moderate). Not looked at.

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
| J27 triage (D83) | `docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md` | Slice 1 live; slice 2a WIP on `claude/j27-triage-meeting` (`b61853687`) |
| Advisor picks / Board feedback | `docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md` | Live and verified |
| Staff text formatting | [Tested wording and results](docs/plans/STAFF_TEXT_CONNOR_PROMPT_GUIDE_2026-11-30.md#december-2-tested-candidate-unpublished) | Rationale v2 budget live; formatting unpublished. Disposable flow test and step 5 remainder pending. |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness` | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |
| Discipline editor (Claude) | branch `claude/discipline-editor-on-main` | Connor's privilege |
| PA intake flows (Connor) | `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` | Steps 1, 2, 3, 5 live |

Earlier handoffs are kept in Git: Session 706 at
`git show 9b6e11a66:SESSION_PROMPT.md`; Session 705 at
`git show 27b523794:SESSION_PROMPT.md`; Session 704 at
`git show 52ccfcc4b:SESSION_PROMPT.md`.

## Key Files Reference

| File | Purpose |
|------|---------|
| `lib/services/workbench/triage-recommendation-service.js` | Lead PD recommendations (Postgres) |
| `shared/components/workbench/TriageRecommendation.js` | Recommendation block |
| `shared/config/triageRecommendationReasons.js` | Five reasons → existing option values |
| `lib/db/migrations/114_*`, `115_*` | Recommendation table and host key |
| `lib/db/migrations/116_triage_meeting.sql` (branch) | Meeting driver, placements, move log |
| `lib/services/workbench/not-scored-reason-service.js` | Not Scored write and live label check the close reuses |

## Testing

```bash
npx jest tests/unit/triage-recommendation-service.test.js tests/unit/workbench-triage-recommendation.test.js tests/unit/j27-read-model.test.js
```
