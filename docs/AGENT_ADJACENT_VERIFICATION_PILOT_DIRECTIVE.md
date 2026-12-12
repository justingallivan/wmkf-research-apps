---
title: Agent Adjacent-Verification Pilot Directive
domain: agent-harness
kind: plan
status: canonical
summary: "Implemented advisory-only adjacent-verification contract, local observation window, and evidence required before any future narrow blocking proposal."
canonical: true
cataloged: 2026-07-31
last_verified: 2026-08-01
owner: product-engineering
related:
  - docs/AGENT_HARNESS_STYLE_GUIDE.md
  - docs/CLAUDE_INSTRUCTION_AUTHORITY.md
  - docs/CI_GATES_REFERENCE.md
  - docs/REVIEWER_WORKFLOW_STABILIZATION_DIRECTIVE.md
---

# Agent Adjacent-Verification Pilot Directive

## Historical Session 392 mandate and current status

Session 392 addressed the agent **adjacent-verification** failure before
reviewer runtime stabilization resumed. Adjacent verification occurs when an
agent inspects genuine evidence but writes a broader claim than that evidence
supports—for example, reading a function body and claiming when every caller
runs it, or finding one detector and concluding no other detector exists.

The bounded pilot is now implemented on `main`, its owner disposition is
**Keep advisory**, and metadata-only normal-session observation remains open.
It did not change reviewer runtime code or reviewer data and does not authorize
blocking behavior. The current application handoff is the independent Fable
challenge pass in `docs/REVIEWER_WORKFLOW_STABILIZATION_DIRECTIVE.md` and
`docs/REVIEWER_HOLISTIC_REVIEW_FABLE_PROMPT.md`.

## Why this outranks the application work temporarily

The reviewer stabilization stop exposed a verification-method problem, not
only a reviewer-domain problem. Local fixes were often sound in isolation, but
their verification did not always establish the larger lifecycle claims used
to justify the next change. Continuing the application work without first
improving that method risks repeating the same patch/review loop.

The intervention must remain small. Its purpose is to test whether a precise
claim-to-query contract improves agent work without creating noisy blockers,
false assurance, privacy leakage, or another sprawling instruction project.

## Evidence and review basis

The following state was verified on 2026-07-31:

| Claim | Evidence | Status |
| --- | --- | --- |
| Claude documented four instances of genuine evidence being generalized beyond its scope | Read-only review of `codex/claude-ui-followup` commit `848bdb3b`, especially the three `AGENT_ADJACENT_VERIFICATION_*` documents | **VERIFIED via branch source** |
| Current plan-source enforcement proves that a named file was read, not that its content supports a particular claim | `.claude/hooks/plan-named-source-read-guard.js` and `.claude/hooks/lib/document-guards.js` | **VERIFIED via source** |
| Current broad-quantifier handling is mostly advisory, with only narrow blocking cases | `.claude/hooks/scope-claim-reminder.js` and `.claude/hooks/design-doc-assertion-guard.js` | **VERIFIED via source** |
| Claude Code hooks receive a transcript path; Stop hooks also receive the last assistant message and can require continuation | Official Claude Code hook contract reviewed 2026-07-31 | **VERIFIED via primary documentation** |
| A hook can generally determine whether a command ran, but cannot infer that the command enumerated the semantically correct domain | Current hook implementation and contract review | **VERIFIED limitation** |
| The detector's usefulness and false-positive rate in normal documentation sessions are not yet known | The Session 392 branch has a 35-case replay corpus and green focused tests, but no normal-session observation window yet | **PARTIAL — replay evidence only** |

Claude's source worktree is useful historical evidence but is not a dependency
of this directive. At the point of review it was clean at commit `848bdb3b` on
`codex/claude-ui-followup` and one commit ahead of its remote. Preserve it until
the pilot closes; do not merge it merely to obtain the proposal.

## The failure model

The pilot should recognize four evidence obligations:

| Claim shape | Minimum verification obligation |
| --- | --- |
| Call path or timing: “runs on every…”, “at save time”, “called from”, “before/after” | Trace callers from an entry point and inspect relevant downstream consumers; reading the definition alone is insufficient |
| Universal or negative: “all”, “only”, “never”, “no mechanism”, “impossible” | Define the domain and inspect the complement or enumerate the denominator; one matching mechanism is insufficient |
| Count or coverage: “N sites”, “N of M”, “every route” | Show the enumeration and derive or independently check the denominator |
| Built/current behavior inferred from a plan, memory, or prior session | Inspect the producing source, persisted state owner, or live probe; intent documentation is not implementation evidence |

The obligation applies to descriptive present-state claims. It does not
automatically apply to requirements (“the system must never…”), hypotheses,
historical quotations, examples, or explicitly labeled assumptions.

## Safety constraints

1. **No claim of semantic proof.** A regex or hook can require a useful query
   shape; it cannot generally prove that the selected domain, callers, or
   complement are complete.
2. **No raw-output mandate.** Do not require unbounded command output in durable
   documents. Output can contain reviewer emails, live Dataverse identifiers,
   secrets, personal information, or large source excerpts.
3. **Bound and redact evidence.** Evidence retained in a document must be the
   minimum redacted excerpt or structured result needed for review. Never
   retain environment values, credentials, access tokens, or unrelated live
   records.
4. **No fabricated assurance.** Model-authored pasted output is not
   “incorruptible.” Unless a future helper produces a transcript-bound receipt,
   treat command/excerpt text as reviewable provenance, not cryptographic
   proof.
5. **Name the enforcement boundary.** `.claude/hooks` assists Claude Code. It
   does not govern Codex file edits or every chat surface. Durable cross-agent
   guarantees require repository gates or review.
6. **No broad chat-enforcement claim.** No current hook prevents an inaccurate
   chat response from first being rendered. A Stop hook may audit the last
   assistant message and require a correction, but whether that is sufficiently
   precise and quiet is unproven.
7. **Fail visibly, not mysteriously.** Any advisory or blocker must name the
   claim it detected, the missing evidence shape, and an executable remedy or
   narrowing escape such as `[ASSUMED]`.

## Bounded pilot

### Phase 1 — canonical rule and fixture corpus

1. Draft one short `.claude/rules/claim-evidence.md` containing:
   - the four-row claim-shape table above;
   - the descriptive-versus-normative distinction;
   - the redaction and bounded-evidence requirements;
   - honest escapes: narrow the claim, run the missing query, or label it
     `[ASSUMED]`.
