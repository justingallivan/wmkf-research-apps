---
name: project-site-visit-materials-history
description: "Point-in-time history split from project-site-visit-materials-planning-handoff on 2026-10-05: the 2026-09-08 Codex planning handoff (owner decisions plan §2, open §12 questions, PC/Ops deck) and the 2026-09-09 briefing-room subset build (D13–D16, migration 038). Superseded by the shipped plan §16; not current state."
metadata:
  type: project
  status: closed
  scope: site-visit-materials
---

## Recall Rule

Read this when: you need the original reasoning behind a Site Visit materials or briefing-room
decision (why a choice was made, what was open in September 2026).

Do:
- Treat everything below as dated history; take current state from
  `docs/APPLICANT_ADDITIONAL_MATERIALS_PLAN.md` §16.

Do not:
- Act on the "open" questions or "not yet on main" notes below; they were resolved when §16 shipped.

## Briefing-room subset built (2026-09-09, S502)

The owner authorized the deliberation-session subset of the briefing room ahead of the first session (week of 2026-09-14): D13 every recipient sees full reviews and authors; D14 all completed reviews; D15 Share mints the link; D16 revoke-and-reissue from the tab. Built on `feature/deliberation-briefing-page` per `docs/DELIBERATION_BRIEFING_PAGE_PLAN.md`: migration 038 `deliberation_briefing_links`, `lib/services/deliberation-briefing/*`, `lib/external/verify-briefing-token.js`, `/api/external/briefing/[token]/{context,document}`, `/api/workbench/pre-site-visit/briefing-link`, `pages/external/briefing/[token].js`, Share integration in `distribution-service.js`. Departure from the Codex plan §8: no stored manifest; the writeup is pinned by the latest send-requested distribution attempt and reviews resolve live. Flag `DELIBERATION_BRIEFING_SCHEMA_READY` (owner-set) gates everything; unset = byte-identical to before.

## Handoff (2026-09-08, owner message to Claude)

Codex completed the planning work in `../WMKF_Apps-codex` on `codex/applicant-additional-materials`; committed and pushed, clean tree, no PR. Claude owns continuity only. Canonical artifacts on the branch, not yet on main: the plan and the brief named in the Recall Rule above (Site Visit Materials is the defining workflow; later additional-material requests reuse the same capability), plus a regenerated docs catalog. Codex verified docs-catalog, doc-symbol-refs, fact-consistency, build-claim-freshness, agent-invariants green on the branch.

**Owner decisions (plan §2):** a PC manually starts collection for an already scheduled Site Visit (scheduling later); minimum set = applicant PDF presentation + source presentation (PPTX/Keynote) + participant bios; PC may add/waive/mark optional, applicants may add bounded other materials; PI and liaison share one forwardable contributor link (uploader identity not proven); PC owns follow-up, render sanity check, publication, PD has visibility; PDF and source advance independently with prior SharePoint versions kept and a soft out-of-sync warning; materials due ~3 days before the visit; contributor and briefing access close 7 days after; first release includes collection AND an external briefing room (selected applicant materials, exact Pre-Site Writeup version, selected peer reviews) behind one shared expiring read-only link for Board/consultants/staff without app login; point at canonical SharePoint items and exact versions, no audience copies; internal names request-numbered, external labels institution-led without request numbers; email/Dropbox is the first-cycle fallback; scheduling and Datto retirement deferred. First Site Visit ~20 days from 2026-09-08.

**Open (plan §12):** exact baseline checklist from the current applicant email; 3-day due rule and reminder cadence; inspect large PPTX/Keynote before setting limits; which representations and peer-review labels the external audience sees; test the nested SharePoint structure in signed-in AkoyaGo (fall back to flat "Site Visit - <Category>" folders); first-cycle go/no-go date and fallback procedure; reconcile the July language in `docs/DATAVERSE_SHAREPOINT_FILE_MODEL.md`.

**Deck:** Codex built an eight-slide PC/Ops discussion deck (proposed SharePoint hierarchy; how the briefing manifest points at exact files and versions), committed on the branch at `e0166296` under `docs/plans/site-visit-materials/` and pushed 2026-09-08, so it travels with the plan.

Related: [[project-site-visit-materials-planning-handoff]], [[feedback-codex-delegation-review-vs-rescue-routing]].

## Applicant materials shipped (2026-09-10, S503)

Owner answered §12: checklist confirmed (PDF presentation, PPTX/Keynote source, participant bios), due two business days before the visit at initial release (`lib/utils/business-days.js`); the owner-approved Admin offset merged to `main` on 2026-10-05 (commit `28e9424b0`, PR #439; Production deployment [ASSUMED] from the `main` auto-deploy, not read back): `site_visit_materials.due_business_days`, 1–30 business days, absent default 2, invalid/unreadable saved setting fails 503, new collections only, existing `due_at` preserved, and changed preview deadlines require refresh; admin-editable shared applicant/staff attachment cap default 500 MB (owner decision 2026-10-01; valid saved 1–500 MB overrides remain effective), flat `Site Visit - Slides|Participant Bios|Other` folders, go. Built: `lib/services/site-visit-materials/*`, `/api/meeting-tracker/visits/[requestId]/materials`, `SiteVisitMaterialsCard` on the visit page, `/external/materials/[token]` + `/api/external/materials/[token]/{context,upload-token,finalize}`, `lib/external/verify-materials-token.js`, `GraphService.uploadFileLarge`. Owner applied 041–044, set `SITE_VISIT_MATERIALS_SCHEMA_READY=on`, redeployed; junk-token probe answers 401 `malformed`. Reminder cron and auto-close landed in PR 3 (PR #252); the cron and the PC's manual reminder (S507, `90641978`) both claim before sending, and PR #279 made both emails' copy configurable.

## Large-upload follow-up (2026-10-02; background processing live)

PR #396 shipped the shared 500 MB default. A 300+ MB PPTX initially exhausted the production finalizer’s 2048 MB memory; after the PR #400 mitigation, a real 326,914,310-byte PPTX completed successfully (see the canonical plan §16.14). That evidence does not establish a live transfer at the exact 500 MB limit. Applicant Site Visit background admission is now enabled in Production and its first real job completed; see `docs/plans/MATERIALS_BACKGROUND_PROCESSING_PLAN_2026-10-01.md` for deployment and job evidence. PRs #405 and #413 are in Production (deployment record in that plan). The exact 500 MB live transfer is unverified and parked, not a release blocker. The owner declined further simultaneous-large tests on October 2 (expected set: one large PPTX, a smaller PDF, a text document); reopen only if usage or failures warrant it.
