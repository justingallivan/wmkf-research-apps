# Staff text formatting — plan (2026-11-30)

Status: **built on branch `claude/staff-text-formatting`; three Codex code reviews addressed; rehearsed on 1003544 (2026-11-30, PASS); merged to `main` on the owner's decision (2026-11-30). Rollback point: Vercel `wmkfresearchapps-3r6f9w3q3` (`main` `8e09c177a`). Staff rationale check after deploy (step 5) partly done 2026-12-01 on test request 1003542, already scored "yes": a plain-text rationale saved through Save assessment survived reload, then the empty value was saved back and the reload showed it empty. Still pending: formatted text, the rationale-only save mode, and a raw-value comparison by probe; Connor's prompt change.** Owner decisions A and B made 2026-11-30. Section 6 lists where the build differs from the reviewed plan. Owner: Justin. Author:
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
- **The AI's draft rationale.**
  - `wmkf_recommendationrationale` is Connor's draft
    (`lib/services/workbench/resolve-request-service.js:70`), shown read-only as
    "Intake rationale (Claude)" (`shared/components/workbench/IntakeFields.js:122`).
  - "Start from Claude's draft" copies it into the Staff rationale
    (`AssessmentForm.js:108`).
  - Under decision A its prompt writes the format too, so the app renders it and
    copies it with its formatting (section 3).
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

The module holds the grammar, the parser, the serializer, plain text for word
counts, and the editor adapter. A new field uses it by rendering `StaffText`
and `StaffTextEditor` (section 6).

**Grammar.**
- **Lines.**
  - Blank lines separate paragraphs, and a single line break is kept.
  - No other block syntax: lines that start with "-", "1.", "#" or ">" show as
    written.
- **Marks.**
  - `**bold**`, `*italic*`, `++underline++`, `~sub~`, `^sup^`.
  - Marks may nest (bold italic underline) but never cross a line break.
  - Sub and sup hold one optional leading sign, Unicode letters and digits
    (blocks may be joined by one comma, period or en dash), and one optional
    trailing sign: `^3^He`, `H~2~O`, `Ca^2+^`, `10^-6^`, `~α~`, `^1,2^`, `^1–3^`,
    `10^1.5^`. Anything else, including whitespace, is not a mark and shows as
    written.
- **Escapes.**
  - A backslash before one of `\ * + ~ ^` makes that character literal.
  - Any other backslash is an ordinary character, so Windows paths and "\n" in
    prose are unchanged.
- **Mark boundaries.** No mark begins or ends with whitespace. A delimiter run
  opens only when followed by a non-space and closes only when preceded by a
  non-space.
- **Star runs use a fixed stack rule.** The parser reads left to right, keeping
  a stack of open marks.
  - A run of `*` first closes open star marks, innermost first: `*` closes italic,
    `**` closes bold.
  - Whatever stars remain then open marks: one opens italic, two open bold, and
    three open bold with italic inside.
  - A run that can't close or open is literal text.
  - Pinned cases:
    - `**A***B*` is bold A, then italic B;
    - `*A***B**` is italic A, then bold B;
    - `***AB***` is bold italic AB.
  - The rule applies to stored strings, whoever wrote them, so the parser never
    depends on the editor.
- **Unmatched marks.** An opener with no closer on the same line is literal
  text.

