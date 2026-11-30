---
name: J27 document capture & Proposal-tab evolution
description: The D26 Proposal tab displays its Phase I bridge plus files from Phase II; writeups use the exact narrative PDF, while the bibliography is reserved for next-cycle Reviewer Finder.
type: project
status: active
scope: strategy
last_verified: 2026-11-20
---

## Recall Rule

Read this when: building/maintaining the **Request Workbench → Proposal tab** document section, writing any SharePoint document-resolution for a request, planning **J27** document collection, or considering changes to the reviewer **hold step**. Pairs with [[project-grant-phasing-evolution]] (the phasing mechanics — single-submission, "Phase II" = status flip). Every J27-sensitive site (retire / persist / change / build / scale) is registered in `docs/J27_TRANSITION_REGISTER.md`; add new sites there rather than here.

**2026-07-28 clarification (supersedes the older shorthand
“doc-resident knowledge onto Dataverse tables”):** the converging direction is
to move document **identity, type, relationships, workflow state, and structured
decisions** into a typed Dataverse registry. SharePoint Word remains the
canonical editable narrative and Microsoft Search supplies body search. Do not
copy the co-edited Word body into a second editable Dataverse memo.

## The decision picture (S258, Justin + Connor)

**D26 Proposal-tab document display is an INTERIM BRIDGE — do not treat it as
permanent.** The Proposal tab lists the request's SharePoint **`Phase I`
subfolder** and matches the cycle filenames `ProjectDescription.pdf`,
`Biosketches.pdf`, `ProjectBudget.pdf`, and
`Project Budget spreadsheet.xlsx`; `Application Cover Page.docx` is excluded
because its content comes from the Dataverse-derived top panel. It also lists
every file found beneath the request's **`Phase II` subfolder** in a separate
Phase II Documents section; those entries use their SharePoint filenames rather
than the D26 Phase I slot map.

**Governed proposal analysis has a separate internal input as of 2026-08-16.**
Initial Assessment and Workbench Field Primer request mode require the exact
active `AI Materials/ProposalNarrative_{Request#}.pdf` file. They do not use the
outbound reviewer package, Proposal-tab `ProjectDescription.pdf` bridge, a raw
Phase I export, an archive match, or a best-guess classifier. Missing or
ambiguous exact input fails before model/result writes. Request `1002788` is
the live read-only resolver/extraction example; its earlier generated artifact
still proves mechanics only because that run used an old Phase I document.
Reviewer Finder is a separate staff discovery surface: its default prefers
the exact `AI Materials/Narrative-Bibliography_{Request#}.pdf` when the request
has one (D60), else the exact outbound reviewer package, and falls back only to exactly one active
`Phase I/ProjectDescription.pdf`; neither or ambiguity returns a server-listed
picker before download/Blob write. The fallback does not alter the governed or
external-reviewer contracts.