2. Before wiring a hook, add representative fixtures for:
   - a correct caller trace;
   - a definition read incorrectly offered as caller evidence;
   - a universal claim with a real complement enumeration;
   - a universal claim supported by the wrong search domain;
   - a correct count with an independent denominator;
   - normative “must never” language that must not trigger;
   - a historical quotation or worked example that must not trigger;
   - sensitive/raw output that must not be requested for retention; and
   - CodeGraph caller evidence that must be accepted.

### Phase 2 — advisory-only detector

Add the smallest possible advisory detector for newly introduced text in plan
and design documents. In the first version:

- scope it to descriptive present-state claims carrying `[VERIFIED]` plus a
  temporal, positional, universal, negative, or count qualifier;
- inspect only newly introduced text using the existing document-guard helpers;
- identify the required query shape and provide a concrete remedy;
- accept CodeGraph traces as well as suitably scoped shell searches;
- never demand raw live output in the document; and
- fail open on internal hook errors while reporting the failure during tests.

Do not add blocking behavior, rewrite memory, modify the Stop skill, or repoint
multiple hooks during this phase.

### Phase 3 — observation and decision

Observe the advisory detector across three to five normal documentation
sessions or an equivalent representative replay corpus. Record:

- seeded adjacent-verification cases detected;
- known cases missed;
- false positives on normative, historical, and hypothetical text;
- whether remedies were understandable and executable;
- whether `[ASSUMED]` became an avoidance mechanism; and
- whether the detector requested evidence that would expose sensitive data.

After observation, make an explicit decision:

1. **Retire** the detector if it is noisy or creates false assurance.
2. **Keep advisory** if useful but not sufficiently precise for blocking.
3. **Promote narrow patterns to blocking** only when fixtures and observation
   establish low false-positive behavior and every block has a direct remedy.

Broad memory consolidation, hook-message repointing, wiki changes, and Stop-hook
auditing require a separate approved phase after this decision. Use `/sweep`
before any durable-memory consolidation.

### Session 392 implementation and replay observation

The bounded pilot is implemented on `codex/adjacent-verification-pilot` and
remains advisory-only. The implementation surface is limited to:

- `.claude/rules/claim-evidence.md` — the canonical four-row rule, normative /
  descriptive distinction, bounded-redacted evidence contract, and honest
  escapes;
- `.claude/hooks/fixtures/claim-evidence.json` — 35 replay cases;
- `.claude/hooks/lib/claim-evidence.js` and
  `.claude/hooks/claim-evidence-advisory.js` — claim/query-shape matching and
  the Claude Code PreToolUse advisory;
- `.claude/hooks/lib/claim-evidence-observations.js` — metadata-only local
  occurrence records, bounded retention, validation, and aggregation;
- `.claude/hooks/hook-enforcement.test.js` — fixture replay, delta-only plus
  touched-line qualifier/tag edits, fail-open, privacy-language, and
  configured-hook coverage; and
- `.claude/hooks/lib/claim-evidence-observations.test.js` — schema allowlist,
  privacy boundary, permissions, concurrent writers, retention, malformed
  records, reporter, and storage-failure coverage;
- `.claude/settings.json` — one `Write|Edit` registration with no blocker or
  shell exit wrapper;
- `scripts/report-claim-evidence-pilot.js`, `package.json`, and
  `.claude/skills/stop/SKILL.md` — a local report run by the session-closing
  workflow;
- this directive — bounded replay results and limitations; and
- `SESSION_PROMPT.md` — corrected standalone Node commands for the existing
  hook test harnesses.

Replay observation on 2026-07-31:

| Observation | Replay result | Status / limitation |
| --- | --- | --- |
| Seeded adjacent-verification cases detected | 19 of 19: definition-only and symbol-free caller evidence, wrong-domain/unrelated/partial/subdirectory/file-only universal evidence, suggested/echoed but unexecuted query text, scope text confined to a regex pattern, exact and generic wrong-scope CodeGraph evidence, missing/mismatched/subdirectory/comment-only count denominators, a mixed `[ASSUMED]` sibling, and an unsupported sensitive negative claim produced advisories | **VERIFIED via fixture replay** |
| Known cases missed | 1 of 1 recorded regex-boundary case: “applies whenever the roster is loaded” does not match the deliberately narrow v1 call-path signature | **KNOWN MISS** |
| False positives on normative, conditional, future, hypothetical, historical, worked-example, and generic-example text | 0 of 7 isolated exclusion fixtures produced an advisory | **VERIFIED in replay only** |
| Remedies understandable and executable | Advice names CodeGraph/repo-scoped caller search, complement search, independent denominator, and the detected domain; human understandability has not been observed in normal work | **PARTIAL** |
| `[ASSUMED]` used as avoidance | The explicit escape is accepted by one fixture; replay cannot establish whether an agent will misuse it | **UNKNOWN pending normal sessions** |
| Sensitive/raw output requested for retention | 0 cases; the privacy fixture asserts bounded/redacted guidance, redacts its secret-like placeholder, and rejects prohibited raw-output/access-token requests | **VERIFIED in replay only** |
| Internal hook failure behavior | Malformed input exits successfully and emits a bounded fail-open diagnostic | **VERIFIED via focused test** |

The v1 matcher recognizes a structured tool invocation and parses direct
`rg`/`grep` commands (including glob and common type filters) into search
pattern, path arguments, and filter universe before checking coarse claim terms
and every named repository domain. It does not establish that those terms model
the claim's true predicate, that a CodeGraph invocation returned a complete
trace, that two count queries are logically independent beyond their separate
invocations and matching path/filter universe, or that the result supports the
sentence. Shell wrappers, command chains, and unrecognized value-bearing
options may remain advisory even when the underlying search is valid. Those
limits remain review obligations and are why this pilot is advisory rather
than proof or enforcement.

Focused verification command:

```bash
node .claude/hooks/lib/claim-evidence-observations.test.js
node .claude/hooks/hook-enforcement.test.js
node .claude/hooks/lib/document-guards.test.js
npm run report:claim-evidence-pilot -- --current
```

The previously suggested Jest path is not included by this repository's Jest
patterns and returns “No tests found”; the hook suites are executable Node test
harnesses.

### Owner disposition and campaign observation

On 2026-07-31, the owner selected **Keep advisory** and authorized merging the
bounded pilot. This is the explicit Phase 3 disposition for the replay-backed
pilot. It does not authorize any blocking behavior. Normal-session evidence is
required before a later proposal to block even a named narrow pattern, but it
does not gate use of the current advisory.

