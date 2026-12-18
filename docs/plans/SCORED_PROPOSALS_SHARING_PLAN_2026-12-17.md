---
title: Share Scored proposals the same way as All proposals
domain: workbench
kind: plan
status: draft
summary: "Rebuild the Scored lists tab of Share Proposals on the All proposals (June Board directory) workflow: one approved Scored edition per cycle, personal no-login links for Board members with per-person highlights, and the searchable directory reader worded as the proposals recommended to go forward. The current per-person frozen Scored lists are retired last. Owner decisions 24 to 38, 2026-12-17 and 18; app-sent emails for every link. Draft for owner review; nothing built."
canonical: false
cataloged: 2026-12-17
last_verified: 2026-12-18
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
`[ASSUMED]` is unconfirmed. Nothing in this plan is built.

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
| 27 | Per-person highlights stay on Scored links. They are for Board members with domain expertise; the chairs read everything. |
| 28 | Scoring is at least a month away (no earlier than about 2027-01-17). No real Scored-list link has been sent [REPORTED by owner]. |
| 29 | Staff do not review institutional conflicts. Board members may see every proposal, must not vote on their own institution's, and can read the affiliation themselves. A "Your institution" badge may appear on the reader's page when it is computed automatically (exact match of the roster affiliation to the proposal's institution, as the directory already suggests); there is no staff flag step, and a missed match is acceptable. |
| 30 | Scored links are live: every link reads the latest approved Scored edition, so a replacement reaches everyone without new links. Supersedes decision 11 for Scored links. |
| 31 | Claude builds it. Codex reviews the plan before the build and the code before merge. |
| 32 | The hosted check runs in Production: release with the empty state, then check with the first real Scored proposals using the staff preview, before any link is issued. No sandbox rehearsal. |
| 33 | Feedback requests are a distinct task. The Advisors to consult tab becomes a targeted request: each ticked Board member or consultant gets one separate personal link that shows only the proposals ticked for them, instead of one link per proposal. No advisor email has gone to a consultant [REPORTED by owner]. |
| 34 | Whether the app sends these emails from the CSO's mailbox or staff paste links into their own email is the CSO's choice, to apply the same way across the tabs. **The CSO chose app-sent emails (2026-12-18).** |
| 35 | No feature for proposals added after a feedback request is sent. Those are edge cases; staff email the PDF. |
| 36 | (2026-12-18) All proposals links can be emailed from the app. The CSO or a superuser sends, from their own mailbox. The June 2027 courtesy links already went out by hand. |
| 37 | (2026-12-18) The first real use is the next cycle, so the work ships with the Scored build, and All proposals opens to cycles after June 2027 in the same release. |
| 38 | (2026-12-18) A link already sent outside the app can be marked "Sent by hand", so a second email is not sent by mistake. |

## Target

The staff steps are the same as All proposals; the reader is the same page with
different wording.

1. **Prepare.** Check the cycle's Scored proposals and their staff PDFs. Nothing is shared.
2. **Review and approve.** Staff see the count, the proposals not yet Scored, the
   test requests left out and any PDF problems, then approve the Scored set once.
   **Check again** and **Approve replacement** work as they do for All proposals.
3. **Share.** Pick a Board member (their institution badge is set automatically from the
   roster affiliation, with no review step), choose their highlights,
   create the link and **Copy link**. Staff can change a link's highlights later without
   changing the link.

The reader page is the directory reader (search, discipline and subject filters, sort,
staff PDF) with:

- a title and opening line that say these are the proposals recommended to go forward,
  not the courtesy directory;
- the total count;
- a **Highlighted for you** group at the top when the person has highlights. Each
  highlighted proposal also stays in its normal place in the results, so search and
  filters still find it. This revises decision 8 (highlights only at the top), which was
  made for a page without search; see owner decision 4 below.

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

[PLANNED] One migration, numbered when the build starts (130 is already claimed on a
Codex branch [VERIFIED via `git ls-tree` across local and remote branches]; reconfirm
with `project-migration-numbers-claimed-off-main`). The Scored edition is a new **scope
value**, not a new key:

- widen the `board_directory_editions.scope` CHECK to also accept
  `production:{cycle}:scored` and `sandbox:{cycle}:scored` for J/D cycle codes (a pattern,
  so a later cycle needs no migration); the two existing values stay valid;
- add `highlights JSONB NOT NULL DEFAULT '[]'` (request numbers) to
  `board_directory_links`.

Why not a `kind` column with a composite key: every current directory query selects by
`scope` alone [VERIFIED via `lib/services/board-directory/staff.js:52,58,66,68,87` and the
reader's `JOIN board_directory_editions e USING (scope)` at
`lib/services/board-directory/access.js:23`]. A composite key would make those queries
see both editions until all of them were rewritten in the same release. A distinct scope
value never matches `scope = 'production:J27'`, so the live courtesy links and their
code are untouched; the existing per-scope unique indexes already give each Scored
edition its own one-link-per-member rule. The migration test checks that an existing
courtesy link still verifies and that its overview lists no Scored links.

### Link isolation

[PLANNED] Scored links use their own token audience (`board-scored`), their own reader
path (`/external/proposal-list/scored/{token}`) and their own API route. The courtesy
verifier already requires the exact courtesy scope in SQL
[VERIFIED via `lib/services/board-directory/access.js:18-26`: audience check, then
`l.scope = ${scope}` from `directoryScope()`], so a Scored link row cannot satisfy it. The
Scored verifier checks the `board-scored` audience and a `:scored` scope for the current
environment. Tests cover both directions with real rows of each kind present.

### Membership

[PLANNED] The directory rule plus Scored: linked to the cycle, Grant program Research,
ordinary by `classifyTestRequestSnapshot`, ready for review, and `isScoredRow`. Ready rows
that are not Scored are counted, not listed.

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

[PLANNED] Set when the link is created and editable afterwards (a new `highlight` action
that replaces the link's whole set, checked against the current edition). Highlights
never pre-fill from advisor ticks (decision 20), but the picker shows who each proposal
was ticked for, as the current highlight editor does [VERIFIED via
`shared/components/proposal-lists/ProposalLists.js:190-191`]. After **Approve
replacement**, a highlighted proposal no longer in the Scored set is not shown to the
reader, and staff see it flagged on that link.

### Frozen or live

Live (decision 30). Every Scored link reads the latest approved Scored edition, as the
directory's links do, so a correction (a proposal unscored, a corrected PDF) reaches every
recipient by approving a replacement, without reissuing links.

### Cycle

[PLANNED] The Scored edition is keyed by cycle and offered for J27 and later cycles
(`isJ27ScopeCycle`), using the page's cycle picker, with no cycle literal
(`feedback-minimize-per-cycle-configuration`). The courtesy directory's own `J27`
literals are not changed by this work; they are a follow-up for its owner.

### Switch

[PLANNED] A new environment flag, `BOARD_SCORED_READY`, read like `BOARD_DIRECTORY_READY`.
The migration is applied first; the flag is set per environment after it.

## Feedback requests (Advisors to consult) [PLANNED, after Scored]

Decisions 33 to 35. A third personal link, built on the same parts after the Scored work:

- **Who:** any Board member or consultant ticked on a proposal (the current advisor
  picks, unchanged). A chair who also has courtesy and Scored links gets a third,
  separate link, because a feedback request is a distinct task.
- **What the page shows:** only the proposals ticked for that person, on the same reader
  page, worded as a request for feedback. Search and filters appear only on long lists.
- **Contents:** [PLANNED] the proposals in the request when it is sent. Removing a
  proposal (which also removes the tick) stops it opening. A proposal ticked after the
  request is sent is not added; staff email its PDF (decision 35).
- **Sending:** the app sends it from the CSO's mailbox (decision 34), with the review,
  preview and record of sends the advisor emails have today. The email carries one link
  instead of one link per proposal.
- **Current per-proposal advisor links:** no consultant has received one [REPORTED by
  owner]. [ASSUMED] Whether any Board member has; check read-only with the owner's
  permission before retiring them.

## Build steps

1. **Data and services (Tier 2 branch).** Migration, kind-aware staff actions with
   membership by Scored, `highlight` action, Scored verifier and API route. Unit tests,
   isolated Postgres rehearsal as for the directory, both-direction isolation tests.
   Durable surfaces in the same branch: the migration and manifest, the Atlas page
   `docs/atlas/postgres-board-directory.md` (Scored scope, `highlights`), two new rows in
   `docs/API_ROUTE_SECURITY_MATRIX.md` (the Scored external route; the staff route if not
   reusing `/api/workbench/board-directory`, whose row is at line 445), route counts in
   `CANONICAL_COUNTS`, and a `BOARD_SCORED_READY` row beside `BOARD_DIRECTORY_READY` in
   `docs/CREDENTIALS_RUNBOOK.md` (line 325). Gates: `check:migrations-manifest`,
   `check:atlas`, `check:api-routes`, `check:fact-consistency`.
2. **Staff tab.** The Scored lists tab becomes the same three-step panel as All
   proposals, parameterised by kind, with the empty state and the highlight picker.
3. **Reader.** `Directory.js` takes a title, an opening line and highlights; the Scored
   page and route wrap it.
4. **Hosted check (decision 32).** Production has no Scored J27 proposals until Scoring
   starts [REPORTED by owner, decision 28]. Release first with the empty state, then,
   once the first real proposals are Scored, prepare and approve a Scored edition and
   check the page through the staff preview without issuing a link (the directory's staff
   tab already previews the page per member [VERIFIED via
   `shared/components/proposal-lists/DirectoryStaff.js:27-29,94,173`]). Factory test
   requests are excluded by the membership rule, as in the directory.
5. **Release.** Codex reviews the code (decision 31). Owner applies the migration, merges,
   sets `BOARD_SCORED_READY=on` and checks the empty state. All before Scored links are
   needed.
6. **Retire the old Scored lists (last, separate).** Only after step 5 is checked. Remove
   the create, rebuild, highlight and revoke list actions, the
   `/external/proposal-list/{token}` page and its `context` and `document` routes, and
   then the `proposal_list_links` and `proposal_list_items` tables. Keep advisor picks,
   advisor links, advisor emails and every shared helper they use. Before removing
   anything, grep live callers again, read production row counts with the owner's
   permission (November rehearsal test lists may exist), and stop if anything is live.

## Sending by email (decisions 34, 36 to 38)

The CSO chose app-sent emails for all three links (decision 34). [VERIFIED via
`lib/services/proposal-lists/advisor-email-service.js`] Advisor emails already send from
the CSO's mailbox through a Dynamics email activity, with a preview check, a lease, a
correlation key, a record of sends and "Mark as sent". [VERIFIED via
`shared/components/proposal-lists/DirectoryStaff.js:169-180`] All proposals has no send
step today; staff copy each link.

[PLANNED] One email per personal link, for All proposals first, then Scored and feedback
links:

- **Who sends:** the CSO (`getRole('cso')`) or a superuser (`dynamics_user_roles.role =
  'superuser'`, as `requireSuperuser` in `lib/utils/auth.js` reads it), from their own
  mailbox (decision 36). The check runs on the server at prepare and again at send.
- **Its own send record.** [VERIFIED via
  `lib/services/proposal-lists/advisor-email-store.js:71-124` and migration 118] The advisor
  send queries are keyed by cycle, kind and roster id, and the item rows reference
  `advisor_proposal_links`. Directory sends in that table would block or mark stale the
  advisor emails to the same Board member. So a new table, keyed on the personal link
  (`board_directory_links.id`), holds the same states (prepared, activity created, send
  requested, sent, failed), lease, hashes and manual resolution. It stores no URL and no
  composed body. One unresolved send per link. Scored and feedback links later use the
  same table because they are rows in the same link table.
- **Shared transport, not shared rules.** The Dynamics sequence (create the activity with
  a correlation key, check it matches, record intent, send, read back) is reused. The
  freshness check is the directory's own. [PLANNED] Whether to extract the sequence into a
  helper or copy it is decided at build time, after the contract review: extracting it
  touches the live advisor sender.
- **Refuse a stale send.** At send time: the link is not revoked or expired, its end date
  equals the current Board meeting cutoff ("Update expiration" first otherwise), the
  roster email still equals the link's email, and the token unseals and matches its
  digest. The body names no proposal count, so replacing the edition does not change an
  email already previewed.
- **Wording.** Its own default subject and message and its own saved-wording key. The
  advisor text ("each link opens one proposal") does not fit. Draft default, for the
  owner to edit: subject "Proposals for the upcoming Board meeting from the W. M. Keck
  Foundation"; message "Dear {{name}},\n\nThe link below opens all of this cycle's
  proposals in one searchable page. It needs no login and works until the Board meeting.
  Please do not forward it."
- **Outside Production.** The Board roster is real in the sandbox too. A send outside
  Production goes only to the signed-in sender's own address, enforced on the server. This
  is also how the feature is checked on a Preview deployment without emailing anyone.
- **Sent by hand (decision 38).** A staff member can mark a link "Sent by hand". The mark
  is a send record with no Dynamics email; it hides Send for that link.
- **Copy link stays** for a one-off message.
- **Durable surfaces:** the migration and manifest, the Atlas page, the API matrix row if a
  new route is added, the credentials runbook only if a new switch is added.

### Opening All proposals to later cycles (decision 37)

[VERIFIED via `lib/services/board-directory/access.js:9-14,43`,
`lib/services/board-directory/inventory.js:81,104,117`,
`lib/services/board-directory/staff.js:15`, migration 124's scope CHECK and
`shared/components/proposal-lists/ProposalLists.js:490`] The directory is tied to J27 in
the code and the database. [PLANNED] The scope becomes `{production|sandbox}:{cycle}`,
the CHECK a pattern, and the cycle comes from the page's cycle selector. Existing J27 rows
keep their scope value, so live J27 links keep working.

## Owner decisions needed

1. **Highlights on Scored links.** With feedback requests as their own link (decision 33),
   do Scored links still need per-person highlights (decision 27), or does the feedback
   request replace them?
2. **Highlights in the results** (only if 1 keeps highlights). Should a highlighted
   proposal also appear in its normal place in the results, or only at the top, as
   decision 8 said?
