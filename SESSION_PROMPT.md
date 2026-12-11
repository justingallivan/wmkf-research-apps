# Session 725 Prompt — Workbench flow critique: keep my place, reviewer shortfall, request page first screen

## Session 724 summary (Claude and Justin, December 10, 2026)

**Shipped to Production (merged by owner go, 2026-12-10).** [VERIFIED via `gh pr view` and `vercel ls --prod`, build `wmkfresearchapps-up7ck3hpm` Ready.] The owner had not yet looked at Production when the session closed.

1. **PR #738** (`21aa93b0e`) — phase-list part B.
2. **PR #739** (`862fa0d50`) — Stage 1 "keep my place": Back returns to the same list (cycle, tab, scope, search, filter); the browser tab shows the request number; 200-character search cap (`WORKBENCH_SEARCH_MAX`); Find's late exact jump uses the current Back. Accepted edge case: a Find result clicked inside the 300 ms debounce carries the old search.
3. **PR #740** (`6f9ec97de`) — D94: Identify reviewers is owed only for a real shortfall (`reviewerShortfall` in `j27-read-model.js`: accepted + pending + not-yet-invited candidates < 3, and fewer than 3 completed). The row and the request page strip say why ("3 reviewers needed, only 2 invitations out"); a green reviewer stage chip becomes "Too few reviewers" (work tone) while the task is owed.
4. **PR #741** (`41f0d8900`) — Stage 6 request page first screen: the J27 strip is white with the phase as an H2, Next at body size with its reason, one dark "Open <tab>" button (`stepTarget`), amber left edge by the list's rule (`askView.counted`, else a Next line). The Overview's bottom card is "Saved staff work" only when the strip shows (`nextStepInStrip`). The H1 is the request title (semibold); "#number · cycle · program · institution" below; no title → "Request #number". No status chip added to the H1 row (Status-Once; tell the owner if they want one).

**Decisions.** D93 (ask-model questions 7–10) and D94 (shortfall rule, explanation, chip) are in `docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md`. Critique plan revisions 1–2 after Codex review; Stage 3 now warns on tab switches only for editors that unmount (Overview narratives card).

**Second critique.** Request page first screen scored 25/40 (`.impeccable/critique/2026-12-11T02-13-41Z__pages-workbench-requestid-js.md`). Owner chose strip + header now, card regrouping later.

**Memory.** `.claude-memory/feedback-prepare-preview-before-owner-check.md`: before an owner Preview check, ask once, then move the stable alias and add the branch-scoped `DATAVERSE_ALLOW_PROD_READS`, redeploy; afterwards remove and restore. Removing the setting needs `vercel env rm … --confirm-name DATAVERSE_ALLOW_PROD_READS`.

**Preview state at close.** All three branch prod-read settings removed (0 remain for `claude/` branches); stable alias restored to `dpl_8C5J3QpUy5uaPA1VLPAk12FprrRX`. [VERIFIED via `vercel env ls preview` and `vercel inspect`.]

**Gotcha.** On Preview, every Initial Assessment step is `blockedHere` (fields ready only on a Production deployment), so Initial Assessment rows never show the amber edge or count in the badge there. Only Production shows that behavior.

## Next items

- **Verified open — owner Production look** at #1003456 (strip, button, reason, header), #1003534 and Initial Assessment rows (amber edge and badge now expected), and Back from a request. Fix anything the owner reports first.
- **Verified open — critique plan Stage 2** (Next → to the next row of the list you came from), then Stages 3–7. Evidence: plan status line at `ad5bc52cd`.
- **Verified open — Stage 6 later work**: regroup the Overview into at most four regions, snapshot labels gray-500/500, raise the 11px (`StatusTab.js:33`) and 10px badges to 12px.
- **Owner decision** — Peer Review ask-model area and integrity obligations each need a short plan (D93).
- **Verify before acting** — the streams below carry forward their last recorded status. The Session 723 handoff (Proposal reader live; timings parked) is `git show 97eb161df:SESSION_PROMPT.md`; the Session 722 handoff with unresolved owner decisions is `git show d73ac5c1e:SESSION_PROMPT.md`.
- Do not remind the owner about the triage rehearsal.

## Concurrent workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| J27 PD ask model (Claude) | `docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md` | PR 1 and PR 2 merged; questions 7–10 answered (D93); Peer Review area needs its own short plan |
| Workbench phase-list UI (Claude) | `docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md` | Part B merged (#738); rest of C open |
| Workbench J27 flow critique (Claude) | `docs/plans/WORKBENCH_J27_FLOW_CRITIQUE_PLAN_2026-12-10.md` | Stage 1 (#739) and Stage 6 first screen (#741) merged; Stage 2 (Next →) next |
| J27 list grouping and first visit (Claude) | D91; `docs/plans/J27_REQUEST_FIRST_VISIT_OVERVIEW_PLAN_2026-12-09.md` | Merged (#731–#733); grouping and first visit checked on Production |
| J27 PD Notes (Claude) | `docs/plans/J27_PD_NOTES_PLAN_2026-12-09.md`; D92 | Live in Production (#736, wave 44, switch on); owner test passed |
| J27 triage (D83) | `docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md` | Live; viewer mode, two windows and re-run untested |
| Test Request Factory J27 clones (Claude) | `docs/TEST_REQUEST_FACTORY_FORM_RUNBOOK.md` | Live |
| Advisor emails (Claude) | `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md` | Live |
| Memory hygiene (Codex) | `docs/audits/memory-routine-audit-2026-12-06.md` | Next audit when the router nears 8 KiB |
| Find contact ownership / J27 pilot (Codex) | branch `codex/pre-j27-find-pdf-readiness`; PR #688 open | Owner decision |
| J27 self-service contact (Codex) | worktree `outputs/j27-staff-release` | Check with Codex first |
