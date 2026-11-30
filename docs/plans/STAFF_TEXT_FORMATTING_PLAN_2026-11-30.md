# Staff text formatting — plan (2026-11-30)

Status: **plan, revised after Codex review; not built.** Owner: Justin. Author:
Claude, branch `claude/staff-text-formatting`.

## Why

Staff will do more of the cycle's writing in the Workbench and less in Word.
The fields of the Overview card "Summary for the Program Chairs" are the first.
Each is plain text today, so staff can't italicize a species or gene name or
write an isotope (³He) or formula (H₂O). More fields will follow, so the format
must be defined once and reused.

## Owner decisions (2026-11-30)

1. Styles: **bold, italic, underline, subscript, superscript.** Nothing else:
   no headings, lists, links or colors.
2. Storage follows the grantee abstract precedent: a small Markdown subset stored
   as text, not HTML, so Dataverse, AkoyaGO and Connor's flows show readable text.
3. Underline is written `++text++`.
4. Subscript and superscript contain no spaces (`H~2~O`, `^3^He`), so ordinary
   text such as "about ~50,000 years and ~2 million" is never shrunk.
5. The staff version of a proposal is unrelated: it stays display-only and is
   never AI input (intake flow map section 9 item 5).

## Current state [VERIFIED via source, 2026-11-30]

### Fields in scope

| Field | Column | Written by | Edited in the app by |
|---|---|---|---|
| Executive Summary | `wmkf_layabstract` | Connor's AI review, then staff | `request-narratives-service.js` |
| Methodology | `wmkf_ai_methodologysummary` | Connor's AI review, then staff | same |
| Personnel | `wmkf_ai_teaminfo` | Connor's AI review, then staff | same |
| Staff rationale | `wmkf_initialassessmentrationale` (10,000 characters) | staff only | two paths, below |

- **The three narrative fields.**
  - Listed in `shared/config/requestNarratives.js:2,22-24`.
  - Saved by `lib/services/workbench/request-narratives-service.js:98-138`, which
    checks the ETag and length and stores the string as given.
  - Edited in `shared/components/workbench/RequestNarrativesCard.js:147-203`. A failed
    save sets `needsReload`, makes the editor read-only and requires discarding
    the draft.
- **Staff rationale.**
  - Saved by `lib/services/workbench/assessment-service.js:53-59` (Scoring, lead PD or
    superuser, 10,000 characters) and by
    `lib/services/workbench/initial-assessment-rationale-service.js:26-42`.
  - The route dispatches the two modes separately
    (`pages/api/workbench/initial-assessment-rationale.js:45-67`).
  - Edited in `shared/components/workbench/AssessmentForm.js:103-110`.
  - The Overview card only points to it (`RequestNarrativesCard.js:25-32`).
- **The AI's draft rationale stays plain.**
  - `wmkf_recommendationrationale` is Connor's draft
    (`lib/services/workbench/resolve-request-service.js:70`).
  - "Start from Claude's draft" copies it into the Staff rationale.
  - Out of scope: it stays plain text, and the copy treats it as plain text
    (section 3).
- **No AI feature in the app reads these fields** (grep of `lib/`, `pages/`,
  `shared/`, `modules/`). Connor's rationale prompt reads the executive summary
  and methodology it just wrote, inside his flow; his AI review overwrites the
  three narrative fields if it reruns (intake flow map section 5).
- **Grantee precedent.**
  - Editor `shared/components/external/GranteeAbstractEditor.js`, serializer
    `shared/utils/grantee-markdown-serializer.js`, renderer
    `shared/utils/grantee-markdown.js`.
  - Three parts must not be copied:
    - **The renderer runs full Markdown, then drops tags** outside its allowed
      list. A line starting "- " or "1." becomes a list, loses its tags and runs
      together.
    - **The sub and sup patterns allow inner spaces** (`grantee-markdown.js:48-51,61-64`).
    - **The serializer backslash-escapes every delimiter**, which shows in
      Dynamics. The toolbar also applies sub and sup to any selection, spaces
      included (`GranteeAbstractEditor.js:164-174`).

## Design

### 1. One format module: `shared/utils/staff-text.js`

The module holds the grammar, `parse`, `render`, `serialize` and `toPlainText`.
New fields opt in by a `formatted: true` flag in their config entry.

**Grammar.**
- **Lines.**
  - Blank lines separate paragraphs, and a single line break is kept.
  - No other block syntax: lines that start with "-", "1.", "#" or ">" show as
    written.
- **Marks.**
  - `**bold**`, `*italic*`, `++underline++`, `~sub~`, `^sup^`.
  - Marks may nest (bold italic underline) but never cross a line break.
  - Sub and sup contain no whitespace. A candidate with whitespace is not a mark
    and shows as written.
- **Escapes.**
  - A backslash before one of `\ * + ~ ^` makes that character literal.
  - Any other backslash is an ordinary character, so Windows paths and "\n" in
    prose are unchanged.
- **Delimiter precedence.** Rules are fixed and tested:
  - `***` is bold-italic;
  - a `*` run opens when followed by a non-space and closes when preceded by a
    non-space, as in CommonMark's simple cases.
  - Anything ambiguous is resolved by the serializer's round-trip check below,
    never by guessing.

