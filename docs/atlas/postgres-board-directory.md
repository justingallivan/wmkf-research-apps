# J27 Board directory

[VERIFIED via local migration 124 and lib/services/board-directory, December 11, 2026] Branch implementation only. Live migration and activation unverified. Fresh installs replay the migration. Existing databases use scripts/apply-migrations.js.

The staff Board directory tab in Share Proposals calls POST /api/workbench/board-directory with reviewers access and a session actor. BOARD_DIRECTORY_READY must equal on. The service separates production and sandbox by scope. Preview inventory reads linked Research requests, ordinary markers, readiness, discipline keywords and SharePoint active root filenames. Approval repeats the check, verifies the preview digest and exception list, and inserts one immutable board_directory_editions row per scope. Its items include request identities, display metadata and acknowledged file problems. The row records approval time and actor. Membership excludes unready rows. The edition contains no PDF bytes.

The same endpoint issues board_directory_links individually for Board roster members. Each row stores recipient metadata, institution flags, sealed token and digest, stored cutoff, signed ceiling, actor and revocation state. Unique unrevoked links per scope and address or roster ID. Staff can apply a changed calendar date within the signed lifetime or revoke and reissue. No email is sent.

GET /api/external/proposal-list/directory/[token] verifies the dedicated audience, subject, digest, scope, revocation and stored expiry before returning only the reader projection. With a request number it requires edition membership and resolves the current unique staff PDF, including after a correction. The scored lists and advisor links remain independent.
