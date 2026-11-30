const {contactEvidenceAge} = require('../../lib/utils/reviewer-contact-age');
const {mailboxDate} = require('../../lib/services/contact-enrichment/mailbox-date');
const {pruneCandidateForRoster} = require('../../shared/utils/reviewer-roster-projection');
const email = 'lev@stanford.edu';
const now = new Date('2026-11-29T12:00:00Z');
const ce = {email, mailboxDateEvidence:mailboxDate({url:'https://example.edu/course?sem=fall2021', text:'Last Updated: Mar 18, 2026'}, email)};
const row = {name:'Benjamin Lev',contactEnrichment:ce};

test('course vintage survives a newer page edit and the roster round trip', () => {
  const stored = pruneCandidateForRoster(row);
  expect(contactEvidenceAge(stored,email,now)?.label).toMatch(/fall 2021/i);
  expect(contactEvidenceAge(stored,'other@stanford.edu',now)).toBeNull();
});
test('only a recent staff receipt bound to the chosen mailbox suppresses the warning', () => {
  const receipt = {email:email.toUpperCase(),attestedAt:'2026-08-01T00:00:00Z',personConfirmed:true};
  const check = delta => contactEvidenceAge({...row,addressTrustReceipt:{...receipt,...delta}},email,now);
  expect(check({})).toBeNull();
  for(const delta of [{email:'other@stanford.edu'},{attestedAt:'2019-01-01T00:00:00Z'},{personConfirmed:false},{attestedAt:'2027-01-01T00:00:00Z'}]) expect(check(delta)).toBeTruthy();
});
test('five-year anniversary is inclusive; check dates, tenure and footers do not date a mailbox', () => {
  const dated = {contactEnrichment:{mailboxDateEvidence:{email,date:'2021-11-29',label:'Profile reviewed Nov 29, 2021'}}};
  expect(contactEvidenceAge(dated,email,now)).toBeTruthy();
  expect(contactEvidenceAge(dated,email,new Date('2026-11-28'))).toBeNull();
  expect(mailboxDate({text:'Joined in 1999. Copyright 2007.',lastModified:'2005-01-01'},email)).toBeNull();
});
