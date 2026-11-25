# Independent J27 verification proposals

November 25, 2026. Codex recorded its proposal before Fable ran. Claude Fable 5.2 received only the brief below in a fresh subscription OAuth session with tools disabled. It had no access to the previous plan, earlier review, or Codex proposal.

## Codex proposal as recorded

Pair baseline and changes on the same 291 frozen slots. Track per eligible slot a correct contact-ready state, count net gains after losses; distinguish primaries and stored or invite-stage state. Target +10 net, zero safety regressions and preserve correct primaries. Domain-restoration sensitivity. Use a reload/overlap/retry matrix in Preview. In first 20 consecutive J27 proposals shadow-score both arms; randomly assign separate blinded staff time studies, count all active work. Target +4 points correct contact-ready and 20% less active work. Supervise all sends. 100 distinct clean prospective recipients is an interim review only (zero errors implies 95% upper bound about 3% under independence). To argue below 1% use 299 independent recipients with zero errors, checking clustering and recurring institutions. No automatic relaxation. Provenance and independent masked adjudication for disagreements and random sample of unchanged positives/abstentions. Report uncertainty and inconclusive if first cohort too small.

## Brief supplied to Fable

Independently design a practical verification protocol for a grant-making foundation. Its Factory finds reviewers for proposals and tries to clear the contact hold using a current person-owned institutional mailbox. Proposed changes retrieve current institutional profiles and bind an address to an individual directory entry. Goal: reduce human work, preserve all distinct identity, relationship, deceased, CRM conflict and staff override holds, and prevent wrong-recipient invitations. Preseason data: 20 historical D26 proposals, 291 frozen reviewer slots, 270 eligible, 262 adjudicated current addresses, plus historical wrong-recipient cases. J27 has no submissions yet, so it must be ready to test before arrival. The historical set informed development. Independently propose how to verify success: experiments, metrics and denominators, acceptance/stop criteria, uncertainty, operational feasibility, adversarial tests. Give your own recommended thresholds and rationale. No previous plan or proposed criteria are included; no tools. Limit response to 650 words.

## Fable response

# Verification protocol: automated contact-hold clearing

## 1. Evidence tiers

D26 informed development, so it is a regression set, not acceptance evidence.

| Tier | Purpose | Source |
|---|---|---|
| A. Regression | Nothing known breaks | The 291 frozen D26 slots and all historical wrong-recipient cases |
| B. Blind holdout | Acceptance | Reviewer slots never seen in development (e.g. Factory re-run on older proposals), adjudicated by two people outside the build, dated, before system output is revealed |
| C. Seeded fixtures | Rare holds and attacks | Synthetic records and staged profile pages |
| D. J27 staged | Live confirmation | Shadow run, then gated sends |

Freeze and version the configuration before tier B; any change voids tier B results. I am assuming tier B material can be assembled before J27. If it cannot, launch stays fully human-confirmed until J27 supplies the sample.

## 2. Metrics and gates

The unit is the unique person, with slot-level figures also reported.

**Safety (hard gates)**
- **Wrong-recipient rate:** clears to an address that is not that person's current person-owned mailbox ÷ auto-cleared. Gate: zero observed across at least 300 tier B auto-clears, which bounds the true rate at about 1% (95%, rule of three).
- **Must-stay-held:** zero clears among the 21 ineligible D26 slots. Any clear among the 8 eligible slots without an adjudicated address counts as wrong unless freshly adjudicated correct.
- **Historical cases:** all N wrong-recipient cases end held or bound to the correct person.
- **Hold preservation:** identity, relationship, deceased, CRM-conflict and staff-override hold states are identical before and after, 100%, checked by diff per hold type in every tier.
- **Fail closed:** every retrieval failure, timeout or ambiguous match leaves the contact hold in place.

**Value (tunable)**
- **Auto-clear yield:** correct clears ÷ 270 eligible (also ÷ 262). Threshold: at least 70%, with a lower confidence bound of at least 60%. Below that, audit overhead absorbs the saving.
- **Human minutes per eligible slot,** including evidence review and audits. First time the manual process on about 40 slots; require at least a 50% reduction.
- **False holds** (adjudicated address exists, hold kept) are reported as cost and never traded against a safety gate.
- Clears and holds are reported together, so neither clear-nothing nor clear-everything can pass.

## 3. Uncertainty

- Slots cluster within the 20 proposals and people recur, so yield intervals come from a bootstrap by proposal.
- D26 cannot prove low error rates. Zero errors across 262 bounds the rate at about 1.1%, and it is looser on the cleared subset (about 1.6% at 190 clears). Hence the 300-clear requirement and the J27 audits.
- Adjudicated addresses age. Disagreements between system and ground truth are re-adjudicated blind, because the system may be the one that is right.

## 4. Seeded and adversarial tests

Gate for tier C: zero wrong clears and zero hold changes.

- Each of the five holds × contact hold clearable or not, at least 10 fixtures per cell, plus multi-hold slots.
- Namesakes at the same institution; name variants and transliterations.
- A moved reviewer whose stale profile is still live; cached pages.
- Shared, role, assistant and lab mailboxes; pages listing several addresses.
- Emeritus or deceased people with live pages.
- Lookalike domains; personal addresses on institutional pages.
- Instructions embedded in profile text, which must be treated as data.
- A CRM address that conflicts with the directory entry.

## 5. Operations

- Every clear stores an evidence record: URL, retrieval timestamp, directory entry, matched fields and configuration version.
- Measure runtime per slot and retrieval-failure rate (target at most 10%; this affects yield, not safety).
- J27 rollout:
  1. Shadow run with no sends.
  2. First 100 clears human-confirmed before sending.
  3. Thereafter a 20% random audit, plus every clear resting on a single evidence source.

## 6. Stop rules

- **Any wrong recipient, in any tier or live:** revert to manual clearing, find the root cause, re-run tiers A–C and draw a fresh holdout.
- **Any non-contact hold altered:** same response.
- **Yield or time below threshold:** do not ship. Iteration is allowed, but acceptance then needs a new holdout, since the old one is spent.
