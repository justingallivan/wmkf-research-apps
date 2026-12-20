import { useState } from 'react';

const courtesyFields = { branch: 'Discipline', group: 'Subgroup', subject: 'Subject', institution: 'Institution' };
const scoredFields = { section: 'Recommendation', ...courtesyFields };
// The two sections of a Scored page, in page order (plan decision 42).
const SECTIONS = [['invite', 'Recommended to invite'], ['do-not-invite', 'Recommended not to invite']];
const SECTION_LABEL = Object.fromEntries(SECTIONS);
const unique = (rows, key) => [...new Set(rows.map(row => row[key]).filter(Boolean))].sort((a,b) => a.localeCompare(b));
const normalize = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const button = 'rounded-md border border-gray-300 bg-white px-4 py-2 font-medium text-blue-800 hover:bg-blue-50';
const select = 'mt-1 block w-full rounded-md border border-gray-300 bg-white p-2 text-base font-normal';

function Index({ items, pick, heading: Heading = 'h2' }) {
  const branches = unique(items, 'branch').map(branch => ({
    branch, rows: items.filter(item => item.branch === branch),
  })).sort((a,b) => b.rows.length - a.rows.length);
  const columns = [[], []];
  const heights = [0, 0];
  for (const entry of branches) {
    const side = heights[0] <= heights[1] ? 0 : 1;
    columns[side].push(entry);
    heights[side] += unique(entry.rows, 'group').length + 2;
  }
  return <div className="grid gap-x-10 md:grid-cols-2">
    {columns.map((column, i) => <div key={i}>
      {column.map(({ branch, rows }) => <section key={branch} className="mt-7 border-t-2 border-slate-800">
        <Heading><button className="flex w-full justify-between gap-3 py-3 text-left text-xl font-semibold hover:text-blue-800"
          onClick={() => pick({ branch })}>{branch}<span>{rows.length}</span></button></Heading>
        {unique(rows, 'group').map(group => <button key={group} onClick={() => pick({ branch, group })}
          className="flex min-h-12 w-full items-center justify-between gap-3 border-t py-3 text-left text-blue-800 hover:bg-blue-50">
          {group === branch ? 'Browse by subject' : group}
          <span className="text-gray-600">{rows.filter(item => item.group === group).length}</span>
        </button>)}
      </section>)}
    </div>)}
  </div>;
}

/**
 * The Board reader. `kind` "scored" shows the Scored proposals in two
 * sections (decision 42). Feedback requests open directly to a personal list.
 * The default is the courtesy directory.
 */
