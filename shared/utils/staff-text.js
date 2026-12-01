/**
 * Staff text format: the stored-text form of Workbench narrative fields
 * (docs/plans/STAFF_TEXT_FORMATTING_PLAN_2026-11-30.md).
 *
 * Stored text is plain prose with five inline marks and nothing else:
 *   **bold**  *italic*  ++underline++  ~sub~  ^sup^
 * Blank lines separate paragraphs; a single newline is a line break. No other
 * block syntax exists, so lines starting "-", "1.", "#" or ">" read as written.
 * A backslash before one of \ * + ~ ^ makes that character literal; any other
 * backslash is ordinary text.
 *
 * Grammar details the tests pin:
 * - Sub/sup are atoms: one optional leading sign, Unicode letters/digits, one
 *   optional trailing sign (^3^He, H~2~O, Ca^2+^, 10^-6^). Anything else,
 *   including spaces, is not a mark, so "~50,000 … ~2 million" and x^2+y^2
 *   read as written.
 * - Star and ++ delimiters open only before a non-space and close only after a
 *   non-space. A star run first closes open star marks from the top of the
 *   stack (italic takes one star, bold two), then opens with what is left (one
 *   italic, two bold, three bold+italic). Marks never cross a line break, and an
 *   opener left unmatched at the end of its line is literal text.
 *
 * One intermediate shape is shared by the stored-text parser, the editor
 * adapter and the renderer: a model of paragraphs → lines → runs, where a run is
 * { text, marks } and marks is a sorted subset of MARKS. The serializer
 * canonicalizes, encodes with minimal escaping, and proves each line by
 * re-parsing it. A line that fails is re-encoded with every literal escaped,
 * then with every mark closed at each change of formatting, then with
 * bold/italic/underline lifted off the space where they change (last resort:
 * off every space on the line); a line that still fails is reported as a
 * problem instead of being stored.
 *
 * Pure and dependency-free: safe for the browser, the server and Jest.
 */

export const MARKS = Object.freeze(['bold', 'italic', 'underline', 'subscript', 'superscript']);
const MARK_RANK = Object.fromEntries(MARKS.map((mark, index) => [mark, index]));
const NESTED = ['bold', 'italic', 'underline'];
const SPECIAL = new Set(['\\', '*', '+', '~', '^']);
const SIGN = '[+\\-−]';
const ALNUM = '[\\p{L}\\p{N}]';
// Inside an atom, letter/digit blocks may be joined by one comma, period or
// en dash: citations (^1,2^, ^1–3^) and decimal exponents (10^1.5^).
const INNER = '[,.\u2013]';
const BLOCKS = `${ALNUM}+(?:${INNER}${ALNUM}+)*`;
const PIECE = `${SIGN}?${BLOCKS}${SIGN}?`;
/** One stored sub/sup atom's content. */
export const SUB_SUP_CONTENT = new RegExp(`^${PIECE}$`, 'u');
// The word patterns below alternate letter/digit blocks with separators from
// disjoint classes: matching is linear, with no nested repetition to backtrack.
/**
 * A sub/sup word the format can store: one or more atoms back to back
 * (`10^n^^−1^` is the word "n−1", stored as two atoms). Equivalently: at most
 * one sign at each end; between letter/digit blocks, one or two signs or one
 * comma, period or en dash.
 */
export const SUB_SUP_WORD = new RegExp(`^${SIGN}?${ALNUM}+(?:(?:${SIGN}{1,2}|${INNER})${ALNUM}+)*${SIGN}?$`, 'u');
/**
 * SUB_SUP_WORD, or one still being typed at the caret: a lone sign, or a word
 * ending in a separator that the next character may complete.
 */
export const SUB_SUP_PENDING = new RegExp(`^${SIGN}?(?:${ALNUM}+(?:(?:${SIGN}{1,2}|${INNER})${ALNUM}+)*(?:${SIGN}{0,2}|${INNER}))?$`, 'u');
const PIECES = new RegExp(PIECE, 'gu');
const ATOM = {
  '^': { mark: 'superscript', pattern: new RegExp(`^\\^(${PIECE})\\^`, 'u') },
  '~': { mark: 'subscript', pattern: new RegExp(`^~(${PIECE})~`, 'u') },
};
const ALNUM_CHAR = /[\p{L}\p{N}]/u;

/**
 * Which characters of a sub/sup word keep the mark. A storable word keeps all.
 * Otherwise characters that can never be in sub/sup lose it, and each
 * remaining segment is trimmed from its edges until storable, so `6.` keeps
 * the 6 and `1/2` keeps 1 and 2. Linear in practice: each trim step re-tests
 * a shrinking segment with the linear SUB_SUP_WORD.
 */
