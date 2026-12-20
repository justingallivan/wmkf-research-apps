---
title: Share Scored proposals the same way as All proposals
domain: workbench
kind: plan
status: draft
summary: "Share Proposals in two releases. Step A opens All proposals (the Board directory) to any cycle and lets the CSO or a superuser email each personal link from the app, once per link. Step B rebuilds the Scored lists tab on the same workflow: one approved Scored edition per cycle, live personal links, the reader showing the proposals with a recommendation to Chairs in two sections, Recommended to invite and Recommended not to invite (decisions 42 to 46). The old Scored lists are retired last. Owner decisions 24 to 46, revised after three Codex plan reviews on 2026-12-18. Step A is live in Production (PR #780, 2026-12-19; migration 131 applied 2026-12-18); step B is live in Production (PR #783, 2026-12-19; migration 132 applied and BOARD_SCORED_READY on the same day). Feedback Requests shipped with migration 133 and passed the owner test in Session 735."
canonical: false
cataloged: 2026-12-17
last_verified: 2026-12-19
owner: product-engineering
related:
  - docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md
  - docs/plans/J27_BOARD_PROPOSAL_DIRECTORY_2026-12-11.md
  - docs/atlas/postgres-board-directory.md
  - docs/atlas/postgres-proposal-list-links.md
  - lib/services/board-directory/staff.js
  - lib/services/board-directory/access.js
  - lib/services/board-directory/inventory.js
  - shared/components/proposal-lists/Directory.js
  - shared/components/proposal-lists/DirectoryStaff.js
---

# Share Scored proposals the same way as All proposals

State labels: `[VERIFIED via X]` was read in this session (2026-12-17) on `main` at
`81807a5cf`; `[REPORTED by owner]` is Justin's statement; `[PLANNED]` is intent;
`[ASSUMED]` is unconfirmed. Step A and step B are live (see "Step B as built"); Feedback Requests are live (Session 735). Step C remains parked.

## The ask (owner, 2026-12-17)

"It would make sense to make the Scored Lists tab parallel the All Proposals workflow?
There is a lot of overlap."

The two tabs do different jobs [REPORTED by owner]:

- **All proposals** goes to selected Board members as a courtesy, so they can survey the
  cohort, read what they want and give staff feedback informally.
- **Scored proposals** go to a larger group of the Board. The program chairs are obliged
  to review all of them, because staff are recommending them to go forward and the chairs
  vote. They act outside the Workbench.

## Owner decisions (2026-12-17)

Recorded as decisions 24 to 35 in `J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md`.

