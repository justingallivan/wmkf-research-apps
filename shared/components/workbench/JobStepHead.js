/**
 * One step's heading in the layout v2 "What to do here" card (Initial Assessment):
 * a numbered circle (a check once done), the step's name, and Required or Optional.
 * `as="span"` for a step whose heading sits inside a <summary>.
 */
export default function JobStepHead({ number, done = false, title, tag = null, id, as = 'h3', children }) {
  const Title = as;
  return (
    <span className="flex min-w-0 items-center gap-2">
      {done ? (
        <span aria-hidden="true" className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-green-800">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7" /></svg>
        </span>
      ) : (
        <span aria-hidden="true" className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-gray-400 text-xs font-semibold text-gray-700">{number}</span>
      )}
      <Title id={id} className="text-sm font-semibold text-gray-900">{title}{done && <span className="sr-only"> (done)</span>}</Title>
      {tag && (
        <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${tag === 'Required' ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600'}`}>{tag}</span>
      )}
      {children}
    </span>
  );
}
