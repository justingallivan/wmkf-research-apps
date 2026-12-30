---
title: Confirm an applicant-listed reviewer address against free public records
domain: reviewer-finder
kind: plan
status: shipped
summary: "RELEASED to Production 2026-12-30 (#797); the owner viewed the Find note on Preview, the Invite list and invitation window rest on unit tests only: a display-only note in Find and the Invite list saying an applicant-listed reviewer address is that reviewer's corresponding-author address on N papers (free Europe PMC lookup, nothing stored, no change to actions or send rules). In the invitation window such an address is left out of the \"have not been checked\" advisory (owner decision 2026-12-30). NSF awards deferred; OpenAlex and INSPIRE cut. Measured on a 100-address J27 sample; owner hand check of 20 passed 2026-12-29."
owner: product-engineering
related:
  - docs/plans/APPLICANT_REVIEWER_DIRECT_ADD_PLAN_2026-12-29.md
  - lib/services/contact-enrichment/scholarly-email.js
  - lib/services/contact-enrichment/tiers.js
  - lib/services/workbench/enrich-recommended-service.js
  - lib/dataverse/adapters/researcher.js
  - lib/utils/reviewer-invite.js
  - shared/components/reviewers/search/useApplicantReviewerEnrichment.js
---

# Confirm an applicant-listed reviewer address against free public records

