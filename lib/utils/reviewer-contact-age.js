// A date is evidence about the selected mailbox. Keep the binding when a card
// is edited or its primary email is replaced during reconciliation.
const { normalizeAddress } = require('./reviewer-address-trust');

function contactEvidenceAge(candidate, selected, now = new Date()) {
  const email = normalizeAddress(selected);
  if (!email) return null;
  const ce = candidate?.contactEnrichment || {};
  const recent = new Date(now);
  recent.setUTCFullYear(recent.getUTCFullYear() - 1);
  const receipts = [candidate.contactOnlyVerification, ce.dataverseContactEvidence?.staffMailboxVerification];
  if (candidate.addressTrustReceipt?.personConfirmed) receipts.push(candidate.addressTrustReceipt);
  if (receipts.some(r => normalizeAddress(r?.email) === email
      && Date.parse(r.attestedAt) >= recent.getTime() && Date.parse(r.attestedAt) <= now.getTime())) return null;

  const evidence = ce.mailboxDateEvidence;
  let date, label;
  if (normalizeAddress(evidence?.email) === email) {
    date = evidence.date;
    label = evidence.label;
  } else if (normalizeAddress(ce.email) === email && ['pubmed', 'scholarly_multi', 'scholarly_single'].includes(ce.emailSource)
      && Number.isInteger(ce.emailYear)) {
    date = String(ce.emailYear);
    label = 'Publication from ' + date;
  }
  if (!label || !/^\d{4}(-\d\d-\d\d)?$/.test(date)) return null;
  // When only the year is known, wait until the whole year is five years old.
  const dated = Date.parse(date.length === 4 ? date+'-12-31' : date);
  const cutoff = new Date(now);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 5);
  return dated <= cutoff.getTime() ? {email, label} : null;
}

function confirmContactEvidenceAge(candidate, email) {
  const warning = contactEvidenceAge(candidate, email);
  if (!warning) return true;
  return window.confirm(`Check address before inviting\n\n${candidate.name}: ${warning.email}\n${warning.label}\n\nThe source is at least five years old. Use this address?`);
}

module.exports = { contactEvidenceAge, confirmContactEvidenceAge };
