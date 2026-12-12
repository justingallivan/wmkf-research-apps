---
name: feedback-prepare-preview-before-owner-check
description: Before handing the owner a branch Preview to check, set up sign-in (stable alias) and ask once about branch-scoped prod reads; a raw Preview URL fails sign-in and cannot read production
metadata:
  type: feedback
  status: active
  scope: dev-environment
  last_verified: S724, 2026-12-10
---

## Recall Rule
Read before asking the owner to check anything on a Vercel branch Preview.

Do: in the same message that asks for the check, ask ONE question that covers both
setup steps for that branch, then do them before handing over the link:
1. Sign-in: move the registered stable alias `wmkfresearchapps-preview.vercel.app`
   to the branch's attested deployment (`docs/AUTHENTICATION_SETUP.md` Step 2.4;
   [[project-vercel-cli-deploy-preview-auth]]). Record the alias's prior target first.
2. Data: if the check needs real requests, add `DATAVERSE_ALLOW_PROD_READS=yes`
   scoped to Preview for that one Git branch (`vercel env add DATAVERSE_ALLOW_PROD_READS
   preview <branch> --value yes --no-sensitive`), redeploy, and move the alias to the
   new deployment. Production writes stay refused by the interlock and Preview hides
   write controls.
Afterwards: remove the branch-scoped variable and restore the alias, and verify both.

Do not: hand over the raw `*-<hash>-*.vercel.app` URL (no Entra callback, so sign-in
fails), or announce a Preview as ready before it can sign in and read data. Never set
the prod-read flag without the owner's explicit yes
([[feedback-never-self-authorize-prod-dataverse-reads]]).

**Also check the Preview can show the change at all (S727, 2026-12-11).** The J27 phase
layout (Overview / Initial Assessment / … tabs) appears only on a Production deployment or a
Preview whose Dataverse target is the sandbox (`lib/utils/workbench-field-readiness.js`). A
Preview reading Production shows the legacy tabs, so request-page phase-layout work cannot be
checked there; check it on Production behind a switch instead (layout v2 used
`WORKBENCH_REQUEST_LAYOUT=testers`).

**Why:** it recurs on every branch Preview. In S724 the owner hit both failures in turn
for PR #739: the raw URL failed sign-in, then "Failed to load dashboard" because the
interlock denied the production read (`deployment=preview target=production … prod read
denied — DATAVERSE_ALLOW_PROD_READS not set to yes`). The owner called the back and
forth wasteful and asked for it to be handled up front: asking is fine, once.

**How to apply:** treat Preview preparation as part of "ready for owner check", not as
a step that waits for the owner to hit an error.
