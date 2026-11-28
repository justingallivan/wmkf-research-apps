# Session 699 Prompt: J27 discipline editor waits on Connor's Keywords privilege

## Session 698 Summary — Claude: J27 Overview layout live; discipline editor blocked by a Dynamics privilege

Claude worked in the worktree `WMKF_Apps-claude-2026-11-27` on branch
`claude/ui-items-2026-11-27`. Codex had the main checkout. This handoff landed
on `main` as a docs-only fast-forward from `claude/docs-handoff-2026-11-28`.

### What Was Completed

1. **Live on production (Tier 1, display only).** `main` was fast-forwarded to
   `a1d45de9c` (previous `main`: `a88105488`, the rollback point). Full unit
   suite at that commit: 1,558 suites passed; api-routes, atlas,
   fact-consistency, doc-currency, trust-boundary-guid, route-service-boundary
   and dataverse-access-layer gates green.
   - Find: the proposal file picker shows only when the automatic load fails
     (`24b19831a`).
   - J27 Overview reordered: snapshot (with short title), abstract plus folded
     applicant answers, Executive Summary read-first with Edit, keywords,
     documents (staff version, rest under "Additional documents"), folded
     reviewer counts, next-step card (`607d8a4ae`, `a61f168c1`, `872c2cc21`).
   - J27 intake fields read separately in `resolve-request-service.js`
     (`INTAKE_FIELDS`) and shown on Overview and Initial Assessment; scoring at
     the bottom of Initial Assessment (`6f5ded130`, `e178eb01b`).
   - Old `tab=proposal` links open the Overview (`a1d45de9c`).
   - Owner has not yet confirmed the deployed screens.
2. **Primary-discipline editor (Tier 2), on the branch only.** Commits
   `284226f07`, `026f0f31b`, `60968f69f` (retired keywords excluded). Writes
   `wmkf_programareaserved` on `akoya_request` as the signed-in staff member
   with `noFallback`.
3. **Rehearsal on 1003544 (local app, production Dynamics, rehearsal grant
   limited to PATCH on that one request).** Reads worked (70 options,
   `canEdit` true). The save was refused by Dataverse: the owner's account is
   missing `prvAppendTowmkf_ProgramLevel3` (Append To on Keywords). Nothing was
   written; 1003544 is still Glaciology and Cryospheric Science. The owner has
   asked Connor to add the privilege to the staff role (reply expected in a few
   days).
4. **Keyword-suggestions plan** `docs/plans/KEYWORD_SUGGESTIONS_PLAN_2026-11-27.md`
   (on the branch): four Codex reviews; the fourth was applied by Codex and
   reviewed by Claude (`fd3b8b9c4`). Not built.

### Commits
- On `main`: `24b19831a` … `a1d45de9c` (display work above); this handoff.
- On `claude/ui-items-2026-11-27` (pushed, not on `main`): `284226f07`,
  `026f0f31b`, `0400951c5`, `f973054ac`, `5433377a5`, `60968f69f`,
  `d204ded5b`, `fd3b8b9c4`.

**Milestone determination:** no DEVELOPMENT_LOG entry. The production change
reorganizes and adds read-only fields to an existing Workbench page; the one
new write capability did not ship.

## Next Items

### Owner Decision Needed

1. **Discipline editor: wait for Connor, or ship read-only.** Evidence: the
   Dataverse 0x80040220 refusal above. If Connor adds Append To on Keywords to
   the staff role: rerun the rehearsal (below), test a stale-version save for
   409, restore Glaciology and Cryospheric Science, merge the branch, check the
   screen on production 1003544. If not: remove the Change button and merge the
   display. Also ask Connor whether any flow runs when the discipline changes.
2. **Keyword suggestions:** keep "approve creates the keyword" (plan as
   written; needs Create and Append To on Keywords for superusers) or switch to
   record-only. Open plan questions: auto-assign on approval, Needs Review rows,
   retirement ownership, relink after a merge.
3. **J27 follow-ups:** the "Peer Review" phase label before scoring
   (`j27-read-model.js` `anySuggestion`); the rationale question; making the
   evolving workbook fields editable; whether the Final Writeup "Initial
   Assessment" link should open Scoring; risk flags missing on Connor's test
   requests (owner asking Connor).

### Verify Before Acting

1. **Doc drift found this session, not yet fixed:** the PA flow doc and field
   map call intake step 3 "planned", but it ran on 1003544; a read-budget
   comment in the resolve-request test; the intake plan's "no extra read"
   claim (the build added a second read); `docs/agent-wiki/topics/security-auth.md`
   freshness for the new route (on the branch).
2. **Rehearsal recipe.** The J27 layout does not render locally against
   production Dynamics (`lib/utils/workbench-field-readiness.js`), so test the
   save through the API from the browser console, wrapped in an async
   function. Start the server with `DATAVERSE_ALLOW_PROD_READS=yes`,
   `DYNAMICS_IMPERSONATION_ENABLED=true` and a `DATAVERSE_REHEARSAL_GRANT` for
   PATCH on `akoya_requests` record `8b9af1cf-9261-49e8-9d84-bb887466b8b4`
   (bare GUID) with a fresh `expiresAt`. The worktree now has its own
   `node_modules` (Turbopack refuses a symlink outside the root).
3. `~/.codex/config.toml` names `gpt-6.2-astra`, which a ChatGPT account cannot
   use; reviews this session ran with `--model gpt-6-astra`. Owner's file.

### Carried From Session 697 (not re-checked this session)


#### Owner Decision Needed (after Codex finishes)

