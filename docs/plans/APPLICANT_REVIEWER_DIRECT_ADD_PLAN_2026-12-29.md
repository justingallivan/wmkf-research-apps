---
title: Use applicant-suggested reviewers as the applicant listed them, and search only on request
domain: reviewer-finder
kind: plan
status: proposed
summary: "PROPOSED, not built, not approved to build. Let a PD add an applicant-suggested reviewer to Invite from the applicant's own details with no search; run the publication search only when asked; show one plain address status in Find and Invite; fix the pilot table and leftover blocking wording. Replaces the reverted no-profile card."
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

# Use applicant-suggested reviewers as listed; search only on request

Status: PROPOSED on 2026-12-29. Nothing here is built. The owner agreed to a
plan being written; the build, and step 2 in particular, still need his
approval. Labels follow `CLAUDE.md` rule 1 and `.claude/rules/claim-evidence.md`.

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

### 3.1 One address status: "Listed by the applicant"

A pure helper decides this from data the server already reads: the suggestion
row's applicant-listed address, available only while the suggestion is at an
early stage (`applicantListedFromSuggestionRow`, stages none, selected,
invited) [VERIFIED via `lib/services/workbench/applicant-reviewers-service.js:66-90`],
equals the linked person's stored address after trimming and lower-casing, and
the stored source is blank. Later stages overwrite that suggestion field
[ASSUMED from the helper's stage limit and its comment; writers not traced], so
the label is shown only at those stages. Nothing is stored.

When true, every screen shows the same words in place of "No recorded source":

> Listed by the applicant. Not independently checked.

- Find: the card's main action is "Add to Invite". No "Check email" chip, no
  "Verify address" as the main action. Verify stays available as a secondary
  action.
- Invite list and invitation window: the same sentence replaces "Saved, address
  not checked" and "Not checked (No recorded source for this address)".
- A stronger warning only for a personal mailbox (the existing personal-domain
  list in `InviteEmailModal.js`) or a pending address conflict, which keeps
  today's refusal.
- The address source on the shared person record is not changed.

OPEN QUESTION 1 (owner): do these reviewers count as "ready" (listed under
"Ready to add to Invite" and included in "Select all ready"), or do they sit in
their own group that must be ticked one at a time?

This applies to all three card states, including cards already cached:

| State of the card | Today | Proposed |
|---|---|---|
| Never searched | no card; a list row | list row with "Add to Invite" |
| Searched, probable or confirmed | "Check email" when the source is blank | "Listed by the applicant…", Add to Invite; papers and conflict flags as today |
| Searched, unresolved (the two J27 examples) | "Confirm identity", namesake notes | "Listed by the applicant…", Add to Invite; namesake notes collapsed under "What the search found"; "Confirm identity" becomes a secondary action |

The third row needs no new stored field and no re-search: it depends only on
the address comparison above. It does not apply when the address conflicts or
was typed by hand.

### 3.2 Add without a search

Promotion builds the minimal roster row on the server for any applicant
suggestion with no roster row, from the freshly read suggestion and person
(name, address, institution, applicant-recommended), the way it already does
for Factory test reviewers. The `identity_verification_required` refusal for a
missing row goes away. Every other refusal stays: address conflict, applicant
exclusion, inactive or duplicate record, no address, already engaged. Every
promotion passes the request-and-person pair to the selection write (already
done on this branch).

The pre-search list (`ApplicantReviewerStatus.js`) gets an "Add to Invite"
button per reviewer, using the existing promote route.

### 3.3 Search only on request

The automatic search on opening Find is removed. A button, "Look up
publications and conflicts", runs today's search for the applicant suggestions
on that proposal. Existing cached results still display.

What a PD no longer gets unless they press it [VERIFIED via
`lib/services/workbench/enrich-recommended-service.js`]:

- papers and a publication profile;
- coauthor conflict flags;
- the same-institution flag on the card, which today is computed during the
  search (`:865`) and refuses the add when set. With no search there is no
  flag and no refusal. The owner's position (2026-12-29): applicants listing
  someone at the PI's institution is "not a huge risk in practice";
- the deceased check (`:966-983`), which comes from the search.

OPEN QUESTION 2 (owner): accept that these four appear only on request?

### 3.4 Clean-up

- Pilot table: a row gets its tick box and Save button only when
  `isCandidateSelectable` is true [VERIFIED via
  `shared/components/reviewers/search/SearchResults.js:483,526,546`]; under
  advise-only it should use `isCandidateSavable`.
- Remove wording that says a problem must be resolved "before they can be added
  to Invite" (`SearchResults.js`, `CandidateCard.js`).
- `ApplicantReviewerStatus.js:142` prints the internal code `quick_check`;
  replace with the sentence above or the existing plain labels.

## 4. Not in scope

Same-institution screening at promotion; changing how the search accepts a
match; address-source values on the shared record; concurrency guards beyond
the existing ETag writes and the request-and-person pair.

## 5. Build order

1. Status helper and wording in Find and Invite (3.1), with tests on the three
   card states, including a cached unresolved card.
2. Add without a search (3.2).
3. Search on request (3.3), only if the owner accepts open question 2.
4. Clean-up (3.4).
5. Owner check in a browser on a Preview with J27 data; docs reconciled.

Each step: scoped tests and gates, one review, a local commit. Nothing reaches
`main` without the owner's explicit go.

## 6. Risks

- An applicant typo or an out-of-date address: the invitation bounces or goes
  unanswered. Fixable by the PD.
- A reviewer who has died or shares the PI's institution is added because no
  search ran. The PD sees the applicant's listed institution on the row.
- Two descriptions of one reviewer if a screen is missed. The single helper and
  a test per screen are the control.
