# Workbench proposal discussions with Claude

[VERIFIED via a read-only production policy query, 2026-12-22] The enabled pilot
allows one staff identity across admitted requests. [VERIFIED via Claude Desktop, 2026-12-22]
A combined read can succeed on the server while the client truncates its result.

## Boundaries

[VERIFIED via the staff route, discussion tools and renderer] Discuss with Claude
on Overview or Initial Assessment launches through the authenticated staff POST
at `/api/workbench/proposal-discussion`. Capability checks eligibility only.
Launch verifies and renders the exact active SharePoint file
`AI Materials/Narrative-Bibliography_{requestNumber}.pdf` before granting access.
A missing file blocks launch. The staff version and separate narrative are never
substitutes. Workbench checks the request folder, drive, item, version, size
and bytes. Older prepare/confirm clients must present the current fingerprint.
A reference issued for the earlier narrative cannot read the combined file.
Review any private draft before ending an old discussion or letting it expire.

The PD sends a prefilled Claude Desktop prompt with the reference and any saved
analysis URL. Each external POST to `/api/external/proposal-mcp` checks the
delegated token, Entra identity, active staff profile, reviewers grant and
pilot policy. Document reads recheck request permission, J27 Research readiness,
phase admission and the file fingerprint. `wmkf_read_narrative` returns the
request number, title, institution, PI and co-PI roles, names, affiliations
and departments, six unverified applicant statements, and every PDF page in
order. `wmkf_resume_analysis` uses an owner-bound artifact URL and returns the
same material with a receipt. After a successful full delivery, the same
reference allows `wmkf_read_proposal_page` to recover a numbered page from the
same combined PDF. The skill identifies incomplete pages and requests them
sequentially. The server cannot see client truncation. It checks delivery,
ownership, admission, fingerprint, lease and quotas for each page. Each recovery
downloads the source again and consumes a read attempt once reserved.
`wmkf_return_draft` stages a private draft only after delivery. No shared notes
are written by the connector.

Limits are 30 MiB input, 1–100 pages, 12,000 extracted characters per page,
a 10-second worker deadline and 300 serialized attempts per discussion.
The renderer accounts for serialized context, page labels and text before
compressing images, reserving 512 bytes of the 3 MB budget for resume.
Each page includes a JPEG and extracted text or an explicit missing-text notice.
Images start at 1,200 pixels high. When necessary, pages with text can shrink
to 720 pixels. Image-only pages retain their dimensions. The whole read fails
if it cannot fit. The connector checks file identity, not the presence or
completeness of citations within the document.

Run `scripts/probe-discussion-pdfs.cjs` with the configured read-only environment
and Poppler installed. `--inventory` lists file metrics for ready non-test
J27 Research requests in the rollout. Request numbers instead exercise
selection, context, rendering and receipt size locally. Neither mode creates
discussions or invokes Claude. This does not test hosted OAuth or client display.

## Ownership and retention

[VERIFIED via migration 129 and the discussion store] Postgres `proposal_analysis_links`
retains the canonical Claude document URL independently of the private draft. The
return trigger adopts a bare link on the last line of an authorized draft and rejects
a conflicting binding atomically. Migration 129 also adopts links from existing live,
delivered drafts. The key includes environment, origin, Dataverse host, tenant,
profile, Entra owner and proposal. The link survives discussion closure, expiry and
policy rotation. Access still requires a current grant. Profile deletion cascades
to the link. Removing a link does not delete the shared Claude document.
The skill reads the document as prior analysis, checks it against the current
combined PDF and consolidates in place only on explicit return. A new discussion has
its own first draft and does not reuse the earlier revision receipt.


Postgres `proposal_discussions` has one row per deployment realm, profile, Entra object
and request. The realm is the current policy generation, binding environment, canonical origin, Dataverse host, tenant, API, client and allowlists.
The browser starts and checks the discussion. Connector calls supply a reference for reads and draft returns or an owner-linked artifact URL for resume. The store in `lib/services/workbench/discussion/store.js` checks
ownership and expiry in each query. Identical draft retries succeed. A changed draft requires the previous SHA-256
receipt and the same standalone Claude artifact URL on the final line. The store checks
both atomically. Only the latest snapshot is kept. The editor refreshes until expiry
and preserves local edits for comparison. Migration 130 stores a reviewed flag on the
temporary row. The staff review action checks the reference, owner and draft SHA-256
before marking that version reviewed. Changed returns reset the flag, identical retries
preserve it. The notice and folded badge appear only for an unread draft whose text
is absent from saved PD Notes and the current editor. The staff endpoint compares
visible text without passing shared notes to Claude. Reviewing never saves PD Notes.
The personal Workbench Buttons skill shares the substantive discussion via the
WMKF Viewer folder on explicit return and updates that document on subsequent returns.
The artifact is separate from the private draft and survives expiry. A failed draft
return after a successful artifact edit does not roll back the shared document. Workbench stores a fingerprint, reference, counters, expiry and optional
draft up to 32,000 UTF-16 units at the connector and editor (migration 128 allows 32,000 PostgreSQL characters). It stores neither the PDF nor the chat transcript.
Ending the discussion deletes the private row. After two hours it becomes inaccessible
and daily `/api/cron/maintenance` removes expired rows. An expired row can be reused with
a new reference. Ending access cannot erase material already in Claude or a browser.

