---
title: J27 advisor emails sent from Share Proposals
domain: workbench
kind: plan
status: active
summary: "Replace Copy email on the Advisors to consult tab with an in-app, one-advisor-at-a-time review-and-send flow: the CSO checks and edits each advisor's recommended proposals, writes a message from a saved default, previews, and sends through Dynamics from her own mailbox. New proposals sit above earlier ones; the app records each send. One list replaces the test switch. Owner decision 22, Session 711."
canonical: false
cataloged: 2026-12-03
last_verified: 2026-12-03
owner: product-engineering
related:
  - docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md
  - lib/services/proposal-lists/advisor-link-service.js
  - lib/services/proposal-lists/list-link-service.js
  - lib/services/pre-site-visit/distribution/send.js
  - shared/components/proposal-lists/ProposalLists.js
  - shared/components/workbench/AdvisorPicks.js
---

# J27 advisor emails sent from Share Proposals

Status: **[PLANNED]**, owner-confirmed brief (Session 711, 2026-12-03). Not built.
Author: Claude. Reviewer: Codex (adversarial plan review, before build).
Parent plan: `docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md` (decisions 16–21,
"Advisor links"). This plan records **decision 22**, which supersedes decision 17 and the
Copy email half of decision 21 for advisor emails only. Board list links are unchanged.

State labels: `[VERIFIED via X]` was read in this session; `[PLANNED]` is intent;
`[ASSUMED]` is unconfirmed.

## Why

The owner, testing advisor links on Production (Session 711), could not follow the screens or the
process. A tick on 1003545 seemed to disappear: the Advisors tab's "Show test requests" view includes
only Factory test requests (`classifyTestRequestSnapshot(...).kind === 'synthetic'`,
`lib/services/proposal-lists/list-link-service.js` `getAdvisorPickCollation`) [VERIFIED via source], and
1003545 is not one [ASSUMED from the tab's "2 ticks not shown: not on test requests"; not read from
Dataverse], so its ticks were hidden behind that count. Copy and paste also gave the CSO no record of who
had been emailed. Owner: "This is too confusing... I don't understand the screens and I don't understand
the workflow."

## Owner decisions (decision 22, 2026-12-03, Session 711)

1. **Roles stay split.** Program directors (any staff with Workbench access) tick advisors on a
   proposal; the CSO sends. `/proposal-lists` stays open to all Workbench staff (decision 19).
2. **The app sends the email.** No copy and paste. The CSO reviews one advisor at a time, can add or
   remove proposals, writes her message, previews, and sends through Dynamics from her own mailbox.
   The CSO can send through Dynamics from the app (proven in the D26 review cycle) [VERIFIED via owner
   statement, Session 711].
