# Session 712 Prompt — Build advisor emails (plan ready, owner-confirmed)

## Session 711 summary (Claude, 2026-12-03)

The owner began the Production check of advisor links and found the process confusing: a tick on
1003545 "disappeared" from the Advisors tab because "Show test requests" includes only Factory test
requests, and 1003545 is not one (its two ticks were hidden behind "2 ticks not shown"). The owner asked
for a redesign through the impeccable skill (`/impeccable shape`) and then replaced copy and paste with
in-app sending.

### What Was Completed

1. **Advisor emails plan, owner-confirmed and Codex-reviewed** —
   `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` (decision 22, also added to the parent plan
   `docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md`).
   - The CSO reviews one advisor at a time on Share Proposals → Advisors to consult, adds or removes
     proposals (remove also removes the tick), writes from a saved default, previews, and sends through
     Dynamics from her own mailbox. New proposals on top, earlier ones below for reference; institution
     included. The app records each send (migration 118). One list, no test switch; test sends go only
     to the signed-in staff member.
   - Codex adversarial plan review: REQUIRED CHANGES (7 P1, 4 smaller); every finding is addressed in
     the plan's "Codex review" table (agenda-style correlated send, per-advisor serialization, display
     vs link-issuance kind split, no stored URLs, Tier 2 delivery).
   - Owner answers: staff version missing → warning only; no Copy email fallback; the CSO writes the
     shared default; **only the CSO role** (Admin → People → Staffing, `getRole('cso')`) sends ordinary
     emails, test sends stay open to staff; no regarding record on the email.
2. **Impeccable skill enabled** in the owner's `~/.claude/settings.json` (`skillOverrides.impeccable`
   `"off"` → `"on"`, per-machine, not in git). The owner also ran `npx impeccable update` (v4.13.2,
   hooks added to that settings file). On the home Mac, check the same setting.

### Commits
- `c8ddc797c` Plan: advisor emails sent from Share Proposals (decision 22)
- `412eeb94c` Plan: a sent proposal counts only while its link still works
- `a9df4520c` Plan: advisor emails revised after Codex review; owner answers recorded
- `dddf50dc4` Plan: advisor emails sent only by the CSO role; no regarding record

## Next Items

### Verified Open

1. **Build advisor emails** (owner plans to start tonight at home).
   Evidence: `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` (status PLANNED; no open questions).
   - Tier 2: branch `claude/advisor-emails` from `main`; recheck migration 118 is still free at landing.
   - Read the plan's "Server" and "Status rules" first; the send follows
     `lib/services/meeting-tracker/agenda-service.js` (about lines 640–700), not
     `createAndSendEmail` (no correlation key).
   - The owner applies migration 118 to Production before merge; rehearse with a confirmed Factory
     test request that has a staff version. Leave the 1003545 ticks alone.
   - Use `/contract-reconcile` (migration, new actions, durable state, email).
2. **Advisor links Production check** is superseded by item 1 for the email part; the link itself
   (open, then untick stops it) can still be checked on 1003528's Stolper tick, but 1003528 has no staff
   version. Evidence: Session 709 probe in the parent plan.
3. **Triage sliding cards and Share Proposals tabs**: not yet checked by the owner (Session 709).
4. **Slice 2a rehearsal remainder** (run the meeting close again, nothing changes) and **slice 2b**
   before the about-50 meeting. Evidence: `docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md`.
5. **Connor's Word check** of the HTML intake prompts on the next Power Automate run (Session 710).
   Evidence: `docs/plans/STAFF_NARRATIVE_HTML_PLAN_2026-12-03.md`.
6. Carried from Session 706, not rechecked: consultant-input label after the first triage meeting;
   ask-to-read (D83 (7)); Previous / Next on the recommendation block.

### Owner Decision Needed

1. Session 705 carryovers: J27 Find enablement, tracking summary approvals, offramped proposals in
   Proposal Ranking, stage 9 review, keyword suggestions, Sonnet Find promotion.