The owner approved metadata-only local observation on 2026-07-31 after noting
that a manual table alone was not reliable monitoring. SessionStart exports a
hashed current-session key into Claude's session environment; it does not add an
all-session telemetry record. On each eligible plan/design documentation edit,
the hook atomically publishes or replaces one mode-`0600` per-session marker
containing only the schema version, hashed session key, and last eligible-edit
timestamp. When
an advisory fires, it atomically publishes one mode-`0600` JSON event beneath the same
OS-temporary, repository-hashed state root used by the existing Claude session
lifecycle by default. The containing directory is mode `0700`. Cleanup runs
after each successful record and before each report, retaining the newest 100
eligible-session markers and 500 events that are no more than 60 days old;
stale crash-pending files are removed after ten minutes. There is no background
expiry daemon.
Each event has an exact schema: version, event ID,
timestamp, hashed Claude session identifier, repository-relative documentation
path, `Write`/`Edit`, claim count, and fixed counts for call-path, universal, and
count shapes. It does not retain claim text or fingerprints, transcript paths or
content, commands or output, environment values, secrets, reviewer data, or
other live-record content. It has no network, database, application-runtime, or
Production path.

Observation-storage failure is visible to the agent and user but remains
fail-open: it cannot block the edit or suppress an applicable advisory. Records
are written completely to an unlisted temporary file, flushed, and atomically
published, so concurrent readers cannot observe partial JSON. The reporter
validates canonical IDs, timestamps, filenames, paths, and count bounds;
malformed files cannot displace valid retained events. Unreadable stores and
retention-cleanup failures produce a nonzero, visible report rather than a clean
zero. The reporter infers only occurrence counts. It cannot infer usefulness, false positives, repetition,
resolution, `[ASSUMED]` avoidance, owner interruption, or sensitive-evidence
requests.

Observe the next three to five normal Claude Code documentation sessions without
adding mid-session owner check-ins. At `/stop`, the session-closing agent runs
`npm run report:claim-evidence-pilot -- --current`; the exact hashed session key
prevents a concurrent session from being selected. The agent classifies the
advisories it actually received and appends one bounded row, including a
zero-advisory row, when the eligible session key is not already present. A
session with no eligible plan/design documentation edit produces no row. Do not
copy claim text or raw evidence into the table. Codex
and other non-Claude-Code edits are outside this hook's enforcement boundary and
do not count as observation.

| Session/date | Advisory instances / unique claims | Useful / false positive / repeated | Resolution: query / narrow / `[ASSUMED]` / ignored | Owner interrupted? | Sensitive evidence requested? | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-08-09 (S409 close) | 1 / 1 (universal shape) | Useful 1 / false positive 0 / repeated 0 | Query | No | No | Recorded event fired on a delegated plan-doc edit. The session-closing agent separately received scope/quantity and design-doc-assertion guards on an agent-wiki edit and resolved both by running disconfirming searches and re-reading the producing source before writing the claim. No `[ASSUMED]` label was needed; no owner check-in occurred. |
| 2026-08-10 (S413 close) | 3 / 3 recorded (all universal shape) | Useful 3 / false positive 0 / repeated 0 | Query 2 / narrow 1 | No | No | Recorded events fired on one plan-doc edit early in the session. The session also received many additional scope/quantity and design-doc-assertion guards on file-model, pilot-evidence, and handoff edits; those are counted separately from the recorded three. Classification of the guarded claims: two universal claims were resolved by running the disconfirming search rather than asserting (each changed the wording that shipped — one gained per-file citations, one was demoted after the complement query showed the generalization was unsupported by the single case tested). One quantity claim was narrowed from a population generalization to the single tested instance. Two further claims were labeled `[ASSUMED]` with the limiting n stated inline; reviewed for avoidance and judged legitimate — the underlying evidence is n=1 by nature and no available query would upgrade it. No guard produced a false positive. No owner check-in occurred; all resolutions were autonomous. No sensitive evidence was requested or retained. |
| 2026-10-04 (S572 close) | 4 / 5 (all universal shape) | Useful 2 / false positive 3 / repeated 0 | Narrow 3 / query 2 | No | No | Events fired while writing the Zoom VTT speaker-mapping plan. Two advisories prompted deriving counts from an enumeration rather than asserting them; three were word-choice collisions ("unknown", a bracket inside a derivation marker) resolved by rewording. No owner interruption; no sensitive evidence requested. |

| 2026-08-13 (S424 close) | 6 / 7 recorded (universal 5, count 2) | Useful 5 / false positive 2 / repeated 0 | Query 3 / narrow 2 / reworded 2 | No | No | Recorded events fired on one design doc and one plan doc. Both universal-shape claims resolved by running the disconfirming query changed what shipped: a "every producer routes through the helper" claim gained an enumerated complement grep, and a "the invite list is selected-only" claim led to discovering that the same component ALSO renders a removed-candidates list — which added a load-bearing constraint to the plan that confirming evidence alone would never have surfaced. That is the strongest single argument for this detector so far. Two count claims were narrowed (a bare "ten call sites" became the command that enumerates them). **Two false positives, both from `scope-claim-reminder`'s blocking path, on the same document:** the markdown heading `## 3. Scope` is parsed as a numeric coverage claim (ordinal-stripping covers ordered lists but not headings), and the hook's own prescribed escape text `[DERIVED-FROM: …; independent of TBD count]` registers as the uncertainty half of the pair, so following the remedy verbatim can re-trigger the block. Resolution required reading the hook source and testing candidate headings against `findAssumptionQuantityLeaks` directly; `## 3. What is in and out` passes where `## 3. Scope` does not. Cost: several blocked writes on a document whose claims were already correctly labeled. No `[ASSUMED]` avoidance: the one new `[ASSUMED]` (revoked rows are removed candidates vs staff cutoffs) is genuinely unmeasured and the plan states the fix does not depend on it. No owner check-in; all resolutions autonomous. No sensitive evidence requested or retained. |
| 2026-08-28 (S466 close) | 1 / 1 (universal shape) | Useful 1 / false positive 0 / repeated 0 | Narrow + reword | No | No | Recorded event fired on the impersonation-state reconciliation edit to the identity plan: a "the staff role was never granted privileges" universal was demoted to an inferred cause with its confirming queries named inline (admin-center role check / Vercel warning logs), and the census counts gained a line-local DERIVED-FROM marker. Separately, the scope-claim blocking path repeated the S424 false-positive pattern twice on the same doc — the `[ASSUMED]` marker text itself pairs with an unmarked historical count elsewhere and blocks the write; resolved by phrasing the uncertainty without the trigger tokens. The session's many other scope/quantity and design-doc guards on workbench-merge doc edits were resolved by grep/citation without owner check-in. No sensitive evidence requested or retained. |

