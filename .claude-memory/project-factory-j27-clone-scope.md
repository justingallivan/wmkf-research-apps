---
name: project-factory-j27-clone-scope
description: Owner decisions (2026-12-03) on what a Test Request Factory clone of a J27 intake request carries — test people only for personnel; 100 MB copy limit stands
metadata:
  type: project
  status: active
  last_verified: 2026-12-06 via cast-runner.js, clone-people.js and migration 120 for supported roles; deployed cast membership is outside this source check
---

## Recall Rule
Read before planning or building Factory cloning of J27 request fields,
personnel, reviewers or documents.

Owner, 2026-12-03 (built to these decisions and merged 2026-12-04, `7edeaca0b`):
- **Personnel:** clones use test people only, never the source's personnel rows.
- **Limits:** 10 files, 25 MB each, 100 MB total is fine ("size is ok"). The
  owner was told the two built PDFs are not counted toward the total and did
  not ask for that to change.
- **Request fields:** copy intake's request fields verbatim, including the
  excluded-reviewers list, the Personnel paragraph and AI summaries that name
  the source's real people (owner chose this over blanking them).
- **Personnel rows:** one PI row for the Factory's test PI; no co-PIs until test
  co-PI contacts exist.
- **Applicant-suggested reviewers:** seed five rows pointing at test reviewer
  personas, not the source's reviewers. The December 4 decision expanded the original single reviewer role to five supported roles. The owner supplies allowlisted addresses for the synthetic people, who can receive mail. A clone reserves the verified reviewers available to it; the form names any shortfall. See `lib/services/test-requests/cast-runner.js`, `lib/services/test-requests/clone-people.js` and `docs/atlas/postgres-test-request-runs.md`.
- **PI personnel row:** each new clone gets one `wmkf_apprequestperson` PI row
  naming the cast PI.
- Clones of pre-J27 sources may leave J27-only facets blank; most future clones
  will come from real J27 requests, Connor's portal test requests until then.

**Why:** the owner said "Our tests require almost all facets." The reason for test
people only was not stated [ASSUMED: keeping real people's records off test
requests].

**How to apply:** clone request fields and documents as intake leaves them; seed
people from test personas. See [[project-connor-intake-flow-map]] and
[[feedback-factory-safe-not-full-fidelity]].
