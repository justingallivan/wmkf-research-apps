# HTML for intake narratives and staff editing

**Status · Live December 3, 2026.** [Verified via Production Workbench and Admin readback] Workbench release `c2f654e46` and all four HTML prompts are live: Executive Summary v4, Methodology v5, Personnel v6, and Rationale v3. The plan below records the rollout design and pre-publication baseline. Later versions have since been published: a step-3 run on 2026-12-03 used Executive Summary v5, Methodology v6, Personnel v7 and Rationale v3 [VERIFIED via owner-run `scripts/probe-personnel-underline.cjs`, 2026-12-09; see the last section].

## Storage and ownership

| Intake prompt | Current request column | Workbench behavior to preserve |
|---|---|---|
| Executive Summary | `wmkf_layabstract` | Overview, staff edit, existing cycle scope |
| Methodology | `wmkf_ai_methodologysummary` | Overview, staff edit, existing Research scope |
| Personnel | `wmkf_ai_teaminfo` | Overview, staff edit, roster order and name styling |
| Rationale | `wmkf_recommendationrationale` | Intake draft, displayed and available to copy |
| Staff rationale | `wmkf_initialassessmentrationale` | Separate staff-owned value, explicit “Start from Claude’s draft” and explicit save |

[Verified via source] The three narrative fields share an ETag-conditional save with lead-PD/superuser checks, cycle and program scoping, optional columns and conflict handling. Staff rationale has two write paths (assessment save and rationale-only save) and a 10,000-character cap. Preserve the new J27 recommendation and triage behavior when touching shared screens. Executive Summary is capped at 100,000 stored characters; Methodology and Personnel at 1,000,000. Verify draft rationale metadata separately. See [field definitions](../../shared/config/requestNarratives.js), [narrative service](../../lib/services/workbench/request-narratives-service.js), [assessment service](../../lib/services/workbench/assessment-service.js), and [rationale route](../../pages/api/workbench/initial-assessment-rationale.js).

**Storage decision.** Keep one authoritative value in each existing column. Write canonical HTML for new or intentionally edited values. Derive plain text on demand for consumers such as word counts and subsequent prompt inputs. Keep the generated draft rationale and staff rationale independent.

**Word handoff.** Workbench reads and edits the stored fragment. Connor’s downstream process consumes that fragment and creates the Word document. Give Connor a synthetic fixture with its expected rendering. During the disposable rehearsal, compare the stored fragment, the Workbench view after a staff edit and reload, and the corresponding passage in the generated Word document. Check species italics, underlined investigator names, bold text, isotope superscripts, formula subscripts, paragraph and line breaks, and literal ampersands. Confirm the markup becomes Word formatting and that the final passage reflects the saved staff edit. The supported formatting in Connor’s processor is an acceptance-test result still to be established.

**Implementation preflight.** Verify field lengths, Dynamics form controls and existing value shapes before enabling HTML writes. Trace step-3 prompt selection, validation, retries and saves; inventory readers that need a plain-text projection. The [intake flow map](../POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md) documents the step-3 and step-5 sequence.

## HTML contract and compatibility

1. Canonical fragment: paragraphs and hard breaks (`p`, `br`); staff marks `strong`, `em`, `u`, `sup`, `sub`. No attributes. Map editor-equivalent bold/italic tags to their canonical forms. Use a DOM-free allowlist on the server. The [review sanitizer](../../lib/external/sanitize-review-html.js) already handles untrusted rich text, empty HTML and plain-text extraction. Its allowlist omits underline and permits links, lists, headings and quotes. Use a staff-specific policy, retain the reviewer policy, and share primitives only with parity tests.
2. Classify existing plain text, legacy marker text, and new HTML without silently interpreting old literal tags as formatting. Proposed same-column convention: canonical nonempty HTML always has a paragraph root; legacy values go through the existing staff parser and become escaped text nodes with equivalent marks. Before adopting that convention, scan for ambiguous legacy paragraph-shaped values and verify all HTML writers obey it. If ambiguous values cannot be resolved or a Dynamics control rewrites the envelope, resolve format ambiguity for the affected values before cutover, retaining the existing narrative columns. Mixed-format records are expected. No conversion on read/open. On an intentional edit, convert only that field. An untouched field must not become dirty through normalization.
3. Store sanitized canonical HTML. Normalize visibly empty editor output (including blank paragraphs, breaks and nonbreaking spaces) to the field’s existing empty representation. Use visible text for required-state checks and word count; enforce both input size and final serialized column length server-side. Escape literal comparison signs and ampersands exactly once. Verify that parsing, saving and reloading reaches a stable value with the same text and marks. For scientific text a bare sign can be an actual superscript in HTML (e.g. ThF<sup>+</sup>); it need not inherit marker-format restrictions.
4. Treat every stored fragment as untrusted, including values written from Dynamics. Extend the existing marker collision probe with a read-only inventory of literal angle brackets, entities and paragraph-shaped values. Record counts by field and inspect ambiguous examples privately before selecting the read discriminator. A paragraph prefix alone cannot establish provenance.
5. Use visible text for emptiness in the J27 read-model inputs, J27Overview, resolve-request and both rationale save paths. Test legacy text, blank/editor-only HTML, and actual scientific prose. For downstream prompt inputs, define a separate notation-aware projection: for example, preserve the exponent in `10<sup>−6</sup>` as “10 to the power −6”. The reviewer tag-stripper alone loses that distinction. Include isotope, formula and bare-charge fixtures; pair each HTML input with its expected downstream wording.

