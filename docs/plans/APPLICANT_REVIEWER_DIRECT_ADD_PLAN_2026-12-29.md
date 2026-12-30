---
title: Show applicant-suggested reviewers as listed by the applicant, with Add to Invite as the main action
domain: reviewer-finder
kind: plan
status: in-progress
summary: "BUILT on branch codex/j27-reviewer-maintenance, unreleased and not yet seen in a browser: sections 3.1 to 3.3. Revision 3 after Neon and Codex plan reviews: one address sentence (Listed by the applicant) in Find and Invite, Add to Invite as the main action on applicant cards including cached unresolved ones, pilot table and wording clean-up. Adding without a search and search-on-request are deferred as a separate owner decision."
owner: product-engineering
related:
  - lib/services/workbench/promote-applicant-reviewer-service.js
  - lib/services/workbench/applicant-reviewers-service.js
  - lib/services/workbench/enrich-recommended-service.js
  - lib/utils/reviewer-invite.js
  - shared/components/reviewers/search/useApplicantReviewerEnrichment.js
  - shared/components/reviewers/search/ApplicantReviewerStatus.js
  - shared/components/reviewers/search/SearchResults.js
  - shared/components/reviewers/ReviewerInvitePanel.js
---

# Show applicant-suggested reviewers as listed by the applicant

Status on 2026-12-29, revision 3: the owner approved the build ("select one at
a time"), and sections 3.1 to 3.3 are built on the branch, unreleased and not yet
checked in a browser. Written after plan reviews by Antigravity
Neon and Codex (both: build the display change first, defer the rest). Section 4
remains deferred. Labels follow `CLAUDE.md` rule 1 and `.claude/rules/claim-evidence.md`.

## 1. Goal

A program director (PD) should be able to take a reviewer the applicant
suggested and put them in Invite in one action, using the name, institution and
address the applicant supplied. The owner's rules: verification is advise only;
PD time is the scarce thing; nobody needs a record of a check; a wrong address
is fixable.

## 2. What went wrong before

- Opening Find runs a paid name search on every applicant suggestion that has
  no valid cache [VERIFIED via
  `shared/components/reviewers/search/useApplicantReviewerEnrichment.js:107-117`].
  The search can match a namesake, and the card then asks the PD to confirm an
  identity the applicant already stated.
- A reviewer cannot be added until that search has written a roster row:
  promotion answers 422 `identity_verification_required` otherwise [VERIFIED
  via `lib/services/workbench/promote-applicant-reviewer-service.js:507-515`].
  Factory test reviewers already skip this through a server-built minimal row
  [VERIFIED via the same file, `:497-506`].
- An address with no recorded source reads "No recorded source for this
  address" and action `quick_check` [VERIFIED via
  `lib/utils/reviewer-invite.js:230`]. In J27, 2,554 of 2,653 applicant
  suggestions have a blank source, and in all 2,605 with a listed address the
  stored address equals the one the applicant listed [VERIFIED via the
  owner-approved read-only aggregate query of 2026-12-29]. Nothing on screen
  says the applicant supplied it.
- A "No profile matched" card built earlier on this branch reached at most the
  44 unresolved rows, and none without a paid re-search. It was reverted.

## 3. Design

The match between the applicant's listed address and the stored address
changes presentation only. It never grants a send-ready source or an identity
confirmation, and nothing new is stored.

### 3.1 One sentence, produced in one place

`emailConfidence` (`lib/utils/reviewer-invite.js:164`) already describes every
address. It takes an optional `applicantListedEmail`. When the stored source is
blank and the stored address equals it (trimmed, lower-cased), the action stays
`quick_check` and the reason becomes:

> Listed by the applicant. Not independently checked.

The value comes from `applicantListedFromSuggestionRow`, applicant
recommendations only, early stages only [VERIFIED via
`lib/services/workbench/applicant-reviewers-service.js:66-90`]. The suggestion's
address field is rewritten only if a reviewer supplies contact edits when
accepting or declining [REPORTED by Codex and Neon,
`lib/dataverse/adapters/reviewer-suggestion.js:2271-2306`].

