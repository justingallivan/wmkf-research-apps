---
title: "Grantee Deliverables Portal — Spec"
domain: grantee-portal
kind: spec
status: active
summary: "As-built grantee deliverables contract: abstract text on akoya_request; package state, image, caption, and waiver evidence on the child row."
canonical: true
cataloged: 2026-07-02
owner: product-engineering
related:
  - docs/atlas/dataverse-akoya-request.md
  - docs/atlas/dataverse-wmkf-granteedeliverable.md
  - "pages/workbench/[requestId].js"
  - lib/services/grantee-upload.js
---

# Grantee Deliverables Portal — Spec

Status: **BUILT + LIVE.** The Awardee-tab trigger, abstract/title generation, external grantee
portal, SharePoint image upload, server-side document assembly, and cycle outputs are implemented.
The current data contract is split across two Dataverse rows: `akoya_request` owns the generated and
approved abstract text; one related `wmkf_granteedeliverable` row owns package lifecycle, image,
caption, invite/reminder dates, and versioned waiver evidence. The Atlas pages linked above are the
field-level authority; the dated S268/S269 chronology below explains how the design arrived here.

## Purpose

At the **last stages of a grant cycle**, a **staff member** initiates collection of publication/impact
deliverables from a recent grantee: we generate a style-guide-conforming abstract from the
applicant's own submitted abstract, email the grantee a magic-link to edit/approve it, and collect a
graphical image + caption + a versioned publication-consent acknowledgment, then capture the returned
materials into Dataverse (binaries to SharePoint). The client acknowledgment gates submit, and the
server verifies the signed waiver-render token and persists the exact version, timestamp, and body
hash. Reuses the external **reviewer-portal** primitives
(magic-link, token lifecycle, M365 email, SharePoint upload, fail-closed external auth) — but as a
**parallel grantee variant**, not by mutating the reviewer code (see Reuse).

## Deliverables collected (owner-confirmed)

Per grantee, exactly:

1. **One edited/approved abstract** — we generate a style-guide version from the applicant's own
   submitted abstract; the grantee reviews, **edits in-portal (text, not a file upload)** with the
   restricted bold/italic/subscript/superscript toolbar, and **approves**. Canonical Markdown remains
   the stored value; sanitized HTML is response-only editor/display material. (NOT two documents.)
2. **One image file** — a graphical/visual upload (graphical abstract). JPEG/PNG/WEBP, ≤10 MB (S278;
   client-side check + server magic-byte/size enforcement).
3. **One image caption** — Markdown-backed rich text with the same restricted
   bold/italic/subscript/superscript toolbar as the abstract; stored in the existing package Memo.
4. **Publication-consent waiver** — a single checkbox granting permission to publish the abstract,
   project title, grantee name + institution, and the image + caption in award-announcement materials
   (print + online), and confirming the grantee has the right to share the image. The checkbox remains
   a UI submit-gate (submit stays disabled until it is checked).
   - **UPDATED 2026-07-09 — the waiver is now VERSIONED and the acknowledged version IS persisted**
     (reverses the original S278 "no consent fields persisted" decision, at owner request). The
     wording lives in the versioned `grantee-waiver` policy slot (same `wmkf_policy`/`wmkf_policyversion`
     machinery + admin Policies section as the reviewer COI/AI-use policies), editable by staff.
     On submit, the deliverable row records the exact acknowledged version via the
     `wmkf_WaiverPolicyVersion` lookup + `wmkf_waiverackedat` timestamp — "what the grantee saw",
     bound by a signed render token so submit records the displayed version, not a client-chosen one.
     See `docs/GRANTEE_WAIVER_VERSIONING_PLAN.md`.

## Resolved design decisions (S268)

- **D1 — Abstract chain (3 fields, 2 added).** Source is the **existing** `wmkf_abstract` (the
  *applicant-drafted* abstract captured at proposal submission — `docs/atlas/dataverse-akoya-request.md:47`).
  We generate a **style-guide-conforming** version into a **new** field
  (`wmkf_abstractformatted`). The grantee's **edited/approved** version
  lands in a **separate** field (`wmkf_abstractapproved`) so we preserve provenance:
  *what we generated* vs *what the grantee signed off on*. The AI-formatted field is NOT overwritten
  by the grantee edit.
