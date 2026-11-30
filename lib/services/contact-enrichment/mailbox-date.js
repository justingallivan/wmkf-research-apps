// Only interpret labels on the contact source. A copyright, hire date, news
// item or crawler timestamp says nothing about the age of a mailbox.
function mailboxDate({ title = '', url = '', text = '', lastModified = null }, email) {
  const course = /\b(spring|summer|fall|autumn|winter)\s*[-_/ ]?\s*((?:19|20)\d{2})\b/i.exec(title + ' ' + url);
  if (course) {
    const month = {spring:'03', summer:'06', fall:'09', autumn:'09', winter:'12'}[course[1].toLowerCase()];
    return {email, date:course[2]+'-'+month+'-01', label:`${course[1]} ${course[2]} listing`};
  }
  const updated = /\b((?:contact (?:information|details)|profile|page) (?:last )?(?:updated|reviewed)|last updated)\s*[:–-]?\s*(\d{4}-\d{2}-\d{2}|[A-Za-z]{3,9} \d{1,2},? \d{4}|\d{1,2} [A-Za-z]{3,9} \d{4})\b/i.exec(text);
  const cv = /\bcurriculum vitae\b|\bCV\b/i.test(title) || /\/cv(?:[./?#]|$)/i.test(url);
  const raw = updated?.[2] || (cv && lastModified);
  if (!raw || !Number.isFinite(Date.parse(raw))) return null;
  const date = new Date(raw).toISOString().slice(0,10);
  return {email, date, label:updated ? updated[0] : 'CV last modified '+date};
}
module.exports = { mailboxDate };
