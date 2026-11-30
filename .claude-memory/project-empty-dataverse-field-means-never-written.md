---
name: project-empty-dataverse-field-means-never-written
description: An empty Dataverse field in production means nothing ever wrote it; Connor retires fields by deactivating (hiding) them, not by clearing or deleting.
metadata:
  type: project
  status: active
---

In production Dataverse, if a field holds no value on any record, treat it as never written. Connor doesn't clear values or delete fields. He retires a field by deactivating it so it's hidden (owner, 2026-11-29).

**Why:** On 2026-11-29 the app login couldn't read the audit log (HTTP 403), so "was `wmkf_ai_riskflags` ever written?" looked unanswerable. The owner settled it: zero current values means zero writes. Audit-log access isn't needed for this kind of question.

**How to apply:** For "was field X ever populated?", a count of non-null current values is the answer. Don't ask for audit-log access or send Connor to Audit Summary for it. This is about field values; for deactivating records instead of deleting them, see [[slice0-deactivate-not-delete-recalc]].
