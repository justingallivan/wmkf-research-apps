import {
  SUB_SUP_PENDING,
  SUB_SUP_WORD,
  canonicalStaffText,
  docJsonToStaffModel,
  normalizeStaffModel,
  parseStaffText,
  serializeStaffModel,
  staffModelToDocJson,
  staffTextToPlain,
} from '../../shared/utils/staff-text';

// Flatten a parsed field to [text, marks] pairs per line, for compact asserts.
const runsOf = (value) => parseStaffText(value).paragraphs.map((lines) => lines.map((runs) => runs.map((run) => [run.text, run.marks.join('+')])));
const oneLine = (value) => runsOf(value)[0][0];
const model = (...lines) => ({ paragraphs: [lines.map((runs) => runs.map(([text, marks = []]) => ({ text, marks })))] });
const store = (m) => serializeStaffModel(m);

describe('parse: the five marks', () => {
  test.each([
    ['**bold** text', [['bold', 'bold'], [' text', '']]],
    ['an *italic* word', [['an ', ''], ['italic', 'italic'], [' word', '']]],
    ['++under++', [['under', 'underline']]],
    ['H~2~O', [['H', ''], ['2', 'subscript'], ['O', '']]],
    ['^3^He', [['3', 'superscript'], ['He', '']]],
    ['Ca^2+^ and 10^-6^ and cm^\u22121^', [['Ca', ''], ['2+', 'superscript'], [' and 10', ''], ['-6', 'superscript'], [' and cm', ''], ['\u22121', 'superscript']]],
    ['^14^C and ~\u03b1~ (Greek)', [['14', 'superscript'], ['C and ', ''], ['\u03b1', 'subscript'], [' (Greek)', '']]],
    ['***both***', [['both', 'bold+italic']]],
  ])('%s', (input, expected) => {
    expect(oneLine(input)).toEqual(expected);
  });

  test('marks nest, and a sub/sup atom keeps the surrounding marks', () => {
    expect(oneLine('**++H~2~O++**')).toEqual([['H', 'bold+underline'], ['2', 'bold+underline+subscript'], ['O', 'bold+underline']]);
  });
});

describe('parse: ordinary text reads as written', () => {
  test.each([
    'about ~50,000 years and ~2 million',
    'x^2+y^2 and n^(1/2)^',
    'C++ and a + b and +++',
    'a * b * c',
    '~ spaced ~ and ^ spaced ^',
    '- not a list',
    '1. not a list',
    '# not a heading',
    '> not a quote',
    'the <control> element & <b>bold</b>',
    'C:\\Users\\path and \\n',
    '*unclosed italic',
    '**unclosed bold and ++unclosed underline',
  ])('%s', (input) => {
    expect(oneLine(input)).toEqual([[input, '']]);
  });

  test('backslash escapes only the five special characters', () => {
    expect(oneLine('\\*not italic\\* and \\~a\\~ and \\\\')).toEqual([['*not italic* and ~a~ and \\', '']]);
  });
});

describe('parse: star-run stack rule', () => {
  test('bold then italic', () => expect(oneLine('**A***B*')).toEqual([['A', 'bold'], ['B', 'italic']]));
  test('italic then bold', () => expect(oneLine('*A***B**')).toEqual([['A', 'italic'], ['B', 'bold']]));
  test('bold italic', () => expect(oneLine('***AB***')).toEqual([['AB', 'bold+italic']]));
  test('a mark never crosses a line break', () => {
    expect(runsOf('*open\nclose*')).toEqual([[[['*open', '']], [['close*', '']]]]);
  });
  test('crossing marks: the unmatched opener is literal', () => {
    expect(oneLine('*a **b** c')).toEqual([['*a ', ''], ['b', 'bold'], [' c', '']]);
  });
});

describe('parse: paragraphs and lines', () => {
  test('blank lines separate paragraphs; single newlines are line breaks', () => {
    expect(runsOf('one\ntwo\n\n\n  \nthree')).toEqual([[[['one', '']], [['two', '']]], [[['three', '']]]]);
  });
  test('CRLF is a newline, and the field is trimmed', () => {
    expect(runsOf('\r\n  hi\r\nthere  \r\n')).toEqual([[[['hi', '']], [['there', '']]]]);
  });
  test('empty and non-string values are empty', () => {
    expect(parseStaffText('').paragraphs).toEqual([]);
    expect(parseStaffText(null).paragraphs).toEqual([]);
  });
});

