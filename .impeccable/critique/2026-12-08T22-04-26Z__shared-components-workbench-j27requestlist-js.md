---
target: Workbench Initial Assessment tab
p3_count: 4
url: 
pr: 
title: "Workbench"
total_score: 24
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 3
p2_count: 10
heuristics: [{"n":1,"score":2},{"n":2,"score":3},{"n":3,"score":3},{"n":4,"score":2},{"n":5,"score":3},{"n":6,"score":2},{"n":7,"score":2},{"n":8,"score":2},{"n":9,"score":3},{"n":10,"score":2}]
target_identity: "file:/Users/gallivan/Code/WMKF_Apps/shared/components/workbench/J27RequestList.js"
target_fingerprint: "sha256:e9d51b96db58b768e18e028293347a941eb7aedcb139ea529a5cae4154d2ad56"
target_path: /Users/gallivan/Code/WMKF_Apps/shared/components/workbench/J27RequestList.js
timestamp: 2026-12-08T22-04-26Z
slug: shared-components-workbench-j27requestlist-js
---
Method: dual-agent (A: design review · B: detector). Browser overlay skipped: auth-gated, no dev server; review used owner screenshot (older build — filter read "Recommended to Chairs", source now "Recommended Invite").

Target: Workbench Initial Assessment tab list view — shared/components/workbench/J27RequestList.js (+ WorkbenchShell.js, WorkbenchViewsNav.js, ScopeSegment.js, shared/config/j27Labels.js, shared/utils/j27CycleRows.js).

## Design Health Score: 24/40 (Acceptable)
| # | Heuristic | Score | Next point |
|---|---|---|---|
| 1 | Visibility of status | 2 | F1, F2 |
| 2 | Match real world | 3 | F7 |
| 3 | User control | 3 | F5 |
| 4 | Consistency | 2 | F1, F8, F9 |
| 5 | Error prevention | 3 | F6 |
| 6 | Recognition | 2 | F2, F10, F14 |
| 7 | Flexibility | 2 | F2, sort/group by PD |
| 8 | Aesthetic/minimal | 2 | F3, F4 |
| 9 | Error recovery | 3 | per-row degraded recovery |
| 10 | Help | 2 | inline standing definitions |

Detector: 0 findings over 4 files (also 0 with --no-config). Static scan only.

## All Findings
| ID | P | H | Where | What | Fix |
|---|---|---|---|---|---|
| F1 | P1 | 1,4 | WorkbenchShell.js:229,264; dashboard-service.js:250-255; ScopeSegment.js:31 | "Assigned to me (10)" counts whole cycle incl. closed; list shows 7 per-phase open | Per-phase counts on same basis for both scopes, or drop |
| F2 | P1 | 1,6 | WorkbenchViewsNav.js:151-155; j27CycleRows.js:244-248 | Tab badge = rows with "Next:"; unlabelled; no matching filter | aria label "N need a staff step"; "Needs a step" filter / badge link |
| F6 | P1 | 5,2 | j27-read-model.js:274-275; j27Labels.js:122 | Scored rows say "Nothing is waiting" when Chairs step gated by feature flag | Wait line instead of idle claim (partly verified) |
| F3 | P2 | 8 | J27RequestList.js:228-299; WorkbenchShell.js:368-370 | First row ~400px down | Fold triage action + summary into control row |
| F4 | P2 | 8 | J27RequestList.js:65-68,87 | Rows ~100px, 4 lines | PI/PD as column (respect 2026-12-05 no-dot decision) |
| F5 | P2 | 3 | j27CycleRows.js:220-223; J27RequestList.js:216,281-289 | Show closed no-op under a standing filter | Disable with reason or hide |
| F7 | P2 | 2,4 | j27Labels.js:23,63,66; J27RequestList.js:166-170; WorkbenchViewsNav.js:60 | "Triage" = value and event; "recommended to the Chairs" vs "Recommended Invite"; record-scoring label | Distinct words; group label "Lead PD recommendation" |
| F8 | P2 | 4 | J27RequestList.js:174,272; ScopeSegment.js:28,36 | Ink fill on primary action and two selected states | Lighter selected treatment |
| F9 | P2 | 4 | J27RequestList.js:220-224,281-289,298 | Three show/hide patterns, mixed tense | One pattern |
| F10 | P2 | 6 | J27RequestList.js:259-280; j27Labels.js:58-70 | 7 unlabelled chips mixing lifecycle stages; Rationale needed overlaps | Visible label, lifecycle grouping, nest Rationale needed |
| F11 | P2 | 1 | J27RequestList.js:37-41,95-97 | Action rows barely differ from idle | Weight/marker or amber chip |
| F12 | P2 | a11y | J27RequestList.js:75-80 | Row link name is just "#1003542" | aria-describedby title + standing |
| F16 | P2 | 10 | J27RequestList.js:166 | Triage card: no date/readiness | Meeting-sourced facts |
| F13 | P3 | 8 | J27RequestList.js:56 | Status column floats ~800px from identity | Use middle for PI/PD |
| F14 | P3 | 6 | J27RequestList.js:268,271 | Zero-count chips at 50% opacity (~2.6:1) | Hide or muted text |
| F15 | P3 | 4 | J27RequestList.js:173-176 | Hand-styled triage link, silent new tab | Shared button + new-tab cue |
| F17 | P3 | 6 | J27RequestList.js:91 vs 271 | Status pills look like filter chips | Static tag style |