| 2026-08-15 (S428 close) | 1 recorded event, 1 claim, universal shape [DERIVED-FROM: `report:claim-evidence-pilot --current` run 2026-08-15; independent of TBD count] | Useful yes, false positive no, repeated no | Inspection | No | No | Recorded event fired on the Fable staged-plan doc's self-referential claim that all its live-state claims carry `[VERIFIED]`/`[NEEDS OWNER]` labels; resolved by inspecting the doc's own labels (the disconfirming query is a grep of the doc for unlabeled live-state claims), which held. The session separately received many design-doc-assertion and scope/quantity guards across the Fable audit artifacts (current-state evidence, security, performance, disposition); those matched actual practice — each `[VERIFIED]` state claim was backed by a disconfirming source read or grep run before writing (e.g. confirming a facade module has no transport call, the DAL context has no memoization, a cron's live schedule/default), not asserted from memory. No claim-evidence advisory produced a false positive. One adjacent gate false-positive occurred outside this detector: `check:fact-consistency` flagged a route-delta count as a stale restatement of the live route total, resolved with a fact-bound ignore marker. Meta: this row's own insertion was blocked once by `scope-claim-reminder` pairing its tallies with the promotion threshold below — the same false-positive class row S424 documents. No owner check-in on any guard; all resolutions autonomous. No sensitive evidence requested or retained. |

| 2026-08-27 (S463 close) | 0 recorded events (session key `4ae8e1eca8ab7bcd`, eligible marker present) | n/a | n/a | No | No | Zero-advisory session: heavy plan/design-doc editing (VIP digest plan items 8–10, Atlas, catalog, wiki, handoff) drew many separate design-doc-assertion and scope/quantity guards — each resolved autonomously by disconfirming greps/source reads (e.g. the reviewer-email resolver's consumer fan-out, the "no draft-update helper" negative) or by narrowing (a test-count claim reduced to the verified run) — but the claim-evidence detector itself recorded no advisory. No `[ASSUMED]` avoidance, no owner check-in, no sensitive evidence requested. |
| 2026-09-06 (S489 close) | 1 / 1 (count shape) | Useful 1 / false positive 0 / repeated 0 | Query (enumeration) | No | No | Recorded event fired on the Stage 7 plan's writer census: a site count was backed by an enumerated table of the sites with file:line per row and the scripts complement listed separately, so the denominator is derived in the document rather than asserted. The session's many other design-doc-assertion and scope/quantity guards (per-stage plan records, readiness rows, catalog entries, handoff) were resolved autonomously by grep/citation or by narrowing to the verified run; one claim ("adding a recorded importer turns the gate red") was found WRONG by the adversarial reviewer rather than by the hook and corrected with a tracked pin test. No `[ASSUMED]` avoidance, no owner check-in, no sensitive evidence requested or retained. |
| 2026-09-06 (S491 close) | 1 / 1 (universal shape; session key `f91d639d7b15d51a`) | Useful 1 / false positive 0 / repeated 0 | Narrow | No | No | Recorded event fired on the J27 inventory plan's opening paragraph, where a repo-wide grep count ("about thirty documents… about sixty-five files") stood beside a verified label. The disconfirming re-run produced different counts for a slightly different pattern, so the sentence was narrowed to "dozens" with an explicit note that hit counts are not a denominator. The session's many other assertion and scope guards (register rows, memory corrections, queue and handoff edits) were resolved autonomously by reading the cited source or by labelling `[ASSUMED]`; no owner interruption. |
| 2026-09-07 (S492 close) | 1 / 1 (universal shape; session key `5bbfc4dc03d5c2c4`) | Useful 1 / false positive 0 / repeated 0 | Query (complement enumeration) | No | No | Recorded event fired on the 6B/6C plan's claim that the dashboard client sends only `cycleCode` to the API. The disconfirming check enumerated every fetch of the route in the component (two: index with `cycleCode`, focused with `requestId`) and the claim was kept with the complement stated inline. The session's other assertion and scope guards (build record, queue, matrix rows, Atlas, smoke record) were resolved autonomously by reading the cited source; no owner interruption. |
| 2026-09-09 (S501 close) | ~12 / ~6 (universal + count shapes; session key `28b1d50bc5d597e0`; local recorder logged 0 events) | Useful 3 / false positive 0 / repeated ~9 | Query (token-chokepoint grep before asserting a release revokes a link; eTag disconfirmed as a version witness) / narrow (Diligent recorded as context) / ignored (repeats on successive writes to the same doc) | No | No | Advisories fired on every write to the SharePoint file model, the tracker plan, and the Codex brief. Two changed the artifact: the portal-lock finding entered the brief as a contract, and the backfill's witness moved from eTag to publication version. The remaining repeats were the same universal-claim advisory on successive edits of one document. |
| 2026-09-16 (S515 close) | 1 / 1 (universal shape; session key `9c854d7bccb75428`) | Useful ? / false positive ? / repeated 0 — the advisory fired to a Sonnet builder subagent editing `docs/DELIBERATION_BRIEFING_PAGE_PLAN.md` §2.1, not to the controller, and the subagent did not report it | Not recorded (the edit shipped as a table row; the reviewer later verified the claim in source) | No | No | Controller-level session: four Codex plan rounds plus a Sonnet/Opus build loop; the controller's own plan edits carried `[VERIFIED via file:line]` labels and drew no advisory. |
| 2026-09-19 (S523 close) | 1 / 1 (universal shape; session key `966249cee7dcca4a`) | Useful 1 / false positive 0 / repeated 0 — fired to the controller while drafting `docs/plans/DYNAMICS_EXPLORER_CHAT_SERVICE_EXTRACTION_PLAN_2026-09-18.md` before cited files had been opened | Query (the controller read the cited headers and marked the rest `[NOT-READ]` until read) | No | No | Controller-level session: plan drafting, three fresh-context plan reviews, Codex OAuth adversarial review, Sonnet/Opus stage loop; later plan edits carried `[VERIFIED via file:line]` labels and drew no advisory. |
| 2026-09-26 (S543 close) | 1 / 2 (call-path + universal shapes; session key `895a31e4ce1ff3ec`) | Useful ? / false positive ? / repeated 0 — the event fired once, early on 2026-09-25 PT, while the controller was writing a Codex-round record into `docs/plans/TEST_REQUEST_FACTORY_DESIGN_2026-09-19.md`; the controller did not act on it specifically (the record's call-path claims were already labeled from file:line reads made minutes earlier) | Not acted on (claims already labeled) | No | No | Controller-level session: two slices merged (PR #337, #341, #342), three Codex adversarial rounds plus an owner-directed reviewer-differs-from-author loop (four rounds to approve), a live proof; later design-doc records carried `[VERIFIED …]` labels from the same session's reads and drew no further advisory. |
| 2026-09-27 (S545 close) | 0 recorded events (session key `3e5693fad32e1f70`) | n/a | n/a | No | No | Zero-recorded session with heavy plan/design-doc editing (new Factory production plan, design-doc decisions, wiki). The separate scope/quantity and design-doc-assertion guards fired on several plan and wiki writes. They were resolved by labelling claims `[VERIFIED]`/`[ASSUMED]` and narrowing one flow-count claim to its denominator (0 of 0 visible). |
| 2026-09-28 (S547 close) | 1 / 2 (universal shape; session key `2fa116202c191e6a`) | Useful 1 / false positive 0 / repeated 0 — fired while the controller wrote revision 2 of `docs/plans/TEST_REQUEST_FACTORY_CAST_AND_STATUS_PLAN_2026-09-28.md`, on two "only/none" claims about app-wide readers and binders | Query (a repo-wide complement search confirmed one claim and let it stay `[VERIFIED]` with the query named) + `[ASSUMED]` (the other narrowed) | No | No | Controller-level session: three PRs merged (#352, #354, #355), two production clone runs, four read-only probe sections, three Codex rounds. The scope/quantity and design-doc-assertion guards also fired on plan writes and were resolved with line-local `[DERIVED-FROM]` markers. |
| 2026-09-29 (S549 close) | 2 / 2 (universal shape; session key `de918dd0c5d68beb`) | Useful 0 / false positive 0 / repeated 1 — both fired on `docs/plans/TEST_REQUEST_FACTORY_CAST_AND_STATUS_PLAN_2026-09-28.md` edits (a contact-roles restatement and the Potential Reviewer probe record); the controller did not act on them specifically, as each claim already named its evidence source | Not acted (evidence already cited) | No | No | Controller-level session: PR #357 merged, first cast-bound production clone, three owner-authorized read-only probes, seven Codex rounds across two plans. Advisories on the liaison plan written in a `.claude/worktrees/` checkout did not appear in this report. The scope/quantity guard blocked one cast-plan edit on a pre-existing line-38 `[ASSUMED]`, resolved by moving that sentence to its own sub-bullet unchanged. |
| 2026-09-29 (S551 close) | 0 recorded events (session key `938954e83cf232ca`) | n/a | n/a | No | No | Zero-recorded session with repeated plan edits (`docs/plans/SCHEDULED_EMAIL_READDRESS_PLAN_2026-09-29.md` r1–r5). The separate scope/quantity and design-doc-assertion guards fired on plan writes; they were resolved by adding `[VERIFIED via file:line]` labels read that session and marking owner statements as owner reports. |
| 2026-10-01 (S561 close) | 10 / 68 (universal shape; session key `8d1e9fcc0a7674a3`; one document, `docs/plans/TEST_REQUEST_FACTORY_ADMIN_FORM_PLAN_2026-10-01.md`) | Useful 1 / false positive 0 / repeated 1 — the controller saw one advisory (two identical instances) on its own edit of the plan's owner-recovery rule, an "applies only to" claim about which journal states a ledger method accepts; the remaining instances fired on plan writes by a Fable subagent and two Codex-rescue runs and reached their transcripts, not the controller's | Query + narrow (the controller read the method's own state filter, cited it as the enumeration, and narrowed the sentence to that filter) | No | No | Controller-level session: plan authored by a Fable subagent, revised through three Codex plan rounds plus two Fable reviews, `/contract-reconcile` (seven named changes), then slice 1 built by Sonnet, reviewed by Opus, Fable and two Codex rounds, merged as PR #395. The scope/quantity guard blocked one controller edit on a pre-existing blanket `[ASSUMED]` line a rescue run had added at the top of the plan; resolved by deleting that boilerplate line. The design-doc-assertion guard's advisory text appeared on every plan write and was satisfied by `[VERIFIED via file:line]` labels read that session. |
| 2026-10-05 (S576 close) | 1 / 1 (universal shape; session key `7acfff59acf46194`; one document, `docs/plans/SITE_VISIT_SUMMARIES_AND_BOARD_SHARING_PLAN_2026-10-04.md`) | Useful 1 / false positive 0 / repeated 0 — fired to the controller on its §4.4 edit claiming the Staff Deliberations feed makes no SharePoint reads, labeled `[VERIFIED]` from a single region read | Query (the controller grepped the whole module for Graph/download/fetch calls, 0 hits, before keeping the claim) | No | No | Controller-level session: `/contract-reconcile` on Stages 2–3, then the Stage 2 build directly with three Codex adversarial rounds. The scope/quantity guard blocked one batch of plan edits on a pre-existing "exact field to be confirmed" line that §11 had already resolved; cleared by recording the resolution. The plan-named-source guard blocked one edit until the cited route file was opened. |
| 2026-10-06 (S579 close) | 0 recorded events (session key `dc909e60b5e3bce4`) | n/a | n/a | No | No | Zero-recorded session with plan edits (`docs/plans/STAFF_DELIBERATIONS_STATUS_CLARITY_PLAN_2026-10-04.md` run records; new `docs/plans/CYCLE_ROLLOVER_MINIMAL_CONFIGURATION_PLAN_2026-10-06.md`). The separate scope/quantity and design-doc-assertion guards fired on plan writes; the plan-named-source guard blocked one write until two cited files were read, which corrected a cosmetic-placeholder claim into a staff-maintained timeline setting. Resolved by reading cited files and labelling the seed inventory non-exhaustive. |
| 2026-10-06 (S580 close) | 0 recorded events (session key `31159faff595c42a`) | n/a | n/a | No | No | Zero-recorded session with plan edits (new `docs/plans/FINAL_WRITEUP_GROUP_REVIEW_HANDOFF_PLAN_2026-10-06.md` and its stage updates). The separate scope/quantity guard fired once on the new plan's write; resolved by running the complement grep over the final-writeup services and routes, which confirmed a negative built-state claim. |
| 2026-10-08 (S587 transcript-workstream close) | 6 / 39 (universal + count shapes; session key `32b9d3ff87f32d45`; two documents, `docs/plans/PAIRED_SUMMARIES_PLAN_2026-10-08.md` and `docs/plans/ZOOM_VIDEO_SHAREPOINT_COPY_PLAN_2026-10-08.md`) | Useful ? / false positive ? / repeated ? — all advisories fired to two Opus planning subagents writing the new plans, not to the controller, and neither subagent reported them | Not recorded (subagent-side) | No | No | Planning subagents. The plan-named-source guard reads the parent transcript, so it blocked subagent plan writes: one plan landed only after rewrites, the other was placed by the controller after it read the named source files. Owner deferred review of both plans. |
| 2026-10-09 (S590 close) | 0 recorded events (session key `e7ae84018b289927`) | n/a | n/a | No | No | Zero-recorded session with plan/design edits (new `docs/plans/STAGE4_VIDEO_SPLIT_PLAN_2026-10-09.md`; Stage 3b plan, Atlas and workflow-plan status reconciliation). The separate design-doc assertion and scope/quantity guards fired on several edits; each was resolved by source reads or greps (transcript-to-meeting link through `meeting_transcript_publications`, the Recording row's missing content hash, the never-written hash column) or by labelling `[ASSUMED]` (speaker-name revision chain). |
| 2026-10-10 (S591 close) | 0 recorded events (session key `7818e4289212791f`) | n/a | n/a | No | No | Zero-recorded controller session with plan/design edits (Stage 4 plan decisions 11-17; new `docs/plans/STAGE4_SANDBOX_PILOT_RESULTS_2026-10-09.md` and `docs/plans/ZOOM_ATTENDANCE_ATTRIBUTION_PLAN_2026-10-09.md`). The separate design-doc assertion and scope/quantity guards fired on plan writes; resolved by source reads (one read corrected the attendee-to-speaker matching rule to apply `zoomDisplayNames`) and by an owner-run shape-only Zoom report probe for the attendance facts. |
| 2026-10-11 (S593 close) | 0 recorded events (session key `5dfc155ea8991c62`) | n/a | n/a | No | No | Zero-recorded session with plan/design edits (Site Visit redesign plan §8.2 owner decisions 7-12, §9.6 build log, §10.1 desktop-check findings; design brief). The separate scope/quantity guard fired on a plan write naming three code sites; resolved by the grep enumeration already run (three matches). |
| 2026-10-11 (S595 close) | 1 / 3 (universal shape; session key `bc7b36ec02b0029c`; `docs/plans/STAFF_READER_AND_VIDEO_PLAN_2026-10-11.md`) | Useful 2 / false positive 1 / repeated 0 | Query 2 / ignored 1 | No | No | Fired on the first plan write. The CSP claim was confirmed by a repo-wide search outside docs/tests and the evidence recorded inline; the full-transcript integrity claim was later refuted by the Codex plan review (the helper can return a hashed PDF/DOCX) and the design changed to read the row's own TXT item; the staff-summary-reader claim was a single-function read already done, so no further query was needed. |
| 2026-10-13 (S601 close) | 1 / 1 (universal shape; session key `a40af810b2990204`; `docs/plans/DELIBERATION_SENTIMENT_PLAN_2026-10-13.md`) | Useful ? / false positive ? / repeated 0 | Not individually recorded (the session context was compacted before close) | No | No | Fired once on an early write of the new plan. The plan then went through a contract-reconcile review and a Codex plan review that amended the design before any build; whether this specific advisory changed a claim is not recoverable. |
| 2026-10-20 (S622 close) | 1 / 2 (universal shape; session key `9d358092caa5d1df`; `docs/plans/RESEARCH_INSTITUTION_AT_AWARD_BACKFILL_PLAN_2026-10-20.md`) | Useful 2 / false positive 0 / repeated 0 | Query 2 | No | No | Fired on a plan write recording production resolve results. Both universal claims were backed by an owner-run classification that enumerated the whole in-scope domain (every award in the denominator classified, complement classes counted); the evidence label already named that run. The separate design-doc assertion and scope/quantity guards also fired on plan/Atlas writes and were resolved by citing owner-run or owner-authorized production reads. |
| 2026-10-21 (S628 close, concurrent Claude Stage B session) | 1 / 1 (universal shape; session key `8faf53acef105700`; `docs/plans/RESEARCH_INSTITUTION_AT_AWARD_BACKFILL_PLAN_2026-10-20.md`) | Useful 0 / false positive 1 / repeated 0 | Ignored 1 (already enumerated) | No | No | Fired on a plan write recording a local proposal-PI vs Dynamics-PI comparison. The universal claim was already backed by enumerating every differing request against the resolve review output; the suggested `lib/dataverse` complement query did not fit a local-data claim. |
| 2026-10-23 (S635 close) | 6 / 10 (universal 7, count 3; session key `fb954a4609273901`; `docs/plans/RESEARCH_INSTITUTION_AT_AWARD_BACKFILL_PLAN_2026-10-20.md`) | Useful 0 / false positive 4 / repeated 6 | Ignored 10 (already enumerated) | No | No | Fired on plan writes recording workbook tallies, resolve-diff counts, probe results and apply/verify outcomes. Each count came from a script that enumerated its whole input (every workbook row, every resolve line, every plan operation), so no claim changed; repeated firings on the same document added no new obligation. |
| 2026-10-28 (S647 close) | 0 recorded events (session key `9d3ce97f506403a1`) | n/a | n/a | No | No | Zero-recorded session with plan edits (new `docs/plans/CYCLE_CALENDAR_DATAVERSE_PLAN_2026-10-28.md`; `docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md`; rollover plan). The separate scope/quantity, design-doc-assertion and plan-named-source guards fired on plan and Atlas writes; resolved by complement greps (no other runtime reader of `wmkf_grantcycle`), owner-run read-only probes, and a `[NOT-READ]` escape for a then-unbuilt adapter path. |
| 2026-10-29 (S648 close) | 1 / 2 (universal shape; session key `77c85ca295d49e75`; `docs/plans/CYCLE_DATES_CENTRALIZATION_PLAN_2026-10-29.md`) | Useful 2 / false positive 0 / repeated 0 | Query 2 | No | No | Fired on the plan's inventory of per-cycle human touches. Resolved by a complement grep (env names containing CYCLE/DEADLINE/MEETING/_DATE and cycle- or campaign-keyed setting names) recorded in the plan as a coverage check; it found no missed per-cycle setting. Other plan and Atlas writes this session drew the separate scope/quantity, design-doc-assertion and plan-named-source guards, resolved by reading the named sources and recheck markers. |
| 2026-10-29 (S649 Claude close) | 0 recorded events (session key `40cf7724568cddae`) | n/a | n/a | No | No | Zero-recorded session with plan edits (new `docs/plans/REVIEWER_INVITATION_CALENDAR_BUILD_PLAN_2026-10-29.md`; alignment log D47/D48; centralization and landing plans). The separate design-doc-assertion and scope/quantity guards fired on plan and Atlas writes; resolved by labelling delegated-trace provenance, re-reading the load-bearing sources (`[VERIFIED by read]`), and recording grep enumerations for the counts. |
| 2026-11-04 (S664 close) | 1 / 1 (universal shape; session key `5316dc433b860427`; `docs/plans/WORKBENCH_SINGLE_SUBMISSION_STRATEGY_BRIEF_2026-11-04.md`) | Useful 1 / false positive 0 / repeated 0 — fired on a `[VERIFIED]` label covering a delegated field inventory whose "no writer" absences were only partly re-checked | Narrow (the label now names the delegated inventory and lists exactly which absences were re-grepped; other rows marked as reported, not re-checked) | No | No | The separate design-doc-assertion and scope/quantity guards fired on plan writes (brief, new `docs/plans/J27_CYCLE_INFORMATION_PLAN_2026-11-04.md`); resolved by citing file:line read this session, narrowing an eTag-as-version claim, and replacing an invented format length with the source note. |
| 2026-11-09 (S671 close, Claude J27 cycle page) | 9 / 13 (universal shape; session key `9391903bc836f56b`; `docs/plans/J27_CYCLE_PAGE_REDESIGN_PLAN_2026-11-09.md`, `docs/plans/J27_CYCLE_PAGE_BUILD_PLAN_2026-11-09.md`) | Useful 3 / false positive 0 / repeated about 8 (the same labelled claims re-fired on later edits of the build plan); the redesign-plan advisories predate a context compaction and were not individually re-classified | Query 2 (complement search for other callers that build a list row's stage input; enumeration of the model's optional tasks) / Narrow 1 ("every open row is partial" became "never better than partial") / repeats not re-run | No | No | The separate design-doc-assertion, scope/quantity and plan-named-source guards fired on most plan writes; resolved by reading the named branch sources before citing them and by labelling second-review Codex findings as reported, not yet checked. |
| 2026-11-11 (S673 close, Claude J27 later-phase lists) | 1 / 1 (count shape; session key `8461060d880e3fca`; `docs/plans/J27_LATER_PHASE_LISTS_PLAN_2026-11-10.md`) | Useful 1 / false positive 0 / repeated 0 — fired on a `[VERIFIED]` claim that list rows set the four later-phase keys in one place, which rested on an earlier session's search | Resolved by running the disconfirming search (every assignment of those keys across lib, pages and shared, plus the list's single caller) and recording it in the label | No | No | Plan written, amended through three Codex reviews and built in the same session; the separate design-doc and scope guards also fired on plan writes and were answered with file citations. |
| 2026-11-13 (S675 close, Claude J27 production admission) | 0 / 0 (session key `eb20b58136b182b8`; `docs/plans/J27_WORKBENCH_PRODUCTION_ROLLOUT_2026-11-07.md`) | Useful 0 / false positive 0 / repeated 0 — no claim-evidence advisory fired | N/A | No | No | Rollout plan edited many times (applied steps, built design, rehearsal and change record); the design-doc assertion guard fired on plan writes and was answered with owner-run output, screenshots and `[ASSUMED]` labels; one unverified sandbox claim was narrowed after the fact. |
| 2026-11-14 (S676 close, Claude J27 steps C and D) | 1 / 2 (universal shape; session key `7bfb5bcdb884a589`; `docs/plans/J27_WORKBENCH_PRODUCTION_ROLLOUT_2026-11-07.md`) | Useful 1 / false positive 0 / repeated 1 (both claims were the same `[VERIFIED]` admission-scope statement) | Query 1 (complement search: every caller of the cycle-blind admission helper goes through the cycle-checked loader) | No | No | Fired on the step D change-record write. The claim held; no wording change needed. |
| 2026-11-18 (S681 close, Claude Recommendation to Chairs plan) | 1 / 1 (universal shape; session key `1d7947c32ea887e2`; `docs/plans/J27_CHAIRS_RECOMMENDATION_PRODUCTION_PLAN_2026-11-18.md`) | Useful 1 / false positive 0 / repeated 0 | Narrowed: the sandbox-only inventory now states the grep scope (patterns and directories) it enumerated instead of a bare `[VERIFIED]` heading | No | No | Fired on the first plan write. The plan-named-source guard also blocked that write until two cited files were opened. |
| 2026-11-28 (S698 close, Claude J27 Overview and keyword-suggestions plan) | 0 / 0 (session key `db91822a5c3295ae`; `docs/plans/KEYWORD_SUGGESTIONS_PLAN_2026-11-27.md`) | Useful 0 / false positive 0 / repeated 0 — no claim-evidence advisory fired | N/A | No | No | Plan written and revised through four Codex reviews (the fourth applied by Codex, reviewed by Claude against the cited source lines); new state claims carry file:line or `[ASSUMED]` labels. |
| 2026-12-02 (S707 close, Claude J27 triage meeting plan) | 0 / 0 (session key `c3d102f17c9a2d72`; `docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md`) | Useful 0 / false positive 0 / repeated 0 — no claim-evidence advisory fired | N/A | No | No | The design-doc assertion and scope guards fired on the plan write; answered by adding file:line labels for the Proposal Ranking refresh, Not Scored write and integrity-screen claims, and marking the row-selection reuse as to be confirmed. |
| 2026-12-03 (S711 close, Claude advisor emails plan) | 2 / 2 (universal shape; session key `d1b535d8e1bdb0cc`; `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md`) | Useful 1 / false positive 0 / repeated 1 (same migration-number claim on the rewrite) | Narrowed: the next-migration claim names the ref scope enumerated (every local and origin ref) and states that unpushed branches on the other Mac are not covered | No | No | The design-doc assertion and named-source guards also fired; answered by reading each cited file before the plan write |
| 2026-12-06 (S715 close, Claude J27 triage slice 2b decisions) | 0 / 0 (session key `417857812e196e44`; `docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md`) | Useful 0 / false positive 0 / repeated 0 — no claim-evidence advisory fired | N/A | No | No | The design-doc assertion and scope guards fired on the decisions write; answered by reading `j27-integrity-readiness.js` to confirm the Chairs-recommendation test-request gate's complement (Preview-only rehearsal ids), and labeling the decline-reason-with-Chairs-No question `[UNKNOWN]`. |
| 2026-12-07 (S716 close, Claude J27 triage slice 2b build) | 0 / 0 (session key `99b5b23a4109b208`; `docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md`) | Useful 0 / false positive 0 / repeated 0 — no claim-evidence advisory fired | N/A | No | No | Plan built into items 1–4 across five pull requests; merge-status claims were reconciled at close against the merge commits. |
| 2026-12-08 (S718 close, Claude Workbench phase-list UI plan) | 0 / 0 (session key `155a854dcffd5a8c`; `docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md`) | Useful 0 / false positive 0 / repeated 0 — no claim-evidence advisory fired | N/A | No | No | The named-source guard blocked the first write; answered by reading `j27-integrity-readiness.js`, `j27-read-model-inputs.js` and the cited `WorkbenchShell.js` / `dashboard-service.js` / `j27CycleRows.js` / `WorkbenchViewsNav.js` lines, then labeling the Production flag value `[ASSUMED]`. |
| 2026-12-08 (S719 close, Claude J27 PD ask model) | 12 / 45 claims (session key `630c68e3fc7a89c8`; `docs/plans/J27_PD_ASK_MODEL_2026-12-08.md`) | Useful: not individually classified — the advisories fired on a drafting subagent's edits, which the closing agent did not see; the doc carries `[VERIFIED via file:line]`, `[ASSUMED]` and `[NOT-READ]` labels in response | N/A | No | No | Two adversarial review rounds (Codex, Neon) checked the cited code independently. |
| 2026-12-09 (S720 close, Claude J27 PD ask model build plan) | 2 / 5 claims (session key `968e4ed331a5daec`; `docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md`) | Useful 3 / false positive 0 / repeated 2 — all universal-shape; two citation ranges narrowed and two claims reworded ("keeps only" to "keeps", "only display consumers" to "found display consumers only" with the review's corroboration) | Yes | No | No | The named-source guard blocked one write until both integrity routes were read; an advisor pass then found citations resting on the Codex report, and all were re-read before commit. |
| 2026-12-09 (S721 close, Claude J27 ask model PR 1–2, chip colour, discipline grouping, first-visit Overview) | 0 / 0 (session key `3b1c45cb65c328da`; `docs/plans/J27_REQUEST_FIRST_VISIT_OVERVIEW_PLAN_2026-12-09.md`, `J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md`, `WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md`) | Useful 0 / false positive 0 / repeated 0 — no claim-evidence advisory fired | N/A | No | No | The design-doc assertion guard fired on the first-visit plan; answered by grepping the other request-page link builders (cited in plan 2.6) and labeling the cycle size `[ASSUMED]`. |
| 2026-12-10 (S724 close, Claude Workbench J27 flow critique and first screen) | 0 / 0 (session key `b6d24632b0b41dc3`; `docs/plans/WORKBENCH_J27_FLOW_CRITIQUE_PLAN_2026-12-10.md`) | Useful 0 / false positive 0 / repeated 0 — no claim-evidence advisory fired | N/A | No | No | Plan claims cited file:line after reading the source; two Codex adversarial reviews checked the plan and PR #739 independently. |
| 2026-12-11 (S726 close, Claude Workbench Stage 3 build plan and four PRs) | 2 / 7 (all universal shape; session key `c7bf15e6d51a6574`; `docs/plans/WORKBENCH_STAGE3_DECISION_PANEL_BUILD_PLAN_2026-12-11.md`) | Not classifiable per claim: the events fired while writing plan revisions before a context compaction, and the closing context no longer holds which claims they named | Plan's state claims carry `[VERIFIED via …]` labels (for example the writer census by `rg -l`); per-claim resolution not recoverable | No | No | Later edits in the session (per-PR status, migration renumbering, step 26) fired no recorded advisory. |

Promotion remains pattern-specific, not detector-wide. A future blocking
proposal must identify the exact claim shape, include observed examples from at
least three normal sessions, show no known false positive for that shape, make
every remedy executable without owner interpretation, review every
`[ASSUMED]` resolution for avoidance, request no sensitive evidence, and add
fixtures for the observed syntax. Unobserved forms and all other claim shapes
must remain advisory. A new explicit owner decision and adversarial review are
required before implementation.

## Acceptance and stop rules

The pilot is complete when:

1. the canonical rule and fixture corpus exist;
2. the advisory detector passes its focused tests and relevant instruction /
   documentation gates;
3. observation results and limitations are recorded;
4. an explicit retire/advisory/narrow-block decision is documented; and
5. an independent adversarial review confirms that the implementation does not
   claim more enforcement than it provides.

Stop and ask the owner before:

- turning any detector into a blocker;
- changing cross-agent repository gates;
- consolidating or deleting memory entries;
- adding persistent transcript storage or evidence receipts;
- retaining live command output in durable artifacts; or
- expanding the work beyond claim-evidence verification.

Independent review remains required for high-risk plans. The pilot may reduce
avoidable review findings; it does not replace adversarial review.

## Parked application priority

`docs/REVIEWER_WORKFLOW_STABILIZATION_DIRECTIVE.md` remains canonical and
the pilot's documented stop decision has been reached. The owner inserted a
fresh Claude Fable challenge pass before implementation so the July 31
observations, authority boundaries, five proposed golden workflows, and phase
order are independently tested rather than accepted. Justin will decide
whether to retain, revise, or replace the proposed stabilization sequence after
reviewing Fable's findings.

Do not interpret this temporary reprioritization as evidence that the reviewer
regressions are resolved. They remain unresolved stabilization work whose
current observations, causal account, and proposed remedies are now assigned to
the Fable challenge pass.
