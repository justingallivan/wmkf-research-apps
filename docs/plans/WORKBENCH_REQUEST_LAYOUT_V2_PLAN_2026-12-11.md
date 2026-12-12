---
title: Workbench request page layout v2 — Overview about the request, a workspace per phase
domain: workbench
kind: plan
status: in-progress
summary: "In progress: owner approved the model and both open decisions 2026-12-11; PR 1 (switch, tester toggle, frame) merged as #751 (92a4105dd); PR 2 (Overview) merged as #752 (5bafe6f72); PR 3 (Initial Assessment workspace) merged as #754 (e2f3621b7); PR 4 (landing) merged as #756 (de89f4530); Production has WORKBENCH_REQUEST_LAYOUT=on since 2026-12-12 (owner: everyone on the new layout, no toggle; testers 2026-12-11 to 12-12). Replaces patch-by-patch fixes to the J27 request page with one model, shaped with the owner 2026-12-11 (Impeccable shape; mockup canvas 'J27 request page: status line options'): a fixed frame (Back, Next with queue position, title, one status line, tabs) that never moves; an Overview that is the same in every stage (abstract, applicant's answers open, Claude's intake findings, Summary for the Program Chairs, where the request has been); a phase workspace that holds that stage's reading and a 'What to do here' job list (Initial Assessment: Recommend required, PD Notes and Suggest advisors optional; the check on Recommend is the only finish signal). Behind WORKBENCH_REQUEST_LAYOUT (off | testers | on); 'testers' gives superusers a per-browser toggle between layouts. Today's layout is tagged workbench-request-layout-v1 (aa719b854). Five PRs, all Tier 1."
canonical: false
cataloged: 2026-12-11
last_verified: 2026-12-11
owner: product-engineering
related:
  - docs/plans/WORKBENCH_J27_FLOW_CRITIQUE_PLAN_2026-12-10.md
  - docs/plans/WORKBENCH_STAGE3_DECISION_PANEL_BUILD_PLAN_2026-12-11.md
  - DESIGN.md
---

# Workbench request page layout v2

Status: in progress. PR 1 merged as #751 (`92a4105dd`, 2026-12-11); Production ran with `WORKBENCH_REQUEST_LAYOUT=testers` from 2026-12-11 and has `on` since 2026-12-12 (owner: everyone sees the new layout, no toggle; redeployed `wmkfresearchapps-btpm002r4`). Reverting is setting `testers` or `off` and redeploying; the Current layout's code stays (tag `workbench-request-layout-v1`). PR 2 (Overview) merged as #752 (`5bafe6f72`, 2026-12-12). PR 3 (Initial Assessment workspace) merged as #754 (`e2f3621b7`, 2026-12-12). PR 4 (landing) merged as #756 (`de89f4530`, 2026-12-12). PR 5 is not built. A Preview reading Production cannot show v2: the phase layout needs a Production deployment or a sandbox target (`lib/utils/workbench-field-readiness.js`).

## Why

