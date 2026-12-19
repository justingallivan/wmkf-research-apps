---
title: J27 proposal lists for Program Chairs and Board experts
domain: workbench
kind: plan
status: active
summary: "Personal no-login pages listing the scored J27 proposals for Program Chairs and Board members, with highlighted proposals on top and a link to each proposal's staff version. Production-live with keyword sections; the CSO pastes each link into their own email. Advisor picks and scored-only membership are live (PR #654); since 2026-12-02 picks no longer pre-fill highlights and are collated per advisor for the CSO (decision 20). For J27 and later, membership uses the Grant program, not the Program field."
canonical: false
cataloged: 2026-11-18
last_verified: 2026-11-19
owner: product-engineering
related:
  - lib/services/proposal-lists/list-link-service.js
  - lib/services/proposal-lists/list-snapshot-service.js
  - lib/services/proposal-lists/list-page-service.js
  - lib/external/verify-proposal-list-token.js
  - docs/atlas/postgres-proposal-list-links.md
---

# J27 proposal lists for Program Chairs and Board experts

State labels: `[VERIFIED via X]` was read or run in the build session (2026-11-18),
`[MERGED, OFF]` is in source on `main` (merged 2026-11-19 at the owner's direction) with
its flag unset, `[PLANNED]` is intent, `[ASSUMED]` is unconfirmed.

## What the owner asked for (2026-11-18)

Soon after proposals arrive on December 7, and once intake is complete:

1. **Program Chairs** receive one link to a page listing every submitted proposal:
   title, institution, PI. Proposals are grouped by major area (all neuroscience
   together, all physics together), each area behind a caret that starts closed. Each
   title opens the staff version of that proposal with no login.
2. **Board members with domain expertise** receive the same page, with the proposals
   staff want their view on highlighted at the top and every other proposal below as a
   courtesy.

This is the design for alignment-log decision D34 (2026-10-28), "Program Chairs and
Board members get proposals through magic links", whose mechanism was left open
[VERIFIED via `docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md:70`]. It is earlier and larger
than the January 14 "First Cut" packet of about 50 summaries (same log, line 19); the
same list mechanism could carry that packet later.

## Owner decisions (2026-11-18)

| # | Decision |
|---|---|
| 1 | Sections come from the keyword characterization Connor's Power Automate AI review (step 3, confirmed live 2026-11-30; it runs after the documents step, not at submission) writes as the request's primary discipline `wmkf_programareaserved` and `wmkf_ai_keywords`, as written; the coordinator may repoint the primary discipline at step 4 [REPORTED by Connor 2026-11-20, see `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md`]. No staff control to move a proposal between sections. |
| 2 | Titles open the staff version (`{AKA}_Staff-Version_{Request#}.pdf`; once a primary keyword exists, Connor's step 5 names it `{AKA}_{Primary Keyword}_Staff-Version_{Request#}.pdf` [REPORTED by Connor 2026-11-20]; the matcher accepts both because it keys on the `_Staff-Version_{number}.pdf` ending), not the reviewer copy. |
| 3 | Chairs are marked on the existing Board roster; one roster serves both audiences. |
| 4 | Each person gets their own link, and each proposal opens directly from it. |
| 5 | Delivery is one link to a page, not a long email of links. |
| 6 | Everyone with a link can open every proposal on their list (narrowed by decision 15 to the scored proposals; first stated as every submitted proposal). Chairs are responsible for all proposals in their area; other Board members get curation on top of full access. |
| 7 | Chairs' sections all start collapsed; no per-chair personalization. One chair is a geologist interested in the physical sciences, the other a physician with broad interests. |
| 8 | Highlighted proposals appear only at the top, not again in their section. |
| 9 | A proposal from the recipient's own institution stays listed and is flagged. |
| 10 | Links last until the Board meeting. |
| 11 | Late submissions are not allowed and lists are sent after Scoring (decision 15; first stated as after intake), so a list is a frozen snapshot. No update email. |
| 12 | Volume: up to 300 proposals; two chairs today, both Board members. |
| 13 | The CSO sends each link from their own email; the app sends nothing (settled by decision 17). |
| 14 | Tabled: a staff note beside a highlighted proposal. |

## Owner decisions (2026-11-19)

Decisions 6, 11 and 13 above are edited to match.

| # | Decision |
|---|---|
| 15 | A list holds only the scored proposals (about 50), not every submission. The Chairs get the titles of all submissions in advance by another route. Lists go out after Scoring and before finalists are selected. Everyone with a link can still open every proposal **on their list**. |
| 16 | During Scoring, any staff member with Workbench access ticks the Chairs and Board members who should see a scored proposal ("advisor picks"). Those ticks set the highlights on that person's list, so the CSO does not highlight by hand (superseded by decision 20). PDs are unlikely to change ticks after lists go out, so a tick does not change a list already made, except that a refresh highlights newly listed ticked proposals. |
| 17 | The CSO sends each link by pasting it into their own email. The app sends nothing. |
| 18 | No roster chair marker; the list-type picker is not remembered. |
| 19 | `/proposal-lists` stays open to all staff with Request Workbench access; it is not narrowed to the CSO (owner, 2026-11-20). |
| 20 | (owner, 2026-12-02, Session 708; supersedes the highlight half of decision 16) A tick is a recommendation that the person be consulted. Ticks no longer set highlights: the CSO highlights by hand. `/proposal-lists` shows a view-only collation of the cycle's ticks grouped by Board member or consultant, with each person's email and, per proposal, who ticked it and when, so the CSO can send the emails. Nothing records that an email was sent. |
| 21 | (owner, 2026-12-03, Session 709, after calling the page "about as bad as you can get from a user's experience": hard to find, too much information, no clear task) `/proposal-lists`, "Share Proposals" in the Tools menu, gets two tabs with one job each: **Board lists** (the list links) and **Advisors to consult** (the collation). Each tab says what to do; test requests sit behind a link; the page remembers the last cycle; the advisor tick panel links to the Advisors tab. Each advisor gets a **Copy email** button whose text lists their recommended proposals, each a no-login link to the staff version. This revises decision 5 for advisor emails only (an advisor gets a few proposals, not a 300-proposal list). The tabs are built; the advisor links are merged and migration 117 is applied; the Production check is pending ("Advisor links" below). |
| 22 | (owner, 2026-12-03, Session 711, after the Production check of advisor links proved confusing) Advisor emails are sent **from the app**, not copied: the CSO reviews one advisor at a time, can add or remove proposals (removing also removes the tick), writes a message from a saved default, previews, and sends through Dynamics from her own mailbox. New proposals sit in a top section, earlier ones below for reference; each entry includes the institution. The app records each send. The Advisors tab becomes one list (no test switch; Factory test requests labelled TEST, sent only to the signed-in staff member). Supersedes decision 17 and the Copy email half of decision 21 for advisor emails only. Session 711 note: the probe did not classify them; on the Advisors tab 1003545's ticks were hidden from the test view, so it is not a Factory test request (ordinary or unclassifiable, not read from Dataverse). **[PLANNED]**, see `docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md`. |
| 23 | (owner, 2026-12-17, after landing on the scored-list tab's "no proposals marked Scored" message while trying to send the June Board directory) Share Proposals tabs are renamed **All proposals** (the June Board directory, `J27_BOARD_PROPOSAL_DIRECTORY_2026-12-11.md`), **Scored lists** (the scored list links in this plan, formerly Board lists) and **Advisors to consult**. The page opens on All proposals; `?tab=lists` and `?tab=advisors` open the other two. |
| 24 | (owner, 2026-12-17) All proposals is a courtesy for selected Board members to survey the cohort; Scored proposals go to a larger Board group, and the program chairs must review all of them because staff recommend them to go forward and the chairs vote. The chairs act outside the Workbench. The Scored lists tab is to be rebuilt on the All proposals workflow: `docs/plans/SCORED_PROPOSALS_SHARING_PLAN_2026-12-17.md` (draft, not built). |
| 25 | (owner, 2026-12-17) The staff version PDF is enough for Scored proposals at this stage. |
| 26 | (owner, 2026-12-17) No tracking of opens or reviews and no feedback capture on either tab. |
| 27 | (owner, 2026-12-17) Per-person highlights stay on Scored links, for Board members with domain expertise. |
| 28 | (owner, 2026-12-17) Scoring is at least a month away. No real Scored-list link has been sent. |
| 29 | (owner, 2026-12-17) Staff do not handle institutional conflicts: Board members may see every proposal, are forbidden to vote on matters involving their own institution, and can read the affiliation themselves. An automatically computed "Your institution" badge on the reader's page is fine; staff get no flag review step (revises decision 9 for Scored links). Whether to remove the review step from All proposals is open. |
| 30 | (owner, 2026-12-17) Scored links are live: they read the latest approved Scored set (supersedes decision 11 for Scored links). |
| 31 | (owner, 2026-12-17) Claude builds the Scored rebuild; Codex reviews the plan and the code. |
| 32 | (owner, 2026-12-17) The Scored rebuild's hosted check runs in Production. |
| 33 | (owner, 2026-12-17) A feedback request is a distinct task: Advisors to consult moves to one separate personal link per ticked Board member or consultant, showing only their ticked proposals. No consultant has received an advisor email. |
| 34 | (owner, 2026-12-17) The CSO chooses between app-sent emails and pasting links, applied the same way across the tabs. (2026-12-18) She chose app-sent emails. |
| 35 | (owner, 2026-12-17) Proposals added after a feedback request is sent are handled by emailing the PDF. |
| 36 | (owner, 2026-12-18) All proposals links can be emailed from the app by the CSO or a superuser, from their own mailbox. |
| 37 | (owner, 2026-12-18) First real use is the next cycle; All proposals opens to later cycles in the same work. |
| 38 | (owner, 2026-12-18) A link sent outside the app can be marked "Sent by hand". |
| 39 | (owner, 2026-12-18) Two releases: All proposals for any cycle plus sending, then Scored. Each personal link is emailed at most once; to resend, revoke and reissue. |
| 40 | (owner, 2026-12-19) No per-person highlights on Scored links; feedback requests (decision 33) carry "please look at these". Supersedes decision 27. |
| 41 | (owner, 2026-12-19) The Scored workflow replaces the old per-person Scored list screen on the tab when it ships; the old code and routes are removed in step C (`docs/plans/SCORED_PROPOSALS_SHARING_PLAN_2026-12-17.md`). |
| 42 | (owner, 2026-12-19) The Scored page shows the Recommended Invite and Recommended Do Not Invite proposals in two sections on one page, one link per person (`docs/plans/SCORED_PROPOSALS_SHARING_PLAN_2026-12-17.md`). |
| 43 | (owner, 2026-12-19) Scored approval is refused while any ready proposal is Scored without a recommendation to Chairs. |
| 44 | (owner, 2026-12-19) No Scored replacement once the chairs' vote (Invited or Not Invited) is recorded for any ready proposal of the cycle. |
| 45 | (owner, 2026-12-19) Staff record the recommendation to Chairs in Dynamics directly; the Scored page does not depend on the Workbench control. |
| 46 | (owner, 2026-12-19) A ready proposal with Pending Committee Review or blank Phase I status blocks Scored approval. |

## Advisor picks and scored-only lists [LIVE]

**Change on `main` 2026-12-01 (merge `c06606bdd`); wave 43 applied to Production 2026-12-01 by the owner (dry run, then execute) and the roster read with the new column verified by the owner-run `scripts/probe-board-advisor-roster.mjs`; Production deployment verified 2026-12-02 (Session 706 signed-in check on test request 1003542) (alignment log D83 (11)):** picks open at any stage, include consultants, show who ticked and when, and leave out roster members held back by the roster's new "Offer for advisor picks" setting (Dataverse wave 43). The bullets below describe the earlier release and are superseded where they conflict. Known limit, accepted by the owner 2026-12-01 after the Codex adversarial review: a pick stores only the roster id, so if a consultant who was ticked is later recategorized as a Board member on the same roster record, the earlier consultant tick is shown under their Board role (their list already contains every listed proposal; storing the role per pick would need a migration). Since ticks stopped setting highlights (decision 20), it affects only the collation's role label.

Merged to `main` in PR #654 (merge `8819feb62`) and deployed to Production on 2026-11-19. Migration 105 applied to Production by the owner on 2026-11-19 [VERIFIED via the owner-run `node scripts/apply-migrations.js` and `node scripts/probe-proposal-list-schema.mjs`: 0 pending, table present, recorded].

- **Where:** the Initial Assessment form, below the Scoring decision, once the saved
  decision is Scored (`shared/components/workbench/AdvisorPicks.js`). One checkbox per
  Board-role roster member; each tick saves on its own. The section does not render
  where proposal lists are off.
- **Storage:** Postgres `proposal_list_advisor_picks` (migration 105): request id,
  numeric roster id, who ticked, when. An untick deletes the row.
- **Route:** `/api/workbench/proposal-lists`, `GET ?requestId=` and
  `POST { action: 'pick', requestId, rosterId, picked }`. The server refuses a tick on a
  request that is not Scored, not J27-or-later, or for someone who is not a Board-role
  roster member.
- **Membership:** the snapshot keeps only requests whose Scoring decision is Scored,
  including those that have since moved to a recommendation to Chairs or a Chairs
  outcome (`isScoredRow` in `list-snapshot-service.js`).
- **Highlights:** **[On `main` 2026-12-02 (Session 708); Production page check pending]** staff highlight by hand. Ticks never pre-highlight a new list or a refresh, ordinary or test (decision 20); existing lists keep the highlights they were given before this change.
- **Collation for the CSO:** **[On `main` 2026-12-02 (Session 708); moved to its own tab Session 709 (decision 21), on branch `claude/share-proposals-tabs`]** the **Advisors to consult** tab of `/proposal-lists` (open directly with `?tab=advisors`; linked from the advisor tick panel) reads `GET ?advisorPicks=1&cycle=&kind=` (`getAdvisorPickCollation`): every pick whose request is linked to the chosen cycle, grouped by advisor (Board members, then consultants, then "No longer on the roster"), with the roster email, the request number and title, and who recommended it (the service also returns the Phase I status and the tick date; the tab no longer shows them, decision 21). The page's test-request switch scopes it like the lists: by default ordinary requests, under "Show test requests" only Factory test requests; ticks on the other kind, or on a request that cannot be classified, are left out and counted. View only; it contacts no one.
- **Ticked-for note (staff only):** in the highlight editor on `/proposal-lists`, each
  proposal shows "Ticked for:" and the names of the Board members ticked for it, so
  the CSO can see who is recommended for it (owner, 2026-11-19). The recipient
  page never shows it.
- **Release order:** the owner applies migration 105 to Production **before** the
  branch merges, because Production list creation reads the new table at once.
- **Rehearsal:** (first release) score a Production test request, tick an advisor on it, create a test
  list, and check the proposal is highlighted at the top. After decision 20: tick an advisor on a
  Production test request, choose Test requests on `/proposal-lists`, and check it appears under that
  advisor in the collation card, and that a new test list starts with nothing highlighted. After decision 21: open Share
  Proposals from the Tools menu, check the two tabs, follow "See all advisor recommendations" from a
  proposal's tick panel, and use "Show test requests" to find the ticks (on 1003528 and 1003545 as of
  2026-12-03, per the probe; not on 1003542 as an earlier handoff said).

## Advisor links [MERGED, migration 117 applied; Production check pending] (decision 21)

**Build status (Session 709, 2026-12-03).** Built on `claude/advisor-links` to the revised
mechanism below and merged to `main` the same day, after the owner applied migration 117 to
Production (`node scripts/apply-migrations.js`: 117 applied, 113 skipped), because the untick
statement writes the new table. The Production check below has not been run yet.
Pieces: migration `117_advisor_proposal_links.sql`; `lib/services/proposal-lists/advisor-link-store.js`
and `advisor-link-service.js`; `lib/external/verify-advisor-proposal-token.js`;
`pages/api/external/advisor-proposal/[token].js`; the `advisor-email`/`advisor-revoke` actions and the
`?advisorLinks=1` read on `/api/workbench/proposal-lists`; Copy email and Switch off on the Advisors
to consult tab; `setPick` untick revokes in the same statement (Atlas: `docs/atlas/postgres-proposal-list-links.md`).
Differences from the text below: an email line is the request number and title, with no institution
(the collation does not read it, and a short line reads better in Outlook); a test link is addressed to,
and keyed by, the signed-in staff member; the tab lists links still open for anyone no longer shown
(for example, taken off the roster) so they can be switched off. After the Codex adversarial review of the
build (two rounds, Session 709): a link records its pick's `picked_at` and opens only while that same pick
exists, so a link that raced an untick stays dead even after a re-tick; every open also checks the cycle's
current Board meeting date, so a meeting moved earlier ends links already sent; Copy email moves a link's end
date when the meeting moved, or replaces the link when its token cannot reach the new date; one Copy email runs
at a time on the tab, and none writes to the clipboard after the cycle or list type changes. Not changed: the PDF is read whole before it is
sent, as on the Board list document route; a staff version near the hosting response limit would fail on both
routes [ASSUMED: no large staff version tried]. Tests: `tests/unit/advisor-proposal-links.test.js`
and `tests/unit/proposal-lists-view.test.js`. First Production check after the merge: tick an advisor on a test
request, Copy email under Test requests, open a link, untick, and confirm the link stops opening.

**What the CSO gets.** In the Advisors to consult tab, each advisor with an
email on the roster has a **Copy email** button. It copies text ready to paste
into Outlook: the advisor's address, a short greeting, and one line per
recommended proposal (number, title, institution), each line a no-login link
that opens that proposal's staff version. Nothing is sent or recorded as sent
(decisions 17 and 20 stand).

**Codex adversarial review (Session 709, thread in the session log) rejected
the first design**, which reused the Board list links (one advisor list link
per advisor and cycle, with a purpose column on `proposal_list_links`). Its
findings, checked against the code:
- A Board refresh (`rebuildProposalList`, by link id) could replace an advisor
  link's items with the whole scored list, widening an emailed consultant link.
- The token in every copied line opens the whole list context
  (`buildProposalListContext`), so forwarding one line shares every proposal
  on the link, including ones added by a later copy.
- Unticking changes only the pick (`setAdvisorPick`); stored list membership
  would keep a removed proposal open until the next copy, and an advisor with
  no ticks left drops out of the collation, leaving no place to switch it off.
- The live-link index keys on recipient email, and test lists are addressed to
  the staff member, so two test advisors rehearsed by one person collide.
- Create turns any unique-key conflict into "already exists", and a refresh
  reads before it locks, so concurrent copies could commit a different
  membership than the clipboard shows.

**Revised mechanism [MERGED; owner approved one link per proposal,
2026-12-03 Session 709]: one link per advisor and proposal, separate from the
Board lists.**
- **New table** (one migration, next free number claimed off `main` at build
  time), e.g. `advisor_proposal_links`: cycle, list kind (ordinary/test), the
  advisor's roster id (the advisor, not the delivery address), the request id
  and number, token digest and sealed token, expiry, created by/at, revoked
  by/at. One live row per (cycle, kind, advisor, request), plus the staff
  actor for test rows. `proposal_list_links` and the Board flow are not
  touched.
- **Each line's token opens one proposal's staff version and nothing else**:
  no list page. Forwarding a line shares that proposal only. A new token
  audience, so a Board list token cannot be used here or the reverse; a new
  document route beside today's, with the same refusal pages and rate limits.
- **Unticking revokes** that advisor's link for that proposal in the same
  transaction as the pick change, so it stops opening at once. The tab lists
  live links, including those of advisors with no ticks left or no longer on
  the roster, so any can be switched off.
- **Copy email** creates the missing links for the advisor's current ticks
  (an existing live link is reused, so a resend sends the same URLs), then
  builds the text from the links the server committed. A unique-key race
  resolves to the winning row. If the clipboard fails, the page shows the
  text to copy by hand and says the links are live.
- **Items** come from the collation's own reads (cycle link and the test
  predicate), at any stage. The email line shows number, title and
  institution; the builder reads institution and skips a request with no
  usable number, saying so.

**Open questions (revised).**
1. **Staff versions at triage.** Not verified for early J27 picks; the resolver
   answers "not available yet" when SharePoint has no valid staff PDF and
   "unavailable" on a failed check. The email marks a proposal whose staff
   version is not ready. Probe 2026-12-03 (owner-run
   `scripts/probe-advisor-pick-staff-versions.mjs --cycle J27`): the only two
   picked requests, both thought to be test requests, split: 1003545 has a staff version,
   1003528 does not. Real J27 proposals not yet checked (rerun with their
   request numbers).
2. **Untick cuts off access** at once (part of the approved design). A PDF already
   downloaded cannot be recalled.
3. **How long a link lasts: decided** (owner, 2026-12-03, Session 709): until
   the cycle's Board meeting date, like the Board lists (Codex had suggested a
   shorter consultation deadline).
