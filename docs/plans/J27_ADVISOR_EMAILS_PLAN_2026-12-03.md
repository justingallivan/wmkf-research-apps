---
title: J27 advisor emails sent from Share Proposals
domain: workbench
kind: plan
status: shipped
summary: "Replace Copy email on the Advisors to consult tab with an in-app, one-advisor-at-a-time review-and-send flow: the CSO checks and edits each advisor's recommended proposals, writes a message from a saved default, previews, and sends through Dynamics from her own mailbox. New proposals sit above earlier ones; the app records each send. One list replaces the test switch. Owner decision 22, Session 711. Revised after the Codex plan review (REQUIRED CHANGES). Shipped to Production 2026-12-03 (merge 867af8791) and rehearsed by the owner."
canonical: false
cataloged: 2026-12-03
last_verified: 2026-12-03
owner: product-engineering
related:
  - docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md
  - lib/services/proposal-lists/advisor-link-service.js
  - lib/services/proposal-lists/list-link-service.js
  - lib/services/meeting-tracker/agenda-service.js
  - shared/components/proposal-lists/ProposalLists.js
  - shared/components/workbench/AdvisorPicks.js
---

# J27 advisor emails sent from Share Proposals

Status: owner-confirmed brief (Session 711, 2026-12-03); revised after the Codex
adversarial plan review the same session (verdict REQUIRED CHANGES; every finding is addressed below,
see "Codex review"). **[LIVE in Production 2026-12-03, Session 712]**: built on
`claude/advisor-emails`, merged as `867af8791` after migration 118 was applied, and rehearsed by the
owner (see "Build status"). Author: Claude.
Parent plan: `docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md` (decisions 16–21,
"Advisor links"). This plan records **decision 22**, which supersedes decision 17 and the
Copy email half of decision 21 for advisor emails only. Board list links are unchanged.

State labels: `[VERIFIED via X]` was read in this session; `[PLANNED]` is intent;
`[ASSUMED]` is unconfirmed.

## Why

The owner, testing advisor links on Production (Session 711), could not follow the screens or the
process. A tick on 1003545 seemed to disappear: the Advisors tab's "Show test requests" view includes
only Factory test requests (`classifyTestRequestSnapshot(...).kind === 'synthetic'`,
`lib/services/proposal-lists/list-link-service.js` `getAdvisorPickCollation`) [VERIFIED via source].
The tab reported "2 ticks not shown: not on test requests", so 1003545 classified as ordinary **or**
unclassifiable; which one is not known [ASSUMED: not read from Dataverse]. Copy and paste also gave the
CSO no record of who had been emailed. Owner: "This is too confusing... I don't understand the screens
and I don't understand the workflow."

## Owner decisions (decision 22, 2026-12-03, Session 711)

1. **Roles stay split.** Program directors (any staff with Workbench access) tick advisors on a
   proposal; only the person in the CSO role sends (Resolved question 1).
2. **The app sends the email.** No copy and paste. The CSO reviews one advisor at a time, can add or
   remove proposals, writes her message, previews, and sends through Dynamics from her own mailbox.
   The CSO has sent through Dynamics from the app before (D26 review cycle) [owner testimony, Session
   711; not re-probed].