| # | Decision |
|---|---|
| 24 | Scored proposals go to a larger Board group than the courtesy directory. The program chairs must act on them, outside the Workbench. |
| 25 | The staff version PDF is enough at this stage. No scores, summaries, rationale or rankings. |
| 26 | No tracking of opens or reviews, and no feedback capture, on either tab. |
| 27 | [SUPERSEDED by 40] Per-person highlights stay on Scored links. They are for Board members with domain expertise; the chairs read everything. |
| 28 | Scoring is at least a month away (no earlier than about 2027-01-17). No real Scored-list link has been sent [REPORTED by owner]. |
| 29 | Staff do not review institutional conflicts. Board members may see every proposal, must not vote on their own institution's, and can read the affiliation themselves. A "Your institution" badge may appear on the reader's page when it is computed automatically (exact match of the roster affiliation to the proposal's institution, as the directory already suggests); there is no staff flag step, and a missed match is acceptable. |
| 30 | Scored links are live: every link reads the latest approved Scored edition, so a replacement reaches everyone without new links. Supersedes decision 11 for Scored links. |
| 31 | Claude builds it. Codex reviews the plan before the build and the code before merge. |
| 32 | The hosted check runs in Production: release with the empty state, then check with the first real Scored proposals using the staff preview, before any link is issued. No sandbox rehearsal. |
| 33 | Feedback requests are a distinct task. The Advisors to consult tab becomes a targeted request: each ticked Board member or consultant gets one separate personal link that shows only the proposals ticked for them, instead of one link per proposal. No advisor email has gone to a consultant [REPORTED by owner]. |
| 34 | Whether the app sends these emails from the CSO's mailbox or staff paste links into their own email is the CSO's choice, to apply the same way across the tabs. **The CSO chose app-sent emails (2026-12-18).** |
| 35 | No feature for proposals added after a feedback request is sent. Those are edge cases; staff email the PDF. |
| 36 | (2026-12-18) All proposals links can be emailed from the app. The CSO or a superuser sends, from their own mailbox. The June 2027 courtesy links already went out by hand. |
| 37 | (2026-12-18) The first real use is the next cycle. All proposals opens to cycles after June 2027 in the same work (step A, decision 39). |
| 38 | (2026-12-18) A link already sent outside the app can be marked "Sent by hand", so a second email is not sent by mistake. |
| 39 | (2026-12-18, after the Codex plan review) Build in two releases: step A opens All proposals to later cycles and adds sending; step B adds Scored on top of it. Each personal link is emailed at most once (by the app or by hand); to send again, revoke and issue a new link. |
| 40 | (2026-12-19) No highlights on Scored links. "Please look at these" goes only through a feedback request (decision 33). Supersedes decision 27; owner decision 2 below is moot. |
| 41 | (2026-12-19) When the Scored workflow ships, the Scored lists tab shows only the new workflow. The old per-person screen is no longer shown or loaded; its code and routes stay until step C. |
| 42 | (2026-12-19) Staff send the chairs both the Recommended Invite and the Recommended Do Not Invite proposals. The Scored page shows them in two sections on one page, with one link per person. Replaces "Scored, or any later status" as the membership rule. |
| 43 | (2026-12-19) Hold until all decided: approval is refused while any ready proposal is Scored without a recommendation to Chairs, so the chairs never see a partial list. |
| 44 | (2026-12-19) No replacement after the vote: once any ready proposal shows Invited or Not Invited, Check refuses for that cycle. The page already sent keeps its two sections; revoking a link is the only way to withdraw a page after the vote. |
| 45 | (2026-12-19) Staff record Recommended Invite or Recommended Do Not Invite directly in Dynamics (Phase I status). The Scored page does not depend on the Workbench recommendation control, which still saves only on sandbox test requests. |
| 46 | (2026-12-19, after the Codex plan review) A ready proposal with Pending Committee Review or a blank Phase I status also blocks approval: every ready proposal must be Not Scored or carry a recommendation. |

## Target

The staff steps are the same as All proposals; the reader is the same page with
different wording.

1. **Prepare.** Check the cycle's Scored proposals and their staff PDFs. Nothing is shared.
2. **Review and approve.** Staff see the count, the proposals not yet Scored, the
   test requests left out and any PDF problems, then approve the Scored set once.
   **Check again** and **Approve replacement** work as they do for All proposals.
3. **Share.** Pick a Board member (their institution badge is set automatically from the
   roster affiliation, with no review step),
   create the link, then **Send** it or **Copy link**.

The reader page is the directory reader (search, discipline and subject filters, sort,
staff PDF) with:

- a title and opening line that say these are the Scored proposals, in two sections by
  recommendation to Chairs (decision 42), not the courtesy directory;
- the total count;
- no highlights (decision 40).

A chair who received the courtesy link gets a second, separate Scored link.

### Empty state

Until a proposal in the chosen cycle is Scored, the Scored tab says: "No June 2027
proposals are Scored yet. Scored proposals can be shared once Scoring has started. To
send the full set as a courtesy, use All proposals." This replaces the message that
started this work.

## Basis in the current code

- [VERIFIED via `lib/db/migrations/124_board_directory.sql`] `board_directory_editions`
  has `scope` as its primary key with a CHECK allowing only `production:J27` and
  `sandbox:J27`. `board_directory_links.scope` references it, and the unique live-link
  indexes are per scope. A second edition per environment needs a migration.
- [VERIFIED via `lib/services/board-directory/access.js`] The reader verifies the token
  audience `board-directory`, then selects the link by digest **and** the scope computed
  from the environment (`directoryScope()`), never from the link row.
- [VERIFIED via `lib/services/board-directory/staff.js`] Actions are `overview`, `check`,
  `approve`, `replace`, `issue`, `revoke` and `adjust`. There is no action to change a
  link after issue. Recipients are roster rows with role `Board` and an email address.
  The cycle (`J27`) is a literal in the cutoff, inventory and document reads.
- [VERIFIED via `lib/services/board-directory/inventory.js`] Membership is: linked to J27,
  Grant program Research, classified ordinary by `classifyTestRequestSnapshot`, and
  `wmkf_readyforreview` true. Rows not ready are counted as pending.
- [VERIFIED via `lib/services/proposal-lists/list-snapshot-service.js`] Scored lists use
  the Workbench discovery filter, `testRequestCountsAsOrdinary`, and `isScoredRow`
  (Scored, or any later Phase I status).
- [VERIFIED via grep of importers] The current Scored-list modules are shared:
  `list-store.js` and `list-link-service.js` are imported by the advisor link and email
  services and by `board-directory/staff.js` (`computeProposalListExpiry`);
  `list-page-service.js` (`resolveStaffVersionPdf`) is imported by the directory and the
  advisor proposal route; `verify-advisor-proposal-token.js` follows the proposal-list
  verifier's contract. Advisor picks, advisor links and advisor email sends live in their
  own tables (migrations 105, 117, 118).

## Design

### Editions and links

[PLANNED] Two migrations, one per release, numbered when each build starts (130 is
already claimed on a Codex branch [VERIFIED via `git ls-tree` across local and remote
branches]; reconfirm with `project-migration-numbers-claimed-off-main`). Each edition is
a **scope value**, not a new key. **Step A's migration:**

- the `board_directory_editions.scope` CHECK becomes one anchored pattern,
  `^(production|sandbox):[JD][0-9]{2}(:scored)?$`. Courtesy scopes are
  `{environment}:{cycle}`, Scored scopes `{environment}:{cycle}:scored`. The two
  existing values (`production:J27`, `sandbox:J27`) match it unchanged, so live J27
  rows and links keep working, and a later cycle needs no migration. The pattern also
  accepts cycles before June 2027; the staff actions refuse those (`isJ27ScopeCycle`);
- the send table (Sending by email).

**Step B's migration:**

- the non-empty `items` CHECK stays for courtesy scopes and is relaxed for Scored scopes,
  so a Scored set can be replaced by an empty one (see Frozen or live). The array-type
  CHECK stays for both;
- no highlights column (decision 40).

Each migration is applied to the sandbox database before its hosted check and to
Production before the code that needs it is merged. The integration tests run the
previous release's code against the expanded schema, so the migration can be applied
ahead of the merge safely.

Why not a `kind` column with a composite key: every current directory query selects by
`scope` alone [VERIFIED via `lib/services/board-directory/staff.js:52,58,66,68,87` and the
reader's `JOIN board_directory_editions e USING (scope)` at
`lib/services/board-directory/access.js:23`]. A distinct scope value never equals another
edition's scope, and the existing per-scope unique indexes
(`board_directory_member`, `board_directory_address`) give each edition its own
one-link-per-member rule.

### Verifying a link

[VERIFIED via `lib/services/board-directory/access.js:9-27` and
`pages/api/external/proposal-list/directory/[token].js`] Today the external request
carries only the token; its subject is the link id, and the scope comes from
`directoryScope()`, which returns the literal `J27`. With more than one cycle the
environment can no longer name the scope. [PLANNED] Each reader (courtesy and Scored)
verifies a token this way, on both the page data and the PDF route:

1. the token's signature and expiry are valid under the current keys (`verifyToken`);
2. its audience is exactly the reader's: `board-directory` for courtesy, a new
   `board-scored` for Scored;
3. the link row is found by token digest, its id equals the token subject, it is not
   revoked and not expired;
4. the row's scope matches the reader's anchored grammar for **this** environment:
   courtesy `^{env}:[JD][0-9]{2}$`, Scored `^{env}:[JD][0-9]{2}:scored$`, where `{env}`
   is `production` or `sandbox` from the same Vercel and Dynamics target classification
   `directoryScope()` uses today, and the reader's switch is on;
5. the cycle used for the PDF lookup and the page label is read from that validated
   scope, never from the request or a literal.

Scored links use their own reader path (`/external/proposal-list/scored/{token}`) and API
route. Tests (with real rows of every kind present): existing J27 courtesy tokens still
open; a later-cycle courtesy link opens; a Scored token fails the courtesy reader and the
reverse; a sandbox row fails in Production and the reverse; a token whose audience and
scope disagree fails; each on both the page data and PDF routes.

### Membership

[PLANNED] Courtesy: the current directory rule, with the cycle as a parameter. Scored:
the same rule plus `isScoredRow`. Ready rows that are not Scored are counted, not listed.

- [VERIFIED via `lib/services/board-directory/inventory.js:80` (the `select`) and
  `lib/services/proposal-lists/list-snapshot-service.js:109-110`] The directory query does
  not read `wmkf_phaseistatus` today, and `isScoredRow` treats a missing value as not
  Scored. [PLANNED] The Scored inventory selects `wmkf_phaseistatus` explicitly and
  refuses the whole check if any row lacks the field in the response, so nothing can be
  approved, as the inventory already does for missing test-marker fields
  [VERIFIED via `lib/services/board-directory/inventory.js:94-96`]. Only a present value
  that is not Scored counts as not Scored. Tests: a response missing the field blocks
  approval; a populated edition becoming genuinely empty can be approved.

- For a J27-or-later row in a readiness-only program, the Workbench discovery predicate
  is readiness alone [VERIFIED via `shared/config/workbenchVisibility.js:104-108`
  (`isDiscoverableRequestRow`) and `:90-94` (`isReadinessOnlyRow`)], so dropping the
  discovery filter changes nothing for Research.
- The test-request rule is deliberately the directory's: `classifyTestRequestSnapshot`
  must say ordinary. The current Scored lists use `testRequestCountsAsOrdinary`, which
  counts every row as ordinary when test isolation is off
  [VERIFIED via `lib/services/test-requests/isolation.js:281-284`]. The directory rule
  never lets a test request through.

### Highlights

None on Scored links (decision 40). Targeted pointers go through feedback requests.

### Frozen or live

Live (decision 30). Every Scored link reads the latest approved Scored edition, as the
directory's links do, so a correction (a proposal unscored, a corrected PDF) reaches every
recipient by approving a replacement, without reissuing links.

[VERIFIED via `lib/services/board-directory/inventory.js:117` and migration 124's
`jsonb_array_length(items) > 0`] Today an empty set cannot be approved. [PLANNED] For
Scored, **Check again** may return no proposals; staff can then approve the empty set,
which withdraws every Scored proposal at once. Links stay valid and the reader says no
proposals are currently shared; both the page data and the PDF route read the empty
edition, so a withdrawn PDF stops opening immediately. Test: a populated Scored edition
replaced by an empty one while links are live.

### Cycle

[PLANNED] Both editions are keyed by cycle and offered for J27 and later cycles
(`isJ27ScopeCycle`), from the page's cycle picker, with no cycle literal
(`feedback-minimize-per-cycle-configuration`). Step A removes the courtesy directory's
`J27` literals [VERIFIED via `lib/services/board-directory/access.js:12-13,43`,
`lib/services/board-directory/inventory.js:81,104,117`,
`lib/services/board-directory/staff.js:15`,
`shared/components/proposal-lists/ProposalLists.js:490`,
`shared/components/proposal-lists/DirectoryStaff.js:143` and
`shared/components/proposal-lists/Directory.js:63`]: the staff actions take the cycle
in the request and check it, the reader takes it from the validated link (Verifying a
link, item 5), and labels come from the cycle name.

### Staff panel and cycle changes

[VERIFIED via `shared/components/proposal-lists/DirectoryStaff.js:103-139`] The panel
loads its overview once on mount and has no guard against late responses. [PLANNED] The
panel is keyed by cycle and kind, so a cycle change mounts a fresh panel; every request
carries that cycle and kind; a response that arrives after a change is dropped. Tests:
switching cycles during a check, an overview load and a send preview never shows the
other cycle's edition, recipients or links.

### Switch

[PLANNED] A new environment flag, `BOARD_SCORED_READY`, read like `BOARD_DIRECTORY_READY`.
The migration is applied first; the flag is set per environment after it.

## Sending by email (decisions 34, 36 to 39)

The CSO chose app-sent emails for all three links (decision 34). [VERIFIED via
`lib/services/proposal-lists/advisor-email-service.js`] Advisor emails already send from
the CSO's mailbox through a Dynamics email activity, with a preview check, a lease, a
correlation key, a record of sends and "Mark as sent". [VERIFIED via
`shared/components/proposal-lists/DirectoryStaff.js:169-180`] All proposals has no send
step today; staff copy each link.

[PLANNED] One email per personal link, for courtesy and Scored links:

- **Who sends:** the CSO (`getRole('cso')`) or a superuser (`dynamics_user_roles.role =
  'superuser'`, as `requireSuperuser` in `lib/utils/auth.js` reads it), from their own
  mailbox (decision 36). Checked on the server at prepare, at send intent and at "Sent by
  hand". A prepared email can be sent only by the person who prepared it.
- **Its own send record.** [VERIFIED via
  `lib/services/proposal-lists/advisor-email-store.js:71-124` and migration 118] The advisor
  send queries are keyed by cycle, kind and roster id, and the item rows reference
  `advisor_proposal_links`. Directory sends in that table would block or mark stale the
  advisor emails to the same Board member. So a new table, keyed on the personal link
  (`board_directory_links.id`), holds the states prepared, activity created, send
  requested, sent, failed, and sent by hand, with the lease, hashes and manual
  resolution. It stores no URL and no composed body.
- **One email per link (decision 39).** A partial unique index on the link id where the
  state is send requested, sent or sent by hand allows at most one such record per link,
  whichever way it went out. Send intent and "Sent by hand" both write under that index,
  so a race between them, or between two senders, leaves exactly one; the loser is told
  to refresh. A prepared email whose link already has such a record is refused. To send
  again, staff revoke the link and issue a new one.
- **The link stays reserved after a possible send.** [VERIFIED via
  `lib/services/proposal-lists/advisor-email-service.js:503-522` and
  `lib/services/proposal-lists/advisor-email-store.js:251-263`] The advisor sender, on
  finding a send-requested email back in Draft, returns it to activity created and clears
  the request, which would release the unique index above. [PLANNED] The directory sender
  never does this. Once send intent is recorded, the link is released only on firm proof
  that nothing was sent: the transport's own pre-dispatch failure (`dispatched: false`,
  `advisor-email-service.js:625-629`) or a terminal Dynamics status that is not a send.
  A Draft after an unclear dispatch keeps the record send requested; there is no manual
  release, because an email missing from Sent Items may still be accepted later. Staff
  either "Mark as sent" (after finding it in Sent Items) or revoke the link and issue a
  new one (decision 39), which also stops a late-arriving email's link from opening.
  Tests: an unclear timeout followed by Draft, then a second prepare and a "Sent by hand"
  attempt (both refused), then delayed acceptance (recorded as sent); and revoke and
  reissue after an unclear send, where the old link no longer opens.