export function subSupKeepMask(word) {
  const chars = [...word];
  if (SUB_SUP_WORD.test(word)) return chars.map(() => true);
  const keep = chars.map(() => false);
  const allowed = (ch) => ALNUM_CHAR.test(ch) || /^[+\-\u2212,.\u2013]$/u.test(ch);
  let k = 0;
  while (k < chars.length) {
    if (!allowed(chars[k])) {
      k += 1;
      continue;
    }
    let end = k;
    while (end < chars.length && allowed(chars[end])) end += 1;
    let s = k;
    let e = end;
    while (s < e && !SUB_SUP_WORD.test(chars.slice(s, e).join(''))) {
      if (!ALNUM_CHAR.test(chars[e - 1])) e -= 1;
      else if (!ALNUM_CHAR.test(chars[s])) s += 1;
      else break;
    }
    if (s < e && SUB_SUP_WORD.test(chars.slice(s, e).join(''))) {
      for (let i = s; i < e; i += 1) keep[i] = true;
    }
    k = end;
  }
  return keep;
}
const isSpace = (ch) => ch === undefined || /\s/u.test(ch);

// ---------- parse (stored text → model) ----------

function parseLine(src) {
  // Pass 1: literal characters, sub/sup atoms, and delimiter runs.
  const items = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\' && SPECIAL.has(src[i + 1])) {
      items.push({ kind: 'char', text: src[i + 1] });
      i += 2;
      continue;
    }
    const atom = ATOM[ch];
    if (atom) {
      const match = atom.pattern.exec(src.slice(i));
      if (match) {
        items.push({ kind: 'atom', text: match[1], mark: atom.mark });
        i += match[0].length;
        continue;
      }
    }
    if (ch === '*' || ch === '+') {
      let end = i;
      while (src[end] === ch) end += 1;
      const count = end - i;
      if (ch === '*' || count === 2) {
        items.push({
          kind: 'delim', type: ch, count,
          canOpen: !isSpace(src[end]), canClose: !isSpace(src[i - 1]),
          actions: [], literal: '',
        });
      } else {
        items.push({ kind: 'char', text: src.slice(i, end) });
      }
      i = end;
      continue;
    }
    items.push({ kind: 'char', text: ch });
    i += 1;
  }

  // Pass 2: match delimiters against a stack of open marks.
  const stack = [];
  for (const item of items) {
    if (item.kind !== 'delim') continue;
    if (item.type === '+') {
      const top = stack[stack.length - 1];
      if (item.canClose && top?.mark === 'underline') {
        stack.pop();
        item.actions.push({ close: 'underline' });
      } else if (item.canOpen) {
        const action = { open: 'underline', text: '++' };
        item.actions.push(action);
        stack.push({ mark: 'underline', action });
      } else {
        item.literal = '++';
      }
      continue;
    }
    let remaining = item.count;
    if (item.canClose) {
      while (remaining > 0 && stack.length) {
        const top = stack[stack.length - 1];
        const cost = top.mark === 'italic' ? 1 : top.mark === 'bold' ? 2 : Infinity;
        if (cost > remaining) break;
        stack.pop();
        item.actions.push({ close: top.mark });
        remaining -= cost;
      }
    }
    if (remaining > 0 && item.canOpen && remaining <= 3) {
      const opens = remaining === 1 ? ['italic'] : remaining === 2 ? ['bold'] : ['bold', 'italic'];
      for (const mark of opens) {
        const action = { open: mark, text: mark === 'bold' ? '**' : '*' };
        item.actions.push(action);
        stack.push({ mark, action });
      }
      remaining = 0;
    }
    item.literal = '*'.repeat(remaining);
  }
  // Openers never closed on this line are literal text.
  for (const { action } of stack) {
    action.unmatched = true;
  }

  // Pass 3: walk with a depth per mark, so a nested repeat of the same mark
  // (`*outer *inner* tail*`) doesn't end the outer span.
  const depth = new Map();
  const active = () => [...depth.keys()].filter((mark) => depth.get(mark) > 0);
  const chars = [];
  const pushText = (text, marks) => {
    for (const ch of text) chars.push({ ch, marks });
  };
  for (const item of items) {
    if (item.kind === 'char') pushText(item.text, active());
    else if (item.kind === 'atom') pushText(item.text, [...active(), item.mark]);
    else {
      for (const action of item.actions) {
        if (action.close) depth.set(action.close, depth.get(action.close) - 1);
      }
      pushText(item.literal, active());
      for (const action of item.actions) {
        if (!action.open) continue;
        if (action.unmatched) pushText(action.text, active());
        else depth.set(action.open, (depth.get(action.open) || 0) + 1);
      }
    }
  }
  return charsToRuns(chars);
}

