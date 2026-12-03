/**
 * StaffText — read-only display of a staff-text field
 * (shared/utils/staff-text.js). Builds React elements straight from the parsed
 * runs: text is always a text node, and the only elements are p, br, strong,
 * em, u, sub and sup, so stored text can never introduce markup.
 */

import { Fragment } from 'react';
import { MARKS } from '../../utils/staff-text';

import { readStaffValue, STAFF_HTML_TAGS as TAG } from '../../utils/staff-html';

function Run({ run }) {
  return MARKS.filter((mark) => run.marks.includes(mark))
    .reduceRight((child, mark) => {
      const Tag = TAG[mark];
      return <Tag>{child}</Tag>;
    }, run.text);
}

export default function StaffText({ value, id, className = 'text-sm text-gray-700', empty = null }) {
  const { paragraphs } = readStaffValue(value);
  if (!paragraphs.length) return empty;
  return (
    <div id={id} className={`space-y-2 ${className}`}>
      {paragraphs.map((lines, p) => (
        <p key={p} className="whitespace-pre-wrap">
          {lines.map((runs, l) => (
            <Fragment key={l}>
              {l > 0 && <br />}
              {runs.map((run, r) => <Run key={r} run={run} />)}
            </Fragment>
          ))}
        </p>
      ))}
    </div>
  );
}