- **Sent by hand is not "Mark as sent".** "Sent by hand" records that the link went out
  outside the app; it has no Dynamics email. "Mark as sent" confirms an app send that
  Dynamics never confirmed (as for advisor emails), and applies only to a send requested
  record.
- **Shared transport, not shared rules.** The Dynamics sequence (create the activity with
  a correlation key, check it matches, record intent, send, read back) is reused, with its
  own correlation-key prefix. The freshness check is the directory's own. [PLANNED]
  Whether to extract the sequence into a helper or copy it is decided at build time,
  after the contract review: extracting it touches the live advisor sender.
- **Refuse a stale or unusable send.** At prepare and again just before send intent: the
  recovered token passes the reader's own verification (Verifying a link, items 1 to 4,
  for the link's kind), so a token signed with a retired key or a reader switched off is
  caught before it is emailed; the link is not revoked or expired; its end date equals the
  current Board meeting cutoff ("Update expiration" first otherwise); the person is still
  a Board member on the roster and their roster email still equals the link's email. The
  body names no proposal count, so replacing the edition does not change an email
  already previewed.
- **The link points at the deployment that checked it.** [VERIFIED via
  `lib/services/board-directory/staff.js:25-32` and
  `lib/services/deliberation-briefing/briefing-link-service.js:53-78`] Link addresses are
  built from a configurable public origin (an override or `NEXTAUTH_URL`) that is not tied
  to the deployment whose reader verified the token. [PLANNED] At prepare and at send the
  full link URL is checked: its origin must equal the origin the staff request arrived on
  (the deployment the sender is using, whose reader verified the token), and its path
  must be the reader path for the link's kind. The URL is part of the preview hash (it
  is never stored). Tests: a link built for another site, and an unknown request origin,
  are both refused. (Live for step A since PR #780; the first draft of
  this rule named a per-environment public origin, which had no source independent of
  the configured base URL.)