Screens:

- Find card and pre-search list: already carry the listed address, stored
  address and source. The list stops printing the internal code `quick_check`
  (`ApplicantReviewerStatus.js:142`).
- Invite list: `my-candidates-service.js:263-267` returns only an action
  [REPORTED by both reviewers]; it also returns the reason, and
  `ReviewerInvitePanel.js:848` shows it in place of its fixed text.
- Invitation window: already receives the full confidence; show the sentence
  once, not wrapped in "Not checked (…)" (`InviteEmailModal.js:99-109`).
- A stronger warning only for a personal mailbox or a pending address conflict.

### 3.2 Add to Invite as the main action on applicant cards

For a savable applicant card whose address is listed-by-applicant as above,
with no address conflict and no hand-typed address:

- `getCandidateCardStatus` chooses "Add to Invite" as the main action, for
  probable, confirmed and unresolved cards alike. This is what changes the two
  J27 cards, with no re-search.
- On an unresolved card the identity decision is unchanged, so namesake papers,
  metrics and profile links stay hidden and nothing of the namesake's is
  written. "Confirm identity" remains as a secondary action, and the search's
  notes sit collapsed under "What the search found".
- These cards go in the existing "Ready to add to Invite" group; no new
  section. They stop counting toward "could not be confirmed".
- "Select all ready" does not include them; they are ticked one at a time
  (owner, 2026-12-29: "Mostly we only invite one or two").

As built: card status `listed_by_applicant` in `getCandidateCardStatus`
(`shared/components/reviewers/reviewer-search-logic.js`); the applicant-listed
address is read for the email paths by `lib/utils/applicant-listed-email.js`;
the Invite list receives a wording-only flag `addressListedByApplicant`.
The Invite list wording for that flag is tested in the panel; the service setting the flag is not.

### 3.3 Clean-up

- Pilot table: `ready` drives both the Save control and the "Needs review"
  filter (`SearchResults.js:483-487,526,546`). Use `isCandidateSavable` for the
  tick box and Save; keep a separate review classification for the filter.
- Remove wording that says something must be resolved "before they can be
  added to Invite" (`SearchResults.js`, `CandidateCard.js`,
  `reviewer-search-logic.js`).

## 4. Deferred: a separate owner decision later

Adding with no search, and running the search only on request. Both reviewers
advised against bundling them:

- once a reviewer is added they count as handled, and the search skips handled
  reviewers, so a PD who adds first could never look them up [REPORTED by
  Codex, `shared/utils/reviewer-engagement.js:22-32`,
  `enrich-recommended-service.js:563-577`];
- the pilot view requests evidence for every applicant suggestion and gets an
  error for unsearched ones; there is no button to start a search from idle;
  the pre-search Add button is Factory-only [REPORTED by both];
- without the search a PD loses papers, coauthor conflict flags, the
  same-institution flag and the deceased check.

Also not in scope: same-institution screening at promotion; how the search
accepts a match; address-source values on the shared record; new concurrency
guards.

## 5. Build order

1. Sentence in `emailConfidence`; Add to Invite as the main action; grouping
   and counts; pilot table controls; wording (3.1 Find parts, 3.2, 3.3). Tests
   on probable, unresolved-cached and conflict cards.
2. The same sentence in the Invite list and invitation window.
3. Owner check in a browser on a Preview with the two J27 cards; docs
   reconciled.

Each step: scoped tests and gates, one review, a local commit. Nothing reaches
`main` without the owner's explicit go.

## 6. Risks

- An applicant typo or out-of-date address: the invitation bounces or goes
  unanswered. Fixable by the PD.
- A PD adds an unresolved applicant reviewer without reading the collapsed
  search notes. Accepted under advise-only; the applicant identified them.
- Two descriptions of one reviewer if a screen is missed. One function and a
  test per screen are the control.
