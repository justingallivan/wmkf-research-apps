# Staff text formatting — plan (2026-11-30)

Status: **plan, not built.** Owner: Justin. Author: Claude, branch
`claude/staff-text-formatting`.

## Why

Staff will do more of the cycle's writing in the Workbench and less in Word.
The four fields of the Overview card "Summary for the Program Chairs" are the
first. Each is plain text today, so staff cannot italicize a species or gene
name or write an isotope (³He) or formula (H₂O). More fields will follow, so the
format must be defined once and reused.

## Owner decisions (2026-11-30)

1. Styles: **bold, italic, underline, subscript, superscript.** Nothing else:
   no headings, lists, links or colors.
2. Storage follows the grantee abstract precedent: a small Markdown subset stored
   as text, not HTML. Dataverse, AkoyaGO and Connor's flows show readable text.
3. Underline is written `++text++`.
4. Subscript and superscript contain no spaces (`H~2~O`, `^3^He`), so ordinary
   text such as "about ~50,000 years and ~2 million" is never shrunk.
5. The staff version of a proposal is unrelated: it stays display-only and is
   never AI input (intake flow map section 9 item 5).

## Current state [VERIFIED via source, 2026-11-30]

- **Fields.** `shared/config/requestNarratives.js` lists the Overview fields:
  Executive Summary `wmkf_layabstract`, Methodology
  `wmkf_ai_methodologysummary`, Personnel `wmkf_ai_teaminfo`. The Staff rationale
  `wmkf_recommendationrationale` is shown on the same card by reference. It is
  edited on Initial Assessment (`shared/components/workbench/AssessmentForm.js:104-110`,
  `lib/services/workbench/initial-assessment-rationale-service.js`).
- **Writers.** Connor's AI review writes all four as plain text when an
  application is submitted (intake flow map section 5). Staff then edit them in
  the Workbench (`lib/services/workbench/request-narratives-service.js` with
  ETag concurrency; the rationale has its own save path).
- **Display and editing.** Plain `<textarea>`; display is
  `whitespace-pre-wrap` text (`shared/components/workbench/RequestNarrativesCard.js:170-194`).
- **No AI feature in the app reads these fields** (grep of `lib/`, `pages/`,
  `shared/`, `modules/`). Connor's rationale prompt reads the executive summary
  and methodology it just wrote; that is inside his flow.
- **Grantee precedent.**
  - Editor: `shared/components/external/GranteeAbstractEditor.js` (Tiptap: bold,
    italic, sub, sup).
  - Serializer: `shared/utils/grantee-markdown-serializer.js`.
  - Renderer: `shared/utils/grantee-markdown.js`.
  - Two parts must not be copied as they are:
    - **The renderer runs full Markdown, then drops tags outside its allowed
      list** (`grantee-markdown.js` `renderGranteeBody`). AI text with a line
      starting "- ", "1." or "#" would become a list or heading, then lose its
      tags and run together.
    - **The serializer backslash-escapes every `*`, `~`, `^`, `_`, `[`, `<`**
      (`escapeGranteeMarkdownText`). A staff member typing "~50,000" would store
      `\~50,000`, which Dynamics and Connor's flows show with the backslash.

## Design

### 1. One format module: `shared/utils/staff-text.js`

- **Defined once.** The list of styles and the parse and serialize rules live in
  this one module. New fields opt in by a flag in their config entry
  (`formatted: true`), not new code.
- **Line rules.**
  - Blank lines separate paragraphs.
  - A single line break is kept.
  - No other block syntax is honored: lines that start with "-", "1.", "#" or
    ">" render exactly as written.
- **Inline marks.**
  - `**bold**`, `*italic*`, `++underline++`, `~sub~`, `^sup^`.
  - Sub and sup contain no spaces or line breaks; a sub or sup with a space is
    shown as written.
  - A mark never crosses a line break.
- **Rendering.**
  - Build HTML from the parsed parts, not from a general Markdown library, so
    nothing outside the five marks and paragraphs can appear.
  - Escape all text, then run `sanitize-html` with the allowed tags `p`, `br`,
    `strong`, `em`, `u`, `sub`, `sup` and no attributes, as defense in depth.
- **Escaping when saving.**
  - Add a backslash only where a typed character would otherwise form a mark.
  - Example: "about ~50,000 years" stays as typed; "~a~" typed literally is
    stored `\~a~`.
  - Plain text stays plain in Dynamics.
- **Plain text.** `toPlainText()` strips the marks, for word counts and any
  future export.

The grantee abstract stays on its own module. This plan doesn't change it: it
feeds the website and has no underline.

### 2. Display

`RequestNarrativesCard` and the Initial Assessment rationale show formatted
fields through the renderer. Existing plain text looks the same as today, apart
from the rare value that already contains a valid mark (see Rollout step 1).

### 3. Editing

- **Editor.**
  - A `StaffTextEditor` component replaces the `<textarea>` for formatted fields.
  - Tiptap with the grantee toolbar (bold, italic, sub, sup, undo, redo) plus
    Underline. Tiptap 3's StarterKit bundles underline, which both existing
    editors switch off [VERIFIED via `shared/components/external/RichReviewEditor.js`
    comment after the header]; this editor leaves it on.
  - Pasted content is reduced to the five marks and paragraphs.
- **Loading and saving.**
  - The editor loads from the parser and saves through the serializer.
  - The stored value is always the text format, never HTML.
- **Save paths.** No server change beyond validation:
  - `saveRequestNarratives` keeps its ETag and length rules;
  - the server rejects a value containing HTML tags, because the format never
    produces them.
- **Word counts** use `toPlainText()`.

### 4. Connor

- **Tell Connor the format.** Plain text is already valid, so his flows need no
  change now.
- **Optional:** his prompts may write italics and isotopes in this format.
- **Ask him:** does any flow copy these fields elsewhere (for example the
  later PD packets)? If so, the markers would appear there.

## Rollout

1. **Data check (owner-run, read-only).**
   - A probe script counts, for the four fields across J27 requests, the values
     that the new parser would render differently from plain text.
   - It prints counts and request numbers only, never the text.
   - If any exist, the owner decides whether to accept them or add escapes.
2. **Build on the branch.** Unit tests for the format module:
   - every mark;
   - the no-space rule;
   - "~50,000 … ~2 million" unchanged;
   - a lone `*`, `^` or `+`;
   - a line starting "- " or "1.";
   - HTML in the input escaped;
   - a round trip through the serializer;
   - paste reduction.
3. **Codex review** of the plan, then of the code.
4. **Rehearse on test request 1003544** (the one-page rehearsal request):
   - apply each style;
   - save;
   - check the stored value with a read-only probe;
   - check the display after reload;
   - make a stale save, which must return 409;
   - restore the original text.
5. **Merge to `main`** on the owner's decision. Record the rollback deployment.

## Not in scope

- Lists, links, headings and colors.
- Changing the grantee abstract.
- Asking Connor's prompts to write the format.
- Formatting in any Word or PDF output the app produces; none reads these
  fields today.

## Open questions

- Is the rationale on Initial Assessment formatted in the same release? The plan
  assumes yes, since the Overview card refers to it.
