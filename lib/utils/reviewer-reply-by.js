import { currentYmdInTimeZone, isYmd } from './date-ymd.js';

export function reviewerReplyBy(emailSentAt, respondOffsetDays) {
  // Invitations promise calendar days. Use the Foundation day of the send,
  // including evening sends that fall on the next UTC date.
  const sent = new Date(emailSentAt);
  const sentDay = isYmd(emailSentAt) ? emailSentAt
    : emailSentAt && Number.isFinite(sent.getTime()) ? currentYmdInTimeZone(sent) : null;
  const deadline = new Date(Date.parse(sentDay) + respondOffsetDays * 86400000);
  return sentDay && Number.isInteger(respondOffsetDays) && respondOffsetDays >= 0 && Number.isFinite(deadline.getTime())
    ? deadline.toISOString().slice(0, 10) : null;
}