3. **Removing a proposal in the review removes the tick** (the PD's recommendation) and so stops any
   link already sent for it. Adding one creates a tick by the CSO.
4. **Institution is included** in each proposal entry (reverses the Session 709 number-and-title-only
   choice). The layout may change later to the CSO's preference.
5. **Follow-up emails:** proposals not yet sent to that advisor appear in a top section clearly marked
   as new; proposals sent earlier are repeated below, for reference.
6. **The message starts from a saved default she edits**, saved for next time.
7. **The app records each send**, so the tab knows who is up to date.
8. **One list, no test switch.** Factory test requests carry a TEST label. A send that contains test
   proposals goes only to the signed-in staff member. Real and test proposals never share an email.

## The flow [PLANNED]

### Advisors to consult tab (`ProposalLists.js`, `AdvisorPickCollation`)

- A three-step strip at the top states the process:
  1. Program directors tick who should read each proposal.
  2. You review each person's proposals and send them an email from here.
  3. Each link opens one proposal until the Board meeting, and stops early if the proposal is removed.
- Two groups: **Needs an email** (an advisor with at least one ticked proposal not in a sent email)
  and **Up to date**. Each row: name, role, count of new proposals, date of the last email, and
  **Review and send**.
- The "Show test requests" link, the amber test banner on this tab, and the `picksHidden` line go. Test
  proposals appear inline with a TEST label. A proposal whose kind cannot be decided (classifier
  `anomaly`/`unknown`) appears with a note ("Cannot tell whether this is a test request, so it cannot
  be sent") and is never sendable.
- **Switch off links** stays per advisor as a secondary action, with today's confirmation.
- "Links still open for people not listed above" stays.
- The Board lists tab keeps its own test switch; only the Advisors tab loses it.

### Review and send (one advisor, a panel or page from the row)

- **Proposals**, two parts: **New** (ticked, not in any sent email to this advisor for the current
  pick) and **Already sent** (with the send date). Each: number, title, institution, recommended by.
  Each has **Remove**, confirmed with: "This also removes [PD name]'s recommendation, and the link
  stops opening." Remove calls the existing untick (`setAdvisorPick(..., false)` → `setPick`, which
  deletes the pick and revokes that advisor's live links to the proposal in one statement,
  `lib/services/proposal-lists/list-store.js` `setPick`) [VERIFIED via source].
- **Add a proposal**: a picker of the cycle's requests; adding creates a tick by the CSO.
- **Message**: subject and body from her saved default, editable, with **Save as my default**.
- **Preview**: the exact email (To, From, Subject, body with the proposal block) before sending.
- **Send** with a confirm step, as on the awardee invitation and Pre-Site distribution.
- **Test proposals**: if the advisor has only test proposals, the button reads
  **"Send test email to me"**. If they have both, the test proposals form a separate send with that
  label; the real send never includes them.

### Tick panel (`AdvisorPicks.js`)

- Intro: "Tick who should read this proposal. The CSO emails them from Share Proposals; ticking
  contacts no one." Link: "Open in Share Proposals".
- Beside each ticked name, one status: **Waiting for the CSO** or **Emailed [date]**.
- Unticking a name whose email has gone out asks first: "Their link to this proposal stops working."

## Email content [PLANNED]

- Subject and opening message: hers (saved default, edited).
- Proposal block, appended by the app after her message and before the signature:
  - "New proposals" heading, each entry: request number, title, institution, link. On a first email,
    where every proposal is new, a single "Proposals" heading.
  - "Proposals sent earlier, for reference", same entry shape, current links.
  - A proposal with no staff version yet: see Open question 1.
- Signature: the sender's, from the existing helpers in `lib/services/email-signature.js`
  (`resolveSignatureForProfile`, `resolveSignatureForRequest`, `appendSignatureBlock`) [VERIFIED via
  source: exports exist; which resolver fits a multi-proposal email is decided at build].
- Body rendering: plain text through `renderPlainTextEmailHtml`
  (`lib/external/plain-text-email-html.js`) [VERIFIED via source: export exists].

## Data [PLANNED]

### Saved default message (no migration)

Follow `lib/services/pre-site-visit/distribution-personalization.js` [VERIFIED via source]: a personal
template in Dataverse user preferences (`lib/dataverse/adapters/user-preference.js`, entity set
`wmkf_appuserpreferences`; a new key in `PREFERENCE_KEYS` from
`shared/config/reviewerFinderPreferences.js`) over a shared default read with `getSettingStrict` from
`wmkf_appsystemsettings` (proposed keys `email.advisor_proposals.subject` / `.body`) over a built-in seed.

### Send record (migration 118)

No migration file numbered 118 or higher exists on any local branch or `origin` remote-tracking branch;
the highest is `117_advisor_proposal_links.sql` [VERIFIED via `git ls-tree` over every ref under
`refs/heads` and `refs/remotes/origin`, 2026-12-03]. Unpushed branches on the other Mac are not covered.
Production's `schema_migrations` also records an unknown `114_reviewer_find_relationship_checks.sql`
(SESSION_PROMPT, Session 709); it does not collide by filename, but the owner should confirm before apply.

`118_advisor_email_sends.sql`:

- `advisor_email_sends`: `id`, `cycle_code`, `list_kind` (`ordinary`|`test`), `roster_id`,
  `recipient_email` (roster email, or the staff member's for `test`), `owner_staff` (test only, as in
  migration 117), `from_email`, `acting_user_system_id`, `subject`, `body_text`, `preview_hash`,
  `state` (`prepared`|`sending`|`sent`|`failed`|`unconfirmed`), `email_activity_id`, `error_code`,
  `created_by`, `created_at`, `sent_at`.
- `advisor_email_send_items`: `send_id`, `request_id`, `picked_at` (the pick's own timestamp, as
  `advisor_proposal_links.picked_at` in migration 117), `link_id` (the `advisor_proposal_links` row
  sent), `section` (`new`|`earlier`).
- "Sent to this advisor" for a proposal = a `sent` send item for the same `roster_id`, `request_id`,
  kind/owner, **and the current pick's `picked_at`**. A re-tick after an untick is a new pick, so it shows
  as New again, matching its old link, which no longer opens (migration 117 header) [VERIFIED via source].
- **…and only while the sent link still works.** A sent item counts only while its `link_id` row is not
  revoked. Links are revoked by Switch off (`revokeAdvisorLinks`), and replaced by prepare when the sealed
  token cannot be read or cannot reach a moved Board date (`revokeAdvisorLinkById` in
  `prepareAdvisorEmail`) [VERIFIED via source]. In each case the advisor holds a dead link, so the
  proposal returns to **New** and the advisor to **Needs an email**. The row's `expires_at` passing does
  not reopen it (the Board meeting is over).
- Test sends are scoped by `owner_staff`, so one staff member's rehearsal never marks a proposal sent
  for another staff member or for the real advisor.

Atlas: extend `docs/atlas/postgres-proposal-list-links.md` with both tables; add to
`lib/db/migrations-manifest.json`; fresh-install shape in `scripts/setup-database.js`.

## Server [PLANNED]

All in `lib/services/proposal-lists/`, behind the existing route `pages/api/workbench/proposal-lists.js`
(`requireAppAccess(req, res, 'reviewers')`) [VERIFIED via source].

1. **Collation reads every kind at once.** `getAdvisorPickCollation` returns each proposal with
   `kind` (`ordinary`|`test`|`unclassified`) instead of filtering by `listKind`; adds institution
   (`requestInstitution` in `shared/utils/institution.js` reads `_akoya_applicantid_value_formatted`)
   to the `readPickedRequests` select (today it selects `akoya_requestid,akoya_requestnum,akoya_title,
   wmkf_phaseistatus` plus the isolation fields) [VERIFIED via source]; and joins the send items to mark
   each proposal `new` or `sent` (with date). `picksHidden` goes.
2. **Prepare (`advisor-email-prepare`)**: for one advisor and kind, create or reuse links exactly as
   `prepareAdvisorEmail` does today (same pick-liveness, expiry, Board-date and token rules,
   `lib/services/proposal-lists/advisor-link-service.js`) [VERIFIED via source], compose the body, store a
   `prepared` row with a `preview_hash` over recipient, subject, body and the item set, and return the
   preview. Test kind: recipient is the actor's email.
3. **Send (`advisor-email-send`)**: modelled on `sendPreSiteDistribution`
   (`lib/services/pre-site-visit/distribution/send.js`) [VERIFIED via source]: require the
   `preview_hash` to match and the actor to be the preparer; claim the row (`prepared`→`sending`) so a
   double click sends once; re-check every item's pick is still the same pick and refuse if not (so what
   was previewed is what is sent); send with `DynamicsService.createAndSendEmail` (`from` = the session's
   `azureEmail`, `actingUserSystemId` = `dynamicsSystemuserId`, as the distribution route passes them,
   `pages/api/workbench/pre-site-visit/distribution/send.js`) [VERIFIED via source]; persist
   `email_activity_id`. Whether to pass `noFallback: true` (`createAndSendEmail` option) follows what
   Pre-Site distribution does at build [ASSUMED].
   - A throw tagged `dispatched: false` (`lib/services/dynamics/email.js` `createAndSendEmail`) → `failed`,
     nothing marked sent, draft kept.
   - Any other throw → `unconfirmed`. Recovery follows
     `lib/services/pre-site-visit/distribution/email-recovery.js` [VERIFIED via source]: a correlation key
     on the activity (`recoverEmailActivity` looks it up through the email-activity adapter's
     `findByCorrelation`) finds the activity and its send state. If that is not conclusive, the screen
     says the email may have gone, to check Sent Items, and offers **Mark as sent** or **Try again**.
   - Requires `DYNAMICS_IMPERSONATION_ENABLED=true`, as Pre-Site distribution does
     (`sendPreSiteDistribution`) [VERIFIED via source].
