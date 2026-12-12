/**
 * Read-only display of the J27 intake fields carried on the request context as
 * `context.intake` (resolve-request-service.js `loadIntakeFields`): the
 * applicant's portal summary answers and keywords on the Overview, Claude's
 * intake findings on Initial Assessment. `status: 'unavailable'` means the read
 * failed; an empty field means nothing has been written yet.
 */
import { Card } from '../Layout';
import { parseFieldKeywords, parseMethodsKeywords } from '../../utils/intake-keywords';
import StaffText from './StaffText';

const UNAVAILABLE = 'Couldn’t load the intake fields for this request.';

// A DOI is "10.<registrant>/<suffix>"; the suffix runs to whitespace. Trailing
// sentence punctuation, and a closing bracket with no opener inside the DOI, are
// left as text.
const DOI_RE = /\b10\.\d{4,9}\/[^\s"<>]+/g;

function trimDoi(raw) {
  let doi = raw.replace(/[.,;:]+$/, '');
  for (const [open, close] of [['(', ')'], ['[', ']']]) {
    while (doi.endsWith(close) && doi.split(close).length > doi.split(open).length) {
      doi = doi.slice(0, -1).replace(/[.,;:]+$/, '');
    }
  }
  return doi;
}

/** Plain text with each DOI turned into a doi.org link. */
export function linkDois(text) {
  const parts = [];
  let last = 0;
  for (const match of text.matchAll(DOI_RE)) {
    const doi = trimDoi(match[0]);
    if (match.index > last) parts.push(text.slice(last, match.index));
    parts.push(
      <a key={match.index} className="text-blue-700 underline underline-offset-2" href={`https://doi.org/${doi.split('/').map(encodeURIComponent).join('/')}`} target="_blank" rel="noopener noreferrer">{doi}</a>,
    );
    last = match.index + doi.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function Text({ value, empty = 'Not provided.' }) {
  return value
    ? <p className="text-sm text-gray-700 whitespace-pre-wrap">{linkDois(value)}</p>
    : <p className="text-sm text-gray-500">{empty}</p>;
}

function Item({ label, children }) {
  return (
    <div>
      <h3 className="text-xs uppercase tracking-wide text-gray-400 mb-1">{label}</h3>
      {children}
    </div>
  );
}

const ANSWERS = [
  ['scientificQuestion', 'Scientific question'],
  ['potentialImpact', 'Potential impact'],
  ['risks', 'Risks'],
  ['enablingAdvances', 'Enabling advances'],
  ['newArea', 'New area'],
  ['peerGroups', 'Peer groups'],
  ['priorSupport', 'Prior support'],
  ['aiUse', 'AI use'],
  ['publications', 'Publications'],
  ['animalModels', 'Animal models'],
];

/**
 * Applicant summary answers (Overview). Folded under the abstract in today's layout;
 * `asCard` (layout v2 Overview) gives them their own card, open by default and still foldable;
 * `plain` (layout v2 Initial Assessment) lists them in full inside "The proposal" card.
 */
export function ApplicantAnswers({ intake, asCard = false, plain = false }) {
  if (!intake) return null;
  if (plain) {
    return intake.status === 'unavailable' ? <p className="mt-4 text-sm text-amber-600">{UNAVAILABLE}</p> : (
      <div className="mt-4 space-y-4 border-t border-gray-100 pt-4">
        {ANSWERS.map(([key, label]) => <Item key={key} label={label}><Text value={intake[key]} /></Item>)}
      </div>
    );
  }
  if (asCard) {
    return (
      <Card hover={false}>
        <details open className="group">
          <summary className="flex cursor-pointer list-none items-center [&::-webkit-details-marker]:hidden justify-between text-base font-semibold text-gray-900 focus-visible:ring-2 focus-visible:ring-blue-600">
            <h2 className="text-base font-semibold text-gray-900">Applicant’s answers</h2>
            <span className="text-sm font-medium text-gray-600 group-open:hidden">Show</span>
            <span className="hidden text-sm font-medium text-gray-600 group-open:inline">Hide</span>
          </summary>
          {intake.status === 'unavailable' ? (
            <p className="mt-3 text-sm text-amber-600">{UNAVAILABLE}</p>
          ) : (
            <div className="mt-3 space-y-4">
              {ANSWERS.map(([key, label]) => (
                <Item key={key} label={label}><Text value={intake[key]} /></Item>
              ))}
            </div>
          )}
        </details>
      </Card>
    );
  }
  return (
    <details className="mt-4">
      <summary className="cursor-pointer text-sm font-medium text-gray-700">Applicant’s summary answers</summary>
      {intake.status === 'unavailable' ? (
        <p className="mt-3 text-sm text-amber-600">{UNAVAILABLE}</p>
      ) : (
        <div className="mt-3 space-y-4">
          {ANSWERS.map(([key, label]) => (
            <Item key={key} label={label}><Text value={intake[key]} /></Item>
          ))}
        </div>
      )}
    </details>
  );
}

function Chips({ items }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {items.map((item, index) => (
        <li key={`${index}:${item}`} className="rounded-full bg-gray-100 px-2 py-1 text-xs text-gray-700">{item}</li>
      ))}
    </ul>
  );
}

/** Field and Methods keywords (Overview). */
export function KeywordsCard({ intake }) {
  if (!intake) return null;
  const field = intake.status === 'present' ? parseFieldKeywords(intake.fieldKeywords) : undefined;
  const methods = intake.status === 'present' ? parseMethodsKeywords(intake.methodsKeywords) : undefined;
  // The runner-up leads the Secondary chips, shown once even when also listed there.
  const secondary = field ? [field.runnerUp, ...field.secondary.filter((term) => term !== field.runnerUp)].filter(Boolean) : [];
  return (
    <Card hover={false}>
      <h2 className="text-base font-semibold text-gray-900 mb-3">Keywords</h2>
      {intake.status === 'unavailable' ? (
        <p className="text-sm text-amber-600">{UNAVAILABLE}</p>
      ) : (
        <div className="space-y-4">
          <Item label="Field keywords">
            {field === undefined ? <p className="text-sm text-gray-500">Not yet generated.</p>
              : field === null ? <p className="text-sm text-amber-600">Couldn’t read the field keywords.</p>
                : (
                  <div className="space-y-2 text-sm text-gray-700">
                    {field.primary && <p className="font-medium text-gray-900">{field.primary}</p>}
                    {secondary.length > 0 && <div><span className="text-xs text-gray-500">Secondary</span><Chips items={secondary} /></div>}
                  </div>
                )}
          </Item>
          <Item label="Methods keywords">
            <div className="space-y-2 text-sm text-gray-700">
              {methods === undefined ? <p className="text-sm text-gray-500">Not yet generated.</p>
                : methods === null ? <p className="text-sm text-amber-600">Couldn’t read the methods keywords.</p>
                  : methods.length ? <Chips items={methods} /> : <p className="text-sm text-gray-500">None listed.</p>}
              {/* Objects of study and other terms come from the field keywords JSON. */}
              {field?.objects.length > 0 && <div><span className="text-xs text-gray-500">Objects of study</span><Chips items={field.objects} /></div>}
              {field?.other.length > 0 && <div><span className="text-xs text-gray-500">Other terms</span><Chips items={field.other} /></div>}
            </div>
          </Item>
        </div>
      )}
    </Card>
  );
}

/** Claude's intake findings (Initial Assessment; in layout v2, Overview). */
export function IntakeFindings({ intake, lead = null }) {
  if (!intake) return null;
  const Heading = lead ? 'h3' : 'h2';
  return (
    <Card hover={false}>
      {lead}
      <Heading className="text-base font-semibold text-gray-900 mb-1">Intake findings</Heading>
      <p className="text-sm text-gray-600 mb-4">Written by Claude when the application came in.</p>
      {intake.status === 'unavailable' ? (
        <p className="text-sm text-amber-600">{UNAVAILABLE}</p>
      ) : (
        <div className="space-y-4">
          {/* Methodology and Personnel are staff-edited on the Overview's one-page summary card. */}
          <Item label="Intake rationale (Claude)"><StaffText value={intake.rationale} empty={<p className="text-sm text-gray-500">Not yet generated.</p>} /></Item>
          <Item label="Fit check">
            {intake.fitAssessment
              ? <p className="text-sm font-medium text-gray-900">{intake.fitAssessment}</p>
              : <p className="text-sm text-gray-500">Not yet generated.</p>}
            {intake.fitRationale && <p className="mt-1 text-sm text-gray-700 whitespace-pre-wrap">{intake.fitRationale}</p>}
          </Item>
        </div>
      )}
    </Card>
  );
}
