---
title: J27 request link — first visit opens Overview
domain: workbench
kind: plan
status: implemented
summary: "Plan: a request opened from a J27 cycle list for the first time in this browser lands on Overview; later opens land on its current phase tab, as today. Remembered in localStorage (owner, 2026-12-09). Revised after a Codex review (approve with changes, section 6); owner chose the recommendation (any successful open counts, section 7); merged 2026-12-09 (#732, section 8). Since layout v2 PR 4 (2026-12-12) this rule holds for the Current layout only; in the New layout a phase list or Next opens the phase and All requests opens Overview (docs/plans/WORKBENCH_REQUEST_LAYOUT_V2_PLAN_2026-12-11.md, Landing)."
canonical: false
cataloged: 2026-12-09
last_verified: 2026-12-09
owner: product-engineering
related:
  - docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md
  - docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md
---

# J27 request link: first visit opens Overview

**Status:** merged 2026-12-09 (#732, `5eab88eb8`; section 8); the owner's post-merge Production check passed 2026-12-09 (section 8). Tier 1 (UI only, no server or data change).

## Owner ask (2026-12-09)

The first click on a request lands on its phase tab, for example Initial Assessment. The
first stop should be Overview. Later clicks should land on the request's current phase.
The owner chose to remember "seen" in the browser, not on the account.

## 1. Current state [VERIFIED via source at `cdc8c4cce`]

- **The only link builder.** `j27RequestHref(row)` (`shared/components/workbench/J27RequestList.js:39`)
  builds every J27 cycle-list row link, as `/workbench/{requestId}?tab={phase}&n={number}`.
  The `tab` is set only when the row's phase has a page tab (Initial Assessment, Peer Review,
  Deliberations, Final Assessment). Its one caller is `RequestRow` (`J27RequestList.js:110`),
  a Next `Link` that opens in the same tab.
- **The page's default is Overview.** The request page (`pages/workbench/[requestId].js:191-192`)
  picks `phase = … tabParam && visibleTabKeys.has(tabParam) ? tabParam : 'overview'`. A link
  without `tab` already opens Overview.
- **Ids.** List rows carry `requestId` as the request GUID. The page route may be a GUID or a
  request number (`routeIsRecordId`, line 96). The loaded context's `requestId` is the GUID
  (`ctx.requestId`, line 129).
- **Precedent for remembered choices.** `shared/utils/useShowTestRequests.js` and
  `shared/utils/useGroupByDiscipline.js` keep one localStorage key each and read it after mount.

## 2. Design (revised after Codex review, section 6)

### 2.1 What is remembered
- **Storage:** one localStorage key, `wmkf.openedRequests`, holding a JSON array of lower-case
  request GUIDs, in the order first opened.
- **Cap:** 2,000 ids, about 78 KB of JSON. An id already present is not written again, so
  eviction is by first open. Past the cap the earliest are dropped, and such a request lands on
  Overview once more. That's accepted.
- **Contents:** GUIDs only: no titles, names or numbers.
- **Not per user:** a shared browser profile shares the list, so after one staff member opens a
  request, another using the same profile goes straight to its phase tab. Staff browsers are
  personal, and the owner chose the browser, so this is accepted.

### 2.2 When a request counts as opened
- **The trigger:** the request page records it once `visibleContext` exists. That is the context
  the page has already checked against the current route id and its route generation
  (`[requestId].js:126-131`). The effect is driven by the scalar `visibleContext?.requestId`,
  which is validated as a GUID and lower-cased. A stale response for a previous request, a
  denied load or a failed load records nothing.
- **Number routes record nothing.** A typed request-number URL never loads context; it shows the
  "use Find" screen (`[requestId].js:283`, `:333`). Find resolves the number and navigates to
  the GUID URL, which then records normally.
- **Any successful entry counts:** a list click, Find, a bookmark, an email link, or a read-only
  Preview visit. See the owner question in section 7.

### 2.3 What the list links to
- **Not opened in this browser:** `/workbench/{id}?tab=overview&n={number}`. An explicit
  `tab=overview` keeps the page's phase-loading card and its Retry button on a first-load failure;
  a link with no `tab` would skip them (`[requestId].js:171`, `:364`). The `n` stays independent
  of `tab`, as today. `tab=overview` without `section=awardee` is not the awardee bookmark.
- **Opened before:** today's link, with `tab={phase}`.
- **Storage that can't be used:** today's link, never a permanent detour through Overview. That
  covers:
  - storage that can't be read (disabled or blocked);
  - a malformed value (not JSON, not an array, or non-GUID entries are skipped);
  - a failed write (quota, privacy mode).

  After a failed write, the app uses today's links for the rest of the running page. A fresh
  page cannot tell that an earlier write failed from a missing key alone; that limit is accepted.

### 2.4 No wrong link before storage is read
- **The risk:** the shell can mount the list with rows already loaded (switching views), so a
  read after mount could briefly render, and let staff follow, a phase link for an unseen request.
- **The fix:** the hook reads storage synchronously in its state initialiser. This is safe
  because rows are fetched client-side and never render during server rendering.

### 2.5 Keeping the list current
- **Same tab:** going back from a request remounts the list, which reads the key again.
- **Another browser tab:** opening a request there (middle-click) fires the `storage` event in
  the list's tab, so its links update; key removal and `clear()` count too. The event does not
  fire in the writing tab, so the page's own write is not echoed.
