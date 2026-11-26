/** @jest-environment jsdom */
const { findDirectoryEntry } = require('../../scripts/lib/find-directory-entry-trial.cjs');
const { findOwnedProfileEmail } = require('../../lib/services/contact-enrichment/find-profile-ownership');
const url = 'https://school.edu/people/directory';
const check = (html, expected, parser = findDirectoryEntry) =>
  parser({ name: 'Jane Smith' }, html, url, 'school.edu', expected);
const email = 'jane.smith@school.edu';
const label = '<b>Smith, Jane</b><br><i>Professor Head of Laboratory</i><br>E-mail: ';
const anchor = '<a href="mailto:' + email + '">' + email + '</a>';
const card = '<div><h1>Jane P. Smith, MD, PhD</h1><p>Primary Department of Biology</p><ul><li>Email: <a href="mailto:j%73mith&#64;school.edu">jsmith@<b>nospam.</b>school.edu</a></li></ul></div>';
test('binds a surname-first roster entry to its own full-name address', () => {
  expect(check(label + anchor, email, findOwnedProfileEmail)).toBeNull();
  expect(check(label + anchor, email)?.ownershipProof).toBe('surname_first_roster_entry');
});
test.each([label + '<b>Smith, James</b>' + anchor, label + anchor.replace('mailto:jane', 'mailto:james'), label + anchor + label + anchor])('rejects neighboring, misleading and duplicate roster entries', html => {
  expect(check(html, email)).toBeNull();
});
test('accepts the explicit anti-spam insertion only on a named card', () => {
  expect(check(card, 'jsmith@school.edu', findOwnedProfileEmail)).toBeNull();
  expect(check(card, 'jsmith@school.edu')?.ownershipProof).toBe('named_card_antispam_link');
});
test.each([card.replace('j%73mith','jones'), card.replace('nospam.', 'office.'), card.replace('Email:', 'Assistant Email:'), card.replace('Jane P.', 'John P.')])('rejects conflicting destination, label or owner', html => {
  expect(check(html, 'jsmith@school.edu')).toBeNull();
});

test.each([
  card.replace('<ul>', '<ul><li>Administrative assistant: Julie Smith</li>'),
  card.replace('<ul>', '<ul><li>Alternate: admin@school.edu</li>'),
  card.replace('<li>Email:', '<li><div>Administrative assistant: Julie Smith</div>Email:'),
  card.replace('<ul>', 'Assistant Julie Smith<ul>'),
])('abstains on a card with other contact roles or unbound mailboxes', html => {
  expect(check(html, 'jsmith@school.edu')).toBeNull();
});

test.each([
  '<h2>Former faculty</h2>' + label + anchor,
  '<div style="display: none">' + label + anchor + '</div>',
  label.replace('<b>', '<b hidden>') + anchor,
  label + anchor + '<br/>Alternate email: jane.smith@previous.edu',
])('abstains on former, hidden and conflicting roster entries', html => {
  expect(check(html, email)).toBeNull();
});