Resolved in Session 712: **no alert** when a PD ticks someone (plan, Resolved question 3). **Migration
114 in Production** is Codex's `721bc8edd` (`reviewer_find_relationship_checks`, four unmerged local
`codex/*` Find branches); it does not block 118 (tracker keys by filename). See the plan's "Send record".

### Blocked

1. Discipline editor (`origin/claude/discipline-editor-on-main`) waits on Connor's
   `prvAppendTowmkf_ProgramLevel3`. Not rechecked.

### Verify Before Acting

1. **Dependabot**: 3 open alerts (1 critical, 1 high, 1 moderate). Not looked at.
2. **Worktree and branch cleanup** (preservation preflight first): `/Users/gallivan/Code/WMKF_Apps-triage-meeting`
   (`claude/j27-triage-meeting`, merged); merged local branches `claude/triage-sliding-cards`,
   `claude/triage-order-by-number`, `claude/share-proposals-tabs`, `claude/advisor-links`. Keep
   `outputs/j27-staff-release`.
3. Advisor links residuals from Session 709 (two-connection race tested in memory only; very large staff
   version; missing Board date) are unchanged; the new plan handles a moved or missing Board date in send.
4. Impeccable doctor reports `DESIGN.md` is 17.5 KB; `impeccable design-compact` previews a map. Not
   needed for the build; do not `--write` without the owner.

## Gotchas

- `scripts/apply-migrations.js` reads migrations from its own directory and applies every untracked
  file to the shared Production Postgres (no dry run). Run it from the checkout holding 118.
- Interlock env for owner-run Production scripts: `DATAVERSE_ALLOW_PROD_READS=yes`; writes also need
  `DATAVERSE_PROD_WRITE_ACK="<purpose> <UTC date>"`.
- Codex plugin path is **1.0.4**:
  `node ~/.claude/plugins/cache/openai-codex/codex/1.0.4/scripts/codex-companion.mjs task --fresh --effort high "<read-only review prompt>"`
  (plan review) or `adversarial-review --wait --base main --scope branch "<focus>"` (branch review).
- Any `npm install` drops workflow's nested chokidar 5 / readdirp 5 from the lockfile (memory
  `project-ci-npm10-lockfile-parity`).
- The git stash list is shared with other agents; use a temporary commit.

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| Advisor emails (Claude) | `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | Plan confirmed; build next |
| J27 triage (D83) | `docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md` | Sliding cards live; slice 2b next |
| Share Proposals / advisor links | `docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md` | Decision 21 live; decision 22 replaces Copy email |
| Staff text formatting (Codex) | `docs/plans/STAFF_NARRATIVE_HTML_PLAN_2026-12-03.md` | HTML prompts live; Connor's Word check pending |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness` | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |
| Discipline editor (Claude) | branch `claude/discipline-editor-on-main` | Connor's privilege |
| PA intake flows (Connor) | `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` | Steps 1, 2, 3, 5 live |

Earlier handoffs are kept in Git: Session 711 prompt (Sessions 709 and 710) at
`git show 43f80cb8f:SESSION_PROMPT.md`; Session 708 at `git show 9aaae4320:SESSION_PROMPT.md`.

## Key Files Reference

| File | Purpose |
|------|---------|
| `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | The plan to build |
| `shared/components/proposal-lists/ProposalLists.js` | Advisors to consult tab (to rebuild) |
| `shared/components/workbench/AdvisorPicks.js` | Tick panel on the request page |
| `lib/services/proposal-lists/advisor-link-service.js` | Link issuance (`prepareAdvisorEmail`) |
| `lib/services/proposal-lists/list-link-service.js` | Collation, picks |
| `lib/services/meeting-tracker/agenda-service.js` | Send pattern to follow |
| `lib/services/pre-site-visit/distribution-personalization.js` | Saved default message pattern |
| `lib/services/board-writeups/config.js` | `getRole('cso')` |

## Testing

```bash
npx jest tests/unit/advisor-proposal-links.test.js tests/unit/proposal-lists-view.test.js tests/unit/proposal-list-link-service.test.js tests/unit/proposal-list-routes.test.js
```