/** Parse stored text into the model. Never throws; non-strings are empty. */
export function parseStaffText(value) {
  const text = typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : '';
  const paragraphs = [];
  let current = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '') {
      if (current.length) paragraphs.push(current);
      current = [];
    } else {
      current.push(parseLine(line));
    }
  }
  if (current.length) paragraphs.push(current);
  return trimEdges({ paragraphs });
}

// ---------- model helpers ----------

function sortMarks(marks) {
  return [...new Set(marks)].filter((mark) => mark in MARK_RANK).sort((a, b) => MARK_RANK[a] - MARK_RANK[b]);
}

function charsToRuns(chars) {
  const runs = [];
  for (const { ch, marks } of chars) {
    const sorted = sortMarks(marks);
    const last = runs[runs.length - 1];
    if (last && last.marks.join() === sorted.join()) last.text += ch;
    else runs.push({ text: ch, marks: sorted });
  }
  return runs;
}

const runsToChars = (runs) => runs.flatMap((run) => [...run.text].map((ch) => ({ ch, marks: [...run.marks] })));
const lineText = (runs) => runs.map((run) => run.text).join('');

function trimEdges(model) {
  const paragraphs = model.paragraphs.map((lines) => lines.map((runs) => runs.map((run) => ({ ...run }))));
  if (!paragraphs.length) return { paragraphs };
  const firstLine = paragraphs[0][0];
  while (firstLine.length && /^\s/u.test(firstLine[0].text)) {
    firstLine[0].text = firstLine[0].text.replace(/^\s+/u, '');
    if (!firstLine[0].text) firstLine.shift();
  }
  const lastParagraph = paragraphs[paragraphs.length - 1];
  const lastLine = lastParagraph[lastParagraph.length - 1];
  while (lastLine.length && /\s$/u.test(lastLine[lastLine.length - 1].text)) {
    lastLine[lastLine.length - 1].text = lastLine[lastLine.length - 1].text.replace(/\s+$/u, '');
    if (!lastLine[lastLine.length - 1].text) lastLine.pop();
  }
  return { paragraphs };
}

/**
 * Canonicalize a model into exactly what can be stored:
 * - marks outside MARKS dropped; subscript wins over superscript on one char;
 * - bold/italic/underline never start or end on whitespace;
 * - sub/sup never cover whitespace; in a word that isn't storable
 *   (SUB_SUP_WORD) only the characters subSupKeepMask rejects lose the mark;
 * - whitespace-only lines become paragraph breaks; empty paragraphs and the
 *   field's leading and trailing whitespace are removed.
 */
export function normalizeStaffModel(model) {
  const paragraphs = [];
  for (const lines of model?.paragraphs || []) {
    let current = [];
    for (const runs of lines) {
      const normalized = normalizeLine(runs || []);
      if (lineText(normalized).trim() === '') {
        if (current.length) paragraphs.push(current);
        current = [];
      } else {
        current.push(normalized);
      }
    }
    if (current.length) paragraphs.push(current);
  }
  return trimEdges({ paragraphs });
}

function normalizeLine(runs) {
  const chars = runsToChars(runs).map(({ ch, marks }) => {
    let sorted = sortMarks(marks);
    if (sorted.includes('subscript')) sorted = sorted.filter((mark) => mark !== 'superscript');
    return { ch, marks: new Set(sorted) };
  });
  const rangesOf = (mark) => {
    const ranges = [];
    let start = -1;
    chars.forEach((char, index) => {
      if (char.marks.has(mark)) {
        if (start < 0) start = index;
      } else if (start >= 0) {
        ranges.push([start, index]);
        start = -1;
      }
    });
    if (start >= 0) ranges.push([start, chars.length]);
    return ranges;
  };
  for (const mark of NESTED) {
    for (const [start, end] of rangesOf(mark)) {
      let s = start;
      let e = end;
      while (s < e && isSpace(chars[s].ch)) chars[s++].marks.delete(mark);
      while (e > s && isSpace(chars[e - 1].ch)) chars[--e].marks.delete(mark);
    }
  }
  for (const mark of ['subscript', 'superscript']) {
    for (const [start, end] of rangesOf(mark)) {
      let wordStart = -1;
      const finishWord = (wordEnd) => {
        if (wordStart < 0) return;
        const word = chars.slice(wordStart, wordEnd).map((char) => char.ch).join('');
        subSupKeepMask(word).forEach((kept, offset) => {
          if (!kept) chars[wordStart + offset].marks.delete(mark);
        });
        wordStart = -1;
      };
      for (let k = start; k < end; k += 1) {
        if (isSpace(chars[k].ch)) {
          finishWord(k);
          chars[k].marks.delete(mark);
        } else if (wordStart < 0) {
          wordStart = k;
        }
      }
      finishWord(end);
    }
  }
  return charsToRuns(chars.map(({ ch, marks }) => ({ ch, marks: [...marks] })));
}

