# Session 709 Prompt — J27 triage meeting live; sliding cards next

## Session 708 Summary (Claude, 2026-12-02)

### What Was Completed

1. **J27 triage meeting screen, slice 2a: live in Production** (merge
   `f9b60882b`; plan `docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md`).
   - Bands, the driver with take-over, logged moves, and the early-meeting close
     (Below the line → Not Scored with its reason, in batches of 20).
   - The owner applied migration 116 (`triage_meeting_driver`,
     `triage_placements`, `triage_moves`).
   - Route `/api/workbench/triage-meeting`, page `/workbench/triage-meeting`,
     with a link from the Initial Assessment view.
   - Reviewed with `/contract-reconcile` and by Codex.
2. **Decline-reason label rename**: owner-run, verified. **Incident:** the
   rename ran before the tolerant label code was on `main`. Hotfixed by
   cherry-pick `3e4dadfef`; the rename window was then closed (`b4f46b2e2`).
   Lesson in memory `feedback-ship-tolerant-code-before-owner-metadata-change`.
3. **Recommendation read-only after a recorded decision** (`508ad81aa`). Found
   on 1003528, which showed "Save for now" after the meeting had marked it Not
   Scored.
4. **Advisor picks reworded** (`3f88a0226`): a tick recommends consulting
   someone; it does not record that they were asked.
5. **Advisor pick collation for the CSO** (merge `c2fc13096`; plan decision 20).
   - Ticks no longer pre-highlight proposal lists; the CSO highlights by hand.
   - `/proposal-lists` has a view-only card grouped by Board member or
     consultant: email, request, Phase I status, and who ticked it and when.
   - It follows the list-type picker (Scored proposals / Test requests).
   - No "sent" mark.
   - Lists made earlier keep the highlights they were seeded with.
6. **Owner note recorded:** next time, triage meeting moves use the smooth
   sliding cards from Proposal Ranking instead of arrow buttons (plan, slice 2b
   section).

Milestone: DEVELOPMENT_LOG entry "J27 triage meeting screen live (Session 708)".

## Next Items

### Verified Open

1. **Sliding cards for triage meeting moves** (owner, 2026-12-02).
   Evidence: plan section "Moves: smooth sliding cards instead of arrows".
   Replace the up/down arrows in `shared/components/workbench/TriageMeeting.js`
   with the `@hello-pangea/dnd` mechanism from
   `shared/components/proposal-ranking/AssessmentWorkflow.js`. Keep the server
   move contract: `from`/`to`, a reason prompt when a card lands Below the
   line, driver only.
2. **Rehearsal remainder for slice 2a**: the owner runs the meeting close a
   second time and confirms nothing changes. 1003528 is already closed Not
   Scored ("Unclear basic science question").
3. **Advisor pick collation page check** (deploy of `c2fc13096` was pending at
   handoff; watch `gh api repos/{owner}/{repo}/commits/c2fc13096/status`):
   - On `/proposal-lists`, choose J27 and Test requests. The tick on 1003542
     should appear under its advisor with a Phase I status.
   - A new test list should start with nothing highlighted.
4. **Slice 2b** before the about-50 meeting: about-50 and about-25 closes,
   final-close rules, and reasons for proposals 26–50 (plan, last section).
5. Carried from Session 706, not rechecked: consultant-input label after the
   first triage meeting; ask-to-read (D83 (7)); Previous / Next on the
   recommendation block; Staff text formatting step 5 remainder.

### Owner Decision Needed

1. Unchanged: whether to alert the CSO or the advisor when a PD ticks someone.
   The collation is view only for now. Also the Session 705 carryovers: J27
   Find enablement, tracking summary approvals, offramped proposals in Proposal
   Ranking, stage 9 review, keyword suggestions, Sonnet Find promotion.
2. **Unknown migration in Production**:
   `114_reviewer_find_relationship_checks.sql` is recorded in
   `schema_migrations` but exists in no branch or history on this machine. Ask
   Codex or check the other Mac.

### Blocked

1. Discipline editor (`origin/claude/discipline-editor-on-main`) waits on
   Connor's `prvAppendTowmkf_ProgramLevel3`. Not rechecked.

### Verify Before Acting

1. **Worktree cleanup**: both branches below are merged, but run the
   preservation preflight before removing them. Each has a `node_modules`
   symlink, and the triage one also has an `.env.local` symlink.
   - `/Users/gallivan/Code/WMKF_Apps-triage-meeting` (`claude/j27-triage-meeting`)
   - `/Users/gallivan/Code/WMKF_Apps-picks` (`claude/advisor-picks-collation`)

   Keep `outputs/j27-staff-release`.
2. Known residuals in slice 2a:
   - A take-over after a proposal's claim lets that one write finish.
   - Two-connection concurrency is untested.
3. Advisor pick collation residuals:
   - It reads every pick on each load (picks carry no cycle).
   - `listAllPicks` has no store test.
   - A pick whose request can't be read is dropped without being counted.
4. Dependabot: 3 open alerts reported on push (1 critical). Not looked at.
5. Old root-owned Gemini package in `/usr/local/lib/node_modules/@google`:
   owner `sudo rm -rf`, optional.

## Gotchas

- `scripts/apply-migrations.js` reads migrations from its own directory: run a
  worktree's copy to apply a branch migration. It targets the shared
  Production Postgres.
- Owner-run Dataverse metadata scripts: confirm the tolerant code is deployed
  on `main` before handing over `--execute`.
- Interlock env for owner-run Production scripts: `DATAVERSE_ALLOW_PROD_READS=yes`;
  writes also need `DATAVERSE_PROD_WRITE_ACK="<purpose> <UTC date>"`.
- Codex diff review: `node ~/.claude/plugins/cache/openai-codex/codex/1.0.6/scripts/codex-companion.mjs review --wait --base main --scope branch`.
- Any `npm install` drops workflow's nested chokidar 5 / readdirp 5 from the
  lockfile (memory `project-ci-npm10-lockfile-parity`).
- The git stash list is shared with other agents; use a temporary commit.

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| J27 triage (D83) | `docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md` | Slice 2a live; sliding cards and slice 2b next |
| Advisor picks / proposal lists | `docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md` | Decision 20 live; page check pending |
| Staff text formatting | `docs/plans/STAFF_TEXT_CONNOR_PROMPT_GUIDE_2026-11-30.md` | Formatting unpublished; step 5 remainder |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness` | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |
| Discipline editor (Claude) | branch `claude/discipline-editor-on-main` | Connor's privilege |
| PA intake flows (Connor) | `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` | Steps 1, 2, 3, 5 live |

Earlier handoffs are kept in Git: Session 707 at
`git show cbdc8c004:SESSION_PROMPT.md`; Session 706 at
`git show 9b6e11a66:SESSION_PROMPT.md`.

## Key Files Reference

| File | Purpose |
|------|---------|
| `lib/services/workbench/triage-meeting-service.js` | Meeting state, take-over, move, close batch |
| `shared/components/workbench/TriageMeeting.js` | Meeting screen (arrow moves today) |
| `shared/components/proposal-ranking/AssessmentWorkflow.js` | Sliding-card mechanism to adopt |
| `lib/services/proposal-lists/list-link-service.js` | Lists, advisor picks, `getAdvisorPickCollation` |
| `shared/components/proposal-lists/ProposalLists.js` | `/proposal-lists` with the collation card |

## Testing

```bash
npx jest tests/unit/workbench-triage-meeting.test.js tests/unit/proposal-list-link-service.test.js tests/unit/proposal-lists-view.test.js
```