3. **Removing a proposal in the review removes the tick** (the PD's recommendation) and so stops any
   link already sent for it. Adding one creates a tick by the CSO.
4. **Institution is included** in each proposal entry (reverses the Session 709 number-and-title-only
   choice). The layout may change later to the CSO's preference.
5. **Follow-up emails:** proposals not yet sent to that advisor appear in a top section clearly marked
   as new; proposals sent earlier are repeated below, for reference.
6. **The message starts from a saved default she edits**, saved for next time. **The CSO writes the
   shared default** wording.
7. **The app records each send**, so the tab knows who is up to date.
8. **One list, no test switch.** Factory test requests carry a TEST label. A send that contains test
   proposals goes only to the signed-in staff member. Real and test proposals never share an email.
   **Amended 2026-12-06 (owner):** test requests are hidden by default on every staff list, this tab
   included, behind the one remembered **N test requests hidden** link
   (`shared/components/workbench/TestRequestsToggle.js`). Hidden here: Factory test requests and
   intake test requests (`isTestRequest`, the TEST badge's flag, sent by the overview for display
   only), but only when outside the ordinary send, so nothing an advisor would receive is hidden.
   Hidden, an advisor's test counts and **Send test email to me** go, an advisor with nothing left
   leaves the list (its open links stay under "Links still open for people not listed above"), an
   unconfirmed send always stays, and the link is frozen while a review is open. `kind` and every send
   rule are unchanged.
9. **Staff version:** a recommended proposal always has a staff version by this stage. If one is
   missing, the preview shows a warning naming it; the send is not blocked.
10. **No Copy email fallback.** Copy email and its action are removed when the new flow ships.

## The flow [BRANCH-BUILT; see Build status]

### Advisors to consult tab (`AdvisorEmails.js`, replacing `AdvisorPickCollation`)

- A three-step strip at the top states the process:
  1. Program directors tick who should read each proposal.
  2. You review each person's proposals and send them an email from here.
  3. Each link opens one proposal until the Board meeting, and stops early if the proposal is removed.
- Three groups (third added 2026-12-06, owner-chosen from the workflow review): **Needs an email**,
  **Can’t send yet** (new proposals that cannot go: no roster email, no longer on the roster, or a
  proposal not known to be real), and **Up to date**. Each row: name, role, count of new proposals, the
  last email date, and **Review and send**. An advisor who cannot be emailed shows why instead of the
  button (no roster email, no longer on the roster, only unclassifiable proposals). Cycles read as staff
  say them ("June 2027"), and the browser tab reads **Share Proposals**.
- The "Show test requests" link, the amber banner on this tab, and the `picksHidden` line go. Test
  proposals appear inline with a TEST label (since 2026-12-06 only when shown; see decision 8). A proposal whose kind cannot be decided shows "Cannot tell
  whether this is a test request, so it cannot be sent" and is never sendable.
- **Switch off links** stays per advisor as a secondary action, scoped to ordinary links, or to the
  actor's own test links.
- "Links still open for people not listed above" stays.
- The Scored lists tab (Board lists before 2026-12-17) keeps its own test switch; only the Advisors tab loses it.

### Review and send (one advisor)

- **Proposals**, two parts: **New** and **Already sent** (with the send date). Each: number, title,
  institution (or "Institution not recorded"), recommended by. Each has **Remove**, confirmed with: "This
  also removes [PD name]'s recommendation, and the link stops opening." Remove uses the existing untick
  (`setPick` deletes the pick and revokes that advisor's live links to the proposal in one statement,
  `lib/services/proposal-lists/list-store.js:205`) [VERIFIED via source].
- **Add a proposal**: a picker of the cycle's requests; adding creates a tick by the CSO. A proposal
  already ticked keeps its original recommender.
- **Message**: subject and body from her saved default, editable, with an explicit **Save as my
  default**.
- **Preview**: the exact email (From, To, Subject, rendered body with the proposal block and signature),
  any proposal left out and why, and any missing-staff-version warning.
- **Send** with a confirm step.
- **Test proposals**: the button reads **"Send test email to me"**. If the advisor has both kinds, the
  test proposals form a separate send; the real send never includes them.
- A late response for a different advisor or an earlier preview never enables Send or shows a
  confirmation (responses are matched to the advisor and preview they were requested for).

### Tick panel (`AdvisorPicks.js`)

- Intro: "Tick who should read this proposal. The CSO emails them from Share Proposals; ticking
  contacts no one." Link: "Open in Share Proposals".
- Beside each ticked name, one status from the same server projection as the tab: **Waiting for the
  CSO**, **Emailed [date]**, **Test sent to you [date]** (own rehearsals only), **No recorded send**
  (ticks emailed by Copy email before this ships), or a blocked reason.
- Unticking a name whose email has gone out asks first: "Their link to this proposal stops working."

## Email content [BRANCH-BUILT; see Build status]

- Subject and opening message: hers (saved default, edited).
- Proposal block, appended after her message and before the signature:
  - "New proposals", each entry: request number, title, institution, link. On a first email, where
    every proposal is new, a single "Proposals" heading.
  - "Proposals sent earlier, for reference", same entry shape, current links.
- HTML is built server-side: her message through `renderPlainTextEmailHtml`
  (`lib/external/plain-text-email-html.js:8`, which escapes text and adds line breaks but makes no links)
  [VERIFIED via source], and the proposal block with escaped labels and server-built anchors. Preview
  and dispatch use the same rendered HTML.
- Signature: the **sender's** profile signature (`resolveSignatureForProfile`,
  `lib/services/email-signature.js:53`), not `resolveSignatureForRequest`, which picks the request's
  program director [VERIFIED via source].

## Data [BRANCH-BUILT; see Build status]

### Saved default message (no migration)

Follow `lib/services/pre-site-visit/distribution-personalization.js` [VERIFIED via source]: a personal
template in Dataverse user preferences (`lib/dataverse/adapters/user-preference.js`, entity set
`wmkf_appuserpreferences`; a new key in `PREFERENCE_KEYS` from
`shared/config/reviewerFinderPreferences.js`) over a shared default read with `getSettingStrict` from
`wmkf_appsystemsettings` (proposed keys `email.advisor_proposals.subject` / `.body`, wording by the CSO)
over a built-in seed. Save is verified by readback, as there.

### Send record (migration 118)

No migration file numbered 118 or higher exists on any local branch or `origin` remote-tracking branch
[VERIFIED via `git ls-tree` over every ref under `refs/heads` and `refs/remotes/origin`, 2026-12-03];
recheck at landing. The `114_reviewer_find_relationship_checks.sql` in Production's `schema_migrations`
(Session 709 report) comes from Codex commit `721bc8edd` (2026-11-27, "Recover interrupted Find
contact checks and surface proposal relationship evidence in Preview"), which creates the table
`reviewer_find_relationship_checks`. It sits on four unmerged local Codex branches
(`codex/fable-find-evidence`, `codex/find-publication-role-filter`, `codex/j27-recruiting-replay`,
`codex/preview-find-google`), none pushed to `origin` and each 185 commits behind `main`
[VERIFIED via `git log --all` on the path and `git ls-tree` over every local and `origin` ref,
Session 712]. Codex applied it at 2026-11-28 01:28 UTC (17:28 Pacific on 2026-11-27) from the
worktree `/private/tmp/wmkf-fable-implementation`, because the signed-in Preview it was testing shares
Production Postgres. It asked "May I apply migration 114 after its checks pass?", the owner answered
"Apply after checks pass", and the script printed `[apply ok]  114_reviewer_find_relationship_checks.sql`
[VERIFIED via the Codex session log, `~/.codex/sessions/2026/11/23/`]. The work was then stopped on
2026-11-29: after Fable and Antigravity reviews, the owner and Codex judged the contact-hold and
relationship-check line a series of patches that lowered the number of reviewers a PD could add to
Invite (10 of 45 to 7 of 45), and turned to LLM-plus-Google discovery instead [VERIFIED via the same
log]. No code on `main` reads the table. It does not block 118:
`scripts/apply-migrations.js` tracks applied migrations by filename, so it and `main`'s
`114_triage_recommendations.sql` are separate rows [VERIFIED via source, `applyOne`]. The hazard is
for that Codex work: if it lands, its migration needs a new number, and the renamed file would
re-run its `CREATE TABLE` against a table that already exists unless the file is written to tolerate
that or the tracker row is renamed.

`118_advisor_email_sends.sql`:

- `advisor_email_sends`: `id`, `operation_id` (unique; the Dynamics correlation key is derived from it),
  `cycle_code`, `list_kind` (`ordinary`|`test`), `roster_id`, `owner_staff` (test only; CHECK as in
  migration 117), `recipient_email`, `from_email`, `acting_user_system_id`, `subject`, `message_text`
  (her authored text only), `preview_hash` (over the final rendered HTML, sender, recipient, subject and
  item set), `state` (`prepared`|`sending`|`sent`|`failed`|`unconfirmed`|`abandoned`),
  `dynamics_email_id`, `error_code`, `resolved_by`/`resolved_at` (manual resolution, attributed),
  `created_by`, `created_at`, `sent_at`, lease columns as the agenda send uses.
- **No composed body and no URL is stored.** Migration 117 stores only a digest and sealed token
  (`117_advisor_proposal_links.sql` header) [VERIFIED via source]; a plaintext body would be a second
  store of bearer links. The body is re-rendered from `message_text` and the items' sealed tokens. (The
  Dynamics activity itself holds the sent body, as any sent email does.)
- `advisor_email_send_items`: `(send_id, link_id, section)`; `link_id` references
  `advisor_proposal_links(id)`; unique `(send_id, link_id)`. The pick generation is the link's own
  `picked_at` (`insertAdvisorLinkIfAbsent` copies it in SQL, `advisor-link-store.js:62`) [VERIFIED via
  source], so no timestamp round trip through JavaScript.
- Partial unique index: at most one unresolved (`sending`/`unconfirmed`) send per
  `(cycle_code, list_kind, roster_id, owner_staff)`.
- Indexes for the status read by `(cycle_code, roster_id)`; retention: `prepared` rows not sent within
  a day become `abandoned` (no links are deleted).

### Status rules [BRANCH-BUILT; see Build status]

For each ticked proposal and advisor (ordinary, or the actor's own test scope):

- **Already sent** = a `sent` item whose link row has the current pick's `picked_at`, is not revoked,
  and whose `expires_at` reaches the cycle's current Board date.
- **New** otherwise: never sent; re-ticked (new pick); link switched off or replaced (unreadable token,
  `revokeAdvisorLinkById` in `prepareAdvisorEmail`) [VERIFIED via source]; or Board date moved later than
  the link's expiry (the public verifier enforces the stored expiry,
  `lib/external/verify-advisor-proposal-token.js:41`) [VERIFIED via source]. On the
  next prepare an extendable URL keeps its URL (today's rule) and stays in Already sent.
- **Board meeting passed**: all closed; no send offered.
- A confirmed send stays in history even if the advisor is later unticked.
- Test sends never change ordinary status and are visible only to their owner.

## Server [BRANCH-BUILT; see Build status]

All in `lib/services/proposal-lists/`, behind `pages/api/workbench/proposal-lists.js`
(`requireAppAccess(req, res, 'reviewers')`, line 67) [VERIFIED via source].

1. **Display collation vs link issuance.** `getAdvisorPickCollation` today filters by `listKind`, and
   `prepareAdvisorEmail` trusts that filter, stamping the requested kind on every proposal it is given
   (`advisor-link-service.js:165`) [VERIFIED via source]. So: a new **display** projection returns every
   kind with `kind` (`ordinary`|`test`|`unclassified`), institution and status; link issuance keeps a
   **strictly kind-filtered** input. When test isolation is off, the ordinary predicate accepts every
   row and the select omits the marker fields (`lib/services/test-requests/isolation.js`
   `withTestRequestIsolationSelect`, `testRequestCountsAsOrdinary`) [VERIFIED via source]: in that state
   test sends are refused and nothing is labelled TEST. Missing fields, missing rows, anomalies and
   unknowns block the affected proposal. Institution: add `_akoya_applicantid_value` to the
   `readPickedRequests` select so `requestInstitution` (`shared/utils/institution.js:10`) gets the
   formatted annotation [VERIFIED via source].
2. **Prepare (`advisor-email-prepare` `{ cycle, kind, rosterId, subject, message }`)**: issue or reuse
   links with today's rules (pick liveness, expiry, Board date, token replacement); build the items from
   the **final issued link rows** and compute New/Earlier after any replacement; save the attempt and
   items atomically; return the rendered preview and any skipped proposal with its reason. Refused on
   a read-only Preview. Recipient: the roster email (ordinary) or exactly the session's Azure address
   (test).
3. **Send (`advisor-email-send` `{ operationId, previewHash }`)**, modelled on the agenda send
   (`lib/services/meeting-tracker/agenda-service.js`, about lines 640–700) [VERIFIED via source], which
   is attachment-free:
   - Serialize per `(cycle, kind, roster_id, owner_staff)` (ordinary sends share one scope across
     staff). Reconcile any earlier `sending`/`unconfirmed` attempt first; a second transport is refused
     while one is unresolved.
   - Under the claim, recompute the exact item set, link ids, pick generations, Board date, roster
     eligibility, recipient and sender, and compare with the preview; refuse and show what changed if
     anything differs.
   - Create the activity with `createEmailActivity(..., correlationKey, noFallback: true)` (the
     correlation key is written to `subcategory`, `lib/services/dynamics/email.js:175`) [VERIFIED via
     source]; persist `dynamics_email_id`; record send intent; then `sendEmail` with `noFallback: true`.
     Not `createAndSendEmail`, which passes no correlation key (`email.js:333`) [VERIFIED via source].
   - Recovery by correlation key, generalising the helper in
     `lib/services/pre-site-visit/distribution/email-recovery.js` (its prefix is hard-coded today)
     [VERIFIED via source]. `sent` means Dynamics accepted the send.
   - Before dispatch, check the activity's recipients: exactly one To, no CC or BCC; for test, To equals
     the session's Azure address and passes `testRequestRecipientsAllowed`
     (`lib/services/test-requests/email-allowlist.js`) [VERIFIED via source]. The Dynamics regarding
     guard does not cover this email (it acts only on a regarding request), so this check is the guard.
   - Requires `DYNAMICS_IMPERSONATION_ENABLED=true`, the session's `azureEmail` and its Dynamics
     system-user id (the proposal-lists actor today falls back to `user.email`; send must not).
   - Manual resolution of an `unconfirmed` send (**Mark as sent** after checking Sent Items) is recorded
     with who and when.
4. **Remove / add** reuse the `pick` action. The tick-panel GET, the collation GET and the pick response
   all return the same status projection.
5. **Template** read/save/clear actions, as Pre-Site distribution's personalization does.
6. **Removed when this ships:** the `advisor-email` action and the client's `buildAdvisorEmailText`. The
   link store, token verification, public route (`pages/api/external/advisor-proposal/[token].js`) and
   untick revocation stay.

## Client [BRANCH-BUILT; see Build status]

- `shared/components/proposal-lists/ProposalLists.js`: Advisors tab rebuilt as above; `AdvisorActions`
  (Copy email) replaced by Review and send; the tab's test switch removed. Board lists tab untouched.
- `shared/components/workbench/AdvisorPicks.js`: intro, per-name status, untick confirmation.
- Existing Workbench style (`DESIGN.md`); no new visual language.

## Tests [BRANCH-BUILT; see Build status]

- Send: one dispatch for a double click, for two previews of the same advisor, and for two staff at once;
  dispatch accepted then Postgres write fails (recovered by correlation); `dispatched: false` → failed;
  unresolved blocks a new send; preview drift (untick, add, Switch off, token replacement, Board date,
  roster email change, roster removal) refused with the change shown; manual resolution attributed.
- Kind isolation: an advisor with ordinary and test ticks; isolation off; unclassified request; test
  activity To/CC/BCC check; neither legacy nor new path can put a test proposal in an ordinary send.
- Status: re-tick, Switch off, moved Board date (extendable and not), passed Board date, test vs
  ordinary owners, pre-rollout "No recorded send".
- Storage: no URL in `advisor_email_sends`/items; preview hash over the rendered HTML.
- UI: grouping, blocked reasons, Remove wording, test label, stale-response guard, tick-panel statuses.
- Existing suites updated and green: `tests/unit/advisor-proposal-links.test.js`,
  `tests/unit/proposal-lists-view.test.js`, `tests/unit/proposal-list-link-service.test.js`,
  `tests/unit/proposal-list-routes.test.js`.

## Delivery

**Tier 2** (`docs/CAMPAIGN_RELEASE_AND_DATAVERSE_TEST_STRATEGY.md` lists email, migrations and Dataverse
writes as Tier 2) [VERIFIED via source]: branch `claude/advisor-emails`; integrated rehearsal; recorded
rollback; explicit owner promotion. The owner applies migration 118 to Production before merge; both
upgrade (`node scripts/apply-migrations.js`) and fresh replay are checked.

Production check: a **Factory** test request with a staff version, confirmed as Factory-made before
use; check the exact test recipient on the preview. Leave existing production recommendations (such as
the ticks on 1003545) alone.

Docs at build: Atlas page `docs/atlas/postgres-proposal-list-links.md` and its row in
`docs/APPLICATION_STATE_ATLAS.md`; the existing `/api/workbench/proposal-lists` row in
`docs/API_ROUTE_SECURITY_MATRIX.md` (new actions and fields, sender rule, "Nothing is emailed by this
route" no longer true); `lib/db/migrations-manifest.json`.

Gates: `check:api-routes`, `check:atlas`, `check:migrations-manifest`, `check:route-service-boundary`,
`check:trust-boundary-guid`, `check:types`, plus the unit suites above.

## Build status (Session 712)

**[LIVE in Production since 2026-12-03]** (merge `867af8791`). Unit suites for the store model,
service, route, link service, tab and tick panel pass, and so does the Postgres integration test of
the 118 store (local isolated Postgres) [VERIFIED via jest, Session 712]. Codex adversarial review: three
rounds, findings addressed (below). Migration 118 applied to Production by the owner 2026-12-03 [VERIFIED via `node scripts/apply-migrations.js` output: 118 applied, 114 skipped; the read-only filename probe beforehand showed 118 as the only unapplied file]. Owner rehearsal on Production 2026-12-03 passed [VERIFIED by the owner, Session 712]: on test
request 1003528 a test send to the owner went through Dynamics and arrived; the link opened the
staff version once one existed; after an untick (confirmation shown) the same link answered "no
longer active". Factory clones have no staff version (Connor's intake step 5 writes it; the Factory
file plan has none), so `scripts/copy-staff-version-to-test-requests.mjs` copied 1003546's to
1003456, 1003517 and 1003528. Open: the Factory could place a staff version itself; 1003542 and
1003545 show "Cannot tell whether this is a test request" (marked test, inconsistent test fields
[ASSUMED cause; fields not read]).

Where the build differs from this plan:
- Send states follow migration 041 (`prepared`, `activity_created`, `send_requested`, `sent`,
  `failed`). There is no `abandoned` state: a prepared row that is never sent simply stays inert.
- The message allows one placeholder, `{{name}}`, for the advisor's name (the seed opens
  "Dear {{name}},").