function sameLine(a, b) {
  if (a.length !== b.length) return false;
  return a.every((run, index) => run.text === b[index].text && run.marks.join() === b[index].marks.join());
}

// ---------- serialize (model → stored text) ----------

function escapeLiteral(text, full, nextChar) {
  let out = '';
  const chars = [...text];
  chars.forEach((ch, index) => {
    const following = index + 1 < chars.length ? chars[index + 1] : nextChar;
    if (full ? SPECIAL.has(ch) : ch === '\\' && (following === undefined || SPECIAL.has(following))) out += '\\';
    out += ch;
  });
  return out;
}

// `flat` closes every star mark (and anything above it) at each run boundary
// instead of keeping shared marks open. It avoids star runs that the stack rule
// would read as closers (an opener right after a non-space while a star mark is
// open). A continuing underline below the stars stays open: closing and
// reopening it would write "++++", which reads as text.
function encodeLine(runs, full, flat) {
  let out = '';
  const stack = [];
  const delimiter = { bold: '**', italic: '*', underline: '++' };
  runs.forEach((run, index) => {
    const target = run.marks.filter((mark) => NESTED.includes(mark));
    const firstStar = stack.findIndex((mark) => mark !== 'underline');
    const firstEnding = stack.findIndex((mark) => !target.includes(mark));
    const keep = flat && firstStar >= 0 && (firstEnding < 0 || firstStar < firstEnding) ? firstStar : firstEnding;
    if (keep >= 0) {
      while (stack.length > keep) out += delimiter[stack.pop()];
    }
    // Open the mark that runs furthest first, so it nests outside the others
    // and later changes close only what ends.
    const extent = (mark) => {
      let k = index;
      while (k < runs.length && runs[k].marks.includes(mark)) k += 1;
      return k;
    };
    const opening = NESTED.filter((mark) => target.includes(mark) && !stack.includes(mark))
      .sort((a, b) => extent(b) - extent(a));
    for (const mark of opening) {
      stack.push(mark);
      out += delimiter[mark];
    }
    // A sub/sup run is stored as back-to-back atoms (`n−1` becomes `^n−^^1^`).
    // A run that is only part of a word (bold on just the sign of `-6`) may not
    // split; it is written as literal text, so the round-trip check fails and
    // reports a problem instead of storing something different.
    const atom = run.marks.includes('subscript') ? '~' : run.marks.includes('superscript') ? '^' : null;
    if (atom && SUB_SUP_WORD.test(run.text)) out += run.text.match(PIECES).map((piece) => `${atom}${piece}${atom}`).join('');
    else if (atom) out += escapeLiteral(run.text, true);
    else {
      const next = runs[index + 1];
      const nextChar = next ? (next.marks.length ? '*' : next.text[0]) : undefined;
      out += escapeLiteral(run.text, full, nextChar);
    }
  });
  while (stack.length) out += delimiter[stack.pop()];
  return out;
}

// Tried in order; the first that re-parses exactly wins. Minimal escaping and
// shared nesting read best in Dynamics, so they come first.
const ENCODINGS = [[false, false], [true, false], [false, true], [true, true]];

