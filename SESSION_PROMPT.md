# Session 701 Prompt — Discipline editor merge-ready; waiting on Connor's Keywords privilege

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
| One-page summary editing / Overview proposal links (D80/D81) | `docs/plans/ONE_PAGE_SUMMARY_EDITING_PLAN_2026-11-29.md`; commits `1d7d8aab4`, `129dd594e` | Production-live per those commits; recheck with its owner |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness`; `docs/plans/J27_FIND_CONTACT_OWNERSHIP_PLAN.md` | Check branch and deployed state before resuming |
| Parked: recent Keck awards on Find cards | `docs/REVIEWER_EXISTING_RECORD_CONTEXT_PLAN.md` | New owner request only |
| D26 reviewer baseline | private `outputs/d26-invitation-baseline/` (main checkout) | Done; reference only |
| Reviewer-finding direction | `outputs/reviewer-finding-review-2026-11-21/comparison-2026-11-26.md` (private) | Owner decision after Codex |
| Applicant reviewer identity (W2) | `docs/plans/APPLICANT_REVIEWER_IDENTITY_W2_PLAN_2026-11-21.md` | Shadow live; pilot on hold |
| PA intake flows (Connor) | `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` | Step 3 ran on test requests; go-live check pending |

Earlier handoffs are kept in Git: Session 699 at `git show bda265af4:SESSION_PROMPT.md`,
and Session 698 at `git show 2b3d58f24:SESSION_PROMPT.md`. Recheck those
workstreams with their owners before acting.
