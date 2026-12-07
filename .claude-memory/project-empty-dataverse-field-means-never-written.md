---
name: project-empty-dataverse-field-means-never-written
description: Interpret an empty intake field as a dated observation. Check writer history separately when it matters.
metadata:
  type: project
  status: active
---

## Recall Rule

When interpreting an empty Dataverse intake field, record the field, observation date and count of populated Requests. Check the intake flow map for documented writers. Leave earlier writes unknown when the available history cannot establish them.

On November 29, 2026, the riskflags probe found zero Requests with a populated `wmkf_ai_riskflags`. The audit-history query returned HTTP 403. The owner described Connor’s practice of retiring fields by deactivating them. That practice gives context for interpreting an empty field. It establishes neither its write history nor what the next proposal will populate. Connor’s intake may write riskflags when new proposals arrive.

Ground truth for the scope of the queries: `scripts/probe-riskflags-ever-written.cjs`. For record deactivation, see [[slice0-deactivate-not-delete-recalc]].