4. **One button** (Copy email creates links, then copies) is viable with the
   retry-safe rules above.

**Not changed:** Board lists, their scored-only membership, highlights, and
the document route's checks.

## What is built [MERGED, OFF]

Merged to `main` on 2026-11-19 from `claude/proposal-list-pages`. The owner applied
migration 101 the same day and the read-only probe confirmed it
[VERIFIED via `node scripts/probe-proposal-list-schema.mjs`, 2026-11-19].
`PROPOSAL_LIST_SCHEMA_READY` was not set by the build session [ASSUMED: live
environment values unread]; with the flag unset
the staff route answers 503 and the public routes 404.

**Verification so far.** Unit tests cover the services, verifier and routes; all check
gates pass. A Codex adversarial review (2026-11-18) found two medium defects, both fixed
with regression tests.

First Production run, 2026-11-19, driven in the owner's browser on a J27 test list
[VERIFIED via the live site]: the staff page loads; creating a test list works (one
proposal, test request 1003518, which exercised the keyword-table read); the recipient
page opens and its data requests succeed without login cookies; saving a highlight moves
the proposal to the top; switching the link off makes the page say the link is no longer
active. The run found three defects, fixed and re-checked live the same day: a title
whose staff version is missing opened raw JSON (now a readable page), an empty "All
other proposals" heading, and a missing staff page title.

