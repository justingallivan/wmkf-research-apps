---
title: J27 request link — first visit opens Overview
domain: workbench
kind: plan
status: active
summary: "Plan: a request opened from a J27 cycle list for the first time in this browser lands on Overview; later opens land on its current phase tab, as today. Remembered in localStorage (owner, 2026-12-09). Draft for Codex review; not built."
canonical: false
cataloged: 2026-12-09
last_verified: 2026-12-09
owner: product-engineering
related:
  - docs/plans/WORKBENCH_PHASE_LIST_UI_PLAN_2026-12-08.md
  - docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md
---

# J27 request link: first visit opens Overview

**Status:** draft, for Codex review. Not built. Tier 1 (UI only, no server or data change).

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

## 2. Design

### 2.1 What is remembered
- **Storage:** one localStorage key, `wmkf.openedRequests`, holding a JSON array of lower-case
  request GUIDs, oldest first.
- **Cap:** 2,000 ids, about 80 KB. A cycle has a few hundred proposals [ASSUMED], so this covers several
  cycles. Adding an id already present moves it to the end; past the cap the oldest are
  dropped.
- **Contents:** GUIDs only: no titles, names or numbers.
- **Not per user:** a shared browser shares the list. Staff browsers are personal, and the
  worst case is landing on Overview, so this is accepted.

### 2.2 When a request counts as opened
- **The trigger:** the request page records the GUID when its context has loaded for the
  current route. It uses the context's `requestId`, so a number route records the same GUID
  the list links by.
- **Any entry counts:** a list click, Find, a bookmark, or an email link. "Opened once in this
  browser" is what the owner described.
- **Not recorded:** a failed or denied load, since there's no context.

### 2.3 What the list links to
- **Not opened in this browser:** `/workbench/{id}?n={number}`, with no `tab`, so the page lands
  on Overview.
- **Opened before:** today's link, with `tab={phase}`.
- **Storage can't be read** (disabled, blocked, or malformed JSON): today's link. Always landing
  on Overview when nothing can be remembered would turn the feature into a permanent detour.
  A malformed value is treated as unreadable and is not overwritten by reads; the next
  successful write replaces it.
- **Before the opened list is read** (first render after mount): today's link. The list's rows
  load after mount anyway, so in practice links render once storage has been read.

### 2.4 Keeping the list current
- **Reads:** a hook, `useOpenedRequests()`, reads the key after mount.
- **Same tab:** going back from a request remounts the list, which reads the key again.
- **Opened in another browser tab** (middle-click, or "open in new tab"): the hook listens to
  the `storage` event, which fires in the list's tab when the request page writes. That row's
  link then changes to the phase tab.

### 2.5 Scope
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
  - Find, emails and bookmarks, which carry their own `tab` or none;
  - the request page's own tabs.

## 3. Files

| File | Change |
|---|---|
| `shared/utils/useOpenedRequests.js` (new) | Pure `readOpened()`, `recordOpened(id)` (validates a GUID, lower-cases, de-duplicates, caps), and the hook returning a `Set` or `null` when unreadable, kept current by the `storage` event |
| `shared/components/workbench/J27RequestList.js` | `j27RequestHref(row, opened)`: omits `tab` when `opened` is a `Set` without the row's id. The list calls the hook once and passes the set to each row |
| `pages/workbench/[requestId].js` | One effect: when the context for the current route has loaded, `recordOpened(ctx.requestId)` |
| Tests | Hook and helpers (cap, de-dup, malformed, storage off, GUID check); list links for the three cases (not opened, opened, unreadable) and the `storage` event; the page records the context GUID on a number route and nothing on a failed load |

## 4. Risks and choices for review

1. **Any open counts, not only list clicks.** Simpler and matches "first visit". The other
   option, counting only list clicks, would need the list to write on click: a write on a
   click that may not complete, and no record for Find or bookmarks.
2. **An unreadable store falls back to today's behaviour**, not to Overview.
3. **The link's target changes after the visit.** A link copied before the first open and used
   after still names no `tab`, so it lands on Overview. That's harmless.
4. **No server change**, so no route, Atlas or migration work. The key and its format are a
   client-only contract, recorded in the hook's header.

## 5. Verify

- Unit tests above.
- All npm steps in `.github/workflows/test.yml`.
- On Production after merge:
  1. Open a request from the Initial Assessment list: you land on Overview.
  2. Go back and open it again: you land on Initial Assessment.
  3. A request not yet opened still lands on Overview.