describe('serialize', () => {
  test('canonical plain prose survives a parse and save unchanged', () => {
    for (const text of [
      'Plain prose, with commas; and colons: fine.',
      'Line one\nline two  \n  indented line',
      'Para one\n\nPara two',
      'about ~50,000 years and ~2 million; x^2+y^2; C++',
      'C:\\Users\\path',
      '*Drosophila* in H~2~O with ^3^He',
    ]) {
      expect(canonicalStaffText(text)).toBe(text);
    }
  });

  test('three or more newlines become one paragraph break', () => {
    expect(canonicalStaffText('a\n\n\n\nb')).toBe('a\n\nb');
  });

  test('marked edge whitespace moves outside the mark', () => {
    expect(store(model([['alpha ', ['italic']], ['beta']])).text).toBe('*alpha* beta');
    expect(store(model([[' bold', ['bold']], [' x', ['underline']]])).text).toBe('**bold** ++x++');
  });

  test('sub/sup never covers whitespace or unstorable words', () => {
    expect(store(model([['x'], ['2 mol', ['subscript']]])).text).toBe('x~2~ ~mol~');
    // Only the slash can't be superscript; 1 and 2 keep it.
    expect(store(model([['x'], ['1/2', ['superscript']]])).text).toBe('x^1^/^2^');
    expect(store(model([['x'], ['(1)', ['superscript']]])).text).toBe('x(^1^)');
    // Back-to-back atoms make one word: n−1 stores as two atoms and reloads whole.
    expect(store(model([['10'], ['n\u22121', ['superscript']]])).text).toBe('10^n\u2212^^1^');
    expect(oneLine('10^n\u2212^^1^')).toEqual([['10', ''], ['n\u22121', 'superscript']]);
    expect(store(model([['10'], ['-6', ['superscript']]])).text).toBe('10^-6^');
  });

  test('literal delimiters are escaped only when needed', () => {
    expect(store(model([['~a~ typed literally']])).text).toBe('\\~a\\~ typed literally');
    expect(store(model([['*'], ['x', ['italic']]])).text).toBe('\\**x*');
    expect(store(model([['a\\'], ['b', ['bold']]])).text).toBe('a\\\\**b**');
  });

  test('overlapping marks split into nested segments', () => {
    const result = store(model([['A', ['bold']], ['B', ['bold', 'italic']], ['C', ['italic']]]));
    expect(result.problem).toBeNull();
    expect(oneLine(result.text)).toEqual([['A', 'bold'], ['B', 'bold+italic'], ['C', 'italic']]);
  });

  test('double line breaks inside a paragraph become a paragraph break; edges trimmed', () => {
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'hardBreak' }, { type: 'text', text: 'one' }, { type: 'hardBreak' }, { type: 'hardBreak' },
      { type: 'text', text: 'two' }, { type: 'hardBreak' },
    ] }, { type: 'paragraph' }] };
    expect(store(docJsonToStaffModel(doc)).text).toBe('one\n\ntwo');
  });

  // Round trip: every model the editor can produce stores and reloads exactly.
  const cases = [
    model([['A', ['bold']], ['B', ['italic']]]),
    model([['A', ['italic']], ['B', ['bold']]]),
    model([['AB', ['bold', 'italic']]]),
    model([['x', ['underline']], ['+y']]),
    model([['C++', ['bold']], [' and ~1~ ^2^ \\ *']]),
    model([['H'], ['2', ['subscript', 'bold']], ['3', ['subscript']], ['O', ['bold']]]),
    model([['a*b', ['italic']], ['*', []]]),
    model([['end\\', ['italic']]]),
    model([['++', ['underline']]]),
    model([['first line', ['bold']]], [['second', ['underline', 'italic']]]),
  ];
  test.each(cases.map((c, i) => [i, c]))('round trip %i', (_i, m) => {
    const { text, problem } = store(m);
    expect(problem).toBeNull();
    expect(parseStaffText(text)).toEqual(normalizeStaffModel(m));
    expect(canonicalStaffText(text)).toBe(text);
  });
});

