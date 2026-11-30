# Session 701 Prompt — Find contact lookup parked after smoke test

## Session 700 handoff

The owner paused Find work after the live Marc Caffee smoke test. Resume from `750fd7af2` on `codex/coordinated-start-20261129`. Production promotion requires a separate owner decision.

**Implemented on branch.** Find defaults to Sonnet for bounded public contact lookup. A PD choosing an address with evidence at least five years old sees the dated source and can cancel. A staff verification within the previous 12 months suppresses the warning for that exact mailbox. The evidence and roster contract are documented in [the Find roster Atlas](docs/atlas/postgres-reviewer-find-roster.md).

**Verification.** The implementation passed 510 focused tests, type checks and the production build. The live smoke used the committed Sonnet tier, followed by Find’s page reader with Purdue supplied as the institution domain. Sonnet returned the faculty profile; the page reader verified the mailbox. In the local PD dialog the undated profile produced no age warning. Replaying the Fall 2021 listing for a different mailbox produced the warning; canceling prevented the save. No invitation or contact write was made. The results are private local artifacts under `outputs/d26-contact-lead-test/committed-smoke/`.

**Prior decisions.** The D26 invitation baseline, parked Keck-award card enhancement, and previous concurrent-workstream boundaries are preserved at `git show bda265af4:SESSION_PROMPT.md`. No production milestone entry was required.

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| J27 Overview / discipline editor (Claude) | branch `claude/ui-items-2026-11-27` | Waiting on Connor's Keywords privilege |
| Keyword suggestions (Claude, plan only) | `docs/plans/KEYWORD_SUGGESTIONS_PLAN_2026-11-27.md` on the branch | Owner decision; build on a fresh branch later |
| Find contact ownership / J27 pilot (Codex, main checkout) | branch `codex/pre-j27-find-pdf-readiness`; `docs/plans/J27_FIND_CONTACT_OWNERSHIP_PLAN.md` | Check branch and deployed state before resuming |
| Reviewer-finding direction | `outputs/reviewer-finding-review-2026-11-21/comparison-2026-11-26.md` (private) | Owner decision after Codex |
| Applicant reviewer identity (W2) | `docs/plans/APPLICANT_REVIEWER_IDENTITY_W2_PLAN_2026-11-21.md` | Shadow live; pilot on hold |
| PA intake flows (Connor) | `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` | Step 3 ran on test requests; go-live check pending |

Session 698’s complete handoff, including owner decisions, safety constraints and rehearsal boundaries, is preserved at `git show 2b3d58f24:SESSION_PROMPT.md`. Recheck those workstreams with their owners before acting.
