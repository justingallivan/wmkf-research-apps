---
title: Stop asking PDs to confirm the identity of applicant-suggested reviewers when a name search fails
domain: reviewer-finder
kind: plan
status: in-progress
summary: "Revision 4. BUILT on branch codex/j27-reviewer-maintenance, unreleased: the no-profile card for unresolved applicant-suggested reviewers, derived each load from server data, with an address recheck when added. PLANNED, not built: same-institution screening at promotion against the applicant-listed institution, and the stale address write fix. How search evidence is accepted is out of scope."
owner: product-engineering
related:
  - lib/services/workbench/enrich-recommended-service.js
  - lib/services/workbench/promote-applicant-reviewer-service.js
  - lib/services/workbench/applicant-reviewers-service.js
  - lib/services/workbench/reviewer-roster-service.js
  - lib/services/reviewer-institution-coi-screen.js
  - shared/utils/reviewer-roster-projection.js
  - shared/components/reviewers/reviewer-search-logic.js
---

# Stop asking PDs to confirm the identity of applicant-suggested reviewers when a name search fails

Status on 2026-12-29, revision 4, after a fourth Codex plan review. Sections
5.1 to 5.3 are built on the branch and unreleased; 5.4 and 5.5 are planned.
Labels follow `CLAUDE.md` rule 1 and `.claude/rules/claim-evidence.md`.

## 1. Problem

On J27 proposals, Find shows some applicant-suggested reviewers with "Confirm
identity" although the applicant named the person and gave an institution and
an address. Two observed cards [REPORTED by owner screenshots 2026-12-29,
Preview against read-only Production data]: a misspelt surname and a correctly
spelt name; in both the search returned namesakes elsewhere, and the card's
institution note compared two namesake affiliations with each other.

Owner decisions in force (2026-12-29,
`.claude-memory/project-reviewer-verification-is-advise-only.md`): verification
is advice, never a gate; still refused are an address conflict, a
same-institution conflict, a deceased reviewer and an applicant exclusion.

## 2. Evidence

J27 measurement [VERIFIED via owner-approved read-only Production query
2026-12-29, aggregate counts; script and raw rows are local scratch only]:
2,653 applicant suggestions on 533 of 638 J27 requests (35 are test entries).

| Measure | Count |
|---|---|
| Suggestion row has a listed email | 2,605 |
| Linked person's stored email equals the listed email | 2,605 of 2,605 |
| Linked person's email source is blank | 2,554 |
| Address is not a personal mailbox | 2,577 |
| Linked person has an identity status | 287 |
| ...probable or confirmed | 242 |
| ...unresolved or ambiguous | 45 |

Identity status sits on the shared person row, so some of the 287 may come
from earlier cycles.

Source facts:

1. Intake matches or creates the person row on the applicant's listed email and
   copies the listed email and institution to the suggestion row
   (`wmkf_revieweremail`, `wmkf_revieweraffiliation`) [REPORTED by Connor
   2026-11-20, `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md`; consistent with
   the 2,605 of 2,605 above].
2. Enrichment builds each applicant suggestion from the linked person row and
   does not read the suggestion row's listed email
   [VERIFIED via `lib/services/workbench/enrich-recommended-service.js:769-776`
   and a grep for `applicantListed` / `wmkf_revieweremail` in that file,
   `lib/services/contact-enrichment/` and `lib/services/reviewer-identity*`:
   0 hits].
3. A row whose identity the gate does not accept is returned with
   `needsIdentification: true`, `identityStatus: 'unresolved'`, no email, no
   papers, `hasInstitutionCOI: false`, `hasCoauthorCOI: false`, a `reasoning`
   sentence about the failed match, and optionally `institutionPresentation`
   [VERIFIED via `enrich-recommended-service.js:1357-1412`].
4. The card reads that row as needing identity confirmation through
   `projectReviewerContact` (`lib/utils/reviewer-vetted-email.js:108-132`) and
   `getCandidatePromotionDecision`
   (`shared/components/reviewers/reviewer-search-logic.js`) [VERIFIED].
5. The applicant-enrichment cache treats a row as complete only if it carries
   an identity status of confirmed, probable or unresolved (or is deceased or
   staff-confirmed) and, when Stage 2 presentation is enabled, a versioned
   `institutionPresentation` [VERIFIED via `reviewer-search-logic.js:1050-1082`].
6. Server-owned roster fields are stripped from client writes in
   `stripClientRosterAuthority` and restored from the stored row
   [VERIFIED via `lib/services/workbench/reviewer-roster-service.js:128-141,
   320-321` for `serverIdentityReviewReason`].