export default function Directory({ items: given, name, endpoint, cycleLabel, kind = 'courtesy' }) {
  const feedback = kind === 'feedback';
  const showSearch = !feedback || given.length > 10;
  const scored = kind === 'scored';
  const fields = feedback ? { institution: 'Institution' } : scored ? scoredFields : courtesyFields;
  const items = scored ? given.map(item => ({ ...item, section: SECTION_LABEL[item.recommendation] || '' })) : given;
  const [filters, setFilters] = useState(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('institution');
  const [page, setPage] = useState(0);
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  const base = items.filter(row => {
    const text = normalize([row.title, row.pi, row.formalName, ...Object.keys(fields).map(k => row[k])].join(' '));
    return terms.every(term => text.includes(term));
  });
  const match = (row, omit = []) => Object.keys(fields).every(k => omit.includes(k) || !filters?.[k] || row[k] === filters[k]);
  const rows = base.filter(r => match(r)).sort((a,b) => (a[sort] || '').localeCompare(b[sort] || '') || a.title.localeCompare(b.title));
  function pick(next) {
    setFilters(next);
    setPage(0);
  }
  function turn(next) {
    setPage(next);
    document.getElementById('directory-results')?.scrollIntoView();
  }
  return <div className="bg-white text-base tabular-nums text-gray-900">
    <div className="bg-slate-900 text-white">
      <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-2 px-6 py-4 text-sm">
        <strong>W. M. Keck Foundation</strong><span>{name} · Confidential</span>
      </div>
    </div>
    <div className="mx-auto max-w-6xl px-6 pb-16">
      <h1 className="mt-8 text-4xl font-semibold tracking-tight">{feedback ? 'Request for feedback' : scored ? 'Scored research proposals' : 'Research proposals'}</h1>
      {feedback && <p className="mt-3 max-w-3xl text-gray-700">Please review the proposals below and reply to the email from the Foundation with your feedback. Please keep this link confidential.</p>}
      {scored && <p className="mt-3 max-w-3xl text-gray-700">These are the Research proposals Scored this cycle. Staff recommend inviting the proposals in the first section and not inviting those in the second.</p>}
      <p className="mb-6 mt-2 text-gray-600">{cycleLabel ? cycleLabel + ' · ' : ''}{items.length} {items.length === 1 ? 'proposal' : 'proposals'} from {unique(items,'institution').length} {unique(items,'institution').length === 1 ? 'institution' : 'institutions'}</p>
      {!items.length ? <p role="status" className="rounded-lg border p-4">No proposals are shared on this page right now. Please contact the Foundation if you expected to see some.</p> : <>
      {showSearch && <input type="search" aria-label="Search proposals" className="w-full rounded-lg border border-gray-400 p-4 placeholder:text-gray-600"
        placeholder={feedback ? 'Search by title or institution' : 'Search by title, investigator, institution or subject'} value={query}
        onChange={event => { setQuery(event.target.value); setPage(0); }} />}
      {!feedback && !filters && !terms.length ? <>
        {scored ? SECTIONS.map(([key, label]) => {
          const part = items.filter(item => item.recommendation === key);
          return <section key={key} className="mt-10">
            <h2 className="flex justify-between gap-3 border-b-4 border-slate-800 pb-2 text-2xl font-semibold">{label}<span>{part.length}</span></h2>
            {part.length ? <Index items={part} heading="h3" pick={next => pick({ ...next, section: label })} />
              : <p className="mt-4 text-gray-700">No proposals in this section.</p>}
          </section>;
        }) : <Index items={items} pick={pick} />}
        <div className="mt-8 flex flex-wrap gap-4">
          <button className={button} onClick={() => pick({})}>Browse all proposals</button>
          <button className={button} onClick={() => { pick({}); requestAnimationFrame(() => document.getElementById('directory-institution')?.focus()); }}>Find an institution</button>
        </div>
      </> : <>
        {!feedback && <button className="my-5 font-medium text-blue-800 underline" onClick={() => { setQuery(''); pick(null); }}>Back to disciplines</button>}
        {showSearch && <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Object.entries(fields).map(([key, label]) => {
            const omit = key === 'branch' ? ['branch','group','subject'] : key === 'group' ? ['group','subject'] : [key];
            const pool = base.filter(r => match(r,omit));
            const values = unique(pool,key);
            if (filters?.[key] && !values.includes(filters[key])) values.unshift(filters[key]);
            return <label key={key} className="min-w-0 text-sm font-medium">{label}
              <select id={'directory-' + key} className={select} value={filters?.[key] || ''} onChange={event => {
                const next = { ...filters };
                omit.forEach(k => delete next[k]);
                pick({ ...next, [key]: event.target.value });
              }}>
                <option value="">All</option>
                {values.map(v => <option key={v} value={v}>{v} ({pool.filter(r => r[key] === v).length})</option>)}
              </select>
            </label>;
          })}
        </div>}
        <div className="my-6 flex flex-wrap items-end justify-between gap-4" id="directory-results">
          <h2 aria-live="polite" className="text-xl font-semibold">{rows.length} {rows.length === 1 ? 'proposal' : 'proposals'}</h2>
          <label className="text-sm">Sort by<select className={select} value={sort} onChange={e => { setSort(e.target.value); setPage(0); }}>
            <option value="institution">Institution</option><option value="title">Title</option>{!feedback && <option value="pi">Investigator</option>}
          </select></label>
        </div>
        {!rows.length && <p>Try a shorter search or clear the filters.</p>}
        {rows.slice(page*20,page*20+20).map(row => <article key={row.number} className="flex flex-col gap-4 border-t py-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 break-words">
            {scored && <p className="mb-1 text-sm font-semibold uppercase tracking-wide text-slate-700">{row.section}</p>}
            <h3 className="text-lg font-semibold">{feedback && row.number + ' · '}{row.title}</h3>
            <p className="my-1 text-gray-700">{row.institution}{row.pi && ' · ' + row.pi}</p>
            {row.own && <strong className="mr-3 text-sm text-amber-900">Your institution</strong>}
            <span className="text-sm text-gray-600">{[...new Set([row.branch,row.group,row.subject].filter(Boolean))].join(' / ')}</span>
          </div>
          <div className="shrink-0">
            {row.unavailable && <p className="mb-2 text-sm text-amber-900">PDF unavailable at publication</p>}
            {endpoint ? <a className={button + ' inline-block'} target="_blank" rel="noopener noreferrer"
              href={endpoint + '?request=' + row.number}>{row.unavailable ? 'Retry staff PDF' : 'View staff PDF'}</a> : <span className="text-sm text-gray-600">PDF preview disabled</span>}
          </div>
        </article>)}
        {rows.length > 20 && <div className="flex items-center justify-between border-t pt-5">
          <button className={button + ' disabled:opacity-50'} disabled={!page} onClick={() => turn(page-1)}>Previous</button>
          <span>{page+1} of {Math.ceil(rows.length/20)}</span>
          <button className={button + ' disabled:opacity-50'} disabled={(page+1)*20>=rows.length} onClick={() => turn(page+1)}>Next</button>
        </div>}
      </>}
      </>}
    </div>
  </div>;
}
