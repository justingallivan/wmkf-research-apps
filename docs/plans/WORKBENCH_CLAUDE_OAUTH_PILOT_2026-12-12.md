---
title: Claude proposal discussions — OAuth and limited pilot
domain: workbench
kind: plan
status: draft
summary: "Test Entra OAuth 2.1 discovery with a registered Claude client. Start with Justin and eligible Workbench proposals, then admit individually approved PDs only after isolation and rollback checks."
canonical: false
cataloged: 2026-12-12
last_verified: 2026-12-13
owner: product-engineering
related:
  - docs/atlas/postgres-proposal-discussions.md
  - docs/API_ROUTE_SECURITY_MATRIX.md
  - docs/CREDENTIALS_RUNBOOK.md
---

# Claude proposal discussions — OAuth and limited pilot

**Rollout decision, December 13.** Use the existing Workbench production deployment and Claude Team. Justin alone can confirm any real proposal his current Workbench access permits. Claude can only read the confirmed PDF through its short-lived reference. No additional project, domain or per-proposal provisioning. Named PDs require a separate decision.

[VERIFIED via public NextAuth providers and Entra redirect hosts] Staff sign-in points to `https://applications.wmkeck.org`. [VERIFIED via Microsoft Graph on December 13] The dedicated single-tenant API and confidential Web client exist. Both enterprise applications require assignment and have Justin alone assigned. IT has been asked for tenant-wide consent to the single delegated scope. Consent does not replace assignment or Workbench authorization.

### Disabled production deployment

[APPROVED by Justin, December 13] Promote the disabled feature on the existing deployment while waiting for IT. Apply only migrations 126 and 127 through the existing runner. Leave the policy table empty and both flags absent. Do not configure credentials, activate the connector or share documents in this release. Live sign-in gates activation. Keep ordinary staff login unchanged.

[VERIFIED before promotion] PR #763 follows the toolbar release at `d5438576f`. Production rollback target at preflight was `dpl_AN9jn5DGaAJeHA8E1sKnnENdhXaM`. Recheck before merging. Both flags were absent in Production and Preview. The runner applied both files with a disposable PGlite backend and an empty policy. Production runs PostgreSQL 17. Fable 5.2 found no code blocker for disabled deployment in the supplied runtime diff. The handoff wording and scan-only chart test followed that review. Verify both new routes return 404 and existing Workbench login still works. On regression restore the previous deployment and leave the additive empty tables in place.

## What the evidence establishes

| Check | Result on December 12, 2026 | Consequence |
|---|---|---|
| [HISTORICAL baseline a480ed4dc] `lib/services/workbench/discussion/access.js` and `pages/api/external/proposal-mcp.js` | One `cfg.issuer` previously served discovery and JWT verification. The public flag exposed controls generally to staff. | Split discovery from validation and limit visibility before showing controls. |
| [VERIFIED via public tenant metadata GET] Conventional `/<tenant>/v2.0/.well-known/openid-configuration` | HTTP 200 without advertised PKCE methods | A strict [MCP client](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization) must stop. This does not prove that Entra lacks PKCE. |
| [VERIFIED via public tenant metadata GET] Both versioned discovery paths below | HTTP 200, matching versioned issuer and endpoints, S256, client_secret_basic and client_secret_post advertised | A candidate for a no-data authentication trial. No token was requested. |
| [ASSUMED pending trial] Claude Team can complete this flow with a pre-registered confidential client | The earlier local Desktop test used stdio. Neither discovery nor that test proved remote compatibility. | Require connection and authenticated tool listing before document access. Require renewal or approved reconnection before expansion. |

## 1. Branch implementation and remaining infrastructure

[VERIFIED via branch source and local tests] Versioned discovery, the separate token issuer,
the capability action, runtime policy and quota checks are implemented. The
[operator procedure](../atlas/postgres-proposal-discussions.md) covers migrations 126 and 127.
Ordinary NextAuth sign-in is unchanged. The checklist below describes the release requirements.