Review draft opens the private text in PD Notes. Staff can add it or update an
existing linked analysis in unsaved rich text, with confirmation for edits or duplicates.
The normal shared PD Notes save still requires human action and uses the existing hash,
ETag and staff attribution. In sandbox, inspect the draft near Proposal without relying
on production-only PD Notes. Private draft edits are local until appended and saved.
A saved note survives discussion cleanup.

## Live policy and quota contract

[VERIFIED via migration 127 and `lib/services/workbench/discussion/pilot.js`]
Postgres `proposal_discussion_pilots` starts empty. The release operator owns the row
per environment and canonical origin. No HTTP handler can provision or enable it.
The server reads it without caching for each call, including discovery. Deployment,
registered target, canonical host, tenant, API and confidential client must match.
The staff object ID must appear in both server configuration and policy. The
request GUID must be listed unless the operator explicitly enables
`all_admitted_requests` (default false). That option requires production, exactly
one staff identity and an empty request list. It preserves phase admission,
document confirmation and per-reference ownership. The browser only receives a boolean
from the staff capability action. It rechecks on focus and visibility changes, and checks the current
private draft before appending. Owner close remains possible after phase closure
while the policy and staff grant are valid.

Every policy insert or update generates a new UUID. A stop, restart or list edit
invalidates **all** references for that policy. Old rows become inaccessible until
cleanup. A shared row lock checks the generation and membership in the same SQL
statement that starts a discussion, reads a draft, finishes a page or stages notes.
The release operator should warn testers to finish drafts before a planned change.
A shutdown cannot retract bytes delivered before revocation.

Postgres `proposal_discussion_quotas` tracks an Entra object ID per environment.
A separate 90-check rolling minute budget covers mapped staff requests before
the fresh Dataverse grant check. The capability action changes only quota and
audit state. It cannot create discussions or change grants.
Launch, prepare, confirm and document rendering share 30 reservations per rolling minute
and two concurrent slots. Work releases its own ticket in a finally block.
Abandoned tickets expire after 75 seconds, longer than either route's 60-second
limit. Daily maintenance removes quota rows idle over 24 hours and discussions
whose policy generation is no longer enabled, in addition to expired discussions.
Route logs contain operation, status, duration, page count, tool outcome when
applicable and a pseudonymous actor tag for mapped staff. The database generates
the policy's HMAC key. The tag stays stable across a policy update. Never include
the key in operator receipts. Workbench stores no raw OAuth tokens.

## Operator procedure for the existing Workbench deployment

For a fresh deployment, verify the database, migration ledger, host and test assignments with
the release owner. Use an operator database session with bound parameters. Create
the row disabled, populating `environment` (production for this pilot), `origin`,
`target_host`, `tenant_id`, `api_id`, `client_id`, `staff_oids` and `request_ids`.
Use Justin's verified directory object alone, set `all_admitted_requests=true`
and leave `request_ids` empty. Return to explicit request IDs before adding staff.
Leave generation and audit key to the database. Restrict policy changes to
release operators. Verify least-privilege runtime access, including the row
locks used by the store, before connecting. Check the selected row and both lists in the
restricted session. For approval, set enabled true only for the reviewed
environment, origin and generation. Require exactly one changed row and confirm
the generation changed. An empty policy, missing database or disabled row denies
discovery. No URL should remain reachable from a pre-policy build.

For emergency stop, use the verified environment and origin without a stale
generation condition. Execute the following parameterized statement in the
approved database, commit immediately and verify one disabled row plus 404 from
the routes. If this cannot be verified, block ingress to both routes immediately.

```sql
UPDATE proposal_discussion_pilots SET enabled = false
WHERE environment = $1 AND origin = $2
RETURNING enabled;
```

Rehearse without live data using
`node --experimental-test-module-mocks --test scripts/test-proposal-discussion-pilot.mjs`.
This uses in-memory PostgreSQL, migrations 126 through 130 and the store's real SQL.

## Pilot configuration and release prerequisites