7. Promotion refuses a same-institution conflict only inside
   `if (!castPerson && reviewerInstitutionPhase2Enabled())`
   [VERIFIED via `promote-applicant-reviewer-service.js:551`; the
   `institution_coi*` codes at `:588-607` are the only ones in the file]. The
   switch is absent from `.env.local`, which evaluates as disabled
   [REPORTED by Codex, `reviewer-institution-evidence-attestation.js:41-43`];
   Production's value is unchecked.
8. Promotion already accepts an unresolved applicant row and uses the stored
   address without marking it verified (commit `9eb97438f`)
   [VERIFIED via `tests/unit/promote-applicant-reviewer-contact.test.js`].
9. The invitation draft classifies the stored address with
   `emailConfidence(person)`; a blank source reads as unchecked
   [VERIFIED via `render-emails-service.js:244`, `reviewer-invite.js:228`].

## 3. History on this branch

Two card-only "ready" rules (`fd854800a`, `7ccaff5e1`) were reverted in
`589de93c4` after a Codex adversarial review. Revisions 1 and 2 of this plan,
and a third design described to Codex, each tried to change how search evidence
is accepted for applicant reviewers; all three were judged "needs rework",
because evidence is aggregated by name in several places before any profile is
selected (verification, coauthor search, metrics, domains, eligibility).

## 4. Scope

In scope:

- The unresolved applicant-suggested card: no identity prompt.
- Same-institution screening against the applicant-listed institution.
- A stale address write in applicant promotion.

Out of scope, deliberately:

- How search results are accepted. Rows that resolve as probable or confirmed
  today are untouched, including the existing risk that such a match is a
  namesake. That needs measurement on adjudicated examples first.
- Address confidence tiers, `wmkf_emailsource` values, resolver thresholds.
- Intake. New paid searches.

## 5. Design

### 5.1 Why a row is unresolved (built)

Enrichment's unresolved branch records a display-only `identityOutcome` on the
row: `comparison_error` (the institution comparison could not finish; this
outranks the others), `not_evaluated` (no resolver verdict), `no_match` (a
verdict below probable), `institution_contradicted` (a probable match rejected
by a comparison decided this run), or `institution_flagged` (a concern carried
from verification with no decided comparison this run)
[VERIFIED via `lib/services/workbench/enrich-recommended-service.js`, the
`identityOutcome` field in the unresolved DTO]. It is carried by
`shared/utils/reviewer-roster-projection.js` through an allowlist of those five
values. It describes one search run; it grants nothing, and the row keeps
`identityStatus: 'unresolved'` and `needsIdentification: true`, so the cache
predicate and every unconfirmed-save safeguard are unchanged. Rows cached
before this change have no outcome and keep today's card until re-enriched.

### 5.2 Fresh address binding, never stored (built)

On every load, `ingestApplicantReviewers` sets
`applicantAddressBinding: { potentialReviewerId, email }` on a recommendation
when the applicant's listed email (from the suggestion row, at a stage where it
is still the applicant's) equals the freshly read linked person's stored
address, the person's status is `known`, and no address conflict is pending
[VERIFIED via `lib/services/workbench/applicant-reviewers-service.js`]. The
client joins it to cards by suggestion id and discards any copy a cached card
carries [VERIFIED via `useReviewerSearchProjection.js`]. Nothing about the
binding is persisted.

### 5.3 The no-profile card (built)

`isApplicantNoProfile` (`shared/components/reviewers/reviewer-search-logic.js`)
is true only when: the card is applicant-suggested and unresolved; its outcome
is `no_match` or `institution_contradicted`; the fresh binding matches the
card's linked person and address; and none of these is present: a server
identity or repair reason, a pending or unrecordable address conflict, a staff
verification demand, a contradicting found address, a hand-entered address, a
staff identity confirmation.

For such a card:

- Status `applicant_no_profile`: chip "No profile matched"; line "Listed by
  the applicant: <address>", with "(not otherwise checked)" unless the stored
  source already reads ready. The address confidence is not changed.
- Primary action "Add to Invite"; no "Confirm identity" action.
- Not rendered: the institution note, the stored reasoning text, the AkoyaGO
  match-key and institutions notes, scientific evidence. A fixed sentence says
  these are the applicant's details, no profile was matched, and coauthor
  conflicts were not checked.
- Its own list section, and its own count in the applicant status line; it no
  longer counts toward "see the Identity review section".
- Not "ready": excluded from "Select all ready"; ticked individually.
- The promotion decision is unchanged (`needs_identity_confirmation`), so the
  card's existing suppression of search-derived details stays on.

