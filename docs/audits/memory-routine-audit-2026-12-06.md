---
title: Memory Routine Audit — 2026-12-06
summary: "All 18 baseline findings dispositioned. The router shrank to 5,697 bytes; the riskflags recall rule now distinguishes a dated zero count from lifetime history."
canonical: false
owner: product-engineering
last_verified: 2026-12-06
---

Status: point-in-time evidence report. Re-run the named checks before relying on these counts.
Repo baseline: `codex/memory-hygiene-2026-12-06` at `12076730d`.

## Scope

Routine §6 audit of the memory router, all health findings and a five-leaf sample. Source and Atlas checks used the isolated worktree. The owner authorized the two local setup links and resumption after the field-history evidence conflict. No live probes or drift refresh. Atlas and other out-of-scope corrections are proposals below.

## Commands run

| Command | Result |
|---|---|
| `npm run check:memory-router` | 7,996 → 5,697 bytes; 61 → 53 lines; 56 → 29 direct leaves |
| `npm run check:memory-health -- --json` | 18/320 → 15/321 flagged; shadow-atlas 11 → 11, weak-basis 5 → 5, missing recall 2 → 0, oversized routed 2 → 0 |
| §6.B reference count and §6.C status census | 38 → 38 hub/doc refs. Active 284 → 284, closed 28 → 28, stale 4 → 4, superseded 4 → 5 |
| `npm run check:memory-drift` | Committed report generated August 24 UTC. Five recorded drift findings; zero spec/entity blockers, large row-count drifts, doc collisions or probe errors. Current external state UNKNOWN |
| `git log --diff-filter=A -5 --name-only -- .claude-memory/` | Recent sample included the December Factory decision and metadata-rename lesson |
| `npm run check:agent-invariants` | Initial setup failed. After the two authorized links, all three passed |

## Findings and falsification

Each row names the independent evidence or counterexample used to disposition the checker signal. The source checks address the flagged claim; they do not verify a deployment. All filenames below are under `.claude-memory/`.

| Memory | Classification | Evidence and disposition |
|---|---|---|
| env-broken-git-autogc | accepted / HISTORICAL | The July checkout snapshot is dated. The matching repo name is incidental; the current cloud-storage rule is in CLAUDE.md, Development. |
| feedback-consistency-over-preview-rationale | accepted / AGREE | The Stage 6B3 September 5 receipt records applying the signature/deadline reasoning to the next recipient finding. “Table” describes review dispositions. |
| feedback-fixtures-return-raw-transport-shape | accepted / AGREE | Factory reviews-sandbox-deps.js applies processAnnotations to raw reads. readiness-finalizer.js validates the manifest. These are fixture requirements. |
| feedback-keep-the-owners-named-input-source | accepted / HISTORICAL | The October 13 deliberation sentiment plan §2 identifies the transcript and quoted evidence. The lesson is to price the change from the requested summary input. |
| feedback-orchestrator-checks-builds-before-review | accepted / AGREE | The contract-reconcile skill requires invariant and mutation review. “Builds” and the historical ledger example concern review procedure. |
| feedback-owner-review-burden-must-shrink | accepted / AGREE | The October 20 Research Institution at Award plan separates strong-evidence group approval from staff workbook rows. The counted rows measure human review burden. |
| feedback-question-the-rehearsal-venue | accepted / AGREE | The October 31 Invited Reviewer Outcomes plan records the owner-run rollout; lib/dataverse/client.js recognizes the test-request marker. The venue preference grants no authority to run probes. |
| feedback-scale-safety-machinery-to-usage | accepted / HISTORICAL | Generic migration planning trigger plus a dated owner sizing decision. The reason to ask about writer count remains applicable under CLAUDE.md’s simplest-solution rule. |
| feedback-staff-ui-never-shows-internal-ids | accepted / AGREE | The October 4 Site Visit Transcript Card redesign records the GUID complaint and the Needs attention disclosure. The lesson concerns presentation. |
| project-ci-npm10-lockfile-parity | accepted / AGREE | Both test.yml and e2e.yml specify Node 22 and npm ci. “Dropped” refers to lockfile entries; the owner-machine version is a dated observation. |
| feedback-ship-tolerant-code-before-owner-metadata-change | hygiene-debt / AGREE | getReasonMetadata matches the live value and English label; saveNotScoredReason rejects unavailable options. Added an actionable deployment check before owner execution. |
| project-empty-dataverse-field-means-never-written | real-defect / STALE | The probe separates current non-null values from retained audits. The Atlas records another field being saved, cleared and reloaded. Replaced the universal inference with the owner-approved rule; earlier writes are UNKNOWN and Connor’s intake may populate the field. |
| project-factory-j27-clone-scope | real-defect / STALE | Migration 120 and cast-runner.js admit five reviewer roles. readCastReviewers selects available members, and the form service consumes that set. Corrected “one today”; live cast membership is outside this finding. |
| project-grantee-deliverable-email-voice | hygiene-debt / AGREE | The grantee reminder cron service uses the scheduled email service and store. Moved the dated transport trace into the Awardee onboarding memory and retained copy and signature decisions in the voice leaf. |
| project-preview-rehearsal-venue-limits | accepted / HISTORICAL | external-token.js enforces a 32-character minimum. The rehearsal table dates its environment observations; the source does not establish hosted settings. |
| project-reviewer-identity-resolution-phase1 | real-defect / STALE | researcher.js clearIdentityFields reads before abstaining for every stored state. Removed old population counts from active guidance and put the completed backfill under the historical boundary. The original measurements remain there. |
| project-reviewer-org-open-access-by-design | accepted / AGREE | close-review.js and withdraw-sufficient.js call authorizeReviewerRequestMutation. The memory limits the claim to audited actions and labels hosted status UNKNOWN. |
| project-site-visit-materials-planning-handoff | hygiene-debt / HISTORICAL | The applicant materials plan §16 covers the handoff and the manual/automatic reminder distinction. The cron route exists and vercel.json omits its schedule. Named the successor, demoted the handoff and moved rollout detail to Site Visit materials history. |

