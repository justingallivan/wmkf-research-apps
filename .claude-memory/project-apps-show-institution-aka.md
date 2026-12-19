---
name: project-apps-show-institution-aka
description: Owner rule — every app surface shows an institution by its account AKA (akoya_aka), not the formal/legal applicant name; the apps are not used for business purposes such as payments
metadata:
  node_type: memory
  type: project
  status: active
  scope: all-apps
  last_verified: 2026-12-19 (owner statement; read-only Production census of J27 applicant accounts)
---

Show institutions by the applicant account's common name, `akoya_aka` ("Boston University", "University of California, Berkeley"), falling back to the formal name only when an account has no AKA. The request's `_akoya_applicantid_value_formatted` and the account `name` are formal names ("Trustees of Boston University") and should not be what users see.

**Why:** owner, 2026-12-19: "In general, our apps should use the AKA. We don't use the apps for business purposes such as payments." Prompted by the All proposals links showing formal names to Board members.

**How to apply:**
- New display code reads `akoya_aka`; existing display sites that show the formal name are defects to fix, staff screens included.
- Keep every name form where the job is matching, not display: reviewer conflict matching (`lib/services/reviewer-request-context.js`) and institution flags that may have been saved under the formal name.
- Keep the formal name searchable where users might type it (the All proposals reader keeps `formalName` for search).
- A read-only Production census (2026-12-19) found an AKA on all 221 June 2027 applicant accounts, none shared, so a fallback is rare.

Related: [[project-institution-identity-cost-calibration]].
