---
name: project-site-visit-materials-planning-handoff
description: Historical Site Visit handoff, superseded by section 16 of the applicant additional materials plan.
metadata:
  node_type: memory
  type: project
  originSessionId: 4645a5a6-2b0a-4200-94ed-4ddc0e8c0b83
  status: superseded
  scope: site-visit-materials
  last_verified: 2026-10-05 via gh pr view 252 (merged 2026-09-11), commit 28e9424b0 on main through PR #439, pages/api/cron/site-visit-materials-reminders.js present and absent from vercel.json
---

Superseded by `docs/APPLICANT_ADDITIONAL_MATERIALS_PLAN.md` §16. The September and October rollout evidence is in [[project-site-visit-materials-history]].

## Recall Rule

Read this when: any work touches Site Visit materials, applicant additional materials, the
external briefing room, or `docs/APPLICANT_ADDITIONAL_MATERIALS_PLAN.md`.

## Historical handoff guidance (October 2026)

Do:
- Start from `docs/APPLICANT_ADDITIONAL_MATERIALS_PLAN.md` §16 on main (decisions M1–M5, reuse map, data model, slices); PR 1 (staff), PR 2 (applicant) and PR 3 (PR #252, merged 2026-09-11) are on `main`; PR 3 added: counts-only summary reader → three staff lines, maintenance auto-close step, `/api/cron/site-visit-materials-reminders` and durable `site_visit_material_replay_ambiguous` operational event. **Owner decision 2026-09-17 retired automatic reminder scheduling (plan §16.6).** The route remains implemented but unscheduled; a new owner decision is required before any schedule is registered. `?dryRun=1` is a no-send/no-claim rehearsal that still writes maintenance audit evidence, not a strict read-only probe. The separately operated manual reminder path remains available.
- Treat the two Codex adversarial reviews' outcomes as the upload path's contract: clean-only scan, strict cap read (503 on outage), per-slot lease in `site_visit_material_collections.slot_leases`, Graph candidate recorded in staging before the Dataverse create, generation key from the staging id, client Retry with the same staging id, real ZIP central-directory parse for PPTX/DOCX. A candidate with no registry row is redone from the top; only a superseded or mismatched generation row is held as `replay_ambiguous`.
- Owner runs migrations and flags; hand over `! <command>` lines.

Do not:
- Rebuild the collection or the briefing page; reopen M1–M5 or D13–D20 without a new owner decision.
- Read the July Site Visit upload language in `docs/DATAVERSE_SHAREPOINT_FILE_MODEL.md` as current for this path; §16 supersedes it (flat `Site Visit - <bucket>` folders, canonical filenames, admin cap).

## History

The 2026-09-08 planning handoff and the 2026-09-09 briefing-room build record moved to
[[project-site-visit-materials-history]] on 2026-10-05.

Related: [[project-j27-doc-capture-evolution]] (J27-061/063 applicant capture rows), [[feedback-codex-delegation-review-vs-rescue-routing]].
