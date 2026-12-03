# Session 711 Prompt — Intake HTML live; Connor’s Word check next

## Session 710 summary (Codex, December 3, 2026)

[Verified via Production Workbench and Admin readback] Workbench release `c2f654e46` rendered scientific formatting in an unsaved production edit. Admin published Executive Summary v4, Methodology v5, Personnel v6, and Rationale v3. The three structured tasks keep their JSON contracts; Rationale returns raw HTML on success and retains its 8,192-token budget.

**Follow-up — Connor.** On the next Power Automate run, Connor should confirm the four selected versions and compare the generated Word passage with the saved Workbench text. Check species italics, investigator-name underlining, subscripts and superscripts, paragraph and line breaks, literal ampersands, and the latest saved staff rationale. Report the request number and affected passage if they differ.

## Concurrent handoff from Session 709 (Claude, 2026-12-03)

All work below is merged to `main` and deployed (Vercel status success on
`c0f0448e0`).

### What Was Completed

1. **Triage meeting moves by sliding cards** (merge `16d3a5f25`; plan
   `docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md`).
   - Cards drag between bands (`@hello-pangea/dnd`); a "Move to…" menu remains.
   - A card dropped Below the line waits there for its reason.
   - Refreshes are held during a drag; the close panel locks moves.
   - Two Codex review rounds; all findings fixed.
2. **Request-number order option** on the triage meeting (merge `858938ce9`).
   The default grouping is unchanged.
3. **Share Proposals redesign** (merge `4cf4c3bb9`; plan decision 21). The
   owner called the old page "about as bad as you can get".
   - Two tabs: Board lists / Advisors to consult (`?tab=advisors`).
   - Test requests sit behind "Show test requests"; the cycle is remembered.
   - The advisor tick panel links to the Advisors tab.
4. **Advisor links** (merge `c0f0448e0`; plan section "Advisor links").
   - One no-login link per advisor and proposal, opening only that proposal's
     staff version, until the cycle's Board meeting date.
   - Copy email on the Advisors tab creates or reuses links and copies Outlook
     text: number and title per line, no institution.
   - A link stops on untick, on Switch off, or once the current Board date
     passes (checked on every open). It opens only while the exact pick it was
     made for exists (`picked_at`), so a re-tick never revives an old link.
   - Test links are addressed to, and keyed by, the signed-in staff member.
   - The owner applied migration 117 to Production (1 applied, 113 skipped).
   - Codex adversarial review in four passes; every finding fixed with tests.
     Not changed: the PDF is read whole before sending, as on the Board list
     route.
5. **Owner-run probe** `scripts/probe-advisor-pick-staff-versions.mjs`: of the
   two picked J27 test requests, 1003545 has a staff version and 1003528 does
   not.
6. **Answered:** reviewer submissions are on App Review Answer
   (`wmkf_answerhtml`); shown for 1003046 via an owner-run script.

Milestone: DEVELOPMENT_LOG entry "Advisor links: one no-login link per
proposal (Session 709)".

## Next Items

### Verified Open

1. **Production check: advisor links** (deployed, not yet tried).
   Evidence: plan "Advisor links" build status.
   - Tick an advisor on a test request (1003545 has a staff version).
   - On Share Proposals → Advisors to consult → Show test requests, press
     Copy email. The text is addressed to you.
   - Open a link (PDF), untick, and confirm the link stops opening.
2. **Production check: triage sliding cards and Share Proposals tabs.**
   Drag a card between bands on a test request; open Share Proposals from the
   Tools menu. Not yet checked by the owner.
3. **Rehearsal remainder for slice 2a**: run the meeting close a second time and
   confirm nothing changes (1003528 is already closed Not Scored).
4. **Slice 2b** before the about-50 meeting: about-50 and about-25 closes,
   final-close rules, reasons for proposals 26–50 (triage plan, last section).
5. Carried from Session 706, not rechecked: consultant-input label after the
   first triage meeting; ask-to-read (D83 (7)); Previous / Next on the
   recommendation block; Connor’s Word check below.

### Owner Decision Needed

1. Unchanged: whether to alert the CSO or the advisor when a PD ticks someone.
   Session 705 carryovers: J27 Find enablement, tracking summary approvals,
   offramped proposals in Proposal Ranking, stage 9 review, keyword
   suggestions, Sonnet Find promotion.