**18 flagged / 18 dispositioned.** Of the 15 post-edit advisories, ten are the accepted lexical matches above. Four mark bounded evidence in the riskflags, Preview, reviewer identity and org-open leaves. The new working-norms index contributes one file with both flags: “migration” is a retrieval trigger. Its routes were checked against the worktree. These signals remain visible.

## Five-leaf recall sample

| Sample | Recall quality and independent check |
|---|---|
| Factory clone scope (recent) | Discriminates clone planning; cast-runner.js and migration 120 distinguish supported roles from provisioned people. Corrected the stale example. |
| Metadata rename (recent) | Added the missing trigger and action. shared/config/triageReasons.js accepts an optional previousLabel during a rename. |
| Router trap prevention (older, routed) | Names router edits and the actual gates; scripts/check-memory-router.js imports the shared threshold module. |
| Destructive carryover (older, routed) | Names removal triggers, caller inspection and the stop condition. CLAUDE.md rule 2 independently requires this. |
| Grantee deliverable voice (older, routed) | Names invite/reminder settings; the cron source reads the reminder keys and resolves the assigned PD. The retained copy now points elsewhere for dispatch history. |

## Fixes applied

Discovery and the §14 evidence stop are preserved in `6a6dacdb6` and `f034b31dc`. The separate fix pass adds a working-norms index. All formerly direct working-norm routes remain reachable. The router points directly to the Site Visit successor and briefing plan; its closed-work archive still points to the original handoff. The diet shortened branch-status, pre-2018 scope and invitation-strictness labels. No leaf was deleted.

## Unknowns and owner decisions

- **Settled:** November 29, 2026 had zero populated Requests for `wmkf_ai_riskflags`. Earlier writes remain UNKNOWN; future proposals may populate it. Connor’s field-retirement practice supplies context. The auditor did not run the owner-only command `node scripts/probe-riskflags-ever-written.cjs --target=prod`. Its history query is limited by access, audit enablement and retention.
- **Proposed follow-up outside this PR:** use the dated observation in `docs/atlas/dataverse-akoya-request.md` (both references), `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` (riskflags paragraph) and `docs/plans/J27_WORKBOOK_FIELD_MAP_2026-11-16.md` (Flags row). A repository search for the field and lifetime-write phrasing found these live restatements. Schema inventories and design examples name the field without asserting lifetime history. The November 16 intake prompt draft records a November 17 expectation that future flows would write it; preserve that as a dated expectation.
- No current external configuration, production profile counts or hosted delivery outcome was needed for a disposition. Revisit the riskflags observation after new proposals only if the owner needs a fresh count.

## Metrics row

The December 6 row in §18 records the before/after measurements for this run.

## Verification

All 41 package checks excluding self-tests exited zero on the edited worktree. The Factory ledger check reported skipped because no target was configured. The drift checks evaluated only the committed snapshot. The 41-check result measures this checkout after the edits; it does not independently attest to the state of the concurrent main checkout.

The following gate pairs passed sequentially, invoking `npm run check:<name>` followed by `npm run check:<name>:self-test` for each: memory-router, fact-consistency, doc-symbol-refs, build-claim-freshness, agent-wiki, doc-currency, canonical-pointers and harness-framing. The router self-test emitted a Node listener-count warning and exited zero. Agent invariants, docs catalog, memory health and read-only memory drift also exited zero. No checker, threshold or generated catalog changed.

A path-by-path comparison against the original router found every former target either in the new router or its working-norms index except the superseded Site Visit handoff, which is reachable through the closed-work archive. All paths in the new index exist. Grantee voice is 4,816 bytes and the Site Visit handoff is 2,911 bytes.

## Verdict

RECONCILED WITH EXPLICIT UNKNOWNS within the routine memory scope.