Use the [dated OAuth and limited pilot plan](../plans/WORKBENCH_CLAUDE_OAUTH_PILOT_2026-12-12.md)
for release order and approval gates. The configuration below is insufficient for launch by itself.
Rehearse runtime revocation, request eligibility, UI visibility and throttling before expanding access. Only after Justin approves expansion may approved PDs join.

1. Obtain owner approval for Claude Team retention, permitted document classes and other
   tools in the chat. Justin may choose real proposals already available to him after the
   no-document sign-in checks on the existing production host.
2. Register a dedicated single-tenant Entra API with v2 access tokens and delegated
   `Proposal.Discuss` scope under the Application ID URI `https://<verified-host>/api/external/proposal-mcp` (the exact MCP resource URL). Set `requestedAccessTokenVersion` to 2. Use a separate confidential
   OAuth client for Claude, with `https://claude.ai/api/mcp/auth_callback` as Web redirect.
   Limit assignment to approved staff. An owner registers the remote MCP URL in Claude Team
   with the OAuth client ID and secret. The client secret stays in that connector.
   Each PD connects individually. No Anthropic API keys, Claude session tokens or
   per-device MCP configuration belong in Workbench.
3. Apply migrations 126 through 130 with `node scripts/apply-migrations.js` to the approved database
   before shipping the maintenance job. Fresh installations use the same migration chain.
   Pin `AZURE_AD_TENANT_ID`, `NEXTAUTH_URL` and `DYNAMICS_URL`. Set server-only
   `PROPOSAL_DISCUSSION_API_ID`, `PROPOSAL_DISCUSSION_CLIENT_ID`,
   `PROPOSAL_DISCUSSION_STAFF_OIDS` (comma-separated),
   `PROPOSAL_DISCUSSION_ORIGIN` (canonical HTTPS origin without trailing slash) and
   `PROPOSAL_DISCUSSION_TARGET` (Dataverse hostname). Use separate registrations by environment.
   Set `PROPOSAL_DISCUSSION_ENABLED=on` only for the approved pilot. Public build setting
   `NEXT_PUBLIC_PROPOSAL_DISCUSSION=on` exposes controls but cannot authorize a call.
4. Verify unauthenticated POST challenges, metadata discovery and the actual interactive
   Entra exchange before sharing documents. Confirm v2 audience, delegated scope and
   confidential client identity. Stop on any incompatibility. Never substitute a shared
   credential. Test two users, revoked access, stale references and simultaneous tabs.
   Check dense figures, scans, long documents and deployed worker memory and latency.
   Compare output to source pages. Confirm private draft review and explicit save separately.
5. Do not expand until the remote flow passes and an owner approves. To stop new access,
   turn off the runtime policy and advance its generation first. Then disable the server flag, redeploy, disable the Entra client and remove the Team
   connector. Leave cleanup active. Review already-shared Claude history separately.

## Historical feasibility record (2026-12-12)

[VERIFIED via Claude Desktop synthetic trial] The Team desktop client read a chart
and returned a draft through a temporary local stdio connector. No live proposal
was used. This does not establish remote OAuth interoperability.

[VERIFIED via tenant public discovery probe] The configured Entra tenant's v2
OpenID configuration returned HTTP 200 without `code_challenge_methods_supported`.
The RFC 8414 path for the same issuer returned HTTP 404. The
[MCP authorization specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
requires advertised PKCE support. The branch advertises the versioned authorization
server for discovery and verifies v2 tokens against the separate tenant v2 issuer.
[VERIFIED via `scripts/probe-proposal-oauth-discovery.mjs`, 2026-12-12] The versioned
Entra OAuth 2.1 endpoints returned HTTP 200 and advertised S256. The discovery probe alone did not establish client interoperability. Do not disable
PKCE or fabricate metadata. If Claude refuses the exchange, a compatible managed
authorization provider or a separately reviewed OAuth bridge is needed.
The [Team connector setup](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
requires an organization owner. Confirm access-token claims and redirect behavior
with that owner before any pilot rollout.

[VERIFIED via Claude Code, WMKF subscription, Fable 5.2] The plan review covered
the proposed design and the code review covered the implementation diff before
follow-up fixes. The reviews led to file/version pinning, explicit disabled behavior,
scheduled draft cleanup, serial page reservations with retry headroom, image fallback,
and owner revocation independent of phase admission. The editor uses paragraphs of
lines of runs. Multiline round-trip and unsaved edit tests cover that contract.
Before connecting, measure simultaneous readers, rehearse the per-user limits across
requests and approve the page-access audit policy. The pilot tracks attempts per
discussion and does not keep a permanent record of each page in Claude.