## Staff writes and concurrency

- **Proposed API contract.** Each intentional HTML edit carries an explicit format version, such as `format: "html-1"`, and the concrete request ETag. Once HTML writes are enabled, reject stale clients that submit narrative changes without the supported version and tell staff to reload. Keep the draft on error. Exercise the narrative PATCH, assessment save and rationale-only save independently, including an old-client save with a current ETag. The server still enforces the caller’s permissions and conditional write.
- **Canonical saves.** The client serializes the intended canonical fragment before Save. The server independently sanitizes and canonicalizes it, checks the input and serialized length limits, and rejects a mismatch before persistence. This avoids a silent rewrite that the current assessment readback comparison would report as a conflict. Test byte-identical client/server output for accepted edits, stable empty-value handling, near-limit entity expansion, and a real intervening write.
- **Decision-only assessment.** Today a “yes” save includes the rationale and the service trims and patches it. Track whether the rationale itself was edited. On a decision-only save, omit it from the client request and the server patch; update the request validation and post-save comparison accordingly. Keep the distinction between omission and an authorized, explicit clear. Test a permitted decision change on a record with legacy rationale (including edge whitespace), assert byte-for-byte preservation, and test that an unauthorized rationale change still fails. [Assessment form](../../shared/components/workbench/AssessmentForm.js) · [Assessment service](../../lib/services/workbench/assessment-service.js)

## Staff interface

Adapt the existing [staff TipTap editor](../../shared/components/workbench/StaffTextEditor.js) and [staff renderer](../../shared/components/workbench/StaffText.js). Use the [review editor](../../shared/components/external/RichReviewEditor.js) as the reference for HTML I/O. Provide bold, italic, underline, subscript, superscript, undo/redo and safe paste. Remove marker-specific restrictions from the HTML editing path. Persist on the existing explicit Save; show sanitized output or flag any lossy paste. Test selection, keyboard access, cancel, navigation with an unsaved draft, and reload after conflict.

Wire the renderer/editor into RequestNarrativesCard, AssessmentForm, and the IntakeFields draft display, including replacing the marker-only draft-copy helper with the format-aware reader. Test copying an HTML draft into empty staff rationale and verify the AI draft stays intact. Parse allowed HTML into text nodes and approved marks for the existing React renderer. Verify browser/server parser parity and avoid passing stored markup directly to an HTML injection sink. Load a bare superscript sign into the editor, focus it and move the caret without typing: the sign must retain its mark and the editor must emit no change. Audit resolve-request and J27 read-model/readiness consumers as well as both rationale saves. Preserve ETags, actor attribution, restriction context, field availability, hidden-field behavior and 409 draft recovery. Prove a stale client cannot overwrite new HTML as marker text during rollout. Reviewers’ reports keep their own editor, allowlist and storage.

## Unpublished Claude prompt edits for rehearsal

**Verified baseline.** The December 2 Production Admin readback establishes the prompt instructions below. HTML changes only the successful narrative value. The published Rationale v2 budget is 8,192. Personnel requests one paragraph. Older raw-output examples and the historical flow-map layout are not the baseline for these edits.

