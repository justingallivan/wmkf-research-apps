# Session 742 — J27 reviewer verification handoff

**Resume Peer Review from the [December 31 design decisions and implementation plan](docs/plans/J27_PEER_REVIEW_CONSOLIDATION_2026-12-31.md).** The plan and its screenshots supersede the pause for planning. [VERIFIED via GitHub and Git on January 1 UTC] #799 remains an open draft on `codex/j27-peer-review-consistency`. It implements part of the earlier scope. The compact expansion, sliding reserves and Track mockups are design references only. Neon and Fable independently requested revisions. Read the revised plan’s independent review section for proposed defaults and source checks. Do not start application changes without Justin’s go-ahead. Keep the separate Coordinator project parked.

**Historical verification context.** Read [the verification observations](docs/audits/j27-verification-2026-12-28.md) before resuming the matching investigation. On 2026-12-30 Justin released `codex/j27-reviewer-maintenance` to Production (pull request #797, merge `17654082a`); `main` now carries it. The original evidence files are local to the testing Mac. The linked report includes portable counts, examples and limits.

## Session 741 summary

- **Shipped earlier** [VERIFIED via Git merges `cfd8246a7` (#794), `42e56fc56` (#795) and session Production checks] Limited Peer Review pilot for Justin on #1003534, #1003568 and #1003576. This supersedes the December 23 point-in-time pilot audit. Recheck actual policy before any live work.
- **Shipped 2026-12-30 in #797** [VERIFIED via `gh pr view 797` state MERGED] `5abeaea4b` Invite wording, `608a38aea` combined prompt, `a0e98c51c` pilot scope and cautions, `d924fb145` Find and Invite comparisons and editable expertise, `706079e61` Track includes All reviewers, `da30611cb` withdrawal and read-only fixes, `ba71f3468` held email wording and statistics. See `shared/config/prompts/reviewer-finder.js` and `shared/components/reviewers/`.
- **Tested** [VERIFIED via authenticated Preview and Dataverse readback] #1000401 walkthrough and six archived D26 searches on #1000402–1000407. No invitations. Trial deployment removed. Test records remain. November's 84.5% included manual research. December required manual checks for 20 of 26 saves. No controlled regression estimate.

## Next items

- **Verification follow-up.** Coauthor warnings are advisory with attributable paper links. Selection despite a warning on #1000404 or #1000407 is not by itself a defect. Keep the false confirmation on #1000406 open. Determine what evidence the system actually had for 44 supported contacts held for identity. No root cause established. See the linked report before proposing changes.
- **Released 2026-12-30 (#797).** Advise-only verification (Find never stops a save; the invitation window warns and still sends), the applicant-listed wording, the display-only corresponding-author note (`docs/plans/APPLICANT_ADDRESS_PUBLIC_RECORD_LOOKUP_PLAN_2026-12-29.md`), "View details", and removal of the Find proposal file-name line and file picker. Justin viewed Find on a branch Preview and waived a further manual check; the Invite list and invitation window changes have unit tests only. Rollback: promote Production deployment `wmkfresearchapps-7nt2gmg5f`.
- **Still held.** No new paid searches, invitations, enrollment changes or threshold changes. Prior approvals do not carry over. Keep the older staff contact pilot and bibliography prompt experiment closed unless Justin reopens them.
- **History.** `git show 9e6046d53:SESSION_PROMPT.md` preserves S739–740 and prior decisions. #688 and #793 shipped. Keep both remaining live triage checks parked. Do not repeat the Feedback Requests test send. Keep the private Claude skill and experimental chat probes unpublished.

## Other work — historical resume boundaries

**Verify before acting** [VERIFIED via `npm audit --omit=dev --package-lock-only` and `npm ls jsdom parse5 domutils --all`] The production audit at the Session 739 handoff reported 17 moderate findings and zero high or critical findings. No further changes requested. If revisiting, refresh the audit and check Jest compatibility before changing its development-only parser.

Recheck the following prior handoff boundaries before resuming any stream.

- **Scored lists and email review — parked by Justin.** After staff record recommendations in Dynamics, run Check on Scored lists. Before the first send, review the sender’s saved wording or the default in `shared/config/directoryEmail.js`. [VERIFIED via `SCORED_EMAIL_SEED` and `board-directory/email-service.js`]
- **Step C — parked by Justin.** The feedback test does not satisfy the requirement for a real Scored link and PDF to be opened. Any retirement is unverified until callers are checked again. Leave the existing rehearsal link alone and preserve shared helpers, advisor and feedback routes.

- **Parked by Justin** — Wait for coworker feedback on J27 Overview and Initial Assessment. Justin used both for a week and is happy with them. No proactive walkthrough or redesign. Retain the v1 fallback. Verify callers and ownership before considering any Preview alias or local Claude fixture cleanup.
- **Owner decision deferred** — Leave the Staff role unchanged. [VERIFIED via read-only production role lookup] Seven enabled humans and the application hold it directly. If reopened, check effective privileges against lib/dataverse/schema/roles/wave1-staff.json and verify direct Dynamics, automation and impersonation dependencies with Connor before any changes. Separate from the Final Writeup Reviewer role.
- **Prior decisions** — Expansion beyond the limited Peer Review cohort awaits direction. Withdrawals remain parked. Recheck Board source-change detection before the next cycle or if metadata rewrites recur. Historical context at `git show 76644ea37:SESSION_PROMPT.md`. Prior permissions do not carry forward.

**Deferred by Justin — review before inviting another PD.** On request, review access, ownership and onboarding. No expansion, migration, outreach or new Claude usage is authorized by this handoff.

1. [VERIFIED via read-only production policy and constraint query, migration 127 and access.js] The pilot allows one staff account across eligible requests. All-request mode requires exactly one account. Compare a shared explicit request list for two named testers with a migration for broader J27 access. Policy edits invalidate active references. Confirm scope with Justin first.
2. [VERIFIED via migration 129 and store.js] Links are per owner and proposal. Decide whether independent PD analyses should remain separate. Test two-way draft and reference isolation, artifact view versus edit rights, exact returns, concurrent edits and preservation of independent PD Notes on synthetic records. Confirm expiry, revocation and rollback before real use.
3. **Verify before acting.** Check active profiles and reviewers grants, Entra assignments, both staff allowlists, connector and Workbench Buttons distribution, WMKF folder permissions, retention and included Team usage. Prepare a short onboarding guide and propose one additional PD for an uncoached trial. Use the discussion Atlas and live source for combined reads and recovery. The dated OAuth plan predates this change.

**J27 Reviewer Coordinator — parked by Justin.** Give PDs time to learn earlier stages. Resume only on request, potentially six to eight weeks before invitations. Recheck J27 dates and current recruitment behavior then. All lead PDs may opt in per proposal. Every send requires approval. Keep 5/4/2, day-five replacement eligibility, seven days to reply, no withdrawal, no eight-person ceiling, linked reissues and one applicant nominee even if independently found. Replay D26 and test safely before considering live use. No autonomous sending.

## Concurrent workstreams — verify carryovers before acting

| Stream | Owning reference | Resume boundary |
|---|---|---|
| Board writeups release and archive (Claude) | `docs/plans/RESEARCH_WRITEUP_RELEASE_AND_BOARD_ARCHIVE_PLAN_2026-10-16.md`; `docs/atlas/postgres-board-writeup-runs.md` | D26 archived 23/23 (#766–#770); source-change check redesign parked |
| J27 request layout v2 (Claude) | `docs/plans/WORKBENCH_REQUEST_LAYOUT_V2_PLAN_2026-12-11.md` | All five steps shipped through #757. Queue refinements through #762 |
| Workbench Stage 3 decision panel (Claude) | `docs/plans/WORKBENCH_STAGE3_DECISION_PANEL_BUILD_PLAN_2026-12-11.md` | Complete (#744–#750); superseded on Production by layout v2 |
| Workbench J27 flow critique (Claude) | `docs/plans/WORKBENCH_J27_FLOW_CRITIQUE_PLAN_2026-12-10.md` | Historical stage list. Compare with #757–#762 before proposing more work |
| Share Proposals: All proposals, Scored, emails (Claude) | `docs/plans/SCORED_PROPOSALS_SHARING_PLAN_2026-12-17.md`; `docs/atlas/postgres-board-directory.md` | Steps A and B live (#780, #783). Feedback Requests complete (S735). Scored check and email review parked pending recommendations. Step C parked |
| Institution AKA display (Claude) | `docs/plans/INSTITUTION_AKA_DISPLAY_PLAN_2026-12-19.md` | Live (#781, #782) |
| J27 PD ask model (Claude) | `docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md` | PR 1 and PR 2 merged; questions 7–10 answered (D93); Peer Review scope awaits owner direction |
| Workbench phase-list UI (Claude) | `docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md` | Historical plan. Compare with phase search, row and toolbar changes in #757–#762 |
| J27 list grouping and first visit (Claude) | D91; `docs/plans/J27_REQUEST_FIRST_VISIT_OVERVIEW_PLAN_2026-12-09.md` | Merged (#731–#733); checked on Production |
| J27 PD Notes (Claude) | `docs/plans/J27_PD_NOTES_PLAN_2026-12-09.md`; D92 | Live (#736, wave 44); also in the v2 Initial Assessment workspace |
| J27 triage (D83) | `docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md` | Two-tab conflict passed live. Second-account viewer and interrupted test close in Production parked |
| Test Request Factory J27 clones (Claude) | `docs/TEST_REQUEST_FACTORY_FORM_RUNBOOK.md` | Live |
| Advisor emails (Claude) | `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | Live |
| Memory hygiene (Codex) | `docs/audits/memory-routine-audit-2026-12-06.md` | Next audit when the router nears 8 KiB |
| J27 self-service contact | [Staff workflow](docs/plans/J27_STAFF_CONTACT_ROLLOUT.md) | Shipped for all J27 Research requests (#685). No enrollment. Justin’s trial and PD announcement remain unconfirmed |
| Find contact comparison | [Study protocol](docs/plans/J27_FIND_STAFF_CONTACT_PILOT.md) | Parked by Justin. No automatic restart on submission. Keep the 34-commit branch separate |
| Proposal discussions (separate Codex stream) | `docs/plans/WORKBENCH_CLAUDE_OAUTH_PILOT_2026-12-12.md` | Single-account J27 Research pilot live. Multi-PD review deferred by Justin. See above before using the original plan. |
| J27 Reviewer Coordinator | [Pilot plan](docs/plans/J27_REVIEWER_COORDINATOR_2026-12-17.md) | Parked pending Justin’s direction. No staff announcement. |