- **Wording.** Its own default subject and message and its own saved-wording key. The
  original advisor text ("each link opens one proposal") does not fit. Draft default, for the
  owner to edit: subject "Proposals for the upcoming Board meeting from the W. M. Keck
  Foundation"; message "Dear {{name}},\n\nThe link below opens all of this cycle's
  proposals in one searchable page. It needs no login and works until the Board meeting.
  Please do not forward it." Scored has its own default, worded for the two
  sections (decision 42).
- **Outside Production.** The Board roster is real in the sandbox too. A send outside
  Production goes only to the signed-in sender's own address. The server checks this at
  prepare and again immediately before the Dynamics send, against the activity's one To
  party. This is also how step A is checked on a Preview deployment without emailing
  anyone.
- **Copy link stays** for a one-off message.
- **Durable surfaces:** the migration and manifest, the Atlas page, the API matrix row if a
  new route is added, the credentials runbook only if a new switch is added.

## Feedback requests (decisions 33–35, complete in Production)

Share Proposals → Feedback requests keeps the advisor picks, sender rules and test isolation.
A preview freezes the proposal titles and institutions on the existing send items and stores
one sealed `advisor-feedback` token and digest on the send. Send rechecks the picks, recipient
and preview. The link opens when the ledger records send intent (`send_requested`), before
the last Dynamics draft check. This keeps a delivered link usable during uncertain
delivery and after confirmation (`sent`). A reset to draft or a terminal failure
closes access. This does not mark the email sent or permit a second dispatch.
The reader lists the original selections still active for this person and opens their staff PDFs. It offers search and
institution filtering above ten proposals. Feedback goes by email. Later additions require a
separate PDF. Unticking and re-ticking cannot restore access through the old request.

