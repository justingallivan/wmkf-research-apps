# Session 724 Prompt — Workbench Proposal reader live

## Session 723 summary (Codex and Justin, December 10, 2026)

**Owner decision.** Keep the simpler Proposal reader live. Justin accepted the uncertainty in the PDF timings. He wants Claude Fable to review the candidate for the next production change in this workstream before it merges to `main`, because that merge deploys it. Use the Claude subscription through OAuth.

**What shipped.** Workbench can now read two different SharePoint document libraries at once for a request. It still reads one folder at a time within each library and assembles results in their original order. The service overlaps the Board reference lookup with the inventory read after resolving the request scope. Opening a PDF still checks the file against a fresh listing of documents the staff member may access. [VERIFIED via the [release diff and checks](https://github.com/justingallivan/wmkf-research-apps/pull/737).]

**What staff experienced in the sandbox.** In 30 matched comparisons on five real PDFs, the Proposal link appeared a median **1.01 s sooner** and the first PDF byte arrived **0.28 s sooner** after clicking View. The link was faster in 22 pairs and the PDF in 20. All 60 measured opens succeeded. The separate reference run met the stability rule on five of five requests for the link, two for PDF opening and three for the Documents inventory. Four were required per metric. That run stopped at 14 complete pairs. The 30-pair comparison had no qualifying same-session calibration. Production speed and PDF non-regression remain unproven. [VERIFIED via the December 10 signed-in sandbox comparison.]

**Production and review.** The signed-in production check found the link and opened the expected PDF on all five approved requests. The download route recorded five cache revalidations and one uncached HTTP 200. Claude Fable reviewed the released change after deployment using Team OAuth. It found no release blocker and recommended keeping it live. If staff report missing documents or failed opens, check for partial listings returned with HTTP 200, download 403s, and Graph or Dataverse throttling. The two-library cap applies per request. [VERIFIED via the December 10 release record, Vercel logs and Fable review.]

### Commits and evidence

| Commit | What to find |
|---|---|
| `f852a0f2e` | Tests for Proposal links, document filtering and fresh PDF membership |
| `536fc9fd9` | Extraction of a single document-bucket read |
| `a0c9a6d9b` | Candidate scheduling change in `lib/services/workbench-proposal-documents.js` and `lib/services/workbench/proposal-documents-service.js` |
| `48b24f9ff` | [Production merge #737](https://github.com/justingallivan/wmkf-research-apps/pull/737). All 13 PR checks, six post-merge workflows and 343 focused tests passed. |
| `caf96b592` | [Staged plan](https://github.com/justingallivan/wmkf-research-apps/blob/caf96b592249b15e4851239261ef334698add415/docs/plans/WORKBENCH_REQUEST_READ_PERFORMANCE_2026-12-09.md) and [owner-run read-only baseline](https://github.com/justingallivan/wmkf-research-apps/blob/caf96b592249b15e4851239261ef334698add415/scripts/lib/workbench-document-baseline.md), preserved on `codex/workbench-document-probe` |

The production smoke test on `applications.wmkeck.org` exercised deployment `dpl_AiKzABPKFkyokVjU5tCMV12G9cyn`. The previous deployment was `dpl_CJ8s8n6yJttmLHwYvtcaH4UAVkCY` at `d73ac5c1e`. Recheck the live target before acting on either ID. The signed-in comparison, production check and reviewer response are in this Mac's local `outputs/workbench-proposal-timings/` directory.

## Next items

- **Closed by owner decision** — the simpler Proposal change stays live. This session has no pending deployment or timing run.
- **Parked** — the larger refactor, including a separate primary-Proposal endpoint. Reopen only with an owner decision and evidence that enough staff wait remains to justify it. If comparing new candidates, use the plan's same-session baseline rules. When a repeat passes, the larger of the two noise measurements governs both the improvement threshold and the regression check.
- **Verify before acting** — the concurrent streams below carry forward Session 722's last recorded status. The full previous handoff, including unresolved owner decisions, constraints and rehearsal details, is retrievable with `git show d73ac5c1e:SESSION_PROMPT.md`. It includes ask-model questions 7–10, PD Notes scope (D92), personnel wording, the triage rehearsal, the parked glob alert and the discipline-editor privilege.

## Concurrent workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| J27 PD ask model (Claude) | `docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md` | PR 1 and PR 2 merged and checked on Production (Initial Assessment only); next areas in section 5 |
| Workbench phase-list UI (Claude) | `docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md` | D, A, C's PI/PD line, chip colour merged; rest of B and C open |
| J27 list grouping and first visit (Claude) | D91; `docs/plans/J27_REQUEST_FIRST_VISIT_OVERVIEW_PLAN_2026-12-09.md` | Merged (#731–#733); grouping and first visit checked on Production |
| J27 PD Notes (Claude) | `docs/plans/J27_PD_NOTES_PLAN_2026-12-09.md`; D92 | Live in Production (#736, wave 44, switch on); owner test passed |
| J27 triage (D83) | `docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md` | Live; viewer mode, two windows and re-run untested |
| Test Request Factory J27 clones (Claude) | `docs/TEST_REQUEST_FACTORY_FORM_RUNBOOK.md` | Live |
| Advisor emails (Claude) | `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | Live |
| Memory hygiene (Codex) | `docs/audits/memory-routine-audit-2026-12-06.md` | Next audit when the router nears 8 KiB |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness`; PR #688 open | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |
