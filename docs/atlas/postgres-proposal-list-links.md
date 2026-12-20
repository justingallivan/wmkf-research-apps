# Proposal list links

**[MERGED TO MAIN 2026-11-19; OFF]** Migration 101 defines `proposal_list_links` and
`proposal_list_items`. The owner applied it on 2026-11-19 to the app database the
main checkout's `POSTGRES_URL` names (`neondb`; [ASSUMED] the shared
Production/Preview database) [VERIFIED via the owner-run `node scripts/apply-migrations.js` and `node scripts/probe-proposal-list-schema.mjs` readback, 2026-11-19: tracker `applied_at` 2026-11-19 18:09:35 UTC, `applied_by` `owner-proposal-lists`; both tables, expected column counts and the live-link index present; 0 rows].
`PROPOSAL_LIST_SCHEMA_READY` was not set by the build session [ASSUMED: live
environment values unread; setting it is an owner step].
Nothing reads or writes these tables until that flag is the literal `on`. Plan:
`docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md`.

**Staff screen retired from the tab (step B).** [LIVE in Production since PR #783, 2026-12-19] The Share Proposals Scored lists tab now runs the Scored proposals workflow (`docs/atlas/postgres-board-directory.md`, owner decision 41 in `docs/plans/SCORED_PROPOSALS_SHARING_PLAN_2026-12-17.md`). The per-person list screen that writes these two tables is no longer shown or loaded; the staff and external routes stay until step C removes them, and advisor picks, links and emails are unchanged.

## What the tables hold

`proposal_list_links` is one expiring, revocable personal link per grant cycle,
list type, and recipient address. The link opens a no-login page listing that
cycle's scored proposals. Columns: `id`, `cycle_code`, `list_kind`
(`ordinary` for real proposals, `test` for Factory test requests),
`recipient_name`, `recipient_email` (lower case), `recipient_source` (a display
reference such as `expertise_roster:7` or `staff:self`; deliberately not a
foreign key, because the roster is being re-keyed), `jti`, `token_digest`
(SHA-256 of the token, unique, checked on every external request),
`token_ciphertext` (the token sealed with `lib/utils/encryption.js` so staff can
copy the same link again; the raw token is never stored), `expires_at`,
`items_built_at`, `created_by`, `created_at`, `revoked_at`, `revoked_by`. A
partial unique index on `(cycle_code, list_kind, recipient_email) WHERE
revoked_at IS NULL` holds at most one live link per recipient.

`proposal_list_items` is the frozen proposal snapshot for one link: `link_id`
(cascade delete), `request_id`, `request_number`, `title`, `institution`,
`project_leader`, `section`, `subsection`, `highlighted`, `own_institution`. Primary key
`(link_id, request_id)`; `(link_id, request_number)` is unique. These rows are
the only requests a link may open.

`proposal_list_advisor_picks` (migration 105, **[LIVE: live in Production since PR #654 (merge `8819feb62`, 2026-11-19). The owner applied migration 105 on 2026-11-19 [VERIFIED via the owner-run `node scripts/apply-migrations.js` ("1 applied") and `node scripts/probe-proposal-list-schema.mjs` readback: 0 pending, table present with 4 columns, recorded in the tracker]]**) records the Chairs and
Board members staff ticked during Scoring to see a proposal: `request_id`,
`roster_id` (numeric roster identity from migration 103; no foreign key, like
`recipient_source`), `picked_by` (staff Dynamics system-user id), `picked_at`.
Primary key `(request_id, roster_id)`; an index on `roster_id`. A repeat tick
keeps the first row (`ON CONFLICT DO NOTHING`); an untick deletes the row. No
cleanup: at most one row per request per roster member. **[on `main` 2026-12-01 (merge `c06606bdd`); wave 43 applied to Production 2026-12-01 by the owner (dry run, then execute) and the roster read with the new column verified by the owner-run `scripts/probe-board-advisor-roster.mjs`; Production deployment verified 2026-12-02 (Session 706 signed-in check on test request 1003542).]** Picks are
open at any stage of a J27-or-later request and cover consultants as well as
Board members (alignment log D83 (11)); `picked_by`/`picked_at` show who asked
and when. No row highlights any list; picks feed the staff collation on `/proposal-lists` **[On `main` 2026-12-02 (Session 708); Production page check pending]**.

`advisor_proposal_links` (migration 117, **[MERGED to `main` 2026-12-03 (Session 709); migration 117 applied to Production by the owner the same day [VERIFIED via `node scripts/apply-migrations.js` output: 117 applied, 113 skipped]; Production check pending]**) holds one expiring, revocable no-login link per advisor and proposal, each opening that one proposal's staff version (plan "Advisor links", decision 21). Columns: `id`, `cycle_code`, `list_kind` (`ordinary`/`test`), `roster_id` (the advisor; no foreign key), `recipient_name`, `recipient_email` (delivery address: the roster email, or the signed-in staff member for a test link), `owner_staff` (set only, and always, for a test link), `request_id`, `request_number`, `picked_at` (copied from the pick the link was made for), `jti`, `token_digest` (unique, checked on every open), `token_ciphertext` (sealed token, so the same URL can be copied again), `expires_at` (end of the cycle's Board meeting day), `created_by`, `created_at`, `revoked_at`, `revoked_by`. A partial unique index on `(cycle_code, list_kind, roster_id, request_id, COALESCE(owner_staff, nil uuid)) WHERE revoked_at IS NULL` holds one live link per advisor and proposal (per staff member for tests); a concurrent create loses on it and reads the winner (`insertAdvisorLinkIfAbsent`). A second partial index on `(request_id, roster_id)` serves the untick.

Writers: `issueAdvisorLinks` (`lib/services/proposal-lists/advisor-link-service.js`) inserts when the CSO previews an advisor email (`prepareAdvisorEmailSend`, below; Copy email's `prepareAdvisorEmail` was removed 2026-12-03), only while the matching `proposal_list_advisor_picks` row exists, copying its `picked_at` (`INSERT … SELECT … FROM proposal_list_advisor_picks`); moves a live row's `expires_at` when the Board meeting date changed and the token's own ceiling still reaches it (`updateAdvisorLinkExpiry`); and revokes then replaces a live row whose sealed token no longer matches its digest or cannot reach the new date, or whose own pick was replaced. `revokeAdvisorLinksFor` revokes on Switch off; `setPick` in `list-store.js` revokes an advisor's live links to a request in the same statement that deletes the pick. Readers: `verifyAdvisorProposalToken` (`/api/external/advisor-proposal/[token]`), which reads the row with `pick_live` (the same pick, matched on `picked_at`, still exists) and refuses unless it is true, so a row that raced an untick never opens, even after a re-tick; the route then reads the cycle's current Board meeting date and refuses once it has passed; and the Feedback requests tab's counts (live and unexpired only). No cleanup: rows are bounded by advisor × proposal × cycle and are kept revoked for the record.

`advisor_email_sends` and `advisor_email_send_items` (migration 118, **[LIVE in Production since 2026-12-03 (merge `867af8791`); owner test-send rehearsal passed on 1003528; migration 118 applied to Production by the owner 2026-12-03 [VERIFIED via `node scripts/apply-migrations.js` output: 118 applied, 114 skipped; the read-only filename probe beforehand showed 118 as the only unapplied file]]**) record each advisor email the CSO prepares and sends through Dynamics (plan `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md`). `advisor_email_sends` is one row per prepared email: `operation_id` (primary key), `cycle_code`, `list_kind`, `roster_id`, `owner_staff` (set only for a test send, to the sender), `recipient_name`, `recipient_email`, `from_email`, `acting_user_system_id`, `subject`, `message_text` (her message as typed, before the proposal block), `body_sha256` (hash of the rendered HTML, compared with the Dynamics email's `description`), `preview_hash` (hash over body, sender, recipient, subject and item set; Send must present it), `state` (`prepared` → `activity_created` → `send_requested` → `sent`, or `failed`), `dynamics_email_id` with its last read `statecode`/`statuscode`, `send_requested_at`, `sent_at`, `resolved_by`/`resolved_at` (Mark as sent), the lease (`attempt_count`, `lease_token`, `locked_until`), `last_error_*`, `created_at`, `updated_at`. No composed body or link URL is stored. A partial unique index allows one `send_requested` row per advisor, cycle and kind (per staff member for tests). `advisor_email_send_items` lists the `advisor_proposal_links` rows in each email with their `section` (`new`/`earlier`) and `position`; its `send_id` cascades from the send row.

**Feedback Requests (migration 133, live in Production with `17ddb5ff5`).** [VERIFIED via tracker, send ledger and staff test, Session 735] New previews store `feedback_digest` and `feedback_ciphertext` on the send and freeze `feedback_title` and `feedback_institution` on its items. These nullable fields follow the existing ledger retention. Legacy sends keep their individual URLs. The feedback reader verifies the signed audience, operation, digest and send state (`send_requested` or `sent`), then filters the original items by cycle, roster, kind, owner, expiry, revocation and exact live pick timestamp. Both list and PDF access recheck the current Board date. The token ceiling is the latest constituent token ceiling. Removing the last live selection ends access. Later additions and re-ticks never join that email.

Writers (all in `lib/services/proposal-lists/advisor-email-store.js`, writes from `advisor-email-service.js`): `createSendWithItems` on Preview email (`prepareAdvisorEmailSend`); the send steps `claimSend`, `recordEmailActivity`, `recordSendRequested`, `recordDraftReconciled`, `renewSendLease`, `recordSent`, `recordTerminalFailure`, `recordFailure` on Send (`sendAdvisorEmail`, modelled on the agenda send in `meeting-tracker/agenda-service.js`); `markSentManually` on Mark as sent, only for a `send_requested` row whose lease has lapsed. `recordSendRequested` runs in one transaction under a per-advisor advisory lock (`pg_advisory_xact_lock`, key `advisor-email:<cycle>|<kind>|<roster id>|<test owner>`) and refuses when another send in that scope is unresolved, was sent after this one was prepared, or already contained a link this one lists as new (confirmed while this one was being prepared), so two previews cannot both go out (`getSentSince` applies the same two sent rules earlier, for the error message); the partial unique index stays as the backstop. Readers: `listCycleSendState` gives the Feedback requests tab (`getAdvisorEmailOverview`) each proposal's send status, and lists an advisor with an unresolved send even after their last tick is removed; `listSendLinks` with a `requestId` gives the workbench tick panel (`getAdvisorPicks`) the same status for one request, with the same rules; `getUnresolvedSend` blocks a second email while one is unconfirmed; `getSentSince` refuses a send prepared before another email went out. Prepared rows that are never sent stay inert. No cleanup: rows are bounded by advisor × send per cycle.

`section` is the discipline branch and `subsection` the discipline group of the
request's keyword (`_wmkf_programareaserved_value`) in the Keywords table
`wmkf_programlevel3`, copied when the
list is built; a proposal with no Discipline keyword gets `Unassigned` and NULL.
`subsection` comes from migration 102, applied by the owner on 2026-11-19 before
the code that selects it was pushed [VERIFIED via the owner-run
`node scripts/apply-migrations.js` and `node scripts/probe-proposal-list-schema.mjs`
readback, 2026-11-19: 10 item columns, `subsection` present, 0 rows].
`PROPOSAL_LIST_SCHEMA_READY` gates only on migration 101, so any other database
needs 102 applied before this code runs against it.

## Write and read paths

Staff write through `POST /api/workbench/proposal-lists`
(`lib/services/proposal-lists/list-link-service.js` over `list-store.js`):

- `create` reads the cycle's Board Meeting Date from the grant cycle calendar,
  mints an audience-scoped token (`aud: 'proposal-list'`), and inserts the link
  and its items in one transaction. The items come from
  `list-snapshot-service.js`: every Research request linked to the cycle that
  passes the Workbench discovery predicate, with no Program Director or caller
  scope, and whose Scoring decision is Scored or later. For J27 and later,
  Research is the request's Grant program (`_wmkf_grantprogram_value`), not the
  Program field. An incomplete read fails the create. Every item starts unhighlighted; advisor picks never seed highlights **[On `main` 2026-12-02 (Session 708); Production page check pending]**.
- `rebuild` replaces a live link's items in one transaction and keeps the link,
  its URL, and the marks on requests that are still listed. A newly listed request starts unhighlighted **[On `main` 2026-12-02 (Session 708); Production page check pending]**.
- `pick` inserts or deletes one
  `proposal_list_advisor_picks` row (first release: only a Scored J27-or-later
  request and a Board-role roster member) **[on `main` 2026-12-01 (merge `c06606bdd`); wave 43 applied to Production 2026-12-01 by the owner (dry run, then execute) and the roster read with the new column verified by the owner-run `scripts/probe-board-advisor-roster.mjs`; Production deployment verified 2026-12-02 (Session 706 signed-in check on test request 1003542).]** Now: any J27-or-later request; a tick needs an active Board or Consultant
  roster member not held back (`wmkf_AdvisorPicksHeld`), an untick only an
  existing row; `GET ?requestId=`
  reads the request's picks. The staff detail read (`GET ?linkId=`) adds each
  item's `tickedFor` names from `proposal_list_advisor_picks` and the Board
  roster; the external recipient routes never read the picks table. The names
  are best effort: if the picks or roster read fails, the detail (and a `marks`
  or `rebuild` that has already committed) still succeeds, with
  `tickedForUnavailable: true`.
- **[On `main` 2026-12-02 (Session 708); Production page check pending]** `GET ?advisorPicks=1&cycle=&kind=` reads every `proposal_list_advisor_picks`
  row, the picked requests by id (number, title, Phase I status, linked cycle, test markers) and the roster
  directory (names, emails), and returns the cycle's picks for that list type grouped by advisor for the staff collation.
  Read only; the feedback and individual advisor readers separately check live pick generations. **[Since 2026-12-03]** No page calls this GET any more (the collation card and Copy email are gone); the service still uses the collation to pick each advisor's proposals.
- `marks` sets `highlighted` and `own_institution`; only requests already on the
  link can be marked.
- `revoke` sets `revoked_at` once.

An `ordinary` list may be created only for an active Board member on the
expertise roster who has an email address. A `test` list is always addressed to
the signed-in staff member.

External reads: `lib/external/verify-proposal-list-token.js` reads the link by
digest on every call to `/api/external/proposal-list/[token]/context` and
`/document`, and refuses a revoked row or one past `expires_at`. The context
route reads only `proposal_list_items`. The document route looks up the item by
`(link_id, request_number)`, then resolves that request's staff version
(`{AKA}_Staff-Version_{Request#}.pdf`; J27 Research step 5 also writes `{AKA}_{Primary Keyword}_Staff-Version_{num}.pdf`, which the same root-file matcher accepts by its `_staff-version_{num}.pdf` suffix [REPORTED by Connor 2026-11-20; matcher [VERIFIED via `lib/services/workbench-proposal-documents.js` per `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` section 9.5]]; step 5 is confirmed live 2026-11-30, owner) from SharePoint through
`lib/services/workbench-proposal-documents.js`. It serves no other file.

## Expiry and cleanup

`expires_at` is 08:00 UTC on the day after the cycle's Board Meeting Date (the
end of that day Pacific time, never earlier). The token's own expiry is 30 days
later so the row decides. If the Board Meeting Date moves, existing rows keep
their expiry; there is no extend action yet. No cleanup is scheduled: revoked
and expired rows stay as history, bounded by one live link per recipient per
cycle.

## Original scored lists only

Open tracking. Email sending and a chair marker on the roster are not to be built (owner, 2026-11-19).
