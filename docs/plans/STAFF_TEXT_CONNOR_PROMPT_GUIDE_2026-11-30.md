# Formatted text in the intake summaries — prompt changes for Connor (2026-11-30)

Owner: Justin. For: Connor. Background: `docs/plans/STAFF_TEXT_FORMATTING_PLAN_2026-11-30.md`.

The November 30 blocks below are the original proposal. For the narrower, tested candidate, use the December 2 section at the end.

## What changed in the Workbench

Staff can now format four request fields in the Workbench with bold, italic,
underline, subscript and superscript:

| Field | Written first by your AI review prompt |
|---|---|
| `wmkf_layabstract` (Executive Summary) | `intake.executive-summary` |
| `wmkf_ai_methodologysummary` (Methodology) | `intake.methodology` |
| `wmkf_ai_teaminfo` (Personnel) | `intake.personnel` |
| `wmkf_recommendationrationale` (Claude's draft rationale) | `intake.rationale` |

The formatting is stored in the field as plain text with a few markers, not
HTML, so Dynamics and your flows still show readable text:

| Marker | Shows as | Example |
|---|---|---|
| `*text*` | italic | `*Drosophila melanogaster*` |
| `**text**` | bold | `**not used by the prompts**` |
| `++text++` | underline | `++Knut Christianson++` |
| `^text^` | superscript | `^3^He`, `10^-6^`, `Ca^2+^`, `^1,2^` |
| `~text~` | subscript | `H~2~O`, `CO~2~` |

**Nothing breaks if you change nothing.** Plain text is valid and displays
exactly as it does today. The change only lets the summaries arrive already
formatted (species in italics, isotopes as superscripts, investigator names
underlined) instead of staff adding it by hand.

## The change: two instruction blocks

### 1. All four prompts

Add this to `intake.executive-summary`, `intake.methodology`,
`intake.personnel` and `intake.rationale`. It replaces any instruction
that says to write plain text.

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

### 2. Personnel only

Add this to `intake.personnel` as well. It applies the rules from the
foundation's earlier writeup prompts: underlined investigator names, lowercase
titles, no degrees, and "PI"/"co-PI".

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

For the Personnel prompt to underline names exactly, it needs the personnel
list your application-data flow writes (PI and co-PIs, in order). If the
prompt already receives that list, nothing else is needed.

## Example (test request 1003544)

Today's Personnel text:

```text
Knut Christianson, professor of earth and space sciences, brings expertise in
ice-penetrating radar processing, …
```

With the blocks above:

```text
++Knut Christianson++, PI, professor of earth and space sciences, brings
expertise in ice-penetrating radar processing, …
```

## What the Workbench does with the text

- **Ordinary punctuation is safe.** A lone `*`, `~`, `^` or `+` in ordinary
  text shows as written: "about ~50,000 years", "x^2+y^2" and "C++" are all
  unchanged.
- **Unstorable characters fall back.** Superscript and subscript hold only
  letters, digits and the punctuation shown above. Anything else, like a
  slash, displays on the baseline instead of breaking the text.
- **Headings and lists aren't interpreted.** Lines starting with "-", "1." or
  "#" show exactly as written.
- **No HTML.** Tags such as `<u>` are shown as text, never as formatting. Use
  the markers above instead.

## Who makes the edit

Two options:

1. **Connor edits the four prompt records** and reruns the AI review on a test
   request to check the output.
2. **Justin publishes the edits from the Workbench Admin prompt page, so
   Connor does nothing.** That page edits `wmkf_ai_prompt` records. Each edit
   publishes a new version and marks it current; the previous version stays
   as history. Connor's flow picks the change up automatically **only if it
   loads each prompt by name and takes the current version**. If the flow
   points at a fixed prompt record, it would keep using the old version, so
   this option needs Connor to confirm how the flow finds its prompts.
   - Either way, someone reruns the AI review on a test request afterwards to
     check the output.
   - Rolling back means republishing the previous text.

## Checking the result

After the change, run the AI review on a J27 test request and look at it in
the Workbench (Overview, "Summary for the Program Chairs"). Species names
should be italic, isotopes superscript and investigator names underlined.
Justin can also run `scripts/probe-staff-text-values.cjs <test request>` to
see the exact stored text.

## December 2 tested candidate (unpublished)

Replace the single “Plain text only” writing-rule bullet in the four Admin prompt bodies with this text. Retain the existing system prompts and response contracts.

```text
Apply these formatting rules only to the narrative text you return. Keep the required response structure and any insufficient-material response exactly as specified.
- Use *italics* for scientific names or terms conventionally written in italics.
- When writing scientific notation, use carets for superscripts (for example, ^3^He or Ca^2+^) and tildes for subscripts (for example, H~2~O). For a charge consisting only of a sign, use plain text (ThF+). Keep ordinary names such as helium-3 and P450 in ordinary text.
- Put markers directly against the text they enclose. Spaces within a multiword name are valid. Keep each marked span on one line.
- Use no headings, bold, standalone lists, links or HTML. Follow the existing paragraph and sentence rules.
```

Append this line for Executive Summary, Methodology and Personnel (the three JSON responses):

```text
On insufficient material return the specified JSON object alone, with no explanation before or after it.
```

Append this additional line for Personnel:

```text
Underline each investigator's full name at first mention with ++Full Name++. Leave later surname-only mentions unmarked. Follow the existing roster, name, role, rank and institution rules.
```

The independently published Rationale v2 budget is 8,192 tokens. Admin readback confirmed identical v1/v2 system and body text. Session 706 tested these candidate edits locally with the Workbench renderer. Production flow selection and writeback still need a disposable end-to-end check.

### Evidence for the next session

- **Budget isolation.** Two rounds of six calls used the original Project Narrative for each of three requests and identical upstream summaries within each pair. At 8,192 tokens all six responses finished; at 2,048 only one did. One completed answer exceeded the 100-word maximum by one word.
- **Final formatting rehearsal.** All 16 calls (four prompts on three proposals and four empty-input cases) finished with the required response shape. All nine investigator names rendered underlined in roster order. Isotope superscripts and bare positive charges displayed correctly. One Executive Summary reached 202 words against its 200-word maximum. The roster was reconstructed; exact flow payload parity remains unverified.
- **Italics.** A four-call synthetic oak test compared the current and candidate Executive Summary and Methodology on identical plain-type input. Both candidates italicized both binomials and nothing else. See the [synthetic narrative](intake-formatting-fixtures/oak.pdf) and [four exact responses and rendered previews](intake-formatting-fixtures/oak-results.html).
- **Remaining coverage.** A model-generated subscript has yet to be observed. Before a broader rollout, use a fresh disposable request to verify Power Automate selects the intended versions, supplies the roster, and saves the four values that Workbench displays. The candidate formatting has not been published.
- **Historical evidence.** Session-owned handoff at commit `2d71940b5`. The first staff-PDF rehearsal omitted the Methodology substitution for Rationale and used the wrong document source. Use the original-narrative tests above for decisions.