**Serializer (editor → stored text).** Canonical encoding:
1. **Normalize the document first.**
   - Leading and trailing whitespace inside any mark is moved outside it (as many
     Markdown editors do). Whitespace inside a sub or sup run is stored unmarked
     (a subscripted space isn't visible).
   - Leading and trailing blank lines of the whole field are removed. Both
     rationale saves already trim (`assessment-service.js:53-55`,
     `pages/api/workbench/initial-assessment-rationale.js:61-66`), so every
     formatted field gets the same rule and the editor shows it before Save.
   - A mark that spans a line break is closed and reopened around it.
2. **Encode each line with minimal escaping.** A literal delimiter is escaped
   only when the line would otherwise parse differently.
3. **Round-trip check before Save.**
   - Each line must parse back to the same text and mark ranges.
   - A line that fails is re-encoded with every literal delimiter and backslash
     escaped, then checked again. It reads less cleanly in Dynamics.
   - Next, every bold and italic mark is closed at each change of formatting
     (a continuing underline stays open).
   - Last resort: bold, italic and underline are lifted off the spaces between
     words, then encoded the same way. This looks the same for bold and italic.
     Underline shows small gaps between words. It applies only to crossing marks
     that meet at a space: 1.7% of 5,000 generated documents that are dense with
     delimiters (`tests/unit/staff-text.test.js`).
   - If that also fails, Save is blocked with a message rather than storing
     something that reloads differently. None of the 5,000 generated documents
     reached this point.
   - This replaces case-by-case escaping rules and covers adjacent runs (a
     literal `*` before italic text) and a typed backslash.

**Renderer.** `StaffText` builds React elements straight from the parsed runs.
Text is always a text node, and the only elements are `p`, `br`, `strong`,
`em`, `u`, `sub` and `sup`. Nothing is rendered from an HTML string, so no
sanitizer is needed, and text that looks like a tag ("the `<control>` element")
shows as written.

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
- **Selections with spaces.**
  - A mark applied to a selection with leading or trailing spaces covers only the
    text between them, for all five marks.
  - Sub and sup are applied word by word, and typing a space while sub or sup is
    active ends the mark.
  - The editor then shows exactly what will be stored.
- **Paste and drop.** Reduced to the five marks and paragraphs, then normalized
  the same way.
- **Length check.**
  - Formatting adds stored characters (bolding a word adds four).
  - The editor shows the stored length against the field's limit and blocks Save
    while it is over.
  - Save never sends an over-limit value, so the draft stays editable. The
    staff member can shorten the text or undo the formatting.
  - The server's length check stays as the backstop.
- **Copying "Start from Claude's draft."** The AI's draft is parsed with the same
  format and inserted with its formatting (decision A). Its read-only display in
  IntakeFields uses the renderer.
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
- **His future writes** follow decision A below: his prompts write the format
  (the instruction block in the appendix).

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
   - **Done 2026-11-30, none found.** Across 113 requests linked to J27, the
     fields held 9 Executive Summaries, 9 Methodologies, 9 Personnel, 4 Staff
     rationales and 9 AI draft rationales. None contained `*`, `~`, `^`, `+` or
     `\`, so turning on the format changes no existing display [VERIFIED via
     owner-run `scripts/probe-staff-text-collisions.cjs`, 2026-11-30].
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
   - **Done 2026-11-30 (owner at the keyboard, PASS).**
     - **Setup:** local app on `localhost:3000` against production Dynamics,
       with `DATAVERSE_ALLOW_PROD_READS=yes`,
       `DYNAMICS_IMPERSONATION_ENABLED=true`, and a `DATAVERSE_REHEARSAL_GRANT`
       for PATCH on 1003544's `akoya_requests` record only, valid for 3 hours.
     - **Before values:** recorded with the owner-run
       `scripts/probe-staff-text-values.cjs`: 1,184 / 787 / 1,262 characters,
       Staff rationale empty, AI draft 575.
     - **Edit:** in a real browser, the owner applied italic, underline and
       bold, then typed `10`, superscript `-6`, then `. Next`. They also typed a
       `1,2` citation, H₂O, `2*3*4`, `*word*`, and overlapping bold and italic.
       The stored Executive Summary held `*unknown*`, `++transitions++`,
       `**responded**`, `10^-6^. Next`, `^1,2^`, `H~2~O`, `2\*3\*4`,
       `\*word\*` and `***This*** **is a** *test*.`; the owner confirmed the last
       is as intended. The other fields were unchanged.
     - **Restore:** after pasting the original back, all five fields matched
       the before values (same lengths, and the Executive Summary text
       identical).
     - **Paste:** the owner pasted formatted text and the formatting was kept
       (owner, 2026-11-30). That text was not stored, so there is no stored-value
       check for it.
     - **Not exercised:** the stale-save 409 (the card's unchanged logic, covered
       by tests).
5. **Staff rationale.**
   - **Where it can run.** Its route opens on a production deployment, or
     locally only against a sandbox target with its flag set
     (`lib/utils/initial-assessment-rationale-readiness.js:3-6`,
     `lib/utils/workbench-field-readiness.js:42-45`). It also requires an
     admitted request. So it is checked after deploy, in production.
   - **Choosing the test request.** Saving the rationale in Scoring requires a
     "yes" decision and writes the scoring status. The API can't restore an unset
     status (`assessment-service.js:39-61`), so pick a test request already
     scored "yes", and confirm that before any write.
   - **The check:**
     - record the raw rationale and scoring status;
     - check both save modes, keeping the same decision;
     - restore and compare both values.
6. **Connor's answer** (section 4) before release.
7. **Merge to `main`** on the owner's decision, with the rollback deployment
   recorded.
   - **Rollback behavior:** the previous build shows stored text as written, so
     after a rollback formatted values show their markers (`*Drosophila*`). The
     text stays readable and nothing is lost, and re-deploying restores the
     formatting. The owner accepts or rejects this before merge.

## 6. As built (branch `claude/staff-text-formatting`, 2026-11-30)

**Files.**
- `shared/utils/staff-text.js`: the format.
- `shared/components/workbench/StaffText.js`: the display.
- `shared/components/workbench/StaffTextEditor.js`: the editor.
- They are used in `RequestNarrativesCard.js` (three fields), `AssessmentForm.js`
  (Staff rationale) and `IntakeFields.js` (the AI's draft rationale). No server
  code changed.

**Where the build differs from the reviewed plan:**
- **The sub and sup rule is wider.** It also allows a leading sign and Unicode
  letters (negative exponents and Greek letters are common in these summaries).
  It is still narrow enough that `x^2+y^2` shows as written.
- **The editor enforces sub and sup live.** It removes them from spaces and
  from words the rule can't store as they are applied or typed, so Save never
  fails for that reason.
- **The display uses React elements,** not HTML plus `sanitize-html` (section 1).
- **Two more serializer fallbacks:** closing marks at each change, and lifting
  marks off spaces as the last resort (section 1). A randomized test of 5,000
  generated documents found that the first reviewed encoding could not store
  some crossing-mark states.
- **No `formatted` config flag.** These screens render every field as staff
  text. A new field uses the two components directly.
- **Screen tests replace the editor with a text box,** so they exercise the
  screens' save and stale-state logic. The real editor has its own tests.

**Verified (2026-11-30):**
- the format, editor and screen tests;
- the full unit suite (27,997 tests);
- `check:types`;
- `next build`.

**Codex code review, 2026-11-30 (needs-attention): eight findings, all fixed.**
1. **Copying Claude's draft lost an exponent.** `10^n^^−1^` was flattened to
   baseline text. Back-to-back atoms now form one storable word
   (`SUB_SUP_WORD`), stored as several atoms.
2. **Undo after a conflict reload restored the discarded draft.** Every server
   load now passes a new `resetKey`, which reseeds the editor and clears its
   undo history. There is a real-editor card test
   (`tests/unit/request-narratives-card-real-editor.test.js`).
3. **An untouched rationale with stored edge whitespace looked changed.** Both
   sides are now trimmed before comparing (this predated the branch).
4. **The last resort removed unrelated underline.** Marks are now lifted only
   at the space where they change; lifting every space is the final step.
5. **Typing `-6` in superscript dropped the superscript.** The live guard allows
   a sign still being typed (`SUB_SUP_PENDING`). A lone sign left on its own is
   stored unmarked.
6. **A nested repeat of a mark (`*outer *inner* tail*`) ended the outer span.**
   The parser now counts depth per mark.
7. **Dropping text mid-sentence split the paragraph.** The dropped slice is
   opened and placed inside the paragraph.
8. **Large fields re-parsed on every render.** The initial content is now parsed
   once.
   - Serializing on each keystroke still costs O(n). It is accepted: these are
     one-page summaries, and the 1,000,000-character column limit is far beyond
     real use.

**Codex second pass, 2026-11-30 (needs-attention).** It confirmed fixes 1–8
and found five more, all fixed:
9. **Bolding only the sign of `10^-6^` crashed the serializer,** leaving the
   previous draft in the form. A run that is only part of a word now reports a
   problem. The serializer never throws; a crash becomes a problem that blocks
   Save.
10. **The sub/sup word patterns could backtrack exponentially.** They are now
    linear: letters/digits and signs alternate in separate blocks.
11. **A lone sign stayed superscript after the word ended.** The pending
    exception now applies only to the word at the caret. The guard reruns when
    the caret moves, and an unfinished sign at the caret reports a problem, so
    Save is blocked until the word is finished.
12. **Lifting still removed unrelated underline.** Lifting now removes only the
    marks that open or close at that space. A second step lifts bold and italic,
    which are invisible on a space, at style changes. Lifting every space is the
    final step.
13. **Pasting from Word or Google Docs lost formatting set by inline styles.**
    Inline styles for bold, italic, underline, superscript and subscript now
    become marks. Google Docs' `<b style="font-weight:normal">` wrapper is not
    treated as bold.

**Codex third pass, 2026-11-30.** Fixes 9–13 held. It found three paste
problems, all fixed:
14. **Pasting `2 * 3 * 4` was reinterpreted as Markdown,** italicizing the 3.
    Tiptap's Markdown input and paste rules are now off
    (`STAFF_TEXT_EDITOR_OPTIONS`). Formatting comes only from the toolbar and
    keyboard shortcuts (Ctrl+B, Ctrl+I, Ctrl+U). A control test shows the same
    typing is formatted when the rules are on.
15. **Pasted preformatted text (`<pre>`, `white-space: pre*`) lost its line
    breaks.** Its newlines now become line breaks, and its blank lines become
    paragraphs.
16. **An upright span inside italic (a strain name) pasted as italic.** Inline
    style resets (`font-style: normal`, `text-decoration: none`,
    `vertical-align: baseline`) now clear the inherited mark.

Verified after all fixes: the full unit suite (28,019 tests), `check:types` and
`next build`.

**Final self-check (advisor), 2026-11-30.**
17. **Typing `6.` or pasting `^1,2^` flattened the exponent,** because one
    unstorable character stripped the whole word. Now only the characters the
    format can't store lose the mark (`subSupKeepMask`; `1/2` keeps 1 and 2).
    Citations, ranges and decimal exponents are storable.
18. **Added a randomized test that starts from stored text,** a Bold-after-reload
    test, and a fix for a stale problem flag after a Scoring decision change.
    The Atlas and the intake flow map note the format on this branch.

**Codex reviews.** Three passes (`needs-attention` each time), with findings
narrowing from editor and serializer logic to paste edge cases. All 16 findings
are fixed and covered by tests. Fixes 14–18 have not been re-reviewed by Codex. The owner decides on merge after the rehearsal.

## Owner decisions (2026-11-30, continued)

**A. Connor's prompts write the format.**
- **The change.** The four AI review prompts that write these fields
  (`intake.executive-summary`, `intake.methodology`, `intake.personnel`,
  `intake.rationale`) get the instruction block in the appendix. They are
  `wmkf_ai_prompt` records (intake flow map section 5), so this is a prompt edit,
  not a flow change.
- **What they write.** Species and gene names in italics, isotopes, formulas and
  charges with the markers, and no bare `*`, `~`, `^` or `+`. The flow doesn't
  escape the model's output afterwards; that would erase the intended formatting.
- **Safety nets.**
  - Sub and sup are limited to letters and digits with at most one sign at
    each end (`^3^He`, `H~2~O`, `Ca^2+^`, `10^-6^`). A slip such as `x^2+y^2`
    then shows as written.
  - Staff review the fields anyway.
  - The data check covers values written before the prompts change.
- **Timing.** The prompt change should land before real J27 submissions arrive;
  earlier requests come in plain, which is harmless.

**B. The Staff rationale is checked after deploy,** on a test request already
scored "yes" (Rollout step 5), as in the one-page summary release.

## Not in scope

- Lists, links, headings and colors.
- Changing the grantee abstract.
- Changing Connor's flow steps (only his prompt text changes).
- Any Word or PDF output; none in the app reads these fields today.

## Appendix: format block for Connor's prompts

Add this to each of the four prompts in place of any "plain text" instruction.
Bold and underline are left to staff.

```text
OUTPUT FORMAT
Write plain prose with these markers only:
- Italics: wrap in single asterisks, for species, genus and gene names and
  conventionally italic terms. Example: *Drosophila melanogaster*, *BRCA1*.
- Superscript: wrap in carets: letters and digits, optionally with one + or -
  at the start or end. Example: ^3^He, ^14^C, Ca^2+^, 10^6^, 10^-6^, cm^-1^.
  Citation numbers: ^1,2^ or ^1–3^.
- Subscript: wrap in tildes: letters and digits only. Example: H~2~O, CO~2~.
- No spaces inside any marker. Never let a marker span a line break.
Do not use the characters *, ~, ^ or + anywhere else. Write "about 50,000",
not "~50,000"; "and" or "plus", not "+"; "x squared", not "x^2" outside a
superscript marker.
Do not use bold, headings, bullet lists, numbered lists, links or HTML.
Separate paragraphs with one blank line.
```

### Personnel prompt (`intake.personnel`) — add after the block above

**Owner decision, 2026-11-30:** the prompt writes the underlines itself. This is
the simpler option; the alternative was having the flow or the app underline
names found in the Dynamics personnel list, as the pre-site-visit renderer does
(`lib/services/pre-site-visit/docx-renderer.js`). Revisit if the first J27
submissions show misspelled or varied names.

The rules come from the existing prompts:
- `shared/config/prompts/pre-site-visit-proposal-core.js`: names exactly as in
  the personnel list, list order, no degrees, "PI"/"co-PI".
- `proposal-summarizer.js` and `phase-i-writeup.js`: underlined investigator
  names, lowercase titles, factual tone.

```text
PERSONNEL FORMAT
- Introduce every person in the personnel list, in list order (PI first), using
  each name exactly as given. Do not add, remove, rename or merge anyone.
- Underline each person's full name wherever it appears, with ++Full Name++.
  Do not underline later surname-only mentions.
- Follow each name with PI or co-PI (lowercase "co", never "Co-PI" or
  "Principal Investigator").
- Give title, department and institution with lowercase academic titles
  ("assistant professor of geology"). No degrees or credentials.
- State expertise and project role factually ("specializes in…", "developed…");
  no promotional language.
```