[VERIFIED December 13 via PR #763, Vercel, migration ledger and HTTP probes] Merge `a2591a0c8` deployed to `dpl_23j5Cmhyh755YgRXbhUVygc4FGtH`. Migrations 126 and 127 applied. All three tables remained empty. Public connector GET and POST returned 404 without a challenge. Signed-out Workbench redirected to sign-in. No rollback or live OAuth test was performed.

[PLANNED] IT consent verification, policy provisioning,
live OAuth exchange and the tester waves remain outstanding.

- Define `authorizationServer` as `https://login.microsoftonline.com/<tenant>/oauth21/2026-08` using the configured tenant GUID. Publish this value alone in `authorization_servers`. Keep the exact canonical HTTPS MCP endpoint as the resource and the resource plus `/Proposal.Discuss` as the requested scope. Keep the 401 challenge and verify the metadata URL works from outside the deployment. If Claude requires standard discovery, serve the same document at the resource-specific RFC 9728 well-known path with the same disabled behavior. Keep Preview protected.
- Keep the JWT issuer pinned to `https://login.microsoftonline.com/<tenant>/v2.0` and the existing tenant v2 signing-key URL. [Microsoft's MCP guidance](https://learn.microsoft.com/en-us/entra/agent-id/secure-mcp-server-with-entra-id) distinguishes the versioned discovery identifier from v2 access-token claims. Require RS256, valid lifetime, exact API GUID audience, tenant, approved client GUID, `azpacr` of `1` or `2`, `ver=2.0`, an exact `Proposal.Discuss` entry in `scp` and staff `oid`. Reject `idtyp=app`, roles-only tokens, ID tokens, other clients, tenants, audiences and issuers. Never infer trusted issuers or key URLs from tokens.
- Run `node --env-file=.env.local scripts/probe-proposal-oauth-discovery.mjs` to recheck both `/<tenant>/oauth21/2026-08/.well-known/openid-configuration` and `/.well-known/oauth-authorization-server/<tenant>/oauth21/2026-08` on the Microsoft login host. Require S256 and matching issuer. Test the metadata with the actual route, verify disabled GET and POST return 404, and prove that a token with the discovery issuer fails. Keep the route tests, signed JWT tests, production build and compiled worker smoke test. Run route, Atlas, migration, type and documentation checks and their self-tests sequentially.
- Hide both discussion controls unless the server confirms eligibility for the signed-in profile and request. Use an authenticated, read-only capability response with no object IDs or allowlist in client bundles. Fail closed while loading, on account/request changes and on errors. Continue to check the server allowlist, active profile, explicit reviewers grant and phase admission per operation. For Justin alone set all_admitted_requests explicitly. This requires production, a single staff ID and an empty request list. Otherwise require listed requests. Require it on both staff and tool paths, including a reference created before a request was removed. Preserve owner-scoped end access after phase closure. Do not rely on a UI toggle for authorization.

### Required containment before connecting

- Use a new `capability` action on the existing staff POST, returning a boolean after authentication. Do not create a public directory of pilot users or requests. Resolve Entra `oid` to exactly one active profile. Preserve `withDalContext` after authentication, the Dataverse interlock and the registered target for this deployment. Update the route matrix for changed actions and any separate metadata route. Extend the browser and MCP tests to show that a forged request ID, stale tab or copied reference cannot widen access.
- Add a deployment-independent, operator-controlled pilot policy in Postgres. Key it by environment and canonical origin, bind the allowed target, API registration, approved staff and requests, and require an explicit enabled row. All deployment versions must honor this check before they are exposed. Default off on missing row, errors or mismatches. Check uncached on each call, including metadata, before returning a rendered page or private draft, and atomically before draft staging. Keep the existing config and host restrictions as additional gates. Do not allow a browser to edit the policy. Keep cleanup independent. Include a policy generation in the discussion binding so a stop and restart cannot resurrect an old reference. Use a numbered migration, manifest, fresh-install parity, Atlas entry and tests. Disable every older URL without the gate before launch.
- Before first connection, enforce a cross-request staff quota in addition to the current per-discussion read lock. The shared limit is 30 attempts per rolling minute and two concurrent operations per user per environment, including prepare and confirm fetches. Verify throttling and lease recovery after a failed render. Log content-free operation, outcome, timing, page count and pseudonymous actor correlation only. Do not log URLs containing secrets, raw references, tokens or text.
- Use the existing canonical Workbench host. Keep normal sign-in on staff routes and verify alternate hosts cannot serve the connector. Leave Preview protection unchanged.

## 2. Prove sign-in with Justin only

[PLANNED] The Entra administrator and Claude Team owner follow the [configuration contract](../atlas/postgres-proposal-discussions.md) and [Anthropic's connector setup](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp).

1. Follow Tier 2 release controls. Verify local rehearsal, last known good deployment and rollback. Obtain explicit production migration and promotion approval. Recheck migration numbers, run `node scripts/apply-migrations.js` on the approved database before the maintenance job runs and verify the ledger. Create the policy disabled. Verify production target and existing staff access.
2. Verify the registered single-tenant API with the exact resource URI and v2 access tokens. Verify the separate confidential Web client with only the delegated permission needed and the exact Claude callback, `https://claude.ai/api/mcp/auth_callback`. Verify the redirect against the Team setup screen and [Anthropic's current instructions](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp). Register only exact confirmed callbacks. The Entra administrator grants consent to the one delegated API permission and requires assignment for the client and API enterprise applications. Assign Justin only. Check access using his assigned identity. The Entra administrator owns expiry tracking and rotation with the Team owner. Store the secret only in the Team connector. Verify Justin's active profile and existing explicit reviewers grant. Set the server staff list to his verified object ID only. Use the single-user policy above. Never send IDs or secrets through chat.
3. After disabled deployment and IT consent, obtain activation approval. Rehearse the runtime stop switch and policy generation change on the canonical domain and older URLs with fixtures. Then enable the Justin-only server policy with the UI hidden. In WMKF Team select the own OAuth client option. Connect as Justin. Check S256, consent and callback. Before any proposal tool is called, verify the first access token in memory. Record match or mismatch only for `iss`, `aud`, `ver`, `azp`, `azpacr`, `scp`, `tid`, `oid` presence and type. Expect API GUID audience even though the resource parameter is a URL. Stop on a mismatch. Verify authenticated initialize and tools/list. Verify protected methods reject unauthenticated calls. Check whether Claude requests and receives `offline_access`. Test silent renewal after expiry. If interactive reconnection is required, record a usability failure and obtain Justin's explicit decision before expansion. Capture only sanitized statuses, times and correlation IDs. Keep tokens, codes, headers, document text and draft text out of logs and screenshots.
4. If discovery, client registration, resource handling or claims fail, stop before document access. Record the failing hop and sanitized provider error. Check exact endpoint, verified domain, callback, requested scope and client assignment. Do not accept a second issuer, disable PKCE, switch to shared keys or forward Claude credentials. [Microsoft's CIMD preview](https://learn.microsoft.com/en-us/entra/agent-id/configure-client-id-metadata-document) uses a public client and is a different trust model. Do not enable it as a fallback. If the confidential client cannot work, obtain a separate decision on a managed OAuth provider federated to WMKF Entra. Require protected-resource discovery, S256, audience binding, tenant identity mapping and revocation tests before changing the verifier.

## 3. Prove the Justin-only workflow before expansion

[PLANNED] Justin tests with the pilot UI enabled. Use automated identities and fixtures for negative tests so no second human needs access in this first wave.

| Test | Evidence required to pass |
|---|---|
| Usability and fidelity | From Overview and Initial Assessment, confirm the filename, open Claude Desktop, send without handling files. Check a known chart, a dense scan and a multi-page narrative against page numbers. Confirm explicit notice on omitted images. Reject changed, ambiguous, oversized or unreadable files safely. |
| Private return | Ask for a draft, check it in Workbench, retry the same content and refuse a conflicting retry. End access and confirm the reference stops working. Verify two-hour expiry, scheduled cleanup, stale tabs and two simultaneous requests. |
| Isolation | A nonmember cannot see controls or invoke either route. Another eligible test identity cannot reuse Justin's reference, read his draft or end his session. Test revoked grant, disabled account and removal during a session. Record results without content. |
| Shared notes | Test edit, append, discard, existing dirty notes and concurrent edits locally. Verify that the draft is private until Justin explicitly saves and that the saved note has correct attribution. |

## 4. Release in named waves

[PLANNED] No automatic promotion. Justin has approved real proposals he can access. Confirm Claude history and retention, other tools permitted in chats, audit requirements, and the target release after seeing the evidence. Closing a discussion cannot erase content already received by Claude. Check the per-user limits and monitoring evidence before each wave.

- **Justin only in Production.** After the no-document handshake, let Justin choose and confirm an eligible real proposal in Workbench. Check fidelity, draft privacy and explicit save, then verify closure leaves saved notes intact. Rehearse rollback with a previously valid token. Obtain Justin’s sign-off before expansion.
- **Named PDs.** Justin supplies the exact names and approved requests after the first wave passes. Resolve identities through the directory. Turn off all_admitted_requests and provision explicit request IDs before adding staff. Align assignments, server allowlists and connector distribution where supported. Add one PD first, verify isolation with Justin in both directions on synthetic records, then enable the remaining approved names. Never broaden to all staff. Collect feedback on sign-in friction, figure accuracy, missed pages and draft handling. Review evidence before expanding.
- **Stop and roll back.** On unintended access, wrong documents, unapproved writes, misleading figure loss or authentication regression, stop the trial. The release operator first turns the runtime policy off and advances its generation. Verify 404 for new calls with a previously valid token, ongoing reads cannot deliver, writes cannot stage and stale controls fail closed. Then disable the server flag and redeploy. Disable the client and connector, hide UI and verify old deployment URLs cannot serve requests. Keep cleanup active. Record affected references without contents, follow incident procedures and re-test before any restart. Never undo shared notes automatically.

## Review and release record

[VERIFIED on the isolated branch, 2026-12-12] Claude Fable 5.2 reviewed the Phase 1
code through WMKF Team OAuth. Follow-up changes address configuration parsing,
signing-key outages, stale draft cleanup, throttling before the grant lookup,
content-free audit events and stale UI. The signed route test in
`tests/unit/proposal-discussion-discovery.test.js` uses synthetic keys and mocked
database and grant responses. It rejects the discovery issuer and checks that the
same valid token stops working after shutdown. The independent in-memory PostgreSQL
test covers real migration and policy SQL. Neither exercise is a remote sign-in.

[PLANNED] Verify runtime database privileges, the assigned identity and both
Dataverse host settings before connecting. A signing-key service outage must
produce 503 without prompting for new consent. Verify renewal and revocation
against the actual Team connector before broadening access.

[VERIFIED via Claude Code on WMKF Team OAuth] Claude Fable 5.2 reviewed the initial plan text on December 12. The December 13 production-only plan supersedes the earlier sandbox rollout. The review did not test the provider. The existing host check already rejects mismatching deployment hosts. Test it alongside the new stop switch. Only confirmed redirect URIs are eligible. A roles claim cannot substitute for the delegated scope. That review predates the December 13 scope change. The disabled release approval above does not authorize activation.

[PLANNED] For each wave retain a dated release receipt with commit and deployment IDs, environment, approver, cohort size, approved fixture class, pass/fail evidence for the checks above, open issues, rollback result and explicit next decision. Keep the names in the restricted assignment record. A failed check holds the current wave. A privacy or authorization failure stops access immediately.