To test the reader locally, run `tests/integration/advisor-email-sends.pg.test.js`
with `TEST_REQUEST_LEDGER_TEST_URL` pointing to isolated loopback Postgres and
`FEEDBACK_READER_TEST_PORT` set to the port of a running local production build.
Chromium loads the built page. The Next API handler reads the isolated ledger.
The test substitutes the Board date check, PDF source, DAL context and rate limiter.

[VERIFIED via migration tracker, Vercel, send ledger and Justin] Migration 133 applied
on 2026-12-20 UTC. Production deployed `17ddb5ff5` including `72f82e804`.
The preview used single-link wording. Dynamics accepted the staff-only email for
J27 test request 1003528 and Justin confirmed the result. Feedback Requests are
complete. Existing individual links retain their original checks. Preserve the
feedback reader during step C.

## Build steps

Two releases, then the retirement (decision 39).

**Step A: All proposals for any cycle, and sending.** Tier 2 branch from `origin/main`.

1. Step A's migration (scope pattern, send table), courtesy staff actions and reader taking the
   cycle as above, send prepare and send, "Sent by hand", staff panel keyed by cycle with
   Send beside Copy link.
2. Tests: unit tests; integration tests in `tests/integration` against real Postgres rows
   (run by the Postgres integration CI job) with minted tokens through the page data and
   PDF routes, covering the verifier cases, the one-email-per-link races, stale
   previews, the non-production recipient rule and cycle switching.