| Admin prompt and version | Proposed successful model response | Existing insufficient-material response |
|---|---|---|
| `intake.executive-summary` v3 | `{"sufficient":true,"executive_summary":"<p>…</p>"}` | `{"sufficient":false,"executive_summary":""}` |
| `intake.methodology` v4 | `{"sufficient":true,"methodology":"<p>…</p>"}` | `{"sufficient":false,"methodology":""}` |
| `intake.personnel` v5 | `{"sufficient":true,"personnel":"<p>…</p>"}` | `{"sufficient":false,"personnel":""}` |
| `intake.rationale` v2 | Raw `<p>…</p>` | Exact raw `INSUFFICIENT_MATERIAL` |

Replace only the existing plain-text formatting rule. Keep the reviewed budgets, task wording, roster rules, paragraph and word limits. In the three JSON tasks apply the change only to the narrative property. In Rationale it applies to a successful raw response. Proposed shared wording:

```text
Write the successful narrative as a single HTML paragraph, enclosed in <p> and </p>. Use <em> for species binomials and other terms conventionally italicized. Use <sup> and <sub> for scientific notation where it is called for, for example <sup>3</sup>He, H<sub>2</sub>O and ThF<sup>+</sup>. Keep ordinary names such as helium-3 and P450 readable as written. Escape literal &, < and > in prose. Use no attributes, links, Markdown, code fences, headings or HTML lists. Preserve any numbered clauses required inside a sentence. Do not introduce a scientific term solely to demonstrate formatting.
```

Personnel addition: “Wrap only the full investigator name at first mention in <u> and </u>. Leave later surname-only mentions unmarked. Follow the existing name, roster order, role, rank and institution rules.”

Executive Summary, Methodology and Personnel addition: “Return exactly the existing JSON object. Put the HTML string only in the narrative property. For insufficient material, return sufficient as false and the narrative property as the empty string. Add no commentary.”

Rationale addition: “Return only the HTML paragraph on success. For insufficient material, return exactly INSUFFICIENT_MATERIAL as plain text.”

## Connor’s Power Automate verification

These are external checks for Connor on a fresh disposable request. The published prompt instructions and Workbench tests cannot establish what the deployed flow actually selects, parses or writes.

| Check | Evidence to capture |
|---|---|
| Step 3 selection and inputs | Record the resolved prompt names, versions and effective budgets. Confirm whether lookup is by current name or pinned record. Identify the actual cached attachments, ordered roster and variables passed to each task. |
| Parsing and validation | Identify the action that parses each JSON object or raw Rationale and the validator that runs before Dataverse persistence. Exercise successful HTML, insufficient material, invalid JSON/HTML and a token-capped answer. Record which fields were written, skipped or cleared. If validation is missing, agree who will implement it before publishing. |
| Dependencies, retries and reruns | Verify Methodology uses this run’s Executive Summary, Personnel uses this run’s Methodology, and Rationale uses both. Inspect the notation-aware inputs. Force one task to fail and inspect dependent tasks, already-saved values and retry behavior. The flow map documents that rerunning step 3 overwrites fields. Confirm with Connor when reruns are allowed and how staff edits are handled; any change to that policy belongs to the flow owner. |
| Step 5 and Word | Confirm which fields and versions the document action reads, when it runs relative to a staff edit, and what triggers regeneration. Follow one AI draft copied to staff rationale, edited, saved and reloaded. Compare the stored fields with the generated Word passage and resulting PDF where applicable. Check the five marks, bare charge, entities and breaks described above. |

## Side-by-side evidence and release sequence

