// Offline parser candidate. Both rules require an existing expected mailbox.
const { findOwnedProfileEmail } = require('../../lib/services/contact-enrichment/find-profile-ownership');
const { parseCandidateName } = require('../../lib/services/contact-enrichment/page-email');

function nextContent(node) {
  let next = node.nextSibling;
  while (next && (next.nodeName === 'BR' || (next.nodeType === 3 && !next.textContent.trim()))) next = next.nextSibling;
  return next;
}

function rosterLink(doc, name, email) {
  const labels = [...doc.querySelectorAll('b,strong')].filter(el => {
    const parts = el.textContent.trim().split(/,\s*/);
    return parts.length === 2 && parts.reverse().join(' ').toLowerCase() === name.tokens.join(' ');
  });
  if (labels.length !== 1 || labels[0].attributes.length || labels[0].children.length || email.split('@')[0] !== name.tokens.join('.')) return null;
  const role = nextContent(labels[0]);
  if (!['I', 'EM'].includes(role?.nodeName) || role.attributes.length || role.children.length || !/^Professor(?: of [\p{L} -]+| Head of Laboratory)?$/iu.test(role.textContent.trim())) return null;
  const label = nextContent(role);
  if (label?.nodeType !== 3 || !/^e-?mail:$/i.test(label.textContent.trim())) return null;
  const link = nextContent(label);
  if (link?.nodeName !== 'A' || link.textContent.trim().toLowerCase() !== email) return null;
  const next = nextContent(link);
  if (next && (!['B', 'STRONG'].includes(next.nodeName) || !/^[^,]+,\s*[^,]+$/.test(next.textContent.trim()))) return null;
  return link;
}

function antiSpamLink(doc, name, email) {
  const headings = doc.querySelectorAll('h1');
  if (headings.length !== 1) return null;
  const heading = headings[0];
  const full = heading.textContent.replace(/(?:,\s*(?:MD|PhD))+\s*$/i, '').trim();
  const person = parseCandidateName(full);
  if (!person || !(person.tokens.join(' ') === name.tokens.join(' ') ||
      (name.tokens.length === 2 && person.tokens.length === 3 && person.tokens[1].length === 1 &&
       person.forename === name.forename && person.surname === name.surname))) return null;
  if (email.split('@')[0] !== name.forename[0] + name.surname) return null;
  const box = heading.parentElement;
  const detail = heading.nextElementSibling;
  const list = detail?.nextElementSibling;
  if (box.children.length !== 3 || box.firstElementChild !== heading ||
      !detail?.matches('p') || detail.children.length || !/^Primary Department of [\p{L} -]+$/u.test(detail.textContent.trim()) ||
      !list?.matches('ul') || ![1, 2].includes(list.children.length)) return null;
  // A staff heading, second mailbox or free text in this contact block can
  // assign the address to a different person, even under a reviewer's heading.
  const hasLooseText = el => [...el.childNodes].some(node => node.nodeType === 3 && node.textContent.trim());
  if (hasLooseText(box) || hasLooseText(list)) return null;
  let link;
  for (const item of list.children) {
    const anchors = item.querySelectorAll('a');
    if (!item.matches('li') || anchors.length !== 1 || anchors[0].parentElement !== item) return null;
    const anchor = anchors[0];
    const label = anchor.previousElementSibling;
    const prefix = label ? label.textContent.trim() : item.firstChild?.textContent.trim();
    if (anchor !== item.lastElementChild || (label && (label.tagName !== 'SPAN' ||
        label.children.length || item.children.length !== 2)) ||
        item.textContent.trim().replace(/\s+/g, ' ') !== (prefix + ' ' + anchor.textContent.trim()).trim() &&
        item.textContent.trim().replace(/\s+/g, ' ') !== prefix + anchor.textContent.trim()) return null;
    if (prefix === 'Phone:' && /^tel:[+\d(). -]+$/i.test(anchor.getAttribute('href') || '') &&
        /^[+\d(). -]+$/.test(anchor.textContent.trim()) && !anchor.children.length) continue;
    if (prefix !== 'Email:' || link || !/^mailto:/i.test(anchor.getAttribute('href') || '')) return null;
    link = anchor;
  }
  if (!link) return null;
  if (link.childNodes.length !== 3 || link.children.length !== 1 ||
      !link.children[0].matches('b,strong') || link.children[0].textContent !== 'nospam.') return null;
  const [local, domain] = email.split('@');
  return link.firstChild.textContent.toLowerCase() === local + '@' &&
    link.lastChild.textContent.trim().toLowerCase() === domain ? link : null;
}

function findDirectoryEntry(candidate, html, url, domain, expected) {
  const email = expected?.trim().toLowerCase();
  if (!email || !/^[a-z0-9._+-]+@[a-z0-9.-]+$/.test(email) ||
      !/nospam\.|<i>\s*professor/i.test(html)) return null;
  const name = parseCandidateName(candidate.name);
  if (!name) return null;
  const doc = typeof DOMParser !== 'undefined' ? new DOMParser().parseFromString(html, 'text/html') : new (require('jsdom').JSDOM)(html).window.document;
  doc.querySelectorAll('script,style,footer,nav,template').forEach(el => el.remove());
  const staleSection = /\b(?:former|alumni|emerit(?:us|a)|memorial|in memoriam|deceased|previous members)\b/i;
  if ([...doc.querySelectorAll('h1,h2,h3,h4,h5,h6,legend,caption')].some(el => staleSection.test(el.textContent))) return null;
  const roster = rosterLink(doc, name, email);
  const link = roster || antiSpamLink(doc, name, email);
  if (!link) return null;
  const hiddenStyle = /(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\D|$))/i;
  for (let el = link; el; el = el.parentElement) {
    if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true' || hiddenStyle.test(el.getAttribute('style') || '') || /(?:^|\s)(?:hidden|d-none|invisible)(?:\s|$)/i.test(el.className || '')) return null;
  }
  const targets = [...doc.querySelectorAll('a[href^="mailto:" i]')].filter(el => {
    try { return decodeURIComponent(el.getAttribute('href').slice(7)).toLowerCase() === email; }
    catch { return false; }
  });
  if (targets.length !== 1 || targets[0] !== link) return null;
  // Express the locally bound name/email in the format the existing verifier
  // understands, retaining the rest of the page and its negative evidence.
  link.before(doc.createTextNode(' ' + name.tokens.join(' ') + ' Email: '));
  link.setAttribute('href', 'mailto:' + email);
  link.textContent = email;
  const proof = findOwnedProfileEmail(candidate, doc.documentElement.outerHTML, url, domain, email);
  return proof && { ...proof, ownershipProof: roster ? 'surname_first_roster_entry' : 'named_card_antispam_link' };
}
module.exports = { findDirectoryEntry };