3. Durable surfaces: the migration and manifest, `docs/atlas/postgres-board-directory.md`
   (scope grammar, send table), `docs/API_ROUTE_SECURITY_MATRIX.md` for any new route
   (the staff route `/api/workbench/board-directory` row is at line 445), route counts in
   `CANONICAL_COUNTS`. Gates: `check:migrations-manifest`, `check:atlas`,
   `check:api-routes`, `check:fact-consistency`.
4. Owner applies step A's migration to the sandbox database.
5. Hosted check on a Preview deployment against the sandbox, with June 2027 data: prepare
   and send an email (it goes to the sender), open the emailed link, open a PDF, mark
   another link "Sent by hand", switch cycles.
6. Codex reviews the code (decision 31); owner applies the migration to Production, then
   merges. Live J27 links are re-opened by the owner after release to confirm they still
   work.

**Step B: Scored.** Same shape, reusing step A.

1. Step B's migration (Scored items rule), the `board-scored`
   reader, Scored membership with the phase status guard, empty-set withdrawal,
   `BOARD_SCORED_READY` (a row beside `BOARD_DIRECTORY_READY` in
   `docs/CREDENTIALS_RUNBOOK.md`, line 325), the Scored staff panel with its empty state,
   and Scored email wording.
2. Integration tests as in step A, plus courtesy/Scored isolation in both directions, an
   edition replaced by an empty one, and a missing phase status. Owner applies step B's
   migration to the sandbox before checking it on a Preview deployment.
3. Hosted check (decision 32): production has no Scored J27 proposals until Scoring
   starts [REPORTED by owner, decision 28]. Release with the empty state; once the first
   proposals are Scored, prepare and approve a Scored edition and look at it in the staff
   preview before any link is issued. [VERIFIED via
   `shared/components/proposal-lists/DirectoryStaff.js:27-32`] That preview renders the
   items in the page and does not use a token, the external routes or the PDF lookup, so
   it checks the content only; the reader and PDF path are covered by the integration
   tests and by opening the first real link.
4. Codex reviews the code; owner applies step B's migration to Production, merges and sets
   `BOARD_SCORED_READY=on`.

**Step C: Retire the old Scored lists (last, in two releases).** Only after a real Scored
link has been sent and opened, PDF included.

1. Application release: remove the create, rebuild, highlight and revoke list actions,
   the `/external/proposal-list/{token}` page and its `context` and `document` routes, and
   the staff read paths backed by the old tables [VERIFIED via
   `pages/api/workbench/proposal-lists.js:132-142`: the `linkId` detail read and the
   default overview read], with their client callers. The same route keeps serving
   advisor picks, links and emails; check each of those separately after the release.
2. A later migration drops `proposal_list_links` and `proposal_list_items`, so the
   application change can be rolled back before the data is gone.