- The shared default is read from the settings `email.advisor_proposals.subject` and `.body`;
  there is no screen to edit them yet. The personal default is the user preference
  `advisor_email_template`.
- "Add a proposal" offers the cycle's proposals from the same snapshot as the Board lists, minus
  those already ticked for that advisor; adding one writes an ordinary tick.
- An unconfirmed send exposes its `previewHash` to the tab so "Check again" can re-run the same
  send (the hash is not secret).
- A test send checks the test-request recipient allowlist at prepare and again before dispatch.
- The tick panel asks before unticking a name whose link was emailed or copied (`No recorded
  send`), not only an emailed one.
- `GET ?advisorPicks=1` stays in the route but no page calls it any more.
- Advisors to consult is one list, with "Needs an email" and "Up to date" as headings inside it, so
  an advisor who moves between them after a send keeps the open review and its confirmation.
- An unconfirmed test send shows on the advisor's row with Check again and Mark as sent.
- Preview email stays available when every proposal was already sent (a resend of the same list).
- After the Codex code review (Session 712): recording the send intent takes a per-advisor lock
  and re-checks for an unresolved or newer send, so two previews cannot both go out; the Dynamics
  draft is checked again (recipients, subject, body, correlation key) just before dispatch, and a
  changed draft is closed as failed; an advisor with an unconfirmed send stays on the tab after
  their last tick is removed. Declined: hashing the link end date into the preview, because the
  email states no date and the link already follows the current Board date (decision 21).