**Not yet proven in Production:** a staff-version PDF actually opening (1003518 has
none), the two-level discipline sections (no J27 test request had a keyword; only
"Unassigned" appeared), and a list for a real Board member. (2026-11-30: steps 3
and 5 are live; J27 test request 1003542 now has a primary discipline and a staff
version, owner-run probes. Neither the PDF opening nor the sections have been
rechecked on a list.)

### The recipient's page

`/external/proposal-list/{token}`. No login. Shows who it was prepared for, the cycle,
the proposal count and the date the link ends. Highlighted proposals, when there are
any, sit in an open group at the top. Every other proposal sits in a section that
starts collapsed, with its count. Each row has the title, institution and PI, and a
"From your institution" flag where marked. The page reads only the frozen list stored
for that link.

### Opening a proposal

A title links to `/api/external/proposal-list/{token}/document?request={number}`. The
server checks the request number is on that person's list, takes the request's identity
from the stored item, and resolves the staff version with the Workbench's existing rule
(exactly one `_Staff-Version_{number}.pdf` at the request folder root)
[VERIFIED via `lib/services/workbench-proposal-documents.js:211-229`]. A missing or
ambiguous staff version, or a file that is not a PDF, returns "not available"; no other
file is served. The caller never supplies a path, library, filename or request id.

