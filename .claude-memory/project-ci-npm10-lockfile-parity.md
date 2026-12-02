---
name: project-ci-npm10-lockfile-parity
description: "CI installs with Node 22 / npm 10, owner Macs run npm 12; npm 11+ drops workflow's nested chokidar 5 / readdirp 5 lock entries that CI's `npm ci` requires. Check with npm@10 before pushing dependency changes."
metadata:
  node_type: memory
  type: project
  status: active
  last_verified: 2026-12-02
  originSessionId: 8f8f764b-8031-4308-865d-5673ac27cf3e
  modified: 2026-10-11T20:28:05.405Z
---

## Recall Rule
Read before committing any `package.json` or `package-lock.json` change.

CI (`.github/workflows/test.yml`, `e2e.yml`) uses `node-version: 22`, which ships npm 10. Owner
Macs run npm 12 (since 2026-12-02; npm 11 before). On 2026-10-11 a lock written by npm 11 (`0aca28b9e`, `@vercel/sandbox`
3.4.0) omitted nested `workflow/node_modules/chokidar@5` and `readdirp@5`; npm 11 accepted it,
npm 10 `npm ci` refused ("Missing: ... from lock file"), and Tests + E2E failed on every `main`
push for a day (fixed in PR #472). It recurred 2026-11-18 (`85f611a43`, fixed `7d3991744`) and
was avoided 2026-12-02 (`f20fdce83`): npm 11.21.3 and npm 12.2.3 both drop the two entries on any
`install`, even with no dependency change.

**Why:** the two npm versions disagree on which nested optional peers a lock must record.

**How to apply:** after a dependency change, copy `package.json` + `package-lock.json` to a scratch
dir and run `npx -y npm@10 ci --dry-run --ignore-scripts`. If it fails, add only the missing
entries npm 10 resolves (do not take npm 10's whole regenerated lock: it strips npm 11's `libc`
metadata and churns). Simplest: run the local install, then restore the two
`node_modules/workflow/node_modules/{chokidar,readdirp}` entries from the previous lock if they
were dropped, and re-run the npm@10 dry run. Never commit a lock in which they are missing.