- **D2 — Storage split.** Abstracts are Dataverse `Memo` fields on `akoya_request`. Lifecycle,
  caption, and the SharePoint image reference live on the related `wmkf_granteedeliverable` row;
  image bytes live in SharePoint. This child-row cutover superseded the original flat request-field
  design and is authoritative in `docs/atlas/dataverse-wmkf-granteedeliverable.md`.
- **D3 — Eligibility is STAFF-INITIATED. No proposal-status keying.** Staff know when to run the
  workflow; we do NOT filter on the messy/polymorphic `akoya_requeststatus`. This removes the
  status-probe work Codex flagged — it does not apply.
- **D4 — Trigger surface = the Awardee tab.** The live Workbench Awardee tab launches and manages
  the workflow.
- **D5 — Scope = RESEARCH only; recipients = TWO contacts (owner-confirmed S268).** The portal runs
  on research grants only (the deliverable is a research output), so there is NO program-family
  branching. The invite addresses the **PI** (`akoya_request.wmkf_projectleader` → `contact`) in **`To`**
  and **Cc's the liaison** — the Liaison of record, the applicant institution's Primary Contact
  (`account.primarycontactid` via `akoya_applicantid` → `contact`; the institution's WMKF foundation
  liaison / grant steward, NOT the PI). The Request's `akoya_primarycontactid` copy is not used (owner
  decision 2026-09-29, `docs/plans/LIAISON_FROM_INSTITUTION_PLAN_2026-09-29.md`); with no institution
  Primary Contact the invite goes to the PI with no Liaison Cc. Both are auto-resolved (`emailaddress1` +
  name); staff confirm/override and preview the email before send, and the send refuses if the Liaison
  changed since the preview. The earlier program-aware SoCal/Discretionary
  mapping is superseded. (`docs/atlas/dataverse-akoya-request.md:135-160`.)
- **D6 — Schema home: split text from package state.** `akoya_request` retains the two abstract
  fields. A one-per-request `wmkf_granteedeliverable` child row owns package state and evidence,
  enforced by its alternate request key. This is the shipped replacement for the original inline
  status/image/caption fields.

## Flow (as built)

1. **Trigger:** staff opens a grant's **Awardee tab** and starts the grantee-deliverables workflow.
2. **Draft:** Claude generates a style-guide abstract from `wmkf_abstract` via the Executor/prompt
   pipeline into `wmkf_abstractformatted`.
3. **Invite:** staff confirm the two auto-resolved recipients (PI + liaison) and preview/edit the email,
   then email the PI (`To`) and Cc the liaison (PD mailbox via Dynamics 365 / M365) a magic-link to
   `/external/grantee/...` (one link per request — both share it), asking them to edit & approve the abstract and upload image +
   caption, and check the publish-image box (which enables submit). Reuse the "Start …" button +
   copy-paste fallback link (`19bd446e`).
4. **Collect:** in the portal the grantee returns the **edited abstract (Markdown-backed rich text)**, one
   **graphical image** (upload), and an **image caption (Markdown-backed rich text)**, with the **publish-image box
   checked** (the box gates the submit button). The client echoes the signed waiver render token so
   the server can record the acknowledged version (2026-07-09).
5. **Store (atomic):** upload the image to SharePoint, then commit BOTH Dataverse rows — the
   `akoya_request` approved abstract and the `wmkf_granteedeliverable` caption/image-ref/status +
   waiver version/timestamp — in a single **Dataverse changeset** (per-op If-Match; a stale ETag on
   either row rolls back the whole changeset). SharePoint is outside the changeset: on a non-412
   failure the writer re-reads the deliverable before deleting the upload, so it never deletes an
   image a committed row references (`lib/services/grantee-upload.js`). Virus-scan the image on intake.
6. **Notify (2026-07-29):** after the changeset commits, a best-effort notification tells the assigned
   Program Director the package arrived — `grantee_deliverable_submitted`, emailed via
   `explicitRecipients` (PD) ∪ the `grantee-deliverables` category, carrying a deep link to the Awardee
   tab. It is post-commit and fully swallowed: it cannot fail a submission the grantee completed. The
   PD/PI lookup values are re-read from the request, because the token verifier's projection does not
   carry them. See `docs/GRANTEE_SUBMIT_VISIBILITY_SPEC.md`.