describe('editor adapter and plain text', () => {
  test('doc JSON round-trips through the model', () => {
    const parsed = parseStaffText('**B** *i*\n++u++ H~2~O\n\nnext');
    expect(docJsonToStaffModel(staffModelToDocJson(parsed))).toEqual(parsed);
  });

  test('an empty model is one empty paragraph for the editor', () => {
    expect(staffModelToDocJson(parseStaffText(''))).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
  });

  test('plain text drops the marks, for word counts', () => {
    expect(staffTextToPlain('**Two** *words*\n\nH~2~O')).toBe('Two words\n\nH2O');
  });
});

describe('serialize: randomized round trip', () => {
  // Deterministic generator: any editor state must store and reload exactly.
  let seed = 20261130;
  const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = (items) => items[Math.floor(random() * items.length)];
  const ALPHABET = ['a', 'B', '2', ' ', '*', '+', '~', '^', '\\', '-', 'α', '(', ',', '<'];
  const MARK_SETS = [[], [], ['bold'], ['italic'], ['underline'], ['subscript'], ['superscript'],
    ['bold', 'italic'], ['italic', 'underline'], ['bold', 'subscript'], ['bold', 'italic', 'underline']];

  test('5,000 generated documents', () => {
    let lifted = 0;
    let blocked = 0;
    for (let n = 0; n < 5000; n += 1) {
      const paragraphs = Array.from({ length: 1 + Math.floor(random() * 2) }, () => (
        Array.from({ length: 1 + Math.floor(random() * 2) }, () => (
          Array.from({ length: 1 + Math.floor(random() * 5) }, () => ({
            text: Array.from({ length: 1 + Math.floor(random() * 4) }, () => pick(ALPHABET)).join(''),
            marks: pick(MARK_SETS),
          }))
        ))
      ));
      const generated = { paragraphs };
      const { text, problem } = serializeStaffModel(generated);
      // By design, a sub/sup word split by a bold/italic/underline change into a
      // piece that can't stand alone (bold on just a sign) blocks Save.
      const splitSign = normalizeStaffModel(generated).paragraphs.flat(2)
        .some((run) => (run.marks.includes('subscript') || run.marks.includes('superscript')) && !SUB_SUP_WORD.test(run.text));
      if (splitSign) {
        expect(problem).not.toBeNull();
        blocked += 1;
        continue;
      }
      expect({ n, problem }).toEqual({ n, problem: null });
      // Usually the model reloads exactly; the last-resort encoding may lift
      // bold/italic/underline off spaces. Either way, what reloads is stable.
      const reloaded = parseStaffText(text);
      expect(parseStaffText(serializeStaffModel(reloaded).text)).toEqual(reloaded);
      if (JSON.stringify(reloaded) !== JSON.stringify(normalizeStaffModel(generated))) lifted += 1;
    }
    // These documents are dense with delimiters and overlapping marks; ~1.7%
    // need the last resort today. The cap catches an encoder regression.
    expect(lifted).toBeLessThan(150);
    expect(blocked).toBeLessThan(50);
  });
});

describe('review fixes (Codex, 2026-11-30)', () => {
  test('Claude’s draft with adjacent atoms keeps its exponent when copied', () => {
    expect(canonicalStaffText('10^n^^\u22121^')).toBe('10^n\u2212^^1^');
    expect(staffTextToPlain(canonicalStaffText('10^n^^\u22121^'))).toBe('10n\u22121');
    expect(oneLine(canonicalStaffText('10^n^^\u22121^'))).toEqual([['10', ''], ['n\u22121', 'superscript']]);
  });

  test('a nested repeat of the same mark does not end the outer span', () => {
    expect(oneLine('*outer *inner* tail*')).toEqual([['outer inner tail', 'italic']]);
    expect(oneLine('**a **b** c**')).toEqual([['a b c', 'bold']]);
    expect(oneLine('++a ++b++ c++')).toEqual([['a b c', 'underline']]);
  });

  test('the boundary fallback leaves unrelated underlining on the line alone', () => {
    const line = [
      ['earlier words', ['underline']], [' then '],
      ['alpha ', ['bold']], ['beta', ['bold', 'italic']], [' gamma', ['italic']],
    ];
    const { text, problem } = store(model(line));
    expect(problem).toBeNull();
    expect(text.startsWith('++earlier words++')).toBe(true);
    expect(oneLine(text)[0]).toEqual(['earlier words', 'underline']);
  });
});

