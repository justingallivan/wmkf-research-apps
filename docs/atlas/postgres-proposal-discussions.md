# Workbench proposal discussions with Claude

[VERIFIED via migration 126 and lib/services/workbench/discussion] Branch implementation.
[PLANNED] Remote pilot. No hosted setup, migration application or release is implied.

## Boundaries

A phase-admitted staff member uses Discuss with Claude on Overview or Initial Assessment.
The staff POST at `/api/workbench/proposal-discussion` previews a filename and fingerprint.
Confirmation rechecks SharePoint drive, item, version, size and bytes. One staff version is
preferred, with a unique project narrative as fallback if absent. Ambiguous staff versions
block launch. The Desktop link prefills a random reference and instructions. The PD sends it.
The URL has no document bytes, file path, applicant identity or authorization credential.

The external POST at `/api/external/proposal-mcp` authenticates each call independently.
The pilot requires both an explicit reviewers grant and a listed Entra object ID, even for
superusers. The linked cycle and phase policy are checked server-side. The bridge permits
only reading individual pages of the selected file and returning one private plain-text
draft. Applicant content is untrusted. It cannot grant access to other files or save notes.
The worker enforces 20 MiB input at download, 100 pages, 300 serialized read attempts per discussion,
a 10-second render deadline, 1.5 MB image limit (PNG, JPEG fallback, then explicit text-only notice) and 12,000 characters of labeled text per page.
A failed read does not authorize a first draft.

## Ownership and retention

Postgres `proposal_discussions` has one row per deployment realm, profile, Entra object
and request. The realm binds origin, Dataverse host, tenant and API audience.
The browser starts and checks the discussion. The connector supplies only a reference
and a page or notes. The store in `lib/services/workbench/discussion/store.js` checks
ownership and expiry in each query. Identical draft retries succeed, conflicting drafts
are refused. Workbench stores a fingerprint, reference, counters, expiry and optional
draft up to 6,000 characters. It stores neither the PDF nor the chat transcript.
Ending the discussion deletes the private row. After two hours it becomes inaccessible
and daily `/api/cron/maintenance` removes expired rows. An expired row can be reused with
a new reference. Ending access cannot erase material already in Claude or a browser.

Check for draft in PD Notes lets staff edit and append into the unsaved rich text.
The normal shared PD Notes save still requires human action and uses the existing hash,
ETag and staff attribution. In sandbox, inspect the draft near Proposal without relying
on production-only PD Notes. Private draft edits are local until appended and saved.
A saved note survives discussion cleanup.

## Pilot configuration and release prerequisites

[PLANNED] Follow the [OAuth and limited pilot plan](../plans/WORKBENCH_CLAUDE_OAUTH_PILOT_2026-12-12.md)
for release order and approval gates. The configuration below is insufficient for launch by itself.
Implement and rehearse runtime revocation, request eligibility, UI visibility and throttling before
Justin connects. Only after Justin passes both waves may approved PDs join.

1. Obtain owner approval for Claude Team retention, permitted document classes and other
   tools in the chat. Use only synthetic proposals for the first remote smoke test.
   Start with an isolated HTTPS sandbox deployment, never a Preview reading Production.
2. Register a dedicated single-tenant Entra API with v2 access tokens and delegated
   `Proposal.Discuss` scope under the Application ID URI `https://<verified-host>/api/external/proposal-mcp` (the exact MCP resource URL). Set `requestedAccessTokenVersion` to 2. Use a separate confidential
   OAuth client for Claude, with `https://claude.ai/api/mcp/auth_callback` as Web redirect.
   Limit assignment to approved staff. An owner registers the remote MCP URL in Claude Team
   with the OAuth client ID and secret. The client secret stays in that connector.
   Each PD connects individually. No Anthropic API keys, Claude session tokens or
   per-device MCP configuration belong in Workbench.
3. Apply migration 126 with `node scripts/apply-migrations.js` to the approved database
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
5. Do not promote until the remote flow passes and an owner approves. To stop new access,
   turn off the runtime policy and advance its generation first. Then disable the server flag, redeploy, disable the Entra client and remove the Team
   connector. Leave cleanup active. Review already-shared Claude history separately.

## Feasibility record and open release checks (2026-12-12)

[VERIFIED via Claude Desktop synthetic trial] The Team desktop client read a chart
and returned a draft through a temporary local stdio connector. No live proposal
was used. This does not establish remote OAuth interoperability.

[VERIFIED via tenant public discovery probe] The configured Entra tenant's v2
OpenID configuration returned HTTP 200 without `code_challenge_methods_supported`.
The RFC 8414 path for the same issuer returned HTTP 404. The
[MCP authorization specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
requires advertised PKCE support. The branch still advertises the conventional issuer.
[VERIFIED via `scripts/probe-proposal-oauth-discovery.mjs`, 2026-12-12] The versioned
Entra OAuth 2.1 endpoints returned HTTP 200 and advertised S256. Compatibility with
the registered Claude client is untested and blocks release. Do not disable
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
Before connecting, measure simultaneous readers, enforce per-user limits across
requests and approve the page-access audit policy. The pilot tracks attempts per
discussion and does not keep a permanent record of each page in Claude.
