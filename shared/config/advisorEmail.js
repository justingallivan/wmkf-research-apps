/**
 * Advisor email wording (docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md).
 * The CSO's subject and message only; the proposal list and signature are
 * added by the server. One placeholder, {{name}}, the advisor's name.
 */
export const ADVISOR_EMAIL_SUBJECT_LIMIT = 500;
export const ADVISOR_EMAIL_MESSAGE_LIMIT = 20000;

/** Built-in wording, used until the CSO saves her own or a shared default exists. */
export const ADVISOR_EMAIL_SEED = Object.freeze({
  subject: 'Proposals for your review from the W. M. Keck Foundation',
  body: 'Dear {{name}},\n\n'
    + 'Program staff recommended that you look at the proposals below. Each link opens one proposal and needs no login. '
    + 'The links work until the Board meeting. Please do not forward them.',
});

export function validateAdvisorEmailTemplate(template) {
  const errors = [];
  if (!template || typeof template !== 'object' || Array.isArray(template)
    || Object.keys(template).some((key) => !['subject', 'body'].includes(key))) return { valid: false, errors: ['template'] };
  const { subject, body } = template;
  if (typeof subject !== 'string' || !subject.trim() || /[\r\n]/.test(subject) || subject.length > ADVISOR_EMAIL_SUBJECT_LIMIT) errors.push('subject');
  if (typeof body !== 'string' || body.length > ADVISOR_EMAIL_MESSAGE_LIMIT) errors.push('body');
  for (const [field, value] of Object.entries({ subject, body })) {
    if (typeof value !== 'string') continue;
    // Whole, exactly double-braced tokens only (as in agendaEmail.js).
    const remainder = value.replace(/(?<!\{)\{\{name\}\}(?!\})/g, '');
    if (remainder.includes('{{') || remainder.includes('}}')) errors.push(`placeholder:${field}`);
  }
  return { valid: errors.length === 0, errors, value: { subject, body } };
}

/** Replace {{name}} and trim; the result is checked again (a long name could overflow). */
export function resolveAdvisorEmailTemplate(template, advisorName) {
  const checked = validateAdvisorEmailTemplate(template);
  if (!checked.valid) return checked;
  const name = String(advisorName || '').replace(/[\r\n]+/g, ' ').trim();
  return validateAdvisorEmailTemplate({
    subject: template.subject.replaceAll('{{name}}', name).trim(),
    body: template.body.replaceAll('{{name}}', name).trim(),
  });
}