- After the second Codex review (Session 712): a preview that lists as new a proposal another
  confirmed email already contained is refused (closes a send confirmed while the preview was being
  prepared); the draft check counts every party row, with or without an address, and checks the
  one sender party by address (the shared transport binds it by address, so a user-ID check could
  refuse legitimate sends); a draft deleted before dispatch closes the send as failed, and any
  other failure before the SendEmail POST (including the transport's own pre-send read, marked
  `dispatched: false`) resets it so the same preview can be retried — none leaves the advisor
  blocked (third Codex review). Remaining risk, accepted: an edit to the Dynamics draft between the
  last read and Dynamics' SendEmail action cannot be refused by the app (Dynamics has no
  conditional send); only someone with write access to the CSO's draft could make one.
- The tick panel reads statuses for its one request (the Board date and that request's live
  links), not the whole cycle; a test checks it gives the same status as the tab.

## Codex review (Session 711) and how it is addressed

Read-only review of commits `c8ddc797c` and `412eeb94c`; verdict **REQUIRED CHANGES**.

| # | Finding | Addressed in |
|---|---|---|
| P1-1 | `createAndSendEmail` carries no correlation key, so a crash after send is unrecoverable | Server 3: agenda-style create → persist → intent → send with correlation |
| P1-2 | One claim per preview still allows two sends from two previews | Server 3: serialize per advisor scope; one unresolved at a time |
| P1-3 | All-kinds collation could put test links in an ordinary email | Server 1: display projection vs strictly filtered issuance; isolation-off refusal; recipient check |
| P1-4 | An unchanged pick does not prove the preview is current | Server 2–3: items from issued link rows; full recompute under the claim |
| P1-5 | "Not revoked" misses expiry before a moved Board date | Status rules |
| P1-6 | Any Workbench staff could send as themselves | Resolved question 1: CSO role enforced |
| P1-7 | A stored composed body would be a plaintext store of links | Data: authored text only, no URLs |
| P2-8 | Two statuses lose test, pre-rollout and blocked cases | Tick panel and tab statuses |
| P2-9 | Release is Tier 2; do not delete recommendations to rehearse | Delivery |
| P2-10 | Migration, Atlas and route-matrix obligations | Data, Delivery |
| P3-11 | Signature, HTML anchors, institution annotation | Email content, Server 1 |

## Resolved questions (owner, Sessions 711–712)

1. **Who may send: the CSO role.** An ordinary advisor email may be sent (and an unresolved one marked
   as sent) only when the session's Dynamics system-user id equals the CSO assignment, read with
   `getRole('cso')` (`lib/services/board-writeups/config.js:26`; setting `board_writeups.cso`,
   `lib/services/board-writeups/model.js:7`), which a superuser sets in Admin → People → Staffing
   (`shared/components/staffing/StaffingPanel.js`) [VERIFIED via source]. Enforced on the server for
   prepare and send; viewing and ticking stay open to all Workbench staff (decision 19). With no CSO
   assigned, nobody can send ordinary emails and the tab says "Assign the CSO in Staffing". Test sends
   (to oneself only) stay open to any Workbench staff member, for rehearsal. Other staff see
   **Review and send** replaced by "Only the CSO sends these emails."
2. **Regarding: none.** The email activity is not linked to any record (it is in Dynamics and the
   CSO's Sent Items, but on no record's timeline).
3. **No alert on a tick (Session 712).** Ticking an advisor alerts neither the CSO nor the advisor; the
   CSO sees new ticks on the Advisors to consult tab, and the advisor hears only through her email.