Status on 2026-12-30: Released to Production on 2026-12-30 (pull request #797, merge `17654082a`).
The owner viewed the Find note on a branch Preview and waived a further manual
check; the Invite list and invitation window changes have unit tests only. Reviewed as a plan by Codex and Antigravity Neon
(both "ready with named changes", section 9). The owner approved the
display-only note and passed the hand check in section 6. Labels follow
`CLAUDE.md` rule 1 and `.claude/rules/claim-evidence.md`.

## 1. Goal

When an applicant suggests a reviewer and lists an address, the card says
"listed by the applicant, not independently checked". The owner asked whether
there is a reason not to check. This plan checks the address for free, with no
program director (PD) action, and says what was found. The owner's standing
rules apply: advise only, PD time first, no dependence on matching institution
names, no new paid searches.

## 2. The idea

Today's search starts from the reviewer's NAME and tries to work out which
person that is. It can land on a namesake. This lookup starts from the ADDRESS
the applicant gave, which is an exact string, and asks one question: does this
address appear on a public record that belongs to a person with this name?

## 3. Evidence (measured 2026-12-29)

Sample: 100 addresses drawn at random (fixed seed) from the 2,570 J27 applicant
suggestions that have a listed address, from the owner-approved read-only
aggregate query. Program split from a second owner-run read-only query: 52
Medical Research, 48 Science and Engineering. A redacted per-reviewer table and
the test scripts are local-only, not in the repository.

### 3.1 What each source proves

| Source | Query key | What a hit proves | Sent to the service |
|---|---|---|---|
| Europe PMC | exact address | Address sits in the affiliation of an author entry whose surname and first initial match the reviewer | the address |
| NSF Award Search | reviewer name | An NSF award lists this name as principal investigator with this exact address; dated | the name |
| OpenAlex full text | exact address | Address appears somewhere in the text of a paper that lists the reviewer as an author. No per-author attribution | the address |
| INSPIRE | exact address | An author profile carries this name and address (high-energy physics only) | the address |

### 3.2 Europe PMC, all 100

Loose test (address on a paper with the surname among the authors): 85.
Strict test (address attached to the reviewer's own author entry):

| Outcome | All | Medical | Science and Eng. |
|---|---|---|---|
| A: on 2+ of the reviewer's papers, one or more since 2023 | 65 | 42 | 23 |
| B: on 2+ of the reviewer's papers, none since 2023 | 7 | 3 | 4 |
| C: on 1 of the reviewer's papers | 10 | 3 | 7 |
| D: attached only to a different author | 2 | 2 | 0 |
| E: in papers, not attached to any author entry | 3 | 0 | 3 |
| F: not found | 13 | 2 | 11 |

- This table came from a script that merged PubMed and Europe PMC and matched
  loosely (surname containment, optional initial, address as a substring).
  Both reviewers objected. Section 3.2a is the corrected test and is the one
  the design rests on.
- Median 18 papers per tier-A reviewer.
- Shared addresses: for 7 tier-A reviewers the same address is also attached to
  a different author on other papers (the script hid same-paper sharing).
- What is on file today for the 65 tier-A reviewers: stored source blank for 62,
  `manual` for 1, `scholarly_multi` for 2; identity status blank for 55,
  `probable` 8, `unresolved` 2.
- PubMed found nothing Europe PMC missed (84 against 87 on the loose test).
- Made-up addresses at real university domains returned nothing.

### 3.2a Corrected test: Europe PMC alone, exact matching

Europe PMC only; the address compared as a whole extracted address; surname
equal after normalising; first initial required and equal; papers de-duplicated
by DOI; recent means 2023 or later.

| Outcome | All | Medical | Science and Eng. |
|---|---|---|---|
| A: on 2+ of the reviewer's papers, one or more recent | 63 | 40 | 23 |
| B: on 2+ of the reviewer's papers, none recent | 7 | 3 | 4 |
| C: on 1 of the reviewer's papers | 11 | 4 | 7 |
| D: attached only to a different author | 3 | 3 | 0 |
| Not found, or not attached to any author entry | 16 | 2 | 14 |

- The same address also appears on a co-author's entry for 24 of the 63. This
  is the database copying an affiliation line, address included, onto
  co-authors in the same department, not people sharing an address: of 703
  papers, 657 carry it only on the reviewer's entry, 40 also on a co-author's
  (29 with identical affiliation text), and 6 only on another author's (3
  reviewers) [VERIFIED by fetching the 63 reviewers' paper records]. The name
  rule ignores the copies. Pairing each address with a different sampled
  reviewer's name matched 0 of 63.
- For 40 of the 100 the search returned more than the 25 most recent papers,
  so counts above 25 are floors.
- An invented address at a real university domain returned nothing. No lookup
  errors.

### 3.3 Other sources, run ONLY on the 25 Science and Engineering misses

| Source | Result on the 25 |
|---|---|
| NSF awards | Exact address on the reviewer's own award: 11 (8 dated 2020 or later, all 8 of them 2023 or later). Awards under a different address at the same mail domain: 3. Awards only at another domain: 3. No award under the name: 8. Six of the 25 addresses do not end in .edu or .gov (one of those is a personal mailbox) |
| OpenAlex full text | Address in text of a paper the reviewer co-authored: 13. On 2+ such papers with one since 2023: 5. Three of the 5 are not NSF hits |
| INSPIRE | Author profile with the address: 5; only 2 not already covered by NSF |

Science and Engineering, of 48: Europe PMC 23; plus NSF awards since 2020, 31;
plus OpenAlex strict, 34.

### 3.4 Limits of this evidence

- The 34 of 48 mixes three different standards of proof (table 3.1). It is not
  one number of one kind.
- NSF, OpenAlex and INSPIRE were not run on Medical Research reviewers or on
  the 65 already confirmed. Their stand-alone rates and overlap are unmeasured.
- Precision is unmeasured [ASSUMED high]: nobody has checked by hand that a
  confirmed address belongs to the right person. Name matching in the tests was
  surname (containment) plus first initial.
- One cycle, one sample; the program split rests on 52 and 48.
- OpenAlex cost [UNCERTAIN]: its documentation describes full-text search as
  metered beyond a free allowance; about 50 calls without a key succeeded. It
  must be confirmed free at our volume before it is used.

## 4. How the app works today

- A free publication-address search already exists. It searches Europe PMC and
  PubMed by author NAME over the last 3 years, accepts an address only from the
  matched author's own affiliation AND only when that affiliation text agrees
  with the reviewer's resolved institution, and counts distinct papers
  [VERIFIED via `lib/services/contact-enrichment/scholarly-email.js:1-19,212-250`].
- Two or more papers gives source `scholarly_multi`, which is a ready source;
  one gives `scholarly_single`, a quick-check source [VERIFIED via
  `lib/services/contact-enrichment/tiers.js:248-249`,
  `lib/utils/reviewer-invite.js:82-88`].
- That search is skipped without an identity anchor (an institution or ORCID)
  [VERIFIED via `lib/services/contact-enrichment/tiers.js:209-212`,
  `lib/services/contact-enrichment-service.js:259`].
- A person record with a blank stored source accepts a new source; a stored
  human-entered source (`manual`, `staff_verified`) is never upgraded by a
  machine; an upgrade requires the same address [VERIFIED via
  `lib/dataverse/adapters/researcher.js:295-329`].
- The applicant search does not write to the person record when identity needs
  review [VERIFIED via `lib/services/workbench/enrich-recommended-service.js:1097,1279`].
- Opening Find starts the paid name search for uncached applicant suggestions
  [VERIFIED via `shared/components/reviewers/search/useApplicantReviewerEnrichment.js:107-117`].
- The existing search requires a full forename match and reads addresses as
  whole tokens, and it filters every accepted paper by the 3-year window
  [VERIFIED by both reviewers at
  `lib/services/contact-enrichment/scholarly-email.js:115-202`].
- Filling a blank stored source is a fill-if-empty write that does not itself
  check the address is unchanged [VERIFIED by both reviewers at
  `lib/dataverse/adapters/researcher.js:285-329`].
- Writing `scholarly_multi` for these reviewers would make things worse
  [VERIFIED by both reviewers at
  `shared/components/reviewers/reviewer-search-logic.js:460-485` and
  `lib/utils/reviewer-invite.js:176-230`]: the Find card would lose the
  "Applicant-suggested / Add to Invite" state and, with a blank identity
  status, ask the PD to confirm identity; Invite would treat the address as
  ready and drop its notice; and neither could show a paper count or year.

## 5. Design (revision 2)

One display-only note. No stored source change, no change to card actions,
identity prompts, saving or send rules.

- For an applicant-suggested reviewer with a listed address, the server queries
  Europe PMC for the exact address and counts a paper only when the whole
  address is in the affiliation of an author entry with the same surname and
  first initial. (An ORCID cross-check was proposed here and is not built.)
- The note, in Find and in Invite, beside today's wording:
  - 2+ papers with one recent: "Corresponding author at this address on N
    papers, latest YEAR."
  - Older or single: no note (built 2026-12-29; the hand check covered only
    the stronger case).
  - Nothing found, lookup unavailable, or incomplete: no note. A failed lookup
    is never stored or shown as "not found".
- Owner, 2026-12-29: an address printed on a paper is the corresponding
  author's, so the note says so. It does not say "current": a recent move can
  leave an old address on recent papers.
- The note is never shown while an address conflict is pending or the stored
  source is `search_contested`.
- Nothing is stored. The lookup is one free request per reviewer, run when
  Find or Invite loads, and its answer is shown only for the address it was
  found for.
- The existing automatic search keeps running: it also supplies the coauthor
  check, the same-institution check and the deceased check.

### Where it runs (reviewers differ)

- Neon: inside the existing applicant search, after the reviewers are loaded
  and before paid contact lookup; no new endpoint.
- Codex: an independent server-side lookup when Find loads, so cached cards
  get it too and it does not depend on the search having run.
- Recommendation: Codex's, because most J27 cards are already cached and would
  otherwise never get the note. To settle at build time with
  `/contract-reconcile`.

### Deferred

- NSF awards by name with the address compared locally, shown as a dated
  "seen on" note. Worth doing for US physical scientists (section 3.3), after
  the Europe PMC note has run on real cards.
- Letting this evidence make an address ready, or skip paid contact lookups.
  Needs the owner to lift the threshold hold and a measured error rate.

### Cut

OpenAlex full text (3 extra reviewers in 100, no per-author attribution, cost
unverified), INSPIRE, and "their NSF awards use a different address" notes.
The wider reuse ideas of 2026-12-29 wait until the note has run on real cards.

## 6. Gate before build: hand check

The owner looks at 20 of the 63 tier-A reviewers, weighted toward the 3 with a
paper where only another author carries the address, short surnames and thin
evidence, and says for each whether the address is that person's. Twenty can expose a defect; it cannot prove a low error rate.

## 7. Owner decisions needed

1. Approve the display-only note as designed (both reviewers recommend
   display only; nothing becomes "ready").
2. Do the hand check in section 6, or name who will.

Decided 2026-12-29: decision 1 approved; the owner will do the hand check; the
note says nothing about other authors.

## 8. Risks

- An address counted for the wrong person. The wrong-name control found none in
  63; the hand check comes first.
- A stale address still on recent papers after a move.
- A relative or lab namesake with the same surname and initial at the same
  address.
- A lookup failure or a truncated result read as "nothing found".
- Service limits and terms of use; each lookup discloses a reviewer's address
  to a public database.
- The note makes no difference to what a PD does, in which case it should be
  removed, not extended.

## 9. Review record

Codex and Antigravity Neon reviewed revision 1 on 2026-12-29 with a redacted
per-reviewer table and the test scripts. Both: ready with named changes.
Applied: display only; per-request storage; no shared-record write; exact
address and name matching; Europe PMC measured alone (3.2a); corrected counts;
unavailable distinguished from not found; conflicts never masked; NSF
deferred; OpenAlex and INSPIRE cut; hand check as a gate. Not yet done: the
hand check; provider terms of use and rate limits [ASSUMED acceptable; the app
already queries Europe PMC by name].

## 10. What is built (2026-12-29)

- `lib/services/contact-enrichment/corresponding-author-address.js`: one exact
  phrase Europe PMC search. A paper counts when the whole address is in the
  affiliation of an author entry with the reviewer's surname and first initial
  and it is the only author entry on that paper carrying it. Returns found, none or
  unavailable.
- Why "no other author's entry": Europe PMC copies an affiliation line, address
  included, onto co-authors in the same department. With a name match alone, an
  applicant who listed a co-author's address for a reviewer in the same
  department would have been shown as confirmed. The stricter rule costs 1 of
  the 63: run on the 100 sample addresses the built rule shows a note for 62
  [VERIFIED by running it].
- `lib/services/workbench/applicant-address-evidence-service.js` and
  `GET /api/workbench/applicant-address-evidence?requestId=`: reads the
  request's applicant-recommended rows and looks up each listed address. The
  address comes from the row, never from the caller. Reviewers who have
  responded are skipped. Evidence is returned only at the bar the owner
  hand-checked: two or more papers, one within three years. Below it the
  wording stays as it is.
- Find card, for the "Applicant-suggested" card only: "ADDRESS — listed by the
  applicant. Corresponding author at this address on N papers, latest YEAR."
  replaces "not independently checked", and the "Automated lookup couldn't
  confirm a matching researcher" line is not shown. Status and actions are
  unchanged. Not shown beside a pending address conflict.
- Applicant status list in Find, and the Invite list: the same sentence.
- The evidence is passed beside the recommended list, not merged into it, so
  its arrival cannot restart the automatic search.
- Wording: a record longer than the 25 most recent papers reads "N or more"; a
  next-year issue date is shown as this year.
- Invitation window (owner decision 2026-12-30): an applicant-listed address
  with the note gets no advisory there. It is left out of the count and list
  under "N addresses have not been checked. They will still be sent.", and
  out of the per-draft warning (`addressAdvisory` in
  `shared/components/reviewers/InviteEmailModal.js`). In a batch of several,
  such a draft can therefore collapse into the summary like any checked
  address. Addresses without the note keep "Listed by the applicant, not
  independently checked". If the evidence has not loaded, the advisory shows.
- Limits on the lookup: 15 seconds for a request's whole batch, and it stops
  asking as soon as the service fails once.
- Codex reviewed the build on 2026-12-29. Applied: exactly one author entry
  may carry the address; one paper returned under overlapping identifiers
  counts once; the batch time limit. Not applied then: the invitation window
  wording (changed the next day, above), and a check that the full first name agrees: among the 63
  sampled reviewers, 4 have papers printing a different first name, and all 4
  are the same person under a variant spelling or nickname, so the check
  would have dropped real matches [VERIFIED on the saved paper records]. Also
  not applied: Codex advised against the words "corresponding author" because the
  database has no such label; the owner chose that wording ("If there's only
  one email address, it's the corresponding author"). Known limit: a different
  person with the same surname and first initial as the only carrier of the
  address would be counted.
- Not seen in a browser. Preview cannot write to Production, so the Invite
  list cannot be reached there for these reviewers.
