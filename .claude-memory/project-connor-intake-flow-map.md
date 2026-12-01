---
name: project-connor-intake-flow-map
description: "Connor's Research intake Power Automate map (2026-11-20) is the reference for what PA writes, where, when and in what format; read docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md before touching any intake-written field or file."
metadata:
  type: project
  status: active
  last_verified: 2026-11-30 via owner statement plus owner-run probes of J27 test request 1003542 (steps 3 and 5 ran; earlier, 2026-11-20 metadata reads found all 57 named fields)
---

## Recall Rule
Read before planning, building or documenting anything that reads or writes a
field, row or SharePoint file that Connor's Research intake flows produce:
stage tracking (`wmkf_ingeststage`), request fields set at intake, personnel,
applicant-suggested reviewers, excluded reviewers, step-3 AI outputs (summary,
methodology, personnel, rationale, keywords, PD scores, injection, compliance,
fit), the keyword table, `wmkf_ai_run` rows from PA, the staff version, or PD
assignment/packets.

Do:
- Use `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` as the map. It is Connor's
  report, not a probe: label claims from it `[REPORTED by Connor 2026-11-20]`.
- Keep step status exact. Current (owner, 2026-11-30): steps 1, 2, 3 (AI review)
  and 5 (staff version) LIVE for real J27 requests; steps 6–7 PLANNED. Steps 3 and
  5 were observed on test request 1003542 via `scripts/probe-intake-step3-outputs.cjs`
  and `scripts/probe-staff-version-match.mjs`.
- Treat the app as a second writer wherever the map overlaps it
  (`wmkf_appreviewersuggestion`), and check the map's section 9 before changing
  either side. The app stopped writing `wmkf_wmkfprojectdescription` when its
  title cron was retired (2026-11-30, alignment log D82); step 3 now writes it.
- Ask Connor (map section 10) rather than guessing on the open questions.

Do not:
- Treat `wmkf_layabstract`, `wmkf_ai_methodologysummary`, `wmkf_ai_teaminfo`,
  `wmkf_initialassessmentrationale` or `wmkf_recommendationrationale` as plain
  text. They hold the staff text format (`**b**`, `*i*`, `++u++`, `~sub~`,
  `^sup^`; `shared/utils/staff-text.js`). Display them with `StaffText` and edit
  them with `StaffTextEditor`, never as raw strings or HTML (live 2026-11-30;
  `docs/plans/STAFF_TEXT_FORMATTING_PLAN_2026-11-30.md`).
- Send the staff version to an AI model. It changes through the cycle (gains a
  budget later); the app only displays it. AI inputs are the applicant's exact
  Project Narrative / Narrative-Bibliography files (owner, 2026-11-30; map
  section 9 item 5).
- Restate the map's tables in other docs or memory; point at the doc.
- Present a PLANNED or BUILT step as running, or a field as populated, without
  a named, owner-approved Production read.
- Plan Workbench displays for the step-3 injection screen, compliance check or PD
  scores. They run before a PD opens the Workbench and aren't part of the PD's
  workflow (owner, 2026-11-29).

**Why:** the owner flagged this map as important for many things
(2026-11-20). Earlier repo docs predate it and disagree in places (file
contract rules, "pipeline not deployed", compliance field "vestigial").

Related: [[project-j27-review-workbook-reflects-cso-intent]],
[[project-program-field-retired-use-grant-program]],
[[project-j27-doc-capture-evolution]].