- **Writes:** each write reads the key fresh just before updating it. Two tabs writing at once can
  still lose one id; that only means one more Overview landing, so it's accepted and noted in the
  hook header.

### 2.6 Scope
- **Changed:** links from the J27 cycle lists only, meaning the four phase tabs and All
  requests, since they share `j27RequestHref`.
- **Unchanged:**
  - the legacy Request list (`RequestListPanel`);
  - the triage meeting screen's links;
  - deep links to a named tab or section, which keep their target [VERIFIED via grep of
    `/workbench/${` in `shared/components/workbench` and `pages/workbench`]:
    - Awardees (`AwardeesPanel.js:206`, `tab=awardee`);
    - integrity alerts (`IntegrityAlerts.js:51`, the Integrity section);
    - the Initial Assessments panel (`InitialAssessmentsPanel.js:92`);
    - the read page (`pages/workbench/read.js:125`);
  - the request page's own tabs.
- **Inherited limit:** "later opens land on the current phase" is today's rule. A request with no
  phase tab, or on a deployment without the phase layout, still lands on Overview.

## 3. Files

| File | Change |
|---|---|
| `shared/utils/useOpenedRequests.js` (new) | Pure `readOpened()` (missing, malformed and inaccessible told apart), `recordOpened(id)` (GUID check, lower-case, skip if present, fresh read before write, cap, write failure caught), and the hook: a synchronous first read, `null` when unusable, kept current by `storage` |
| `shared/components/workbench/J27RequestList.js` | `j27RequestHref(row, opened)`: `tab=overview` when `opened` is a `Set` without the row's lower-cased id. The list calls the hook once |
| `pages/workbench/[requestId].js` | One effect on `visibleContext?.requestId`: `recordOpened` |
| Tests | Helpers (cap and eviction, skip-if-present, wrong-shape JSON, unreadable, readable but unwritable); list links with real mixed-case GUIDs for fresh, seeded and unusable storage, and the `storage` event incl. `clear()`; the page records on a successful load, and nothing on a typed number, a failed load, a denial, or a late response for the previous request (extending `workbench-request-page-context.test.js`); first-load failure then Retry on `tab=overview` |

## 4. Risks and choices

1. **Any successful entry counts.** The owner decides in section 7.
2. **Unusable storage falls back to today's links**, including after a failed write.
3. **A link copied before the first open** still says `tab=overview`. That's harmless.
4. **No server change**, so no route, Atlas or migration work. The key and its format are a
   client-only contract, recorded in the hook's header.

## 5. Verify

- Unit tests above.
- All npm steps in `.github/workflows/test.yml`.
- On Production after merge:
  1. Open a request from the Initial Assessment list: you land on Overview.
  2. Go back and open it again: you land on Initial Assessment.
  3. A request not yet opened still lands on Overview.

## 6. Codex review (2026-12-09, read-only, at `ccacc9401`)

Verdict: approve with changes. Each finding was checked against the source.

| Finding | Severity | Outcome |
|---|---|---|
| A typed number route never loads context, so it cannot record a GUID | Blocker | Accepted: number routes record nothing; Find's navigation to the GUID URL records (2.2) |
| A link with no `tab` skips the phase-loading card and its Retry on a first-load failure | Should-fix | Accepted: unseen links say `tab=overview` (2.3) |
| Raw `ctx` can belong to the previous request during navigation | Should-fix | Accepted: record from `visibleContext?.requestId` (2.2) |
| "Any entry counts" goes beyond the literal ask; the shared-browser effect was stated backwards | Should-fix | Shared-browser wording corrected (2.1); the email-then-list case goes to the owner (section 7) |
| Readable but unwritable storage would detour every time; wrong-shape JSON | Should-fix | Accepted: told apart, validated, and a failed write falls back for the running page (2.3) |
| Rows can render before a read after mount | Should-fix | Accepted: synchronous first read (2.4) |
| Concurrent writes can lose an id; cap size | Nit | Accepted: fresh read before write, skip if present, race documented, 78 KB stated (2.1, 2.5) |

## 7. Owner question

If a request is first opened from an email or a bookmark, should the first open **from the list**
still land on Overview?
- **No (recommended):** any successful open counts, and the page records it. This is the
  simpler design above.
- **Yes:** only opens that start from the list count. That needs the list to mark its links and
  the page to record only those visits.

**Owner answer (2026-12-09):** No. Any successful open counts.

## 8. Build record (2026-12-09)

- `shared/utils/useOpenedRequests.js`: `readOpened`, `openedSet`, `recordOpened`, `useOpenedRequests`.
- `J27RequestList.js`: `j27RequestHref(row, opened)`; the list reads the set once.
- `pages/workbench/[requestId].js`: one effect on `visibleContext?.requestId`.
- **Tests:**
  - `tests/unit/j27-opened-requests.test.js`: record once, cap, wrong-shape, unreadable and unwritable storage, the link, the hook and `storage` events;
  - `workbench-shell-j27-layout.test.js`: real mixed-case ids, fresh then seeded storage, and unusable storage;
  - `workbench-request-page-context.test.js`: stale and denied loads, a typed number, and a first-load failure then Retry on `tab=overview`.
- **Verified:** all 47 `test.yml` npm steps pass (`test:ci`: 29,807 tests), and lint shows no new warnings.
- **Production (owner, 2026-12-09):** first visit opens Overview, as built.
