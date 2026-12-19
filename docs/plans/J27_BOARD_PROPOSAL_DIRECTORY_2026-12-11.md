# J27 Board proposal directory

[PLANNED] Owner decisions, December 11, 2026, revised after the Fable 5.2 review of 36e32afcb. This is a new use of Share Proposals alongside the scored lists and advisor emails. No release or distribution is authorized by this document.

## What the two Board members receive

After staff finish check-in, each member receives one personal link in an email written and sent from a staff member's own account. Both see the same collection of J27 Research proposals marked ready for review at publication through the June 2027 Board meeting. No login. Flag proposals from the reader's institution as **Your institution** and keep them fully readable. Anyone with the link can use it, so ask recipients to keep it private.

Start on Prototype A. Show the cycle, proposal and institution counts, a search field, then all disciplines with their subgroups and counts directly underneath. Offer **Browse all proposals** and **Find an institution**. Omit MR/SE, rankings, scores, recommendations, staff notes, reviews and meeting materials.

Selecting a discipline or subgroup opens its results. Search title, institution, PI and subject. Combine the discipline, subgroup, subject and institution filters. Update counts, clear incompatible child selections, and provide a clear way back to the directory. Sort by institution by default, with title and PI alternatives. Show 20 per page initially. Each row shows title, institution, PI, scientific classification and any affiliation flag. **View staff PDF** opens a separate tab without disturbing filters, page or scroll position. Test on both tablet and laptop.

## Basis for the design

[VERIFIED via scripts/probe-j27-board-directory.mjs against Production on December 11, 2026] The linked J27 Research query returned 539 rows. The isolation classifier identified 511 ordinary, 17 synthetic and 11 test-marked rows with missing or invalid run IDs. Only the 511 ordinary rows entered the private preview. They represented 219 institutions, with title, PI and institution populated throughout. Of these, 508 were marked ready for review. Readiness alone does not establish that check-in is finished.

| Discipline | Proposals | Subgroups |
| --- | ---: | --- |
| Life Sciences | 293 | Molecular and Cellular Biology 88, Organismal and Evolutionary Biology 64, Microbiology and Immunology 53, Neuroscience 51, Biophysics, Systems, and Computational Biology 37 |
| Physical Sciences | 150 | Physics 93, Chemistry 57 |
| Earth and Space Sciences | 35 | Earth and Environmental Sciences 23, Astronomy and Planetary Science 12 |
| Engineering | 26 | Engineering 26 |
| Mathematics and Computing | 7 | Mathematics, Statistics, and Computation 7 |

The primary discipline lookup yielded 67 distinct subject labels. Show these inside results to narrow large subgroups. Suppress redundant levels when the branch and subgroup have the same name. Derive counts at publication, never hard-code this inventory.

[VERIFIED via the same probe with --files] Active SharePoint roots had one matching staff filename for 509 requests. Requests 1003727 and 1003820 each had two. Both were marked ready. The probe did not download or validate PDF contents. Under the approved rule, 508 proposals would have qualified on that date, including both requests with duplicate filenames. The probe counts raw filenames before the directory tie-breaker. These counts describe the preview inventory, not the final release target. Recheck the full population after check-in.

## Implementation sequence

All steps below are proposed. Keep the prototype files and applicant data out of source control.

