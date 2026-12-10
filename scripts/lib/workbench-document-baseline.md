# Workbench document baseline, Stage 0

This probe measures two local server reads. `full_list_total` times the production document service from request lookup through Board references. `relist_total` times the real inventory reader with the request number and cycle already resolved. A separate browser trace establishes whether either read accounts for a staff member's wait.

## Rehearse offline

Use Node 22 and the locked dependencies in the execution worktree. From its root run

```sh
node scripts/probe-workbench-document-baseline.cjs --fixture > /tmp/document-fixture.json
./node_modules/.bin/jest --runInBand --runTestsByPath tests/unit/workbench-document-baseline.test.js
```

The fixture worker receives synthetic credentials and uses an in-memory HTTP transport. Its production target label describes the classifier exercised by the fixture. Fixture durations have no production interpretation. Use the complete [Stage 0 gate and browser procedure](../../docs/plans/WORKBENCH_REQUEST_READ_PERFORMANCE_2026-12-09.md) before production sampling.

## Prepare an owner-run sample

1. Use the clean checkout at the exact SHA that passed Gate G and fresh review. Record the deployed application revision. Confirm that the reader under test matches that revision. Fix the network, machine, staff access scope and cache condition before comparing times. Close competing workloads.
2. Privately select five J27 Research requests available to that staff role. Keep their order throughout the experiment. A row lookup confirms the request and linked cycle. The owner's selection establishes program and staff eligibility. The local service uses application credentials. The signed-in production browser is where staff authorization and phase admission are observed.
3. Use a private file outside all worktrees with owner-only permissions. Supply five GUIDs in A–E order. The owner approves this exact local checkout SHA and UTC date, verifies the expected tenant, and checks the Board and Site Visit flags at the sampled production revision. When either is on, also confirm the four flags that change which registry columns the real reader fetches. When both readers are off, omit those four. Valid flag attestations are `on`, `off` and `unset`. A locally unset flag means the variable is absent. Example shape with placeholders follows.

```json
{
  "approvedSha": "<40-character tested SHA>",
  "approvedDateUtc": "<YYYY-MM-DD>",
  "approvedTenantId": "<approved Graph and Dataverse tenant GUID>",
  "staffAuthorizedJ27Research": true,
  "productionFlags": {
    "BOARD_WRITEUP_SCHEMA_READY": "<value>",
    "SITE_VISIT_MATERIALS_BACKGROUND_SCHEMA_READY": "<value>",
    "GUARDED_REOPEN_SCHEMA_READY": "<value>",
    "FINAL_WRITEUP_SCHEMA_READY": "<value>",
    "REQUEST_DOCUMENT_EXPLICIT_ACTOR_SCHEMA_READY": "<value>",
    "POST_PRESENTATION_MATERIALS_SCHEMA_READY": "<value>"
  },
  "allowRepeat": true,
  "ids": ["<A>", "<B>", "<C>", "<D>", "<E>"]
}
```

4. Prepare the matching private local environment file. Use the registered production Dataverse origin and akoyaGO SharePoint site, application credentials for the approved tenant, local deployment, `DATAVERSE_TARGET_INTERLOCK=on`, `DATAVERSE_ALLOW_PROD_READS=yes`, and production-equivalent schema flags. Remove both `DATAVERSE_PROD_WRITE_ACK` and `DATAVERSE_REHEARSAL_GRANT` from the process environment. The document path uses no Postgres connection. Use a clean shell so inherited values do not override the file.
5. Run from a terminal. Use paths in the command line and keep identifiers in the private input file.

```sh
umask 077
node --env-file=/private/path/probe.env scripts/probe-workbench-document-baseline.cjs --owner-read \
  < /private/path/cohort.json > /private/path/document-baseline.json
```

The worker checks the interlock receipt at the first Dataverse request. The only permitted POST obtains a service token. Business-data calls are GETs for the scoped row, linked document locations or registry, registered site and drives, and folder children. Redirects fail. Missing archive roots count separately from unknown 404s. The worker discards service stdout and stderr. The receipt includes fixed aliases, classifications, flags, counts, durations and outcomes.

## Interpret the receipt

- Treat a stopped run as incomplete. Inspect its fixed failure reason, alias, elapsed time, counts and completed observations. This probe stops on the first unexpected service failure, unknown archive 404, throttle or policy violation. Resolve the condition before starting a new session. A throttle produces no automatic retry.
- Within one process the probe records the first pass in its own column, warms each metric once per request, then collects two serial batches of five observations for each alias and metric in rotating order. Token, site and drive caches follow real service behavior. Only the very first observation starts with an entirely fresh process. `boardReads` and `filterReads` count the actual registry calls in each span.
- An alias passes when both batches are complete, the observed inventory and response agree, and the median gap is at most the greater of 150 ms and 10% of the lower median. If the first pair fails and `allowRepeat` is true, inspect the sanitized failure summary in the terminal. Confirm the same cohort, network and cache condition before typing `REPEAT`. A missing terminal or any other answer skips the repeat. The first-pass and warm-up observations never enter either median.
- Read the stable count separately for each metric. Four of five are required. Each alias retains both pairs when repeated. Use `effectiveNoiseMs` for **both** the improvement threshold and the per-request regression check. A passing repeat uses the larger of the two measured noise values. An unavailable original noise cannot set a positive decision boundary.
- `status: complete` means collection finished. The exit code is 0 when both metrics pass, 2 when either is inconclusive, and 1 for a stopped run. Check each metric's own verdict. Use the signed-in browser trace to establish user-visible cost before starting Stage 1. Stage 1 requires a new A/A calibration in the comparison session. See the [migration decision rules](../../docs/plans/WORKBENCH_REQUEST_READ_PERFORMANCE_2026-12-09.md).
