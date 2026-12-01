# Formatted text in the intake summaries — prompt changes for Connor (2026-11-30)

Owner: Justin. For: Connor. Background: `docs/plans/STAFF_TEXT_FORMATTING_PLAN_2026-11-30.md`.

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
