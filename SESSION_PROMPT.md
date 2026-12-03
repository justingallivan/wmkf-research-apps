# Session 707 prompt — Intake formatting rehearsal and Rationale budget

## Session 706 summary (Codex, isolated branch, December 2)

[VERIFIED via Production Admin readback] Published intake.rationale v2 at 8,192 output tokens. Its system prompt and body matched v1 exactly. All formatting edits remain unpublished. The exact candidate is in the December 2 section of [Connor’s prompt guide](docs/plans/STAFF_TEXT_CONNOR_PROMPT_GUIDE_2026-11-30.md).

[VERIFIED via paired Sonnet calls] On original Submission-Documents Project Narratives for 1003545–1003547, with identical upstream summaries and inputs per pair, the 8,192 budget completed 6/6 Rationale calls across two rounds. The 2,048 control completed 1/6. The initial staff-PDF rehearsal used the wrong source and omitted the Methodology substitution for Rationale. Use the original-narrative runs for budget evidence.

[VERIFIED via 16 candidate calls and local Workbench rendering] All responses completed and met their output format, including four empty-input cases. Personnel received original biosketches and reconstructed roster names/order. All nine names rendered underlined. Isotope superscripts worked, bare charges stayed readable, and one Executive Summary reached 202 words against a 200-word cap. A separate four-call synthetic oak trial produced correctly rendered binomials in both candidate prompts. No model-generated subscript case was observed. Both existing Workbench formatting suites passed (95 tests).

## Resume boundaries

- Owner decision pending on trying the unpublished candidates in a disposable Power Automate run. Verify prompt version selection, exact roster payload and saved values before claiming end-to-end success. A step-3 rerun can overwrite staff edits.
- Claude owns concurrent J27 PD recommendation work. Consult the D83 alignment log and coordinate before editing that surface.
- For all other workstreams, unresolved owner decisions and cleanup constraints, retrieve the prior handoff with `git show 64576ad6a:SESSION_PROMPT.md` and recheck before acting. Advisor-picks auditing was subsequently verified in commit 511e0932a.
- The rendered reports are machine-local temporary artifacts. The guide preserves the exact tested edits for cross-machine use.

No milestone log entry required. The production change adjusted an existing prompt budget.