7. **Staff review surface (2026-07-29; caption editing added 2026-08-13):** the Awardee tab shows what
   came back — the approved abstract, the formatted caption, the inline image with SharePoint fallback,
   and the waiver acknowledgment time. Staff can correct the approved abstract and, in Submitted / Staff
   Review, replace the image or caption through the package's separate ETag-conditional path. The GET
   returns response-only sanitized HTML for both Markdown-backed editors/displays; no HTML is persisted.
8. **Cadence:** the established recipient send remains day 12 after the first
   `wmkf_inviteddate`, with a day-14 COB response deadline. **[DEPLOYED
   2026-08-26 (`4a743d63a`); Part A hardening (#373) and Part B send-time
   re-check (#384) deployed 2026-09-30; first Production row 2026-10-01; real
   send not yet live-proved. Design: `docs/SCHEDULED_EMAIL_VIP_DIGEST_PLAN.md`.]**
   Every Invited deliverable gets one frozen `scheduled_email_messages` row on
   the cron's first sight, To the PI with the institution Liaison of record Cc'd
   when one exists.
   Sends are automatic by default. A row requires PD approval only when the
   assigned PD has the review-all override on or has VIP-flagged the PI or
   Liaison contact; the due-send claim refuses an unapproved approval-required
   row, and the PD's own send-now is the only bypass. The per-PD
   daily digest is the only notification surface. In `/scheduled-emails` the PD
   may edit subject/body (which clears any approval), approve, stop, or send now.
   Recipients and sender remain server-owned. At send time Part B re-reads the
   Liaison and the PD's review posture: a changed Liaison rewrites the Cc, newly
   required approval (or a changed Cc on a PD send-now) holds the row for
   approval, and relaxation never loosens it. The recipient
   email begins with a personalized automated/on-behalf/reply-routing notice; the
   secure portal token is minted only at real send. Postgres stores the Dynamics
   activity/send receipt, then the service stamps Reminder Sent +
   `wmkf_remindeddate`; a separate pass repairs that final Dataverse write
   without re-sending. Storage and state detail: `docs/atlas/postgres-infra-tables.md`.

## Reuse — shared primitives vs parallel grantee variant

**Share safely (true primitives):** HMAC token primitive (`mintToken`/`verifyToken`/`hashToken`,
`lib/services/external-token.js`), external rate-limit/IP helper (`lib/external/rate-limit.js`),
Cloudmersive `scanBytes` (`lib/services/cloudmersive-scan.js`), the Graph/SharePoint upload pattern,
and the external-route fail-closed structure.

**Build a parallel grantee variant (do NOT mutate reviewer code):** token lifecycle/verifier,
portal pages/routes, status machine, upload writer, form validation, SharePoint folder naming, and
Dataverse field writes. `lib/external/token-lifecycle.js` is hard-coded to
`wmkf_appreviewersuggestions` + `/external/review/...` (`:19-21,42-60,179-181`); `writeReviewFiles`
writes `wmkf_review*` fields, uses the `Reviewer_Uploads` folder, validates reviewer form data, and
tightens reviewer-token expiry (`lib/services/review-upload.js:106-120,172-175,203-238`). Copying
either as-is is the copy-paste-drift trap.

## Dataverse schema — as built

The existing applicant source `akoya_request.wmkf_abstract` is unchanged.

| Owner | Field | Purpose |
|---|---|---|
| `akoya_request` | `wmkf_abstractformatted` | AI style-guide draft; staff may refine it before invitation. |
| `akoya_request` | `wmkf_abstractapproved` | Grantee-approved body; post-submit staff corrections preserve it as the published version. |
| `wmkf_granteedeliverable` | `wmkf_deliverablestatus` | Package lifecycle. |
| `wmkf_granteedeliverable` | `wmkf_imagefileref` / `wmkf_imagecaption` | Private SharePoint reference and caption. |
| `wmkf_granteedeliverable` | `wmkf_WaiverPolicyVersion` / `wmkf_waiverackedat` / `wmkf_waiverbodyhash` | Exact consent version, acknowledgment time, and SHA-256 of the displayed body. |
| `wmkf_granteedeliverable` | invite/reminder date fields | Delivery cadence and reminder state. |

The old flat request fields `wmkf_granteedeliverablestatus`, `wmkf_granteeimagefileref`, and
`wmkf_granteeimagecaption` are retired from application reads/writes. See the two Atlas pages and
`lib/services/grantee-upload.js` for the atomic two-row write contract.

Status picklist option set (mirror in `shared/config/granteeDeliverableStatus.js` — keep symmetric):
`Drafted` (100000000), `Invited` (100000001), `Reminder Sent` (100000002), `Submitted` (100000003),
`Staff Review` (100000004), `Revision Requested` (100000005), `Complete` (100000006),
`Closed No Response` (100000007). Null/unset = not started.

## Implementation hazards / ordering (from Codex, owner-relevant subset)

- **Preflight before apply.** `schema-apply` is CREATION-ONLY — it checks existence before create
  and will NOT reconcile a divergent pre-existing field (`schema-apply.js` header + `ensureAttribute`).
  Write `scripts/preflight-grantee-deliverables-fields.mjs` (pattern:
  `scripts/preflight-triagestatus-field.mjs` — absent OK, exact match OK, divergent existing aborts).
- **No Power Automate trigger.** Verify post-deploy that writes limited to these new fields fire no
  AkoyaGO/PA flow (`docs/atlas/dataverse-akoya-request.md:63`).
- **Image validation is fail-closed.** `validateGranteeImage` enforces JPEG/PNG/WEBP signatures,
  extension agreement, and size before virus scanning and storage.
- **Atomic submit + rollback** across SharePoint and Dataverse (see Flow step 5).
- **Status constants symmetric** — wave JSON option set and `shared/config/granteeDeliverableStatus.js`
  must stay aligned (triage precedent: `shared/config/triageStatus.js`).
- **Waiver proof crosses the trust boundary.** The client must echo the signed render token for the
  displayed policy version. The submit route rejects a missing, invalid, mismatched, or unbound token;
  the successful changeset persists the exact version, acknowledgment timestamp, and body hash.

## Edited title + server-side document assembly (S269 — design)

S269 extended the portal's scope after reviewing a real PD-built artifact (`Oregon State University
Abstract Draft.docx`). The deliverable isn't just "an abstract field" — it's the PD's **hand-built
award document** (institution + PI + award amount + a one-line edited title + the house-style body),
which today is assembled manually in DOCX and then re-coded by hand into website HTML by a staff
member. The goal is to move that assembly **server-side**. Two new design decisions plus a generation
lifecycle.

**Product scope — RESEARCH PROGRAM ONLY (owner decision S268/S269).** Grantee deliverables are a
research-award product; this remains the intended workflow scope. It is not a uniform route-level
eligibility guard. The cycle awardee list and cycle export select Active requests in the configured
research programs with a PI. Single-request render routes resolve the supplied request GUID and do
not independently prove research-program membership or award status. The earlier statement that
non-research grants “never enter any of these paths” overstated the enforcement present on every
route; this scope distinction records the implementation contract and does not change the owner’s
product decision or add a new eligibility requirement.

### Awardee preview and export action contracts

| Action | Access and inputs | Business-state writes | Output and browser effects |
|---|---|---|---|
| Preview email | `POST /api/workbench/grantee-deliverables/preview-invite`; `requireAppAccess('reviewers')` with mutation Origin validation and `withDalContext('grantee-preview-invite')`; GUID `requestId`, `bodyText` of at least 10 characters | No invitation email, live token mint, Dataverse mutation, or deliverable-lifecycle change | The Awardee UI fetches the shared HTML-formatting preview and opens it in a new browser tab with a placeholder link. It is not a send-ready receipt and does not bind the later body, signature, recipients, or send preconditions. |
| Copy website HTML | `GET /api/workbench/grantee-deliverables/website-html`; `requireAppAccess('reviewers')`, `withDalContext('grantee-website-html')`, and GUID `requestId` | No Dataverse business-state mutation, email send, or live token mint | Returns one assembled HTML fragment. The Awardee UI displays it for copying; a clipboard copy is a browser action and does not publish the fragment. The server read does not independently enforce research membership or award status. |
| Cycle export | `GET /api/workbench/grantee-deliverables/cycle-export`; `requireAppAccess('reviewers')`, `withDalContext('grantee-cycle-export')`, and a validated `cycleCode` | No Dataverse business-state mutation, email send, or live token mint | Queries eligible Active, PI-assigned requests in configured research programs across all PDs, excluding ordinary test requests. Assembly is fail-soft per row, so failed rows are skipped and the HTML may be partial rather than a guarantee of the full eligible cohort. Opening or saving it is a browser action, not publication. |

These “no gate” statements refer only to the absence of a deliverable-status/lifecycle guard on
non-mutating preview and render actions. They do not waive app authentication, input validation,
mutation Origin checks where applicable, or Dynamics restriction context. “Read-only” describes the
business-state behavior of these routes; it does not mean that rendering, clipboard access, or browser
export effects are universally side-effect-free, and it does not classify every Awardee-tab action.

**The just-finished cycle is a one-off.** Its research proposals flipped to `Invited` before this
feature existed, so their edited titles must be generated by a **one-time backfill** for that cycle
(an explicit `cycleCode` invocation), not by widening the go-forward cron. Detail: build-plan chunk 7.

### Grant decision lifecycle (the generation timing) — `[VERIFIED S269 via live probe]`

Full detail + the verified `wmkf_phaseistatus` option set live in the
`project-phaseistatus-decision-lifecycle` memory and `docs/atlas/dataverse-akoya-request.md`. Summary:

Phase I in → staff winnow → slate to **committee chairs (de facto decision; their packet keeps the
ORIGINAL `akoya_title`)** → **`wmkf_phaseistatus` flips to `Invited` (100000003)** → **Board Book**
prepared for the board meeting (uses the EDITED title) → board votes → **award (`akoya_requeststatus
= 'Active'`)** → staff generate the **abstract materials** (the existing S268 grantee flow).

⚠️ `wmkf_phaseistatus = Invited` (100000003) means **invited into the competition, NOT awarded** —
consistent with the Awardee-discovery section (award = `Active` + research + PI). The staff
recommendation that precedes the board is `Recommended Invite` (707510005) on the same field.

### D7 — Edited title: generated once at the `Invited` flip, reused twice. `[RESOLVED, owner S269]`

**Current (2026-11-30):** the app no longer generates this title. For J27 and later, Connor's Power
Automate intake step 3 writes it at intake from the same `grantee-title.generate` prompt row; staff
can still edit it in Dynamics. The app's `Invited`-flip cron described below was retired 2026-11-30
(alignment log D82). The field and its two reuses below are unchanged.

- The italic one-line title/objective (DOCX line 5, e.g. *"To determine whether marine viruses store
  iron in the surface ocean"*) is **not** `akoya_title` (that's the original, kept by the committee
  packet). It is a **new, AI-edited** house-style title.
- **Retired 2026-11-30.** The app generated it once at `wmkf_phaseistatus → Invited` (cron-poll predicate `wmkf_phaseistatus eq
  100000003` AND `wmkf_wmkfprojectdescription` empty; idempotent — the slate can reshuffle, so it must
  be re-runnable). **Model: Sonnet (temp 0.1)**, source = applicant **title + abstract**
  (`akoya_title` + `wmkf_abstract`). **Research grants only.** (Sonnet over Haiku: validated S269.)
- Stored in the **EXISTING `wmkf_wmkfprojectdescription` field** (Memo 2000, "WMKF Project Description")
  — staff curate it manually; for J27 and later Power Automate intake step 3 writes it, and the app's write-when-empty cron was retired 2026-11-30 (D82). **No
  new schema wave** (supersedes an earlier new-field plan; `[VERIFIED S269 via live probe]`). The
  sibling `wmkf_projecttitle1` (String 500) is a different, unrelated field — leave it. **Reused twice**:
  the Board Book first (an external/manual consumer — we only need the field populated and legible),
  then the award-stage abstract assembly. It is *not* needed for the committee packet.
- This is generated **independently of, and earlier than, the abstract materials** — they are two
  separate moments (Invited flip vs. post-award), not one step.

### D8 — Formatting is structural (template), not inline; storage = plain memo + light markdown. `[RESOLVED, owner S269]`

The artifact showed the formatting load is **structural**, determined by *which field* a value is —
institution → bold, location/PI/title → italic, amount → plain currency, body → plain prose — and
applied by the **assembly template**, not authored as rich text. The **body itself carried no inline
formatting** in the example.

- **Structured header fields** (institution, location, PI + co-PIs, award amount, edited title) are
  pulled from existing Dataverse data and **styled by the server-side template** — no rich-text
  storage. (Award amount = `akoya_grant` / `akoya_originalgrantamount`; **never** `akoya_request`,
  which is the migration-backfilled requested amount — Atlas: "never export as a real amount.")
  - **Pulled from Dataverse is not the same as correct (2026-08-13).** A draft
    abstract reached a grantee carrying a Co-PI who was wrong in the source data.
    No staff surface displayed the byline, so the flow trusted these fields
    precisely because they were structured. The Awardee tab now shows the PI and
    Co-PIs beside the abstract before Send, derived by `resolveByline` — the same
    producer the portal, website HTML, and cycle export render, so what a PD
    checks is what publishes. It is a **visual check only**: Send is never gated
    on it, and a wrong name is corrected in CRM, not here. A failed Co-PI lookup
    reports *unverified* rather than an empty roster, because a lookup that could
    not run must not read as a clean check.
- **Body + caption** are the only fields needing *inline* formatting (the occasional italic
  species/gene name, the occasional bold caption). Keep them **plain memo with a light markdown
  convention**; no `FormatName=RichText` flip on the live prod columns, stays legible in Dataverse,
  and renders to clean controlled HTML on export. A light WYSIWYG (bold/italic/super-sub buttons
  serializing to the convention) keeps friction near zero for the grantee.
  - **Optional enhancement (NOT in the current prompt — Codex pre-impl catch):** the abstract prompt
    *could be extended* to pre-italicize binomial species names / gene symbols so the grantee rarely
    touches markup ("they won't know to proofread for missing italics"). The live S268 prompt
    (`shared/config/prompts/grantee-abstract.js`) emits **bare house-style prose only** — it does NOT
    do this today. If adopted, it's a prompt-contract change (re-seed + A7 re-review), tracked
    separately from chunks 7–8.
- **Security:** this is a high-trust, magic-link, post-award population (owner S269), so untrusted-HTML
  risk is small — but if any inline HTML is ever accepted, sanitize server-side with a tight allowlist
  (`em/strong/sub/sup/p/br`) as cheap defense-in-depth. Markdown-convention storage avoids the HTML
  sink entirely.

**Abstract and caption editor build (2026-08-13):** the external grantee form and staff Awardee tab now
share one restricted Tiptap editor exposing bold, italic, subscript, superscript, undo, and redo. Parent
state and all write payloads remain canonical Markdown; the context/load routes add only sanitized,
response-only HTML seeds from `renderGranteeBody` / `renderGranteeCaption`. Abstract writers share the
20,000-character serialized-Markdown cap; caption writers share the 2,000-character cap. A stale staff
abstract save preserves the unsaved editor document and shows the current server version until staff
explicitly chooses which version to keep; caption replacement retains its package ETag/status guard.
No Dataverse schema or field-format change was made. Rollout state is tracked in
`docs/GRANTEE_ABSTRACT_RICH_TEXT_EDITOR_PLAN.md`.

### D9 — Server-side assembly replaces the manual DOCX + manual web HTML. `[RESOLVED direction, owner S269]`

A server-side template assembles the structured header + edited title + body (+ caption/image for the
website) into multiple outputs: **(a) the grantee portal review preview, (b) website-ready HTML**
(replaces the staff member's manual HTML coding), and **(c) a cycle-level export** so staff can pull
all of a cycle's awarded abstracts at once (replaces today's manual "compile all abstracts into one
PDF and post it"). Header fields are **display-only** in the portal (Foundation-owned; the grantee
complains case-by-case rather than editing institution/PI/amount). Build detail + open questions:
`docs/GRANTEE_PORTAL_BUILD_PLAN.md` chunks 7–8.

**Build status (S270–271):** the shared assembly model + renderer and all three outputs are BUILT —
**(b) website HTML** and **(c) cycle export** (format = combined HTML, owner decision) at S270; **(a)
portal preview** at S271. The S270 decisions: inline markdown subset = bold/italic (CommonMark) +
super/subscript (pandoc `^x^`/`~x~`); award amount = full-number USD, no cents. The S271 decision: the
edited title is **staff-owned/display-only, NOT PI-editable** — so output (a) renders ALL header fields
(including the title) display-only above the editable body, with no title write-back path. See the
build-plan chunk-8 "BUILT" blocks for modules, the canonical owner template, and route paths.

## Current production boundary (verified 2026-07-27)

The implementation questions about prompt wiring, storage fields, image
validation, and waiver evidence are closed by the as-built contract above:

- abstract generation uses the live grantee-abstract prompt/Executor path;
- waiver wording comes from the versioned `grantee-waiver` policy slot rather
  than hard-coded checkbox copy;
- accepted images are JPEG, PNG, or WEBP up to 10 MB, enforced client- and
  server-side; and
- field/schema literals are recorded in the two canonical Atlas pages.

The original reminder policy is implemented and deployed. The deployed Vercel configuration registers
`/api/cron/grantee-deliverable-reminders` at `0 8 * * *` (08:00 UTC). The
route accepts only a valid cron secret, and the service implements the day-12
send/day-14 deadline. **[DEPLOYED 2026-08-26 (`4a743d63a`); first Production
row 2026-10-01; real send not yet live-proved]** the
personalized scheduling extension (VIP/digest decision layer per
`docs/SCHEDULED_EMAIL_VIP_DIGEST_PLAN.md`) adds migration 036's
`scheduled_email_messages` ledger and `scheduled_email_vip_flags` table, the
PD inbox at `/scheduled-emails`, per-(PD, contact) VIP review flags with
Awardee-tab/inbox toggles, the `email_automation` review-all override, the
per-PD daily digest, and recoverable Dynamics transport/finalization. Every
Invited deliverable gets a ledger row on first sight; the legacy direct
claim-before-send path is deleted.

A dated 2026-07-27 production probe found three `wmkf_granteedeliverable` rows,
all in `Drafted`: zero day-12-eligible rows, zero past-day-14 rows, zero claimed
`Reminder Sent` rows with a missing final timestamp, and zero exact-subject
reminder email activities. That proved the workload was empty at the time, but
it is not a current workload claim: a 2026-08-12 row-count-only memory-drift
probe found 14 rows and did not re-check status/date distribution. No execution
receipt was available from the bounded Vercel runtime-log query.

The production `email.grantee_reminder.subject` and `.body` settings each have
exactly one row and match `lib/seed/email-defaults/grantee-reminder.js`. On
2026-07-27 the owner authorized restoring `Thank you,` before the Program
Director signature; the guarded update changed only that setting row and the
post-write probe rendered all tokens without leftovers.

The separate `grantee-waiver` policy slot is also live and resolvable. Its
active version is `2026-07-09`, and its exact body matches the tracked seed in
`scripts/seed-grantee-waiver-policy.mjs`. See
`docs/GRANTEE_WAIVER_VERSIONING_PLAN.md` for the historical rollout record.

## Pointers

- Reviewer portal / external token / SharePoint: `docs/agent-wiki/topics/external-reviewer-portal.md`
- Intake upload / virus scan: `docs/agent-wiki/topics/intake-portal.md`
- Prompt/Executor: `docs/EXECUTOR_CONTRACT.md`
- Dataverse schema-as-code: `lib/dataverse/schema/`, `lib/dataverse/schema-apply.js`, `docs/APPLICATION_STATE_ATLAS.md`
- akoya_request entity facts: `docs/atlas/dataverse-akoya-request.md`
- Schema wave precedent (single-field add): `lib/dataverse/schema/wave2-triagestatus/`
- Workbench Awardee tab: `pages/workbench/[requestId].js:41`