4. **Test guard.** The email has no single regarding request, and the Dynamics-level guard
   (`assertSendNotAboutTestRequest`, `lib/services/dynamics/email.js`) returns early when there is no
   regarding record [VERIFIED via source]. So the service enforces it itself: a `test` send's only
   recipient is the actor, and every item is of the send's own kind, decided server-side from a fresh
   classification, never from the client. A Foundation-domain address passes the test-request allowlist
   (`lib/services/test-requests/email-allowlist.js` header) [VERIFIED via source].
5. **Remove / add** reuse the existing `pick` action (`setAdvisorPick`).
6. **Template** read/save/clear actions, as Pre-Site distribution's personalization does.
7. **Removed after the new flow ships:** the `advisor-email` action (Copy email) and the client's
   `buildAdvisorEmailText`. The link store, token verification, public route
   (`pages/api/external/advisor-proposal/[token].js`) and untick revocation stay.

## Client [PLANNED]

- `shared/components/proposal-lists/ProposalLists.js`: Advisors tab rebuilt as above; `AdvisorActions`
  (Copy email) replaced by Review and send; the tab's test switch removed. Board lists tab untouched.
- `shared/components/workbench/AdvisorPicks.js`: intro, per-name status, untick confirmation.
- Existing Workbench style (`DESIGN.md`); no new visual language.