Power Automate publishes two separate exact files:
`AI Materials/ProposalNarrative_{Request#}.pdf` and
`AI Materials/ProposalBibliography_{Request#}.pdf`. Pre-Site, Initial
Assessment, and Field Primer use and fingerprint only the exact narrative.
The bibliography stays a separate exact file for the D26 cycle. **Superseded
intent (the earlier plan to have Reviewer Finder label and fingerprint the two
files separately was replaced by D60 and is not built):** Reviewer Finder's
loader instead takes one combined `AI Materials/Narrative-Bibliography_{Request#}.pdf`
(Connor's step 5 flow, confirmed live 2026-11-30 and seen on J27 test request 1003542; the Test Request Factory also builds it on J27 test requests [REPORTED by Connor 2026-11-20]) by
default when the request has exactly one, so cited authors inform discovery;
with none it behaves as before, and more than one fails 409
[VERIFIED `lib/services/reviewer-finder/load-proposal-service.js` (`isNarrativeBibliography`, step 3); `f43f2db77` is an ancestor of `origin/main`, i.e. in Production].
**J27 names established 2026-10-26 (Connor's email; owner decision to change the apps):** J27 flows write `AI Materials/Project-Narrative_{Request#}` and `Bibliography_{Request#}` (plus seven other `{Type}_{Request#}` files); GOApply originals land in `Submission-Documents`. The governed readers and Proposal-tab AI slots accept either the D26 or the J27 name and fail closed when both are present (branch `claude/j27-ai-materials-names`, unreleased at writing; Connor confirmed all are PDFs except the image graphical abstract). Ground truth: `lib/utils/proposal-document-names.js`, `docs/POWER_AUTOMATE_PROPOSAL_FILE_CONTRACT.md`.
**J27 layout revised 2026-11-10 (owner with Connor; the readers' `Submission-Documents` acceptance (`ebb38322b`) and Reviewer Finder's Narrative-Bibliography loader (`f43f2db77`) are ancestors of `origin/main`, i.e. in Production [VERIFIED 2026-11-20 via `git merge-base --is-ancestor`]; the Proposal-tab staff-version display was not re-checked):** the J27 individual files live in `Submission-Documents`, not `AI Materials` (six names confirmed by an owner-run listing of Production test request 1003384; graphical abstract is a `.jpg`); the staff version is `{AKA}_{Primary Keyword}_Staff-Version_{num}.pdf` at the request root (`{AKA}_Staff-Version_{num}.pdf` when no keyword yet) [REPORTED by Connor 2026-11-20]; Reviewer Finder's input is `AI Materials/Narrative-Bibliography_{Request#}.pdf` when present, written by Connor's step 5 flow [REPORTED by Connor 2026-11-20], confirmed live 2026-11-30 (present on J27 test request 1003542); step 5 also writes derived files into `Submission-Documents/` (`Front-Matter_<num>.pdf` and four `.docx` working files), so that folder holds more than applicant originals [REPORTED by Connor 2026-11-20]; step 2 (LIVE) writes the applicant files there [REPORTED by Connor 2026-11-20; `docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md`]; no `Phase II` folder is expected. The governed narrative and bibliography readers also accept the J27 names in `Submission-Documents` (exactly one copy or fail closed), and the Proposal tab shows the staff version first with the individual files collapsed. Ground truth: alignment log D57 to D61 and `docs/POWER_AUTOMATE_PROPOSAL_FILE_CONTRACT.md`.
**Owner 2026-09-09 (register J27-082):** D26 pre-site drafts are being generated for every advancing request by an owner-run script that depends on this exact path; in J27 the source file name and location *may* change, so the J27 planning must settle the source contract before designing the next-cycle auto-generation trigger (which will not be a script).

**Filename-match is FRAGILE.** Historical (S265, now superseded for the two AI Materials inputs by the 2026-10-26 J27 names above): do not assert it "will break in J27" without evidence. (Corrected S265, Justin: the earlier "J27 will use new naming conventions / a different collection mechanism, so filename-match WILL break" claim was **unsubstantiated** — Connor pushed back on dropping filename-reconciliation on that premise. There is **no evidence** J27 changes naming; filename-match only breaks **if the names actually change**, which isn't established.) The durable case for moving OFF filename-match is **fragility + Dataverse legibility**, not a J27-will-break prediction: it depends on PDs naming files consistently/correctly. The earlier S258 claim that there was **no structured place** for app-readable generated writeups is historical and superseded: `wmkf_requestdocument` now provides a typed, durable document registry and documents are linked directly rather than filename-joined. That registry solves document identity and registration, but does not establish that future J27 writeup producers, capture triggers, or input contracts are built. Keep the D26 name→label map in one small per-cycle config; never hard-code D26 names as permanent (consistent with [[project-grant-phasing-evolution]]).

**Initial Assessment pilot record (2026-07-29 → 2026-08-30) and the retired reviewer hold step** moved verbatim to [[project-j27-doc-capture-history]] (closed) on 2026-09-17. Current invariants and boundaries: documents are registered on the typed `wmkf_requestdocument` table and pointed at directly, never filename-joined; governed Word identity is the normalized-parts hash, never whole-package bytes. The 2026-08-30 owner deferral of Initial Assessment restore and first exact-byte Board snapshot writes was a pre-J27-scale checkpoint decision; it is not proof that those writes have since been exercised. Keep native SharePoint previous-version restore/recycle-recovery proof distinct from app-controlled restore and Board-snapshot proof. The statement that the Dataverse sandbox is not a test environment records the D26 pilot decision and does not define current release authority; consult the current queue, J27 transition register, and applicable release plan for present authorization and environment scope.

## Sequencing / urgency (user, S258)

**Initial Assessments are hidden in the UI for D26 (owner decision 2026-09-05, S489; reconfirmed
2026-09-09 after a same-day unhide/re-hide).** The cycle-wide "Initial assessments" view (formerly
`/workbench/artifacts`) and its `WorkbenchViewsNav` entry show a "not part of the D26 dual-phase
workflow / available for J27" card for `cycleCode === 'D26'` (Codex PR #151, `3fc0a936`). Justin: the
D26 pilot proved the plumbing; for D26 the list holds only pilot rows. **Lesson 2026-09-09:** when the
owner asked for "the pre-site draft section" back, PR #213 unhid this view — the wrong artifact. The
drafts staff actually use are **Pre Site Visit** artifacts (per-request tab renamed to Staff
Deliberations in S466), which had never had a cycle-wide list. They now have one: the **Staff
deliberations** view between Reviewer follow-up and Final writeups
(`lib/services/pre-site-visit/cycle-list-service.js`, `/api/workbench/staff-deliberations`). Do not
treat the D26 hide as a regression. In J27 Initial Assessment becomes a real feature (every complete
single-submission proposal gets one before advancement) and precedes reviewer identification, so the
view moves left of Request list then and a Find reviewers view surfaces alongside it — plan that
reorder as J27 product work.

The S258 sequencing note treated J27 as the next major planning push after the bulk of D26 Workbench work landed; that relative timing is historical. Current J27-sensitive work and owner questions are tracked in `docs/J27_TRANSITION_REGISTER.md` and the work queue. J27 specifics (exactly what is collected up front, timing, final table shape) remain unresolved; settle those with the owners before building.

The following is dated pilot evidence, not a current environment probe: [VERIFIED 2026-08-01 via
`shared/config/workbenchProposalDocuments.js`,
`lib/external/reviewer-materials.js`,
`lib/services/workbench-proposal-documents.js`,
`lib/services/reviewer-finder/load-proposal-service.js`, and
`docs/CURRENT_WORK_QUEUE.md`, production Wave 16 readback, prompt verification,
deployment inspection, the Request `1002788` mechanics rehearsal, and the
signed-in Request `1003109` generation/retry/recovery plus live lineage probes,
and focused Reviewer Finder proposal-resolver tests].
Source on `main` and later release receipts establish the typed registry contract;
this documentation pass did not re-probe live environment state. Broader J27
applicant-capture producers and the partial-pilot blockers remain open.