describe('review fixes, second pass (Codex, 2026-11-30)', () => {
  test('bold on just the sign of an exponent reports a problem instead of throwing', () => {
    const result = store(model([['10'], ['-', ['superscript', 'bold']], ['6', ['superscript']]]));
    expect(result.problem).not.toBeNull();
  });

  test('sub/sup word checks are linear on long near-misses', () => {
    const nearMiss = `${'a1'.repeat(25000)}/`;
    const started = Date.now();
    expect(SUB_SUP_WORD.test(nearMiss)).toBe(false);
    expect(SUB_SUP_PENDING.test(nearMiss)).toBe(false);
    expect(Date.now() - started).toBeLessThan(200);
    expect(SUB_SUP_WORD.test('n\u22121')).toBe(true);
    expect(SUB_SUP_WORD.test('2+-3')).toBe(true);
    expect(SUB_SUP_WORD.test('a+-+b')).toBe(false);
    expect(SUB_SUP_PENDING.test('-')).toBe(true);
    expect(SUB_SUP_PENDING.test('n\u2212')).toBe(true);
  });

  test('a crossing later on the line keeps underline on an earlier phrase with an italic change', () => {
    const line = [
      ['first', ['underline', 'italic']], [' words', ['underline']], [' then '],
      ['alpha ', ['bold']], ['beta', ['bold', 'italic']], [' gamma', ['italic']],
    ];
    const { text, problem } = store(model(line));
    expect(problem).toBeNull();
    expect(oneLine(text).slice(0, 2)).toEqual([['first', 'italic+underline'], [' words', 'underline']]);
  });
});

describe('punctuation in sub/sup (advisor check, 2026-11-30)', () => {
  test('citations, ranges and decimal exponents are storable atoms', () => {
    expect(oneLine('protein^1,2^ and^3–5^ and 10^1.5^')).toEqual([
      ['protein', ''], ['1,2', 'superscript'], [' and', ''], ['3\u20135', 'superscript'], [' and 10', ''], ['1.5', 'superscript'],
    ]);
  });
  test('a trailing period or comma leaves the exponent superscript', () => {
    expect(store(model([['10'], ['6.', ['superscript']]])).text).toBe('10^6^.');
    expect(store(model([['ref'], ['1,', ['superscript']]])).text).toBe('ref^1^,');
  });
  test('ordinary text with commas and periods still reads as written', () => {
    for (const text of ['about ~50,000 years and ~2 million', 'x^2+y^2', 'a ~ 1.5 ~ b', 'the ^ caret ^ sign']) {
      expect(oneLine(text)).toEqual([[text, '']]);
    }
  });
});

describe('stored text: randomized first edit', () => {
  // Every existing value and Connor's AI text arrive as strings; the first
  // keystroke re-serializes the whole field from the parsed model.
  let seed = 3011;
  const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const CHARS = ['a', 'B', '2', ' ', ' ', '*', '*', '+', '~', '^', '\\', '-', 'α', ',', '.', '\n', '<', '(', '_', '#'];

  test('5,000 generated strings re-serialize without changing what they show', () => {
    let changed = 0;
    let blocked = 0;
    for (let n = 0; n < 5000; n += 1) {
      const text = Array.from({ length: 1 + Math.floor(random() * 24) }, () => CHARS[Math.floor(random() * CHARS.length)]).join('');
      const parsed = parseStaffText(text);
      const result = serializeStaffModel(parsed);
      const splitSign = parsed.paragraphs.flat(2)
        .some((run) => (run.marks.includes('subscript') || run.marks.includes('superscript')) && !SUB_SUP_WORD.test(run.text));
      if (splitSign) {
        expect(result.problem).not.toBeNull();
        blocked += 1;
        continue;
      }
      expect({ n, text, problem: result.problem }).toEqual({ n, text, problem: null });
      const reloaded = parseStaffText(result.text);
      if (JSON.stringify(reloaded) !== JSON.stringify(normalizeStaffModel(parsed))) changed += 1;
      expect(parseStaffText(serializeStaffModel(reloaded).text)).toEqual(reloaded);
    }
    expect(changed).toBeLessThan(50);
    expect(blocked).toBeLessThan(25);
  });
});