Since 2026-12-10 the J27 request page has been fixed one finding at a time (critique Stages
1–3, the strip, PR #750). Each fix moved something another fix depended on: the strip above
the tabs repeated the decision panel, hiding it made the tabs jump, and the reading a PD needs
was split between Overview and Initial Assessment. On 2026-12-11 the owner asked for a strategy
instead of patches. This plan is that strategy, shaped with the owner (Impeccable `shape`) and
checked against a mockup canvas (claude.ai artifact "J27 request page: status line options",
page "Overview + workspace").

## Owner decisions (2026-12-11)

- **Who and when:** the lead PD working their queue in Initial Assessment season. Other
  viewers keep working but do not drive the design. Later phases keep today's structure
  until their season.
- **What they do:** read on the page (the PDF is rarely needed early), recommend, move on.
- **Overview is about the request, not the stage.** It looks the same in every stage except
  the status line and the "Where this request has been" rows.
- **Each phase tab is that stage's workspace:** the reading for this stage's decision beside
  the decision.
- **Status line under the title** (option B), not inline with it.
- **Overview order:** abstract, applicant's answers (open by default), Claude's intake findings,
  Summary for the Program Chairs, where this request has been. Intake findings live on Overview
  only, not on Initial Assessment.
- **Dynamics request status** ("Recorded request status") is left off Overview for now.
- **Queue position** ("4 of 28 · 12 recommended") shows beside Next.
- **Initial Assessment right column:** "What to do here", one required step and two optional.
  Owner: "not in love with it but willing to try it".
- **Revert path:** keep today's layout selectable; testers can switch back and forth.

## The model

### Frame (every tab, both views)

- Back (to the list the request was opened from) and, when opened from a list, Next with
  "N of M · K awaiting recommendation" (PR 5).
- Title (H1) and one metadata line (number, PI, institution, cycle, program, lead PD). The PI's
  name is added (owner, 2026-12-11; from the request context's `proposalInfo.pi`, the field
  Overview's Proposal card shows); the budget is not, as it does not matter at this stage and
  stays in the Proposal card.
- **One status line:** a chip and one sentence of state (for example "No recommendation yet ·
  Next triage meeting: Jan 6"); on Overview, one action button to the current phase's workspace, labelled "Open <phase> →".
  It never gives an instruction on a workspace; the workspace does.
- Tabs. Nothing above the tabs appears or disappears by tab, so the tabs never move.
- Replaces `J27StageStrip` in v2. Its other content (blockers, other open steps, previous lead,
  "changed since placed") moves into the workspace's job list or the Overview's stage rows;
  PR 1 lists where each goes before removing anything: the table is the header comment of
  `shared/components/workbench/J27StatusLine.js`. In PR 1 the facts with no v2 home yet (basis
  note, ask lines, "Also open", earlier-phase tasks, blockers) sit below the tabs.
- **Status sentence in PR 1** is the list's sentence (the ask headline, or the later-phase "Next:"
  line), the same words as today's strip. The mock's "Next triage meeting: Jan 6" and "2 of 3
  reports in · Reviews due Mar 1" were made-up examples; neither date nor count is added to the
  status line in PR 1.

### Overview (same in every stage)

- Left: Abstract; Applicant's answers (open, can be hidden; owner confirmed open over the
  reviewer suggestion to fold them, 2026-12-11); Intake findings (rationale, fit
  check); Summary for the Program Chairs (editable as today); Where this request has been (one
  row per phase: what was saved and when; replaces "Saved staff work").
- Right: Proposal (View PDF, Download, short title, PI, co-investigators, institution,
  requested and total budget, Board meeting); Keywords; PD Notes (after Keywords, owner 2026-12-11); Documents (folded).
- Leaves Overview: Reviewer counts (the status line and the Peer Review row carry them),
  Recorded request status, the one-line PD Notes link above the content.

### Initial Assessment workspace

- Left: The proposal (View PDF, Download, abstract and all applicant's answers in
  full, repeating Overview so a PD reads and decides on one tab; owner 2026-12-11), Field primer, "Add Board or consultant feedback".
- Right, "What to do here": "Recommend this proposal. The rest is optional."
  1. Recommend, **Required**: Save for now / Triage (reason when Triage). After saving: a check,
     "Save for now · Recommended Dec 11", "You can change this until the triage meeting
     confirms it. Change".
  2. PD Notes, **Optional**: one line until opened.
  3. Suggest advisors, **Optional**: one line until opened; ticks save as you click.
  - No footer: the check on step 1 is the finish signal and Next in the frame moves on (owner
    dropped "Done with this one" and a Next proposal button as redundant, 2026-12-11).
- Non-lead viewers: the same card read-only, saying who recommends.
- After a triage meeting the Scoring / Staff rationale part returns as a step when it has work
  (the Stage 3 rule that hides it before a meeting stays).

### Landing

- From a phase tab of the list, or Next: that phase's workspace.
- From All requests: Overview.
- This replaces the 2026-12-11 Next rule (unseen → Overview, seen → phase). v2 only; v1 keeps it.

## The switch

`WORKBENCH_REQUEST_LAYOUT`, read server-side in the request page's `getServerSideProps`
beside the existing flags (`pages/workbench/[requestId].js`, `previewReadOnly` and friends):

| Value | Who sees v2 |
|---|---|
| unset or `off` | nobody: today's layout (v1) |
| `testers` | superusers get a "New layout / Current layout" toggle in the request header; the choice is kept per browser (`localStorage`), default current |
| `on` | everyone |

Any other value is treated as `off`. Reverting is a Vercel env change and a redeploy; no code.
The list's landing rule follows the same switch and the same per-browser choice.
`workbench-request-layout-v1` (tag on `aa719b854`) marks the layout live before the trial.
When the trial settles, one PR removes the losing layout and the switch.

## PRs (each Tier 1: branch, CI, owner go, Production check with the switch on `testers`)

1. **Switch and frame.** The flag, the tester toggle, and the v2 frame (Back/Next, title,
   status line, tabs) on every tab; v2 tabs reuse today's content below the frame. A table of
   where each `J27StageStrip` element goes. The v1 page is unchanged with the switch off
   (tests pin both). **Merged as #751 (`92a4105dd`, 2026-12-11), checked on Production (#1003594, toggle on, tabs at the same height on Overview and Initial Assessment):**
   `lib/utils/workbench-request-layout.js` [RECHECKED after lib/utils/workbench-request-layout.js change: `requestLayoutMode` accepts off/testers/on, else off, pinned in tests/unit/workbench-request-layout-v2.test.js], `shared/components/workbench/request-layout.js`,
   `shared/components/workbench/J27StatusLine.js`, tests in
   `tests/unit/workbench-request-layout-v2.test.js` (everything above the tabs is identical on
   every tab and section). Back keeps "Back to Workbench" and Next stays plain until PR 5.
2. **Overview v2.** The order above; Applicant's answers open; Intake findings moved from
   Initial Assessment; "Where this request has been" from `J27Overview`'s saved-work reads.
   **Merged as #752 (`5bafe6f72`, 2026-12-12); not yet looked at on Production:** `OverviewTab` takes
   `layoutV2` and `railNotes` (the page's `PdNotesPanel`); `ApplicantAnswers` gains `asCard`
   (open, foldable); the Initial Assessment tab drops `IntakeFindings` in v2; the title line in v2
   reads number · PI · institution · cycle · program · lead PD ("Lead PD: you" for the lead). On
   the v2 Overview the page's decision panel does not mount its own `PdNotesPanel`, so there is
   one PD Notes editor per page (drafts live in `usePdNotesStore`). "Where this request has been" was first `J27Overview`'s saved-work list retitled; the owner
   found it hard to read (2026-12-12) and chose option A of three mocks: the four phases as steps
   across (check = done, ring = current, grey = not reached) with a few words under each
   (`PhaseSteps` in `J27Overview.js`; current phase from the status model's `workspace`;
   merged as #753, `7eaa1f843`). No
   dates yet: adding them needs the save dates in the page's reads. Tests: `tests/unit/workbench-overview-v2.test.js` and
   PR 2 cases in `tests/unit/workbench-request-layout-v2.test.js`.
3. **Initial Assessment workspace v2.** Left column with the full proposal card; the job-list card
   wrapping today's `TriageRecommendation`, `PdNotesPanel` and `AdvisorPicks` (their save
   contracts from Stage 3 unchanged); after recommending, step 1 shows its check and date.
   **Merged as #754 (`e2f3621b7`, 2026-12-12):** `InitialAssessmentJobs`
   (the card), `JobStepHead`; `TriageRecommendation` `step` (receipt with Change once saved,
   Required only when the status model's ask is `recommend`, "Lead PD recommendation" for
   viewers who cannot recommend); `AdvisorPicks` `step`; PD Notes and advisors in `<details>`,
   still mounted (the page's focus effect unfolds a step before focusing); `AssessmentForm`
   (Scoring) stays below the card; `ApplicantAnswers` `plain` in "The proposal" card. The card
   drops its PD Notes step while Overview shows (one editor per page); Change has a Cancel; the
   "Recommend this proposal" lede goes once a recommendation is recorded. With the sentence plain,
   the Overview button carries its link: an Initial Assessment ask opens Initial Assessment
   (`buttonTab`) even when the request is in a later phase. Tests:
   `tests/unit/workbench-ia-workspace-v2.test.js` and PR 3 cases in
   `tests/unit/workbench-request-layout-v2.test.js`.
4. **Landing rule.** List clicks and Next per "Landing" when v2 is active for the viewer.
   **Merged as #756 (`de89f4530`, 2026-12-12):** `j27RequestHref` takes
   `landing` ('phase' | 'overview' | null for today's rule); `pages/workbench.js` resolves the
   same switch and per-browser choice (`requestLayoutMode`, `useRequestLayout`) and passes
   `layoutV2` through `WorkbenchShell` to `J27RequestList`; the request page's Next passes
   'phase' in v2. A row whose phase has no page tab (closed) gets no tab, as today. A phase tab of
   the list holds only rows in that phase (`rowsForTab`), so the row's phase is the tab's. The rule
   reaches every list drawn by `J27RequestList` (All requests and the four phase tabs' request
   lists); the Drafts and Reviewer follow-up panels keep their own links. Tests: v2
   cases in `tests/unit/j27-opened-requests.test.js`, `tests/unit/workbench-next-link.test.js`,
   `tests/unit/workbench-shell-j27-layout.test.js` and `tests/unit/workbench-request-layout-v2.test.js` (Next).
5. **Queue progress.** "N of M · K awaiting recommendation" (what is left, owner 2026-12-12;
   was "K recommended"): the list snapshot gains a per-row
   recommended flag (no names or text; `shared/utils/listSnapshots.js` contract bumps `v`),
   and the page counts the current request from its live state so the count moves when you
   save.

## Outside design review (2026-12-11)

Codex (gpt-6.3-astra, medium) and Neon (Gemini 4 Neon, xhigh) reviewed the model read-only from
a brief on the issues so far. Both endorsed the model, the fixed frame and the landing rule. Both
proposed replacing the "What to do here" card with one recommendation panel (Save always shown,
PD Notes and advisors as quiet links), intake findings back on the workspace, and a status line
that is plain text. The owner compared both side by side and **kept the "What to do here" card**
(intake findings stay on Overview only), kept the applicant's answers open on Overview, and
added the PI's name to the title line (not the budget). The owner then took
the three smaller reviewer points (2026-12-12): the status sentence is plain text (the Overview
button carries its link, PR 3), the queue count says what is left (PR 5), and the recommendation's
Save shows before a choice, disabled until one is made (`DecisionSaveLine` `showSave`, v2 only, PR 3).

## Open decisions

1. ~~Workspace reading~~ — decided 2026-12-11: full (abstract and answers on the workspace).
2. ~~Overview action label~~ — decided 2026-12-11: name the tab ("Open Initial Assessment →",
   "Open Peer Review →"), the same for every viewer; the status sentence says what to do.
3. **Remaining critique stages 4–7** (filters and rows, polish, wording, minor): re-sort under
   this plan once PRs 1–3 are on Production.

## Not in scope

The triage meeting screen, Peer Review / Deliberations / Final Assessment workspaces (same
pattern later), the list's filters, embedded PDFs, phone layouts (DESIGN.md: desktop first).
