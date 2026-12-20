/**
 * Pure pieces of advisor emails (docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md):
 * the rendered HTML, its hashes, and the per-proposal send status. No I/O.
 */
import crypto from 'node:crypto';
import { renderPlainTextEmailHtml } from '../../external/plain-text-email-html.js';

const P_STYLE = 'margin:0 0 12px;font-family:Arial,sans-serif;font-size:15px;line-height:22px;color:#1a1a1a;';
const H_STYLE = 'margin:18px 0 8px;font-family:Arial,sans-serif;font-size:15px;line-height:22px;font-weight:bold;color:#1a1a1a;';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeHttpsUrl(value) {
  try {
    const parsed = new URL(String(value || ''));
    return parsed.protocol === 'https:' && parsed.hostname ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function renderEntry(item) {
  if (item.url === undefined) {
    return `<p style="${P_STYLE}">${escapeHtml(item.requestNumber)}: ${escapeHtml(item.title)}<br>`
      + `${escapeHtml(item.institution || 'Institution not recorded')}</p>`;
  }
  const url = safeHttpsUrl(item.url);
  if (!url) throw new Error('An advisor link is not a valid https URL.');
  const label = `${item.requestNumber}: ${item.title}`;
  return `<p style="${P_STYLE}"><a href="${escapeHtml(url)}">${escapeHtml(label)}</a><br>`
    + `${escapeHtml(item.institution || 'Institution not recorded')}</p>`;
}

/**
 * The email body: her message, the proposal block, then the sender's
 * signature. New proposals come first; with no earlier ones the block has a
 * single "Proposals" heading. Every label is escaped; anchors are https only.
 *
 * @param {{ message: string, newItems: Array<{requestNumber: string, title: string, institution: string|null, url?: string}>,
 *   earlierItems: Array<object>, feedbackUrl?: string, signature: string }} input
 */
export function renderAdvisorEmailHtml({ message, newItems, earlierItems, signature, feedbackUrl }) {
  const parts = [];
  if (String(message || '').trim()) parts.push(renderPlainTextEmailHtml(message));
  if (feedbackUrl !== undefined) {
    const url = safeHttpsUrl(feedbackUrl);
    if (!url) throw new Error('Invalid feedback link.');
    parts.push(`<p style="${H_STYLE}"><a href="${escapeHtml(url)}">View proposals for feedback</a></p>`);
  }
  if (newItems.length) {
    parts.push(`<p style="${H_STYLE}">${earlierItems.length ? 'New proposals' : 'Proposals'}</p>`);
    parts.push(...newItems.map(renderEntry));
  }
  if (earlierItems.length) {
    parts.push(`<p style="${H_STYLE}">Proposals sent earlier, for reference</p>`);
    parts.push(...earlierItems.map(renderEntry));
  }
  if (String(signature || '').trim()) parts.push(renderPlainTextEmailHtml(signature));
  return parts.join('\n');
}

export function sha256(text) {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
}

/** Hash over everything the CSO confirmed: body, sender, recipient, subject and item set. */
export function computePreviewHash({ html, fromEmail, recipientEmail, subject, items }) {
  return sha256(JSON.stringify([
    html, fromEmail, recipientEmail, subject,
    items.map((item) => [String(item.linkId).toLowerCase(), item.section]),
  ]));
}

/**
 * Send status of one ticked proposal for one advisor in one kind, from the
 * live links of that advisor and request (listCycleSendState).
 * - `sent`: a live link made for this same pick was in a confirmed email and
 *   reaches the current Board date.
 * - `no_record`: a live link for this pick exists but no prepared email ever
 *   contained it (made by Copy email before the in-app send).
 * - `new`: otherwise (never sent; re-ticked; switched off or replaced; or the
 *   Board meeting moved past the link's end).
 *
 * @param {{ pickedAt: Date|string|null, links: Array<object>, expiresAt: Date|null }} input
 * @returns {{ status: 'sent'|'no_record'|'new', sentAt: string|null }}
 */
export function proposalSendStatus({ pickedAt, links, expiresAt }) {
  const pickMs = pickedAt ? new Date(pickedAt).getTime() : NaN;
  const samePick = links.filter((link) => link.pick_live === true
    && new Date(link.picked_at).getTime() === pickMs);
  const reaches = (link) => !expiresAt || new Date(link.expires_at).getTime() >= expiresAt.getTime();
  const sent = samePick.filter((link) => link.last_sent_at && reaches(link));
  if (sent.length) {
    const latest = sent.map((link) => new Date(link.last_sent_at).getTime()).sort((a, b) => b - a)[0];
    return { status: 'sent', sentAt: new Date(latest).toISOString() };
  }
  if (samePick.some((link) => !link.last_sent_at && link.has_items === false)) return { status: 'no_record', sentAt: null };
  return { status: 'new', sentAt: null };
}