1. **Determine membership after check-in.** Add a distinct Board directory option in Share Proposals. Staff confirm check-in is complete. Include every request linked to J27 with Grant Program Research, trusted ordinary test classification and `wmkf_readyforreview === true` at publication. Exclude synthetic, anomalous and unknown rows. Show staff the ordinary requests still awaiting readiness. The three in the probe qualify only if marked ready by publication. Ignore scoring and later advancement decisions. Refuse partial reads, missing marker projections, duplicate identities and silent truncation.
2. **Approve one edition.** Show totals, missing metadata, unclassified rows and staff PDF status. Correct missing titles, institutions and PIs before publication. Keep unclassified proposals visible under Unassigned. For each missing or ambiguous PDF, let staff correct it and recheck or explicitly acknowledge **PDF unavailable**. Record the request, reason, actor and time. Never drop the proposal. Distinguish a failed inventory read from a confirmed missing file and retry before approval. Invalidate the preview if membership, metadata or exceptions change before approval. Save the approved membership and display fields (including branch, group and subject) atomically. No rebuild or scheduled refresh. Return these fields and the reader's flags in one authorized response. Search, filter, count and paginate locally.
3. **Open the current staff PDF.** After checking the link and edition membership, use `resolveStaffVersionPdf` with the stored request identity and cycle. Do not pin or copy PDF versions. Corrections appear on the next open without changing the edition. Accept a single matching staff PDF as before. When multiple candidates in the same active request root share the staff suffix, use the current Dataverse primary Discipline keyword. Require exactly one candidate with that complete keyword immediately before the staff suffix, in the form Institution_Keyword_Staff-Version_Number.pdf, ignoring case. Skip candidates with extra underscore separators during tie-breaking. Keep zero or multiple keyword matches unavailable. Require valid PDF bytes. Never fall back to another document. For absent or ambiguous files show **PDF unavailable** on the row and allow a retry. Acknowledgments describe publication time only. A later correction must be reachable even for an acknowledged row. Show a retryable error for temporary read failures.
4. **Personalize access.** Staff select the two active Board roster entries individually. Suggest affiliation matches and let staff review spelling variants and campuses by institution. Store confirmed flags per recipient, separate from shared membership. Preview both views before copying links. Show recipient, expiration and status beside Copy link and Revoke. No email integration, bulk issuance or automatic sending.
5. **Enforce the boundary.** Require the Share Proposals reviewers app permission and a session-derived staff actor for preparation and issuance. Use a dedicated directory token audience and separate edition and recipient records. Preserve the ordinary/test distinction. Require an approved edition, valid digest, unexpired and unrevoked link and membership on every document request. Accept no client file paths or identities. Expose only approved fields. Exclude tokens from application logs. Apply no-referrer, no-store and the external rate limiter. Check hosting logs separately. Revoking one link must leave the other intact. A saved PDF cannot be recalled.
6. **Close access.** Use `computeProposalListExpiry` with the cycle calendar's June Board meeting date. Refuse issuance without a valid future cutoff. Store the cutoff on each link and enforce it on every page data and document request without a live calendar dependency. Show staff the stored cutoff and warn when it differs from the calendar. Staff explicitly adjust each link if the date changes. Until then the original cutoff applies. Revoke immediately if the revised date has passed. Reissue if the link expired or an extension exceeds the signed token's lifetime.

### Reuse constraints

[VERIFIED via source at 226dbf635] The scored list snapshot in lib/services/proposal-lists/list-snapshot-service.js filters by scoring and limits lists to 600. Its page service resolves the current staff PDF on demand. The live-recipient index in lib/db/migrations/101_proposal_list_links.sql uses cycle, list kind and email. Reusing the ordinary kind for the directory would collide with a member's existing unrevoked ordinary list. Preserve both workflows.

[VERIFIED via lib/services/proposal-lists/list-link-service.js and lib/external/verify-proposal-list-token.js] Existing affiliation suggestions use trimmed, case-insensitive equality. Existing expiry uses 08:00 UTC the following day, an hour after midnight in June, and verification checks stored expiry. The signed token ceiling is 30 days beyond the initial cutoff. Use the same convention for the directory.

## Release checks

