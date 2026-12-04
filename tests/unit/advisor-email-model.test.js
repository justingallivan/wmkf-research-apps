/** @jest-environment node */
import {
  renderAdvisorEmailHtml, computePreviewHash, proposalSendStatus, sha256,
} from '../../lib/services/proposal-lists/advisor-email-model';
import {
  validateAdvisorEmailTemplate, resolveAdvisorEmailTemplate, ADVISOR_EMAIL_SEED,
} from '../../shared/config/advisorEmail';

const item = (n, extra = {}) => ({ requestNumber: String(n), title: `Title ${n}`, institution: `Inst ${n}`, url: `https://staff.example.org/api/external/advisor-proposal/tok${n}`, ...extra });

describe('advisor email template', () => {
  test('the seed is valid and resolves the name', () => {
    expect(validateAdvisorEmailTemplate(ADVISOR_EMAIL_SEED).valid).toBe(true);
    const resolved = resolveAdvisorEmailTemplate(ADVISOR_EMAIL_SEED, 'Ada Lovelace');
    expect(resolved.value.body.startsWith('Dear Ada Lovelace,')).toBe(true);
  });
  test('refuses unknown placeholders, stray braces, a multi-line or empty subject, extra keys', () => {
    expect(validateAdvisorEmailTemplate({ subject: 'Hi {{date}}', body: '' }).errors).toContain('placeholder:subject');
    expect(validateAdvisorEmailTemplate({ subject: 'Hi', body: '{{{name}}}' }).errors).toContain('placeholder:body');
    expect(validateAdvisorEmailTemplate({ subject: 'a\nb', body: '' }).errors).toContain('subject');
    expect(validateAdvisorEmailTemplate({ subject: ' ', body: '' }).errors).toContain('subject');
    expect(validateAdvisorEmailTemplate({ subject: 'Hi', body: '', extra: 1 }).valid).toBe(false);
  });
  test('a name with a line break cannot break the subject', () => {
    const resolved = resolveAdvisorEmailTemplate({ subject: 'For {{name}}', body: '' }, 'Ada\nBcc: x');
    expect(resolved.valid).toBe(true);
    expect(resolved.value.subject).toBe('For Ada Bcc: x');
  });
});

describe('renderAdvisorEmailHtml', () => {
  test('first email: one "Proposals" heading, institution shown, signature last', () => {
    const html = renderAdvisorEmailHtml({ message: 'Dear Ada,', newItems: [item(1), item(2, { institution: null })], earlierItems: [], signature: 'Jean\nW. M. Keck Foundation' });
    expect(html).toContain('>Proposals</p>');
    expect(html).not.toContain('New proposals');
    expect(html).toContain('Inst 1');
    expect(html).toContain('Institution not recorded');
    expect(html.indexOf('Dear Ada')).toBeLessThan(html.indexOf('1: Title 1'));
    expect(html.indexOf('Title 2')).toBeLessThan(html.indexOf('W. M. Keck Foundation'));
  });
  test('follow-up: new on top, earlier below for reference', () => {
    const html = renderAdvisorEmailHtml({ message: 'Hi', newItems: [item(3)], earlierItems: [item(1)], signature: '' });
    expect(html.indexOf('New proposals')).toBeLessThan(html.indexOf('Title 3'));
    expect(html.indexOf('Title 3')).toBeLessThan(html.indexOf('Proposals sent earlier, for reference'));
    expect(html.indexOf('Proposals sent earlier')).toBeLessThan(html.indexOf('Title 1'));
  });
  test('labels are escaped and a non-https link is refused', () => {
    const html = renderAdvisorEmailHtml({ message: '<b>x</b>', newItems: [item(1, { title: '<script>a</script>' })], earlierItems: [], signature: '' });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>x</b>');
    expect(() => renderAdvisorEmailHtml({ message: '', newItems: [item(1, { url: 'javascript:alert(1)' })], earlierItems: [], signature: '' })).toThrow();
  });
});

describe('hashes', () => {
  test('the preview hash changes with body, sender, recipient, subject, items or section', () => {
    const base = { html: '<p>x</p>', fromEmail: 'cso@wmkeck.org', recipientEmail: 'ada@example.org', subject: 'S', items: [{ linkId: 'A', section: 'new' }] };
    const h = computePreviewHash(base);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(computePreviewHash({ ...base, items: [{ linkId: 'a', section: 'new' }] })).toBe(h); // case-insensitive id
    for (const change of [{ html: '<p>y</p>' }, { fromEmail: 'x@wmkeck.org' }, { recipientEmail: 'b@example.org' }, { subject: 'T' },
      { items: [{ linkId: 'A', section: 'earlier' }] }, { items: [{ linkId: 'B', section: 'new' }] }]) {
      expect(computePreviewHash({ ...base, ...change })).not.toBe(h);
    }
    expect(sha256('<p>x</p>')).toBe(sha256('<p>x</p>'));
  });
});

describe('proposalSendStatus', () => {
  const picked = new Date('2026-12-01T10:00:00Z');
  const board = new Date('2027-01-10T08:00:00Z');
  const link = (extra = {}) => ({ pick_live: true, picked_at: picked, expires_at: board, last_sent_at: null, has_items: true, ...extra });
  test('sent when a live link for this pick was in a confirmed email and reaches the Board date', () => {
    expect(proposalSendStatus({ pickedAt: picked, links: [link({ last_sent_at: new Date('2026-12-02T00:00:00Z') })], expiresAt: board }))
      .toEqual({ status: 'sent', sentAt: '2026-12-02T00:00:00.000Z' });
  });
  test('new when never sent, re-ticked, or the Board meeting moved past the link', () => {
    expect(proposalSendStatus({ pickedAt: picked, links: [], expiresAt: board }).status).toBe('new');
    expect(proposalSendStatus({ pickedAt: new Date('2026-12-03T00:00:00Z'), links: [link({ last_sent_at: picked })], expiresAt: board }).status).toBe('new');
    expect(proposalSendStatus({ pickedAt: picked, links: [link({ last_sent_at: picked, pick_live: false })], expiresAt: board }).status).toBe('new');
    expect(proposalSendStatus({ pickedAt: picked, links: [link({ last_sent_at: picked })], expiresAt: new Date('2027-02-01T08:00:00Z') }).status).toBe('new');
  });
  test('no recorded send for a live link no email ever contained (old Copy email)', () => {
    expect(proposalSendStatus({ pickedAt: picked, links: [link({ has_items: false })], expiresAt: board }).status).toBe('no_record');
    // Prepared in the new flow but not sent is simply new.
    expect(proposalSendStatus({ pickedAt: picked, links: [link({ has_items: true })], expiresAt: board }).status).toBe('new');
  });
});
