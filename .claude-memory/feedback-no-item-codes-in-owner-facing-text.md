---
name: feedback-no-item-codes-in-owner-facing-text
description: "Owner rule 2026-10-27 (S645) — never lead with internal tracking codes (A1, B1 Q3, C4, R2, X2, D7…) in messages to Justin or pages colleagues read; name items in plain words."
metadata:
  node_type: memory
  type: feedback
  status: active
  scope: communication
  originSessionId: ff9324df-8252-4a8d-b5f8-467cc602927b
  modified: 2026-12-08T03:30:28.326Z
---

## Recall Rule
Read before writing a message to the owner, a meeting agenda, a shared page/artifact, or any decision list drawn from a plan or alignment log that uses item codes.

Do: name each item by what it is ("who gets notified about missing cycle dates", "what the files-ready flag means"). If a cross-reference to a doc row is useful, put the code last, in parentheses, or leave it in the doc only.
Do not: use codes like A1, B1 Q3, C4, R2, X2, F1, D7 as the item's name in chat, agendas or shared pages.

**Why:** owner, 2026-10-27, while working through the J27 decision list: "I really don't understand your nomenclature of C, R, B. And I know no one else will." The codes are an artifact of `docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md`, not shared vocabulary.

**Also (owner, 2026-10-29):** never label planned build steps "PR 0", "PR 1"… — "PR" means a GitHub pull request and collides with other initialisms. Name each step by what it does ("sandbox setup", "cycle lookup and Research screens"); say "pull request #552" only for a real one. Same for labels coined mid-conversation ("DC1", "Q3", "8a"): name the item.

**Also (owner, 2026-11-30):** Connor's intake flow-map step numbers ("step 3", "step 5") are the same kind of label: "He's not going to remember what 'step 3' is. Neither do I." Name the flow by what it does ("the AI review that runs after documents are saved and writes the summary, fit and PD scores"; "the staff-version PDF build"), with the step number last in parentheses at most.

**Also (owner, 2026-12-07):** plan shorthand for Dynamics values is the same kind of label. Asked mid-design "You keep saying 'Chairs yes'. What does that mean?" Use the Dynamics option labels the owner sees: Phase I status **Recommended Invite** (707510005, plan shorthand "Chairs Yes") and **Recommended Do Not Invite** (707510006, "Chairs No"); likewise Scored / Not Scored as Dynamics shows them.

**How to apply:** codes may stay inside the alignment log and other internal docs as stable row ids; owner- and colleague-facing text uses plain names. Related: [[feedback-staff-ui-never-shows-internal-ids]], [[feedback-user-facing-error-copy-voice]].