- Reconcile the final counts from source through stored edition to rendered totals. Verify ready but declined proposals remain and unready proposals stay out. Exercise more than 600 records without truncation, partial queries and Unassigned. Confirm an unacknowledged missing or unresolved ambiguous PDF blocks approval, acknowledgment retains the row, and correcting or replacing the file changes only the next PDF open. A failed publication must leave no partially usable edition.
- Exercise two recipients with different flags, including a flagged PDF that still opens. Test forwarding risk, wrong audience, unlisted request, revoked and expired links, a moved meeting and missing calendar data. Verify earlier links retain their original scopes.
- Issue one link at a time. Enforce one active link per edition and recipient with a unique index. Failure or retry for the second member must leave the first link intact. Discard stale preview responses after recipient changes.
- Rehearse with synthetic data first. Verify tablet and laptop navigation, keyboard use, long titles, empty results and returning from a PDF. Recheck the scored-list and advisor workflows. Include the migration, manifest, fresh-install schema, Atlas and API route matrix. Review authorization, storage and applicable gates before deliberate production promotion.
- Staff confirm the final edition, two recipients, affiliation flags and cutoff. Copy and send each link separately. No board-facing delivery from the local prototype.

## Branch build and review, December 11, 2026

[VERIFIED via the directory services, migration 124 and tests/unit/board-directory*.test.js on the feature branch] The staff tab, reader and access routes are implemented locally. The first release is J27 only. [LIVE in Production since 2026-12-19 (PR #780, merge `29b2c8ccb`); migration 131 applied to Production 2026-12-18; hosted sandbox run not possible (sandbox keyword fields missing), first real send is the end-to-end check] Opens the directory to June 2027 and later cycles and lets the CSO or a superuser email each personal link from the app; see docs/plans/SCORED_PROPOSALS_SHARING_PLAN_2026-12-17.md, step A. The "no email integration" choice in step 4 above is superseded there (owner decisions 34 and 36). Staff choose recipients individually from the Board roster. The two intended readers are an operational choice, not a hard-coded cap. The signed link itself grants access, so staff should copy only the intended recipient's URL.

[VERIFIED via read-only invocation of inventory() with the Production J27 data] A local run took 41.7 seconds for 508 eligible, three pending and 28 excluded requests. No reads failed. Before the keyword tie-breaker, the two requests with duplicate filenames were ambiguous. Allow time for a second scan on approval. Local duration does not establish hosted performance.

Fable 5.2 reviewed the initial build. Follow-up changes cover null institutions, missing SharePoint folders, retrying a transient read, count mismatches, identifying exclusions for staff, and link adjustment timestamps. A confirmed missing root folder is an acknowledgeable file exception. An unresolved read failure still blocks approval.

**Rehearsal boundary.** Use disposable PostgreSQL with synthetic ordinary fixtures and mock roster, calendar, signing and document dependencies. Create a fresh database per run. Never reset a shared edition for testing or relax test-marker checks. The local rehearsal exercised publication, distinct recipient flags, duplicate issuance, cutoff adjustment, revocation and reissue. The reader was also exercised with synthetic browser responses. These checks do not establish a hosted end-to-end release.

[PLANNED] Before distribution, reconcile the migration manifest with the release branch, apply migration 124 through the normal migration runner, then enable BOARD_DIRECTORY_READY only on the intended target. Check origin, signing and encryption configuration. Verify hosted behavior before sending links. The staff tab can report a disabled deployment. Publication is one-time per environment. No links are created by the migration.

## Duplicate staff PDF resolution, December 11, 2026

[VERIFIED via local inventory() and directoryDocument() with read-only Production data] After applying the live discipline tie-breaker, all 508 eligible requests had a resolvable filename. No file reads failed during inventory. Only the two duplicate cases were downloaded for comparison. On 1003727 the selected Optics and Photonics file has 44 pages including an additional support letter. On 1003820 the selected Cognitive and Behavioral Neuroscience file has 34 pages including readable supplemental material. Both returned file hashes matched the inspected copies. This check does not establish the contents of the other 506 PDFs.

The displayed subject stays frozen. The Board directory uses the keyword from the current inventory scan and re-reads it from Dataverse on subsequent opens when needed. No file is renamed, deleted or chosen by timestamp. An unavailable Dataverse read is a retryable error. The raw filename audit and scored-list rules remain independent.