2. **Unknown migration 114 in Production**: `schema_migrations` records
   `114_reviewer_find_relationship_checks.sql`, which exists in no branch on
   this machine. This session's apply run listed only files on disk, so it
   neither confirms nor clears this. Ask Codex or check the other Mac.

### Blocked

1. Discipline editor (`origin/claude/discipline-editor-on-main`) waits on
   Connor's `prvAppendTowmkf_ProgramLevel3`. Not rechecked.

### Verify Before Acting

1. **Dependabot**: 3 open alerts (1 critical, 1 high, 1 moderate), reported
   again on the 2026-12-03 push. Not looked at.
2. **Worktree and branch cleanup** (preservation preflight first):
   - `/Users/gallivan/Code/WMKF_Apps-triage-meeting` (`claude/j27-triage-meeting`,
     merged; has `node_modules` and `.env.local` symlinks).
   - `/Users/gallivan/Code/WMKF_Apps-picks` is no longer in `git worktree list`.
   - Merged local branches from this session: `claude/triage-sliding-cards`,
     `claude/triage-order-by-number`, `claude/share-proposals-tabs`,
     `claude/advisor-links`.
   - Keep `outputs/j27-staff-release`.
3. Advisor links residuals:
   - Two-connection concurrency (Copy email racing an untick) is covered by
     SQL-shape and in-memory tests only, not two real connections.
   - A staff version near the hosting response size limit would fail on both
     the advisor and Board list routes [ASSUMED: none tried].
   - A missing Board date on the cycle leaves the row's expiry as the only
     limit.
4. Earlier residuals (slice 2a take-over write; collation reads every pick;
   `listAllPicks` has no store test) are unchanged.
5. Old root-owned Gemini package in `/usr/local/lib/node_modules/@google`:
   owner `sudo rm -rf`, optional.

## Gotchas

- `scripts/apply-migrations.js` reads migrations from its own directory: run it
  from the checkout or worktree that holds the new file. It targets the shared
  Production Postgres and applies every untracked migration (no dry run).
- Owner-run Dataverse metadata scripts: confirm the tolerant code is deployed
  on `main` before handing over `--execute`.
- Interlock env for owner-run Production scripts: `DATAVERSE_ALLOW_PROD_READS=yes`;
  writes also need `DATAVERSE_PROD_WRITE_ACK="<purpose> <UTC date>"`.
- Codex plugin path is **1.0.4** (1.0.6 does not exist):
  `node ~/.claude/plugins/cache/openai-codex/codex/1.0.4/scripts/codex-companion.mjs adversarial-review --wait --base main --scope branch "<focus>"`.
- Advisor ticks for testing are on 1003528 and 1003545 (not 1003542).
- Any `npm install` drops workflow's nested chokidar 5 / readdirp 5 from the
  lockfile (memory `project-ci-npm10-lockfile-parity`).
- The git stash list is shared with other agents; use a temporary commit.

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| J27 triage (D83) | `docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md` | Sliding cards live; slice 2b next |
| Share Proposals / advisor links | `docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md` | Decision 21 live; Production check pending |
| Staff text formatting | `docs/plans/STAFF_NARRATIVE_HTML_PLAN_2026-12-03.md` | HTML prompts live; Connor’s Word check pending |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness` | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |
| Discipline editor (Claude) | branch `claude/discipline-editor-on-main` | Connor's privilege |
| PA intake flows (Connor) | `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` | Steps 1, 2, 3, 5 live |

Earlier handoffs are kept in Git: Session 708 at
`git show 9aaae4320:SESSION_PROMPT.md`; Session 707 at
`git show cbdc8c004:SESSION_PROMPT.md`.

## Key Files Reference

| File | Purpose |
|------|---------|
| `shared/components/workbench/TriageMeeting.js` | Meeting screen with sliding cards |
| `shared/components/proposal-lists/ProposalLists.js` | Share Proposals tabs, Copy email, Switch off |
| `lib/services/proposal-lists/advisor-link-service.js` | Prepare email, counts, switch off, Board date check |
| `lib/services/proposal-lists/advisor-link-store.js` | `advisor_proposal_links` reads and writes |
| `lib/external/verify-advisor-proposal-token.js` | Token, row and pick checks |
| `pages/api/external/advisor-proposal/[token].js` | Public route serving one staff version |

## Testing

```bash
npx jest tests/unit/workbench-triage-meeting.test.js tests/unit/workbench-triage-meeting-dnd.test.js tests/unit/advisor-proposal-links.test.js tests/unit/proposal-lists-view.test.js
```