Adding sends `expectedAddress` (the bound address). Promotion refuses with 409
`reviewer_address_changed` if the address it would use differs, checked once
before any mutation and again on the re-read record immediately before
selection, on the planned address, the preflight read, the read that carries
the ETag for the address write, the post-write record and the read that
immediately precedes selection [VERIFIED via
`promote-applicant-reviewer-service.js`, `assertExpectedAddress` and
`plannedStoredEmail`; `tests/unit/promote-applicant-reviewer-contact.test.js`
changes the stored address on each of the first eight record reads, with and
without a saved verification, and fails against the pre-fix service].

Sections and counts follow the card's effective status, so a deceased or
same-institution reviewer is never listed in the no-profile section. In the
pilot comparison row, the evidence panel's "Verify identity and eligibility"
message is replaced by a no-profile sentence for these cards
(`shared/components/reviewers/FindScience.js`).

Every promotion now passes `expectedPair` to `selectIfUnengaged`, so the
selection refuses if the suggestion has been re-pointed to another request or
person.

Known residual window: the last person read and the selection write are
separate Dataverse operations on two tables, so an address corrected in the
moment between them is not detected. Closing it needs a single transactional
operation and is not planned here.

### 5.4 Same-institution screening against the listed institution

Promotion, for every real (non-Factory) applicant promotion and regardless of
the Phase 2 switch, before any mutation:

- builds a minimal candidate on the server from the applicant-asserted
  institution, the freshly read linked person's affiliation, and a manual
  affiliation edit if the request carries one; no roster-card evidence;
- screens it with `recomputeReviewerInstitutionCOI`, additional affiliations
  disabled, against the server PI institution context (`loadCoiContext`);
- refuses with the existing `institution_coi` response on a decided,
  non-exempt match; a "flagged" low-trust result does not refuse and is
  returned as a warning;
- when the PI institution context cannot be loaded, PI resolution failed, or
  the institution set is unusable, does not refuse: the add proceeds and the PD
  sees a note that the same-institution check did not run (owner decision
  2026-12-29: "note"). The note must reach the screen: the promotion client
  currently drops response fields other than `rosterFinalized`
  [REPORTED by Codex, `useReviewerPromotion.js:425-453`], for single and batch
  adds.
- decides precedence explicitly: a refusal outranks a flag outranks an
  exemption across the screened affiliations; the card's blocking flag is set
  only for a refusal.

The Phase 2 block keeps its own stricter behaviour when its switch is on.

Enrichment, for a marked row, runs the same minimal screen so the card shows
"Same institution as the PI" before the PD tries. It uses the asserted
institution only, never the discarded search affiliation.

### 5.5 Stale address write (planned, independent)

In `promote-applicant-reviewer-service.js`, every address write without a
receipt compares the normalized address, the source and the exact trust state
with the planning snapshot twice: before `writePromotedContact`, and again on
the same freshly read row whose ETag guards the address PATCH. On drift it
refuses and reports any non-email field already written.

## 6. Durable surfaces

| Surface | Change |
|---|---|
| Dataverse fields, migrations, routes | none |
| Roster row (Postgres `reviewer_find_roster` JSON) | one display-only field, `identityOutcome` (built) |
| Applicant reviewers response | `applicantAddressBinding` per recommendation (built) |
| Promotion request | optional `expectedAddress`; new 409 code `reviewer_address_changed` (built) |
| Promotion response | note when screening did not run or was flagged (planned) |
| Docs | reviewer docs and wiki reconciled with `/sweep` after build |

## 7. Build order

1. DONE on the branch: 5.1 to 5.3 with unit, service and screen tests.
2. Codex review of that code.
3. Same-institution screening (5.4): tests for switch off and on, asserted
   institution matching the PI with a blank or different linked affiliation,
   manual affiliation edit, flagged result, unavailable and failed PI context
   with the note visible, exemption, and refusal preceding every write.
4. Stale-write fix (5.5): concurrent address, source and trust changes; a
   competing update during `writePromotedContact`; combined manual edits.
5. Owner check on a Preview; docs reconciled.

Each step: scoped tests and gates, a Codex review, a local commit. Tier 1+
runtime work stays on the branch; nothing reaches `main` without the owner's
explicit go.

## 8. Open question for the owner

1. Is a Scholar name-search link enough on a "No profile matched" card? (The
   card currently offers the existing name-search link.)

Answered 2026-12-29: when the PI's institution cannot be looked up, the add
proceeds with a note.

## 9. Risks

- Step 3 adds a refusal the default configuration lacks today: a reviewer at
  the PI's institution will be refused at promotion. That is the intent.
- An applicant can list a wrong address or a wrong institution; the card says
  where they came from and that they are unchecked.
- Coauthor conflicts are not screened for marked rows. Today the unresolved row
  already reports `hasCoauthorCOI: false` (section 2, fact 3), so this is not a
  loss of screening, but the card now says so instead of staying silent.
- A matched (probable) row may still be a namesake; unchanged and out of scope.
- Production's Phase 2 switch value is unverified.