**Serializer (editor → stored text).** Canonical encoding:
1. **Normalize the document first.**
   - Whitespace inside a sub or sup run is stored unmarked (a subscripted space
     isn't visible).
   - A mark that spans a line break is closed and reopened around it.
2. **Encode each line with minimal escaping.** A literal delimiter is escaped
   only when the line would otherwise parse differently.
3. **Round-trip check.**
   - Each line must parse back to the same text and mark ranges.
   - A line that fails is re-encoded with every delimiter and backslash escaped.
     It reads less cleanly in Dynamics, but it is always exact.
   - This replaces case-by-case escaping rules and covers adjacent runs (a
     literal `*` before italic text) and a typed backslash.

**Renderer.**
- Builds HTML only from parsed parts: escaped text plus `p`, `br`, `strong`,
  `em`, `u`, `sub`, `sup` with no attributes.
- Then runs `sanitize-html` with that list as defense in depth.
- Text that looks like a tag ("the `<control>` element") shows as written.

The grantee abstract keeps its own module and is not changed (it feeds the
website and has no underline).

### 2. Display

- The Overview card and the Staff rationale on Initial Assessment render
  formatted fields through the renderer.
- Plain text looks as it does today, except a value that already contains a
  valid mark (Rollout step 1 counts those).

### 3. Editing

- **Editor.** `StaffTextEditor` replaces the `<textarea>` for formatted fields.
  - Tiptap with the grantee toolbar (bold, italic, sub, sup, undo, redo) plus
    Underline.
  - Tiptap 3's StarterKit bundles underline, which both existing editors turn off
    [VERIFIED via `shared/components/external/RichReviewEditor.js:27-37`,
    `GranteeAbstractEditor.js:30`]. This editor leaves it on.
- **Sub and sup on a selection with spaces.** Applied word by word: the spaces
  stay unmarked. Typing a space while sub or sup is active ends the mark. The
  editor then shows exactly what will be stored.
- **Paste and drop.** Reduced to the five marks and paragraphs, then normalized
  the same way.
- **Length check.**
  - Formatting adds stored characters (bolding a word adds four).
  - The editor shows the stored length against the field's limit and blocks Save
    while it is over.
  - Save never sends an over-limit value, so the draft stays editable. The
    staff member can shorten the text or undo the formatting.
  - The server's length check stays as the backstop.
- **Copying "Start from Claude's draft."** The AI's plain-text rationale is
  inserted as plain text. Any `*`, `~`, `^` or `+` in it stays literal.
- **Save paths.**
  - No server change beyond what exists. Both rationale modes and the narrative
    PATCH keep their permissions, ETags and limits.
  - The server does not reject tag-shaped text; the renderer escapes it.
- **Word counts** use `toPlainText()`.

### 4. Connor (before release)

- Tell Connor the format. Plain text is already valid, so his flows need no
  change.
- **Ask him:** does any flow copy these fields elsewhere (for example the later
  PD packets, or the one-page formatting he and Duncan do)? The markers would
  appear there. The owner decides from his answer whether to release before he
  handles them.
- Optional later: his prompts could write italics and isotopes in this format.

## Tests

The format module is tested against:
- each mark, nesting, and adjacent marks;
- the no-space rule;
- "~50,000 … ~2 million" unchanged;
- a lone `*`, `^`, `+` or `~`;
- a literal backslash before a delimiter, and a Windows path;
- a literal `*` touching italic text;
- lines starting "- ", "1.", "#" or ">";
- tag-shaped text, which must render as text with no elements or attributes;
- `parse(serialize(doc))` preserving text and mark ranges across all of the
  above, including the fallback re-encoding.

The editor is tested in a real Tiptap instance for:
- sub and sup applied to a selection with spaces;
- typing a space inside sub;
- paste;
- a mark across a line break;
- what is shown before save matching what is shown after reload;
- a near-limit value where formatting alone crosses the limit (Save blocked, the
  draft kept, undo restores Save);
- copying a draft containing `*` and `~`.

## Rollout

1. **Data check (owner-run, read-only).**
   - A probe script counts values of the four fields, across J27 requests, that
     the new parser would render differently from plain text.
   - It prints counts and request numbers only, never the text.
   - If any exist, the owner decides whether to accept them or add escapes.
2. **Build on the branch, with the tests above.**
3. **Codex review of the code.**
4. **Rehearse the three narrative fields on test request 1003544** locally (the
   one-page rehearsal request):
   - record the original values;
   - apply each style and save;
   - check the stored text with a read-only probe;
   - check the display after reload;
   - make a stale save, which must return 409;
   - restore the originals and compare.
5. **Staff rationale.** Its route opens only on a production deployment or where
   its readiness flag is set, and only for admitted requests
   (`pages/api/workbench/initial-assessment-rationale.js:23-33`,
   `lib/utils/workbench-field-readiness.js:42-45`). The one-page rehearsal could
   not open it locally. Try it locally with the flag set; if 1003544 isn't
   admitted there, check it after deploy on 1003544:
   - record the rationale and scoring state first;
   - check both save modes;
   - restore and compare.
6. **Connor's answer** (section 4) before release.
7. **Merge to `main`** on the owner's decision, with the rollback deployment
   recorded.
   - **Rollback behavior:** the previous build shows stored text as written, so
     after a rollback formatted values show their markers (`*Drosophila*`). The
     text stays readable and nothing is lost, and re-deploying restores the
     formatting. The owner accepts or rejects this before merge.

## Not in scope

- Lists, links, headings and colors.
- Formatting the AI's draft rationale.
- Changing the grantee abstract.
- Asking Connor's prompts to write the format.
- Any Word or PDF output; none in the app reads these fields today.
