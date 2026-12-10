const { classifyUnderlines, outputStrings } = require('../../scripts/probe-personnel-underline.cjs');

describe('probe-personnel-underline classifier', () => {
  test('a full name at first mention counts as full', () => {
    expect(classifyUnderlines('<p><u>Ada Lovelace</u>, professor of mathematics. Lovelace will lead.</p>'))
      .toEqual({ full: 1, split: 0, single: 0 });
  });

  test('a surname underlined after a capitalised first name counts as split', () => {
    const html = '<p>Ada <u>Lovelace</u>, professor. Co-PI Charles <u>Babbage</u>, engineer.</p>';
    expect(classifyUnderlines(html)).toEqual({ full: 0, split: 2, single: 0 });
  });

  test('a hyphenated surname after a first name is split', () => {
    expect(classifyUnderlines('<p>Co-PI Maria <u>Garcia-Lopez</u> joins.</p>'))
      .toEqual({ full: 0, split: 1, single: 0 });
  });

  test('a one-word underline at the start or after lower case is other', () => {
    expect(classifyUnderlines('<p><u>Lovelace</u> leads; the <u>team</u> helps.</p>'))
      .toEqual({ full: 0, split: 0, single: 2 });
  });

  test('empty or missing text has no underlines', () => {
    expect(classifyUnderlines(null)).toEqual({ full: 0, split: 0, single: 0 });
    expect(classifyUnderlines('<p>No names.</p>')).toEqual({ full: 0, split: 0, single: 0 });
  });

  test('outputStrings walks JSON and falls back to the raw text', () => {
    expect(outputStrings('{"personnel":"<p>x</p>","n":1,"a":["y"]}')).toEqual(['<p>x</p>', 'y']);
    expect(outputStrings('<p>raw</p>')).toEqual(['<p>raw</p>']);
    expect(outputStrings(null)).toEqual([]);
  });
});