3. Before either: grep live callers again, read production row counts with the owner's
   permission (November rehearsal test lists may exist), and stop if anything is live.
   Keep advisor picks, advisor links, advisor emails and every shared helper they use.

[VERIFIED via a read-only Production query, owner-approved, 2026-12-19] `proposal_list_links`
holds 3 links (created 2026-11-19 and 2026-11-20, the November rehearsal) and
`proposal_list_items` 6 items. Two links are revoked; one, created 2026-11-20 04:26 UTC, is
unrevoked and expires 2027-06-11, so it still opens. Since decision 41 the old staff screen is
not shown, so it cannot be revoked from the app. Owner decision (2026-12-19): step C waits
entirely until a real Scored link has been sent and opened.

## Step B as built (2026-12-19, PR #783)

[LIVE in Production since PR #783, merged 2026-12-19 (`824fd6343`); migration 132 applied to Production 2026-12-19; `BOARD_SCORED_READY=on` (Config) in Production] Owner decision 41
(2026-12-19): the Scored lists tab shows only the new workflow; the old per-person screen is no
longer shown or loaded, and its code and routes stay until step C.

- **One code path, two kinds.** `lib/services/board-directory/access.js` `KINDS` holds each
  kind's audience (`board-directory`, `board-scored`), anchored scope grammar, reader path and
  token op. `kindOf` accepts only `courtesy` (the default when absent) and `scored`. Scored also
  needs `BOARD_SCORED_READY=on` on top of `BOARD_DIRECTORY_READY`. `cycleOfScope` keeps its
  courtesy-only default; `linkOfScope` reads either kind from a stored scope for the email
  actions, so Send and Mark as sent take the kind from the link row, never the request.
- **Membership.** `inventory(cycle, 'scored')` selects `wmkf_phaseistatus`, refuses the check
  when any row lacks it, lists `isScoredRow` rows and counts the rest of the ready rows as
  `notScored`. [SUPERSEDED by decisions 42 to 44, see "Step B revision: two sections"] The
  first build used `isScoredRow` (every later Phase I status counted as Scored).
- **Empty sets.** Migration 132 relaxes the non-empty items CHECK for `:scored` scopes only.
  `manageDirectory` refuses an empty first approval; an empty replacement is allowed and the UI
  warns that it withdraws every Scored proposal.
- **Badge.** A Scored link stores the roster affiliation as written; the reader matches it to
  each item's institution or formal name without case, so later-Scored proposals match too.
  Courtesy links keep their staff-reviewed flags (now also compared without case).
- **Email.** The step A sender handles both kinds: the reader verifier and path come from the
  link's kind, and Scored has its own default wording (`SCORED_EMAIL_SEED`) and saved key
  (`scored_email_template`, reserved from the generic preferences route).
- **Codex code review (2026-12-19), fixed.** Mark as sent did not re-check the link: a
  waiting email could be confirmed for a Scored link with the Scored switch off, or for a link
  of another environment. It now reads the link and requires `linkOfScope` before any change
  (revoked or expired links stay resolvable). The same gap existed for step A's courtesy links.
- **Tests.** `tests/unit/board-scored.test.js`, `tests/unit/board-scored-inventory.test.js`, Scored cases in the directory email and view
  tests, and `tests/integration/board-scored-reader.pg.test.js` (real Postgres: migration 132
  replay, isolation both ways on page data and PDF, the Scored switch, empty replacement).

Released 2026-12-19: Codex code reviews approved; owner applied migration 132 to Production (only
132 applied), set `BOARD_SCORED_READY=on` (Config) in Production before the merge, and merged PR
#783; the production deploy succeeded. No sandbox or Preview check was run (decision 32).
Remaining: the release check of decision 32 once staff record recommendations to Chairs in
Dynamics; the first Check on the Scored tab is the first live read of `wmkf_phaseistatus` and
readiness through this path ("Scoring status is missing" or "Readiness is missing" would mean a
field is not returned). Then step C.

## Step B revision: two sections (decisions 42 to 46) [LIVE, PR #783, 2026-12-19]

Facts behind it:
- [VERIFIED via `lib/services/workbench/scoring-service.js:21,77` and `shared/config/j27Scoring.js:8`]
  The recommendation to Chairs is stored in `wmkf_phaseistatus` as 707510005 (Recommended Invite) or 707510006 (Recommended Do Not
  Invite). The Workbench Scoring card can write it, but outside a designated Preview rehearsal it
  saves only on sandbox factory test requests [VERIFIED via `lib/services/workbench/scoring-service.js:52-68`],
  so for real proposals staff set it in Dynamics (decision 45). The chairs' vote, 100000003 (Invited) or 100000002 (Not Invited), overwrites the same
  field. No app writer for the vote values was found (`rg` over `lib`), so it is entered in
  Dynamics. After the vote the recommendation is no longer in this field
  [VERIFIED via `lib/services/workbench/j27-read-model.js:127-150`: both vote values map to
  `chairsRecommendation: 'inferred-yes'`].
- [VERIFIED via `lib/services/board-directory/staff.js:87-91`] Approve and Replace run the
  inventory again, so a refusal raised there applies at approval, not only in the Check preview.
- [VERIFIED via `lib/services/board-directory/access.js:111`] The reader projection lists item
  fields explicitly; a new item field must be added there.

Design:
- **Classifier.** A new `scoredSection(row)` in `lib/services/board-directory/inventory.js`
  maps every `wmkf_phaseistatus` value of a ready, ordinary row to exactly one outcome:

  | Status | Outcome |
  |---|---|
  | Recommended Invite (707510005) | listed, `recommendation: 'invite'` |
  | Recommended Do Not Invite (707510006) | listed, `recommendation: 'do-not-invite'` |
  | Scored (100000004) | `awaitingRecommendation`; approval refused (decision 43) |
  | Invited (100000003), Not Invited (100000002) | the whole check refused (decision 44) |
  | Not Scored (100000005) | counted in `notScored`; not listed, does not block |
  | Pending Committee Review (100000000), blank | `unscored`; approval refused (decision 46) |
  | Any other value | `unrecognised`; approval refused |

  `isScoredRow` stays unchanged for the old screen until step C.
- **Edition item.** Each Scored item stores `recommendation`, written at approval. The reader
  renders sections only from the stored edition, never from a live read, so a page keeps its
  sections after the vote. `publicDirectory` passes `recommendation` through; a Scored edition
  item without a valid value makes the page unavailable, never silently dropped.
- **Refusals at approval.** `validateApproval` (Scored only) refuses while `unscored`,
  `awaitingRecommendation` or `unrecognised` is non-empty. The vote refusal is raised in the inventory, so Check, Approve
  and Replace all stop: "The chairs' decisions are recorded for N proposals. The Scored page
  cannot be replaced after the vote; revoke a link to withdraw a page." It also blocks the empty
  replacement after the vote.
- **Race during the PDF scan (Codex plan review).** The statuses are read before the SharePoint
  scan, which can take a while. Before writing, Approve and Replace read the cycle's statuses
  again and refuse if any ready proposal's outcome or recommendation changed. What remains is the
  short gap between that read and the database write; a vote entered in Dynamics in that gap is
  not seen. Revoke still works.
- **Malformed edition (Codex plan review).** The check of each Scored item's `recommendation`
  sits in the shared link verification, so both the page data and the PDF request refuse a link
  whose edition has an item without a valid value. An empty edition stays valid.
- **Reader.** Two sections, "Recommended to invite" and "Recommended not to invite", each with
  its count and the usual discipline grouping inside; keyword search filters both. A section with
  no proposals says so. Title "Scored research proposals"; the intro says staff recommend whether
  to invite each proposal. The "recommended to go forward" wording goes from the page and from
  `SCORED_EMAIL_SEED`, and from the staff guidance and empty states on the Scored tab. A saved
  personal Scored wording takes precedence over the seed: none should exist yet, but staff check
  their saved wording before the first send.
- **Staff preview.** Counts per section, plus the blocking lists (no recommendation yet,
  unrecognised status) with Approve disabled while either is non-empty.
- **Migration 132.** Unchanged; it is not applied anywhere, and the item shape is checked in
  code, not in SQL.
- **Codex code review (2026-12-19), fixed.** A missing or malformed readiness value counted as
  not ready, so a voted or undecided proposal could escape the hold and the freeze (and the
  confirmation read could repeat the omission). Scored reads now refuse unless every ordinary row
  has readiness true, false or null. The reader test now puts opposing recommendations in the
  same discipline, so it fails if the section filter is lost.
- **Timing (consequence).** Scored links can go out only after every Scored proposal has a
  recommendation, later than the end of Scoring.

## Owner decisions needed

1. **[DECIDED 2026-12-19, decision 40: dropped]** **Highlights on Scored links.** With feedback requests as their own link (decision 33),
   do Scored links still need per-person highlights (decision 27), or does the feedback
   request replace them?
2. **[MOOT, decision 40]** **Highlights in the results** (only if 1 keeps highlights). Should a highlighted
   proposal also appear in its normal place in the results, or only at the top, as
   decision 8 said?