1. **Reviewer-finding direction.** Evidence: the comparison file above.
   - Adopt the shared core inside Codex's replay harness, or choose otherwise.
   - Then set the policy inputs: wrong-action tolerance (the reports suggest 0
     in about 300), the coauthor window, affiliate and emeritus treatment, and
     the minimum panel size (3 proposed).

   Until then, the W2 combined pilot and the Find card follow-ups stay on hold.
2. **Automatic materials release on acceptance.** Should it require a bound
   identity and recipient? This exists today, independent of the redesign.
   Evidence: `lib/services/reviewer-acceptance-drain.js:668`, `:1222`.
3. **Codex branch `codex/pre-j27-find-pdf-readiness`:** merge it or continue.
   It holds contact ownership, the replay harness and the 20-proposal pilot,
   and none of it is on `main` as of `eae3f12bc`. Its Fable review
   (`docs/plans/evidence/J27_FIND_CONTACT_OWNERSHIP_FABLE_REVIEW.md`) asks for a
   holdout cohort before any automatic clearing.
4. **Carried forward:**
   - institution follow-ups (owner said not to start, 2026-11-21);
   - step-3 prompt limits vs the CSO workbook (12 differences) and an optional
     `wmkf_readyforreview` control;
   - the next external-service provider, or none.

#### Verify Before Acting

1. **Carried from Sessions 692–693, not re-checked:**
   - Connor's step 3 go-live check (due before early December);
   - Connor's promised builds;
   - the `cycle-dossier.entry` cache-read probe (owner OK);
   - the J27 list search hint for requests that aren't ready. Coordinate with
     Codex's J27 work first.

   Evidence: `git show dc6847a16:SESSION_PROMPT.md`.
2. **J27 staff "Verify contact only" step** (#684, #685). Merged to `main`;
   deployment and browser not checked by Claude. The owner tries it before PDs
   start (`docs/plans/J27_STAFF_CONTACT_ROLLOUT.md`).
3. **Production identity mode is `shadow`** (owner-set). Do not set `combined`
   without an approved cutover.

#### Parked

1. Branch 2 exclusion enforcement; the reviewer-finding direction may reshape it.
2. Live promotion test on 1003526 (owner parked 2026-11-20). Do not fill the
   identity-confirmation attestation on the owner's behalf.
3. From Session 692: proposal lists; Connor's roster connection check; do not
   merge the Executor lineage branch; consultant-feedback finalize retry reuse.
4. **Leftover Executive Summary trial artifacts** stay until the owner decides:
   - in `pa-prompt-sandbox`: the job, task, attempt and publication rows;
   - the test PI link on Sandbox 1000389;
   - the TEST-folder PDF.

#### Do Not Reopen Without New Decision

1. Card decisions 1–11 in `docs/plans/FIND_IDENTITY_CARD_REDESIGN_BRIEF_2026-11-20.md`.
2. Do not cut over W2 globally on the evidence so far.
3. Session 692's list (compliance screening, archived destinations, exclusion
   policy, deprecated `potentialreviewer1`–`5`, and the rest).
4. Admin prompt Variables: live and verified, and Connor has been told
   (owner, 2026-11-25).

## Concurrent Workstreams

| Stream | Owning reference | Resume boundary |
|---|---|---|
| J27 Overview / discipline editor (Claude) | branch `claude/ui-items-2026-11-27` | Waiting on Connor's Keywords privilege |
| Keyword suggestions (Claude, plan only) | `docs/plans/KEYWORD_SUGGESTIONS_PLAN_2026-11-27.md` on the branch | Owner decision; build on a fresh branch later |
| Find contact ownership / J27 pilot (Codex, main checkout) | branch `codex/pre-j27-find-pdf-readiness`; `docs/plans/J27_FIND_CONTACT_OWNERSHIP_PLAN.md` | Codex finishing; its local `main` is behind `origin/main` |
| Reviewer-finding direction | `outputs/reviewer-finding-review-2026-11-21/comparison-2026-11-26.md` (private) | Owner decision after Codex |
| Applicant reviewer identity (W2) | `docs/plans/APPLICANT_REVIEWER_IDENTITY_W2_PLAN_2026-11-21.md` | Shadow live; pilot on hold |
| PA intake flows (Connor) | `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` | Step 3 ran on test requests; go-live check pending |

Previous handoff (Session 697) in full: `git show a1d45de9c:SESSION_PROMPT.md`.

## Key Files Reference

| File | Purpose |
|------|---------|
| `shared/components/workbench/OverviewTab.js` | J27 Overview order (live) |
| `shared/components/workbench/IntakeFields.js` | Intake answers, keywords, findings (live; discipline line on branch) |
| `lib/services/workbench/resolve-request-service.js` | `INTAKE_FIELDS` separate read (live) |
| `lib/services/workbench/primary-discipline-service.js` | Discipline editor service (branch only) |
| `lib/dataverse/core/interlock.js` | Rehearsal grant format |

## Testing

```bash
npx jest tests/unit/primary-discipline-service.test.js tests/unit/primary-discipline-route.test.js tests/unit/primary-discipline-card.test.js
npm run check:api-routes && npm run check:atlas
```

## Closeout

Owner: Claude. Runtime code: display work on `main`; the editor stays on
`claude/ui-items-2026-11-27` (clean, pushed). CLAUDE.md and memory unchanged.
Claim-evidence pilot: zero-advisory row added for session `db91822a5c3295ae`.
Next owner/action: Connor replies on the Keywords privilege; Justin checks the
live Overview. Run `/start` when resuming.