## States

No ticks in the cycle; advisor without an email on the roster (Send disabled, with the reason);
proposal without a staff version; advisor no longer on the roster (listed, not sendable; links can be
switched off); unclassified request; Board date missing or passed (send refused with today's wording);
empty subject or body; template unreadable (built-in seed, with a note); send failed; send unconfirmed;
a tick removed by someone else between preview and send (refused, refresh).

## Tests [PLANNED]

- Service: prepare/send idempotency (double send sends once), preview-hash mismatch, actor mismatch,
  pick changed since preview, test recipient forced to actor, mixed kinds refused, `dispatched: false`
  → failed, ambiguous → unconfirmed, new/earlier sectioning with re-tick, institution present.
- Collation: all kinds in one result, `unclassified` never sendable.
- UI: Needs an email / Up to date grouping, Remove confirmation wording, test button label,
  tick-panel statuses.
- Existing suites stay green: `tests/unit/advisor-proposal-links.test.js`,
  `tests/unit/proposal-lists-view.test.js`.

## Delivery

Tier 1 (`docs/CAMPAIGN_RELEASE_AND_DATAVERSE_TEST_STRATEGY.md`): branch `claude/advisor-emails`;
the owner applies migration 118 to Production before merge (the collation reads the new tables); then
a Production check with a **Factory** test request that has a staff version. 1003545 would show as a real
proposal in the single list, so a send for its advisors would go to the real advisors: untick Stolper and
Economou on 1003545 before checking.

Gates: `check:api-routes`, `check:atlas`, `check:migrations-manifest`, `check:route-service-boundary`,
`check:trust-boundary-guid`, `check:types`, plus the unit suites above.

## Open questions (builder must not invent)

1. Proposals without a staff version: leave out of the send, or include with a "link works once
   ready" note (today's Copy email behaviour)?
2. `regardingobjectid` on the email activity: none, or the advisor's contact?
3. Whether Copy email stays as a fallback during the first J27 send window.
4. Shared default wording: who writes it (CSO or owner).
