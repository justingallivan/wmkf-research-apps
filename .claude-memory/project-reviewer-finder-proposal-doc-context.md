---
name: project-reviewer-finder-proposal-doc-context
description: Reviewer Finder loads exactly one proposal file, in order AI Materials/Narrative-Bibliography (J27, D60), Reviewer Materials/Proposal, Phase I/ProjectDescription, then the picker; never heuristic selection.
metadata:
  type: project
  status: active
  scope: reviewer
  last_verified: 2026-10-22 via load-proposal-service, ReviewerFindPanel, and implementation-commit ancestry; August request-file probe remains historical
---

## Recall Rule
Read this when: touching reviewer-finder proposal loading (`pages/api/reviewer-finder/load-proposal.js` / document selection), Claude reviewer-suggestion yield, or onboarding the next (combined Phase I+II) grant cycle's intake.

## Historical diagnosis (2026-06-09, request 1002852, Phase I)
Reviewer-finder under-delivered: asked for 12 reviewers, surfaced ~6 (all "literature-retrieved"). Root cause is THIN PROPOSAL SIGNAL for Phase I, not a single bug:
- Phase I assembles a ~1.4MB "Research Phase I Application" = free-text + budget PDF + budget Excel + governing-board + project narrative + biosketches. **Most of that is noise for reviewer-finding** (budget/board are irrelevant; biosketches are the *applicant's* pubs/collaborators = COI signal, not reviewer signal).
- At that time, `load-proposal` reused grant-reporting's `classifyFile`; the
  best-guess path selected the 136KB `ProjectDescription.pdf` narrative rather
  than a governed reviewer package.
- **Phase I collects NO separate bibliography.** "Authors from references/citations" is normally one of Claude's two strongest reviewer sources (prompt priority #2 in `shared/config/prompts/reviewer-finder.js`), so with no bibliography Claude has far less proposal-grounded signal → fewer suggestions. A comparison request (1002794) reportedly returned many more reviewers — presumed (not verified) to be a fuller proposal whose doc carried references.
- Separate, compounding UX issue: in the **Workbench Find tab**, a verified Claude suggestion is re-tagged `literature_retrieved` (discovery-service `provenanceOriginForVerifiedSuggestion`) and shown indistinguishably from a DB hit — no "Claude" label — so Claude's contribution looks like "all databases." The standalone Reviewer Finder keeps a distinct Claude block via `isClaudeSuggestion`; the Workbench groups by provenance kind only.

## Current contract and forward action

For the final separate Phase II cycle (D26 and earlier; Connor's 2026-11-20 Research intake map lists no step that produces a J27 `Reviewer Materials/Proposal_` file [REPORTED by Connor 2026-11-20; `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md`]), Power Automate publishes the outbound
reviewer package at exactly:

`Reviewer Materials/Proposal_{Request#}.pdf`

Reviewer Finder's default load prefers that exact file in the active
Dynamics-associated request folder. When it is absent, the current-cycle
compatibility rule selects exactly one active `Phase I/ProjectDescription.pdf`.
It does not select by `classifyFile` (which only labels the listed files), best-guess selection, archive files, or
neighboring PDFs. A duplicate canonical file remains an error; a missing or
ambiguous fallback returns the server-listed picker before download/Blob write.
An explicit authenticated `fileKey` remains available only for deliberate
historical/ad-hoc staff analysis.

**Repository implementation (source and Git ancestry checked 2026-10-22):**
The implementation is on `main` (commits `fe30d3b8b` and `810e497ac` are
ancestors of HEAD). It persists a deliberate authenticated
dropdown choice in validated `?proposalFile=` navigation state. Refresh replays
the exact file key, the server re-lists the request's files before accepting it,
and the existing cache contract prevents a new random Blob URL for the same key
from rerunning applicant enrichment. A stale or cross-request key fails closed
and returns to the picker. The loader implements the automatic exact
fallback while preserving canonical-first precedence. This is repository evidence,
not a fresh hosted-deployment check.

**Historical branch/probe record (2026-08-01):**
`codex/reviewer-proposal-binding-refresh` was then recorded as not deployed.
At that probe, request `1003010` had no
canonical package and did have that exact Phase I file, so the patched resolver
selected it without staff input. [VERIFIED via source + focused tests; request
file availability verified 2026-08-01 via owner correction + read-only
Dataverse/SharePoint probe]

J27 (D23/D60 in `docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md`, owner-confirmed
2026-11-10): Reviewer Finder's input is one combined
`AI Materials/Narrative-Bibliography_{Request#}.pdf`, written by Connor's step 5 flow, confirmed live 2026-11-30 [owner, 2026-11-30; present on J27 test request 1003542 via owner-run `scripts/probe-staff-version-match.mjs`]. The
loader takes it first when exactly one exists, and only then falls back to the
`Reviewer Materials/Proposal_` and `Phase I/ProjectDescription.pdf` rules above
[VERIFIED 2026-11-20 via `lib/services/reviewer-finder/load-proposal-service.js`
combined-then-canonical-then-fallback order; commit `f43f2db77` is an ancestor of
Production merge SHA `ce4bc2618`]. More than one combined file is a 409. On 2026-11-20 none of the four J27
test requests (1003456, 1003517, 1003526, 1003528) had the file (Workbench documents
listing, signed-in); they carry `Submission-Documents/Project-Narrative_` and
`Bibliography_` instead. Real J27 proposals had not yet arrived. Connor's 2026-11-20 map answers the earlier open question: step 5 creates it [REPORTED by Connor 2026-11-20; `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md` section 9.5], and steps 3 and 5 are confirmed live 2026-11-30. The
existing reviewer prompt ranks names mentioned in the proposal first and authors
from references second, so the bibliography should improve proposal-grounded yield.

Initial Assessment and Field Primer read a different source: exactly one of
`AI Materials/ProposalNarrative_`, `AI Materials/Project-Narrative_` or
`Submission-Documents/Project-Narrative_` `{Request#}.pdf` (D59;
`lib/utils/proposal-document-names.js`).

Superseded intent (2026-10, before D60): two separate files,
`AI Materials/ProposalNarrative_` and `AI Materials/ProposalBibliography_`, loaded and
labeled separately. Not built; do not plan from it.

## Why
Reviewer-finder quality is gated by the proposal context it sees. Phase I's thin, bibliography-less narrative starves Claude's named/cited reviewer sources. The combined cycle is the moment to fix the inputs with a clean narrative plus a separately governed bibliography, which is higher-leverage than tweaking discovery code.

## How to apply
- When the combined-cycle intake/documents are built, define the exact
  Reviewer Finder version/cutover rule for the two decided AI Materials inputs.
  Do not assume the current outbound package path remains
  its long-term analysis source.
- Preserve the dedicated exact Reviewer Finder selector; do not reintroduce
  cross-purpose `classifyFile` or heuristic selection. The only automatic
  compatibility fallback is the exact current-cycle
  `Phase I/ProjectDescription.pdf` rule above; other files remain deliberate,
  server-validated dropdown choices. `Project Narrative.pdf` was an owner-
  corrected naming mistake and is not the current-cycle fallback.
- Use the current Workbench readiness sections and card Details for source/provenance
  behavior (`useReviewerSearchProjection.js`); the June standalone-parity suggestion
  was historical UX exploration, not a current requirement to restore that layout.
  Keep exact document selection separate from display grouping.

Related: [[project-grant-phasing-evolution]], [[project-reviewer-finder-retrieval-redesign]], [[project-reviewer-finder-next-topics]].