### Links

One live link per cycle, list type and recipient address. A signed token
(`aud: 'proposal-list'`) from the shared helper
[VERIFIED via `lib/services/external-token.js:125`]; the row stores its digest and a
sealed copy so staff can copy the same link again. Every request re-reads the row, so
switching a link off takes effect at once. Other external verifiers reject this
audience [VERIFIED via `lib/external/verify-briefing-token.js:37`], and this verifier
rejects theirs.

The link ends at 08:00 UTC the day after the cycle's Board Meeting Date
(`wmkf_meetingdate` [VERIFIED via `shared/config/cycleCalendar.js:27`]): the end of that
day Pacific time, never earlier. A list cannot be created when the date is unset or
past. The end date is fixed at creation; if the Board Meeting Date moves, staff switch
the link off and create a new list.

### Which proposals are listed

Every Research request linked to the cycle that passes the Workbench discovery rule
(for 2027 and later cycles: `wmkf_readyforreview` is set; Connor's 2026-11-20 map lists that field as MANUAL staff handoff, not a flow write, see `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md`) and whose Scoring
decision is Scored (decision 15), read the same way for
every staff member, with no Program Director or "my proposals" scope. The read is
refused, never shortened, if it is incomplete, over 600 proposals, or the readiness
scope cannot be read.

For 2027 and later cycles, "Research" means the request's **Grant program** is
Research, the same rule the Workbench uses; the older **Program** field (Science and
Engineering Research, Medical Research) plays no part (owner, 2026-11-19, as the
Program field is being retired for these purposes). Earlier cycles keep the Program
field. Found in the first Production rehearsal: Scored test request 1003528 has Grant
program Research but a blank Program field, so the Program check left it off the list
[VERIFIED via an owner-authorized read-only Production probe, 2026-11-19].

### The staff page

`/proposal-lists` (staff with Request Workbench access). Choose a cycle; create a list
for a Board member; tick the proposals to highlight and any own-institution marks; copy
the link or open the page as the recipient will see it; refresh the proposals from the
cycle (keeps the link and saved marks); switch a link off.

A second list type, **test requests**, holds Factory test requests only and is always
addressed to the signed-in staff member, so the page can be checked without a Board
address and test data cannot reach one.
The staff page always opens on **Scored proposals** (labelled Submitted proposals
before PR #654) and does not remember the
test-requests choice across reloads (owner decision, 2026-11-19).

### Stand-ins in this build

- **Sections** are no longer a stand-in: each proposal
  gets the discipline branch (the caret) and discipline group (a subheading
  inside it) of its keyword; only a Discipline keyword places a proposal, and anything
  else is listed under Unassigned. Keyword table facts: 259 rows, 5 branches, 11 discipline groups
  [VERIFIED via the owner-run `node scripts/probe-keyword-taxonomy.cjs --target=prod`, 2026-11-19].
- **Recipients** are active Board members on the expertise roster who have an email
  address; staff pick the chairs (Edward M. Stolper and James S. Economou) by name.
  There is no chair marker.
- **Own-institution marks** are suggested when the roster's institution text exactly
  matches the applicant institution; staff confirm or change them.
- **Delivery**: the CSO copies the link into their own email (decision 17). The app sends nothing.

## Not built [PLANNED]

| Item | Depends on |
|---|---|
| Keyword sections (decision 1): first real use | Built and merged to `main` 2026-11-19; migration 102 applied by the owner first [VERIFIED via `node scripts/probe-proposal-list-schema.mjs`, 2026-11-19]. Not yet run in a browser or against Dataverse; the keyword-table read first runs when a list is created or refreshed. Settled: which request field holds the main discipline keyword. A request has two lookups to the Keywords table, `wmkf_programlevel3` and `wmkf_programareaserved`, plus the `wmkf_ai_keywords` text list [VERIFIED via the owner-run `node scripts/probe-keyword-taxonomy.cjs --target=prod`, 2026-11-19]. The build reads `wmkf_programareaserved`; the choice is one constant, `SECTION_KEYWORD_LOOKUP`. Evidence for that field: [VERIFIED via the owner-run `node scripts/probe-request-keywords.cjs --target=prod`, 2026-11-19: one request in all of Production has any of the three fields filled, intake test 1003526, whose `wmkf_programareaserved` points at the Discipline keyword "Structural Biology" (Life Sciences / Molecular and Cellular Biology); `wmkf_programlevel3` and `wmkf_ai_keywords` are empty on every request]. The owner accepted that request as the guide on 2026-11-19, so the staff-page warning is removed. |
| Chair marker on the roster (decision 3) | Not needed to send: the two Program Chairs are Edward M. Stolper and James S. Economou (owner, 2026-11-19), and both appear in the staff page's Board member picker in Production alongside Board members Andrea M. Ghez and Kelsey C. Martin [VERIFIED via the live staff page, 2026-11-19], so staff create their lists by name. **Dropped by the owner 2026-11-19; not to be built.** |
| Sending the email from the app, with an exact preview | **Not to be built** (decision 17, owner 2026-11-19): the CSO pastes the link into their own email. |
| Pre-filling highlights from expert matching | Not to be built. Advisor picks replaced it (decision 16), and picks no longer pre-fill highlights either (decision 20). |
| A link to the staff page from the Workbench navigation | Owner: where it should appear. |

Not planned: open tracking, an "extend link" action, per-chair personalization.

## Before this is turned on

Owner-only steps:

1. Done 2026-11-19: branch merged to `main` after a Codex adversarial review.
2. Done 2026-11-19: migration 101 applied with `node scripts/apply-migrations.js` and
   confirmed by the probe. For reference, the runner applies
   every migration file the database has not recorded, so first run the read-only
   `node scripts/probe-proposal-list-schema.mjs`, which lists what would be applied;
   run it again afterwards to confirm the tables and index exist.
3. Set `PROPOSAL_LIST_SCHEMA_READY=on` per environment, and confirm the public link
   origin (`DELIBERATION_BRIEFING_PUBLIC_BASE_URL`, falling back to `NEXTAUTH_URL`).
4. Check on a Production test request, using a test list, that the page opens and a
   title opens the staff version.
5. Confirm once, on a real J27 folder, that the staff version holds nothing that Board
   members should not see.

## Risks

- **Connor's keyword step (AI review, step 3) before December 7.** Met: step 3 is confirmed live 2026-11-30 (it was PLANNED on 2026-11-20 [REPORTED by Connor]). Without it the page shows the
  placeholder sections. Fallback: one unsectioned list.
- **Staff version on every proposal.** Connor's step 5 builds the file; it triggers on coordinator acceptance after step 3 [REPORTED by Connor 2026-11-20], and is confirmed live 2026-11-30 (owner). Test requests processed before step 5 ran may lack it. A title whose
  file is missing shows "not available" rather than another document. The staff page
  does not yet show which proposals lack one.
- **A forwarded link** opens every listed proposal until it is switched off or the
  Board meeting date passes. There is no record of opens.
- **Own-institution matching** is by exact name and can miss; staff confirm it.
