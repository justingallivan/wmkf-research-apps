# J27 automatic Integrity Screen jobs

**[MERGED TO MAIN 2026-12-07]** Migration 096 defines `j27_integrity_jobs`. It is applied to the
Production app database [VERIFIED via owner-run `schema_migrations` read,
2026-12-07: applied 2026-11-14]. Since #717 (`306fb412a`), the worker, job reads,
read model and Workbench alerts use the Production-capable screening target.
It requires rationale field readiness and the literal `AUTOMATIC_INTEGRITY_SCREENING=on`
or the designated Preview simulation. The final close (#718, `cab2b4e54`) is the second writer. `AUTOMATIC_INTEGRITY_SCREENING=on` was added to Vercel Production on 2026-12-08 (Session 717; the variable did not exist before, so screening was off) and Production was redeployed [VERIFIED via `vercel env ls production` and the final-close rehearsal, whose screen ran on test request 1004070]. It is stored as a hidden Secret, so its value is not readable in the listing. The final close refuses to start while it is off.

## Write and read paths

The J27 Recommendation to Chairs dropdown calls `POST /api/workbench/scoring` with
stage `chairs-recommendation` (renamed 2026-11-09 from `first-cut` and
`semi-finalist`), authenticated lead PD or superuser authority, and the
current Dataverse ETag. The decision replaces the scoring decision in the same
`akoya_request.wmkf_phaseistatus` field. There is no separate decision field.
A ready factory run must bind the test request, run ID, and sandbox hostname
before the save. This protects the shared screening history from copied
Production request GUIDs. `CHAIRS_RECOMMENDATION_ENABLED=on` also requires the
existing rationale and test-isolation gates. For a dropdown-only Preview,
`CHAIRS_RECOMMENDATION_REHEARSAL_REQUEST_ID` admits exactly the designated sandbox
request while `AUTOMATIC_INTEGRITY_SCREENING` is explicitly `off`. This path does
not reach the Factory lookup or screen queue. The per-request automatic save still
needs a verified connection to the separate sandbox Factory ledger.

With `AUTOMATIC_INTEGRITY_SCREENING=on`, a changed Yes reserves a row keyed by target
hostname and request GUID and starts a durable Vercel workflow. Only the exact
successful conditional save confirms its reservation. An unconfirmed reservation
cannot start screening. A dispatch or confirmation failure does not prevent
the recommendation from saving. The UI reports the two outcomes separately. Repeated Yes submissions do not start
another screen. A completed automatic screen stays in history if staff revise
their recommendation. The per-request queue can reset a skipped row or replace
a queued row on a different ETag. A failed row keeps its version and failure code
for staff review. A later Yes saves without starting another workflow.

The final-close reservation helper locks the job for the target and request in one
statement. It inserts a missing job (`reserved`) or adopts the supplied actor and
ETag for the locked, unconfirmed queued attempt (`recovered`). Only these outcomes
carry the version for workflow start and confirmation. A confirmed queue returns
`confirmed_queued`. Running, completed, skipped and failed jobs return their stored
state. A competing insert outside the statement snapshot returns `unknown`.
Reservation itself only writes Postgres. The per-request save uses its own queue helper.

The worker takes a six-minute lease before calling the existing request
Integrity Screen. It rechecks the linked cycle and current affirmative status
(Recommended Invite or Invited) before the designated simulation exception.
Otherwise the fresh marker and run ID must classify as ordinary or synthetic.
Ordinary requests require a registered Production host. On Production, a
synthetic request requires a ready run in the separate Production Factory
ledger matching its run ID, request GUID, destination environment and target
hostname. An unavailable ledger makes the request ineligible. Sandbox synthetic
requests retain their matching ready sandbox Factory run requirement. An anomalous or incomplete projection is ineligible. A No or a
withdrawal before the claim is processed skips paid work. A claim that
might have called a provider is never automatically repeated. Expired
reservations become visible failures and release the manual screen guard.
The worker saves the screening history and job completion in one Postgres
statement fenced by the lease token.

## Simulated Preview rehearsal

The `simulate` mode admits exactly two designated sandbox request IDs in
Preview. The first request can reserve a single workflow run. The second
accepts No without reserving work. The worker uses the existing leases and
screening save path with a fixture engine instead of search and model calls.
Queue, screening history, and alert reads use a restricted rehearsal schema
in the sandbox ledger database, separate from app and Factory tables.
The linked Integrity view identifies the simulated finding.

## Alerts and retention

The Integrity page reads the job state alongside the existing screening
history. Workbench requests alerts for its signed-in user, using the current
Dataverse lead PD assignment and existing app grants. Alerts admit ordinary projections only on registered
Production hosts, admit synthetic projections on either target, and omit anomalous or unclassifiable rows. A latest automatic
screen with findings remains visible until staff record an integrity review
or a later screen supersedes it. News contributes a flag only when the
analysis returns `flag_for_review` with identity and conduct excerpts
validated against the cited search result. Clear or inconclusive news
does not create a findings alert. Inconclusive news remains visible as
incomplete, and Retraction Watch can independently contribute a flag.

**[Ask model PR 1, merged 2026-12-09 (#728, `180ccb1fe`), live in Production; display only, rendered from PR 2 (branch `claude/j27-ask-model-pr2`, not merged)]** `readJ27IntegrityDetails` (`lib/services/workbench/j27-integrity-jobs.js`),
called by `loadJ27Facts` for the Workbench list and request page, reads each request's job state
(an expired lease or a queue more than 15 minutes overdue reads as failed, as the run route does;
`not-provisioned` without an integrity target) and the latest disposition from `integrity_screening_reviews` on the
latest screening chosen as `readLatestIntegrityStates` chooses it. It is driven by request ids, so a
queued job with no screening is found. A failed read marks only that fact unavailable.
PubPeer remains manual. The automation does not send emails.

Since #718 (slice 2b item 4), the
final close is a second writer. A queued job that times out before any claim
gets `failure_code = 'screen_never_claimed'` (no provider was called), while a
lapsed claim keeps `screen_completion_unconfirmed`. `reserveJ27IntegrityScreen`
recovers every state in which no provider was called: an unconfirmed queued
attempt, a job the worker skipped as ineligible, and a never-claimed failure
(owner, 2026-12-07: retry what was never paid for); the per-request editor's
queue does not recover the failure. A completed screen counts as existing, so
the close starts no new one.
Migration 123 gives each insert or recovery a fresh `reservation_token` UUID.
Cleanup requires that token even when Resume uses the same ETag. Editor reservations use NULL.
After dispatch, the close checks Initial Assessment admission again before refreshing the lease and writing.
If the job was confirmed queued or running, the close checks it again at the post-write ETag
so a worker that skipped the proposal while it was Scored can be restarted. `isJ27IntegrityScreenable` is the
worker's eligibility rule, shared with the close's preflight.

The table stores one bounded job row per target and request, with no person
or evidence data in the job itself. Screening data remains in
`integrity_screenings`. `integrity_screenings` has no target column, so the
job row is the only host record for an automatic screening. Since
#717, every request-scoped screening read (the
Integrity panel and its history, the disposition guard, the J27 read
model's latest state, and the alert inbox's superseded-by-a-newer-screen
check) excludes an automatic screening whose job ran against
a Dataverse host other than this deployment's `DYNAMICS_URL` host, before
choosing the latest run. Preview can share this Postgres with Production, so a
copied request GUID cannot surface the other target's result. Manual screens
have no job row and remain visible for the GUID, without a verified target. Fresh installations apply the numbered migrations.
**[VERIFIED via sandbox workflow definitions and conditional Dataverse
writes]** The sandbox invite-draft condition is `Invited` (100000003), and
the decline-draft condition is `Not Invited` (100000002). On synthetic J27
Research requests #1000373 and #1000374, saving `Recommended Invite`
(707510005) and `Recommended Do Not Invite` (707510006) respectively
persisted both values. The request-linked background jobs completed and
each request had zero email records after a 68-second observation. This
test covered Dataverse in the sandbox. The Preview dropdown, screen
dispatch, and Production workflow behavior require separate verification.
**[VERIFIED 2026-12-07 via the Production workflow definitions]** Production
differs: its invite and not-invited draft workflows also act on `Recommended Invite`
and `Recommended Do Not Invite`, creating a draft email (never sent) and stamping
`wmkf_phaseidecisionsent` (`docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md`, Q10).
Production admission and treatment of historical direct-triage No values
require separate review. Real provider use requires explicit authorization.
