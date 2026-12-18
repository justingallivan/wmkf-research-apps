// Staff HTML is a small fragment language. Only recognized tags become model
// nodes. Unrecognized input stays text and never enters an HTML injection sink.
import { decodeHTMLStrict } from 'entities';
import { MARKS, parseStaffText } from './staff-text';

export const STAFF_HTML_FORMAT = 'html-1';
export const STAFF_HTML_TAGS = Object.freeze({
  bold: 'strong', italic: 'em', underline: 'u', subscript: 'sub', superscript: 'sup',
});
const markFor = new Map(Object.entries(STAFF_HTML_TAGS).map(([mark, tag]) => [tag, mark]));
markFor.set('b', 'bold');
markFor.set('i', 'italic');
const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function readFragment(value) {
  if (typeof value !== 'string') return null;
  const fragment = value.trim();
  if (!/^<p>/i.test(fragment) || !/<\/p>$/i.test(fragment)) return null;
  const paragraphs = [];
  const marks = [];
  const openTags = [];
  let lines = null;
  for (const token of fragment.matchAll(/<[^<>]*>|[^<]+|</g)) {
    const part = token[0].startsWith('<') ? token[0].toLowerCase() : token[0];
    if (!lines && !part.trim()) continue;
    if (part === '<p>' && !lines) {
      lines = [[]];
      paragraphs.push(lines);
    } else if (!lines) {
      return null;
    } else if (part === '</p>' && !marks.length) {
      lines = null;
    } else if (/^<br\s*\/?>$/.test(part)) {
      lines.push([]);
    } else if (part.startsWith('<')) {
      const closing = part.startsWith('</');
      const tag = part.slice(closing ? 2 : 1, -1);
      const mark = markFor.get(tag);
      if (!mark) return null;
      if (closing) {
        if (openTags.pop() !== tag) return null;
        marks.pop();
      } else {
        if (marks.includes(mark) || (mark === 'subscript' && marks.includes('superscript'))
          || (mark === 'superscript' && marks.includes('subscript'))) return null;
        marks.push(mark);
        openTags.push(tag);
      }
    } else {
      const text = decodeHTMLStrict(part);
      lines[lines.length - 1].push({ text, marks: [...marks] });
    }
  }
  return lines ? null : { paragraphs };
}

function visibleText({ paragraphs }) {
  return paragraphs.map(lines => lines.map(line => line.map(run => run.text).join('')).join('\n')).join('\n\n');
}

export function readStaffValue(value) {
  const model = readFragment(value) ?? parseStaffText(value);
  return visibleText(model).trim() ? model : { paragraphs: [] };
}

export const staffVisibleText = value => visibleText(readStaffValue(value));

export function serializeStaffHtml(model) {
  if (!visibleText(model).trim()) return '';
  return model.paragraphs.map(lines => '<p>' + lines.map(line => line.map(run =>
    MARKS.filter(mark => run.marks.includes(mark)).reduceRight((html, mark) => {
      const tag = STAFF_HTML_TAGS[mark];
      return `<${tag}>${html}</${tag}>`;
    }, escape(run.text))).join('')).join('<br>') + '</p>').join('');
}

export const staffValueToHtml = value => serializeStaffHtml(readStaffValue(value));

export function isCanonicalStaffHtml(value) {
  if (value === '') return true;
  const model = readFragment(value);
  return !!model && serializeStaffHtml(model) === value;
}


// Compare visible text at whole-line boundaries. Staff formatting and notes
// around an imported analysis do not turn it into a new return.
export function containsDiscussion(notes, draft) {
  const normalize = text => text.replace(/\r\n?/g, '\n').trim();
  const value = normalize(draft);
  return Boolean(value) && ('\n' + normalize(staffVisibleText(notes)) + '\n').includes('\n' + value + '\n');
}