1. **Build and test the codec, compatibility reader, renderer and editor first.** Round-trip the allowed marks, nested marks, HTML entities, ordinary punctuation, a bare charge, blank values and near-limit data. Test untrusted attributes and unsupported elements using defensive fixtures, and verify reviewer-regression tests still pass. Exercise both rationale save modes, full and partial narrative saves, authorization, changed ETags, missing columns and empty/readiness semantics.
2. **Compare three identifiable arms:** current published plain-text instructions, the exact December 2 marker candidates, and the proposed HTML candidates. Verify live versions before running. Use original Submission-Documents Project Narratives for 1003545–1003547, original biosketches and the authoritative ordered roster for Personnel, and identical applicant answers. Exclude staff-version PDFs. Use the synthetic plain-type oak fixture for italics and add a benign formula fixture that naturally elicits a subscript. Include empty inputs. For a clean formatting comparison freeze upstream summaries across arms and hold model/settings/budgets constant (including Rationale at 8,192). Separately run the HTML prompts in step-3 dependency order on one request to verify this run’s Executive Summary and Methodology reach their consumers. Record source and input hashes, prompt versions, stop reasons, word counts and raw responses locally. Agree on the metered call count before execution.
3. **Score generation and rendering independently.** Show raw response, parsed field and actual rendered result side by side for each arm. Require strict JSON or exact raw fallback, complete output and adherence to word/paragraph limits. Check against source for altered scientific claims, names, roles and institutions. Check exact mark spans and readable notation; a legitimately omitted test term is inconclusive. Require at least one observed generated example per intended formatting feature, or report the gap. Test the canonical fixture independently so a renderer defect is distinguishable from model omission.
4. **Disposable flow rehearsal before general publication.** Use a test-only binding/copy of the flow or an isolated environment with the same contracts; confirm how the four candidate versions are selected. Read back five raw fields. Check the generated draft, explicit copy, staff edit/save/reload, the separate staff rationale save path, and the resulting Dynamics page and step-5 Word/PDF. Use Connor’s verification table to record observed failure and retry behavior on the disposable record. Keep proposal-level evidence local; publish aggregate findings and synthetic examples only.
5. **Ship in compatibility order.** Release readers and compatible exports first; verify them against old and new fixtures. Enable HTML staff writes and then publish the four prompts only after the validator, editor, consumers and disposable rehearsal pass. Use the normal runtime branch/Preview/promotion process and the scoped repo gates. Capture prior versions, monitoring and ownership. To roll back, restore prior producer behavior and republish prior prompt wording while keeping the compatible reader and HTML-capable editor deployed for already-saved HTML. If the HTML editor must be disabled, make those values read-only until lossless editing is available. Do not roll back to a marker-only reader or bulk rewrite staff edits. Update the Atlas, flow map, staff guide and handoff at the actual release boundary.

**Implementation verification.** Run the staff-text codec/editor, request-narratives card/service, assessment and rationale-only save, J27 readiness and reviewer sanitizer regression suites. Run route and Atlas coverage gates for affected surfaces and the documentation currency and fact-consistency gates for the release handoff. Record the deployed producer/consumer contract in the Request Atlas and intake flow map after the disposable rehearsal.


## December 3 Workbench branch verification

Claude Opus 5.5 approved the editor-generated HTML write paths. Its implementation review identified a reader compatibility issue with common HTML variations. The reader now accepts uppercase tags, paragraph boundary whitespace, spaced break tags and named HTML entities. The save API still requires canonical HTML. A regression fixture covers the difference.

The local replay used the archived plain and marker outputs for all four fields on three proposals. Conversion through the actual staff editor preserved visible text and rendered markup across all 24 comparisons, including archived empty responses. The local side-by-side report contains proposal text. A separate synthetic fixture exercises the five marks, staff edits, literal entities, line breaks and paragraphs. Both rationale save modes have POST-to-GET tests with a simulated Dataverse adapter. These tests exercise Workbench independently of model generation and Connor’s flow.

**Release follow-up — Connor.** On the next Power Automate run, Connor should confirm the four selected versions and compare the generated Word passage with the saved Workbench text. Check species italics, investigator-name underlining, subscripts and superscripts, paragraph and line breaks, literal ampersands, and the latest saved staff rationale. Report the request number and affected passage if they differ.

## Personnel underline follow-up (December 9, 2026)

**Finding** [VERIFIED via owner-run `scripts/probe-personnel-underline.cjs`, 2026-12-09]:
- Of 526 Production Personnel paragraphs, 499 have underlines: 1,181 full names and 5 surname-only underlines.
- The 5 are in two requests, which underline only surnames throughout.
- On one of them, the stored paragraph equals the `intake.personnel` v7 run output exactly, so the model wrote it; no staff edit did.
- The probe prints request numbers only. It reports the affected numbers when re-run.

The v7 instruction (owner, 2026-12-09) reads: "Wrap only the full investigator name at first mention in `<u>` and `</u>`. Leave later surname-only mentions unmarked. Follow the existing name, roster order, role, rank and institution rules."

**Proposed wording** (not published; owner or Connor to decide):

> At each investigator's first mention, wrap the whole name, first and last together, in one `<u>`…`</u>` pair: `<u>Ada Lovelace</u>`. Never wrap the surname alone: `Ada <u>Lovelace</u>` is wrong. Leave later surname-only mentions unmarked. Follow the existing name, roster order, role, rank and institution rules.

**Before relying on it:**
- Test a new version on a test request before publishing; it affects only later intake runs.
- Correct the two existing requests by hand with Edit.
- Re-run the probe with no argument to check new requests.
- Whether Connor's flow uses the current version or a pinned one is `[ASSUMED]` current.