// Fallback when no encoding re-parses: where bold/italic/underline open or
// close at a space, lift only the marks that open or close there off that
// space, so delimiters sit next to non-spaces. Marks continuing on both sides,
// and spaces elsewhere, are untouched. Invisible for bold and italic; an
// underline that opens or closes at a space starts or ends one space later.
// With `stars`, a second pass: at every change of bold/italic/underline, bold
// and italic come off the boundary space even when they continue (they may
// have to be reopened there because of nesting). Underline is still lifted
// only where it opens or closes.
function liftBoundaryWhitespace(runs, stars = false) {
  const nested = (run) => (run ? run.marks.filter((mark) => NESTED.includes(mark)) : []);
  const changes = (a, b) => nested(a).join() !== nested(b).join();
  const out = [];
  runs.forEach((run, index) => {
    const own = nested(run);
    const before = runs[index - 1];
    const after = runs[index + 1];
    const opening = own.filter((mark) => !nested(before).includes(mark)
      || (stars && mark !== 'underline' && changes(before, run)));
    const closing = own.filter((mark) => !nested(after).includes(mark)
      || (stars && mark !== 'underline' && changes(run, after)));
    let { text } = run;
    let lead = '';
    let trail = '';
    if (opening.length) {
      [lead] = text.match(/^\s*/u);
      text = text.slice(lead.length);
    }
    if (closing.length) {
      [trail] = text.match(/\s*$/u);
      text = text.slice(0, text.length - trail.length);
    }
    if (lead) out.push({ text: lead, marks: run.marks.filter((mark) => !opening.includes(mark)) });
    if (text) out.push({ text, marks: run.marks });
    if (trail) out.push({ text: trail, marks: run.marks.filter((mark) => !closing.includes(mark)) });
  });
  return charsToRuns(runsToChars(out));
}

// Last resort: lift bold/italic/underline off every space on the line.
function unmarkNestedWhitespace(runs) {
  const chars = runsToChars(runs).map(({ ch, marks }) => ({
    ch, marks: isSpace(ch) ? marks.filter((mark) => !NESTED.includes(mark)) : marks,
  }));
  return charsToRuns(chars);
}

function encodeExactly(runs) {
  for (const [full, flat] of ENCODINGS) {
    const encoded = encodeLine(runs, full, flat);
    if (sameLine(parseLine(encoded), runs)) return encoded;
  }
  return null;
}

/**
 * Serialize a model to stored text. Returns { text, problem }: problem is null
 * when every line re-parses to the canonical model, otherwise a message and the
 * caller must not store `text`.
 */
export function serializeStaffModel(model) {
  try {
    return serializeUnchecked(model);
  } catch {
    // Never throw into an editor update: report a problem so Save is blocked.
    return { text: '', problem: 'This text couldn’t be prepared for saving. Undo the last change and try again.' };
  }
}

function serializeUnchecked(model) {
  const canonical = normalizeStaffModel(model);
  let problem = null;
  const paragraphs = canonical.paragraphs.map((lines) => lines.map((runs) => {
    let candidate = runs;
    for (const stars of [false, true]) {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const encoded = encodeExactly(candidate);
        if (encoded !== null) return encoded;
        const lifted = liftBoundaryWhitespace(candidate, stars);
        if (sameLine(lifted, candidate)) break;
        candidate = lifted;
      }
    }
    const encoded = encodeExactly(unmarkNestedWhitespace(candidate));
    if (encoded !== null) return encoded;
    problem = 'Some formatting in this text can’t be saved. Remove it and try again.';
    return encodeLine(unmarkNestedWhitespace(candidate), true, true);
  }).join('\n'));
  return { text: paragraphs.join('\n\n'), problem };
}

/** The stored form of any text: what the editor shows is what is stored. */
export function canonicalStaffText(value) {
  return serializeStaffModel(parseStaffText(value)).text;
}

/** Plain text without marks, for word counts. */
export function staffTextToPlain(value) {
  return parseStaffText(value).paragraphs
    .map((lines) => lines.map(lineText).join('\n'))
    .join('\n\n');
}

// ---------- editor adapter (Tiptap/ProseMirror JSON ↔ model) ----------

/** Model from Tiptap `editor.getJSON()`: paragraphs, hard breaks, text marks. */
export function docJsonToStaffModel(doc) {
  const paragraphs = [];
  for (const block of doc?.content || []) {
    const lines = [[]];
    for (const node of block?.content || []) {
      if (node.type === 'hardBreak') lines.push([]);
      else if (node.type === 'text' && node.text) {
        lines[lines.length - 1].push({ text: node.text, marks: sortMarks((node.marks || []).map((mark) => mark.type)) });
      }
    }
    paragraphs.push(lines);
  }
  return { paragraphs };
}

/** Tiptap document JSON for a model (editor load and reseed). */
export function staffModelToDocJson(model) {
  const content = (model?.paragraphs || []).map((lines) => {
    const nodes = [];
    lines.forEach((runs, index) => {
      if (index > 0) nodes.push({ type: 'hardBreak' });
      for (const run of runs) {
        nodes.push(run.marks.length
          ? { type: 'text', text: run.text, marks: run.marks.map((type) => ({ type })) }
          : { type: 'text', text: run.text });
      }
    });
    return nodes.length ? { type: 'paragraph', content: nodes } : { type: 'paragraph' };
  });
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}
