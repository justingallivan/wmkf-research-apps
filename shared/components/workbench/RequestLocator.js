import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { requestEnvelope } from '../../utils/api-request';
import { Card } from '../Layout';
import ToolbarSelect, { COMPACT_CONTROL_HEIGHT_CLASS, COMPACT_CONTROL_FOCUS_CLASS } from '../ToolbarSelect';
import TestRequestBadge from '../TestRequestBadge';

// Prior caches include other programs and off-cycle filters; do not restore them.
const STORAGE_KEY = 'wmkf-workbench-request-locator-program-v4';
const MAX_QUERY_LENGTH = 100;
const MAX_FILTER_LENGTH = 100;
const MAX_SAVED_RESULTS = 100;

function sanitizeOutsideProgramRequest(value) {
  if (!value || typeof value !== 'object'
    || typeof value.requestNumber !== 'string' || typeof value.program !== 'string') return null;
  const requestNumber = value.requestNumber.trim();
  const program = value.program.trim();
  if (!/^\d+$/.test(requestNumber) || requestNumber.length > MAX_QUERY_LENGTH
    || !program || program.length > MAX_FILTER_LENGTH) return null;
  return { requestNumber, program };
}

function readSavedSearch() {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (!saved || !Array.isArray(saved.results) || typeof saved.criteria !== 'object') return null;
    return {
      ...saved,
      criteria: {
        query: String(saved.criteria.query || '').slice(0, MAX_QUERY_LENGTH),
        cycle: String(saved.criteria.cycle || '').slice(0, MAX_FILTER_LENGTH),
        status: String(saved.criteria.status || '').slice(0, MAX_FILTER_LENGTH),
        programId: String(saved.criteria.programId || '').trim().toLowerCase(),
      },
      results: saved.results
        .filter((result) => result && typeof result.requestId === 'string')
        .slice(0, MAX_SAVED_RESULTS),
      outsideProgramRequest: sanitizeOutsideProgramRequest(saved.outsideProgramRequest),
      nextOffset: [25, 50, 75].includes(Number(saved.nextOffset))
        ? Number(saved.nextOffset)
        : null,
    };
  } catch {
    return null;
  }
}

function saveSearch(state) {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Browser storage is a convenience only; search remains fully functional.
  }
}

function ChevronIcon({ open }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`}>
      <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
    </svg>
  );
}

/**
 * Locator body — the "Find and open a request" utility. Mounted by
 * WorkbenchShell only while its disclosure is open, so the search-options
 * fetch and any restored search never run on a view that never opens it.
 *
 * `programId` seeds the *initial* search program from the shell's resolved
 * Grant Program at mount only — the shell mounts this component only once a
 * program has resolved, and (via `key={programId}` on the shell's
 * `<RequestLocator>`) remounts it with a fresh seed whenever the shell's
 * program changes, even while the disclosure stays open. If a saved search
 * belongs to a different program than the seed, the seed wins and the saved
 * criteria/results are not restored — a
 * stale result set from another program would contradict the shell's
 * "Search options do not change the Workbench context" promise. The locator
 * keeps its own Program select (under Search options) so a PD can still
 * search another program deliberately; changing it here does not affect the
 * shell's selected program or cycle.
 */
export function RequestLocator({ programId: initialProgramIdProp = '', backQuery = '' }) {
  // Normalized the same way readSavedSearch/the options fetch normalize
  // programId, so a saved criteria match/mismatch compares like with like.
  const initialProgramId = String(initialProgramIdProp || '').trim().toLowerCase();
  const router = useRouter();
  // The shell list's address, so a request opened from Find returns to it (keep my place).
  const backParam = backQuery ? `&back=${encodeURIComponent(backQuery)}` : '';
  // The exact-number jump navigates after an await: read the list's address then, not
  // at submit, so a tab or filter change during the lookup is honoured.
  const backParamRef = useRef(backParam);
  backParamRef.current = backParam;
  const [query, setQuery] = useState('');
  const [programId, setProgramId] = useState(() => {
    if (typeof window === 'undefined') return initialProgramId;
    const savedProgramId = readSavedSearch()?.criteria?.programId || '';
    if (initialProgramId && savedProgramId && savedProgramId !== initialProgramId) return initialProgramId;
    return savedProgramId || initialProgramId;
  });
  const [programs, setPrograms] = useState([]);
  const [programName, setProgramName] = useState('Grant Program');
  const [cycle, setCycle] = useState('');
  const [status, setStatus] = useState('');
  const [cycles, setCycles] = useState([]);
  const [statuses, setStatuses] = useState([]);
  const [optionsBusy, setOptionsBusy] = useState(true);
  const [optionsError, setOptionsError] = useState(null);
  const [optionsAttempt, setOptionsAttempt] = useState(0);
  const [results, setResults] = useState(null);
  const [submittedCriteria, setSubmittedCriteria] = useState(null);
  const [totalCount, setTotalCount] = useState(0);
  const [capped, setCapped] = useState(false);
  const [unavailableCount, setUnavailableCount] = useState(0);
  const [outsideProgramRequest, setOutsideProgramRequest] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [searchOptionsOpen, setSearchOptionsOpen] = useState(false);
  const requestIdRef = useRef(0);
  // Separate generation counter for the options (cycle/status filter) load.
  // invalidatePending() — fired on every query keystroke and on cycle/status
  // change — must NOT bump this: it only cancels in-flight *search*
  // requests via requestIdRef. Options loads are cancelled by re-running
  // this effect (programId or optionsAttempt changing), which mints a new
  // operationId here and makes the prior closure's comparison fail —
  // changeProgram and the Retry handler rely on that, not on a manual bump.
  const optionsRequestRef = useRef(0);
  const skipProgramEffectRef = useRef(false);

  useEffect(() => {
    const saved = readSavedSearch();
    if (!saved) return;
    const criteria = saved.criteria;
    // A saved search for a program other than the shell's current one is
    // stale in this context: the shell's program wins and nothing restores.
    if (initialProgramId && criteria.programId && criteria.programId !== initialProgramId) return;
    setQuery(criteria.query);
    setCycle(criteria.cycle);
    setStatus(criteria.status);
    if (criteria.cycle || criteria.status) setSearchOptionsOpen(true);
    if (criteria.programId) {
      setSubmittedCriteria(criteria);
      setResults(saved.results);
      setTotalCount(Number(saved.totalCount) || 0);
      setCapped(saved.capped === true);
      setUnavailableCount(Number(saved.unavailableCount) || 0);
      setOutsideProgramRequest(saved.outsideProgramRequest);
      setHasMore(saved.hasMore === true);
      setNextOffset(saved.nextOffset);
    }
    if (criteria.programId) setProgramId(criteria.programId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (skipProgramEffectRef.current) {
      skipProgramEffectRef.current = false;
      return undefined;
    }
    let cancelled = false;
    const operationId = ++optionsRequestRef.current;
    (async () => {
      try {
        const params = new URLSearchParams({ mode: 'options' });
        if (programId) params.set('programId', programId);
        const { ok: resOk, status: resStatus, data: body } = await requestEnvelope(`/api/workbench/search-requests?${params}`, {
          tolerantBody: true,
        });
        if (!resOk) {
          const responseError = body && typeof body === 'object' ? body.error : null;
          throw new Error(responseError || `Failed to load filters (${resStatus})`);
        }
        if (cancelled || optionsRequestRef.current !== operationId) return;
        const selectedProgramId = String(body.programId || '').trim().toLowerCase();
        if (!selectedProgramId) throw new Error('No active Grant Program was returned');
        if (selectedProgramId !== programId) {
          skipProgramEffectRef.current = true;
          setProgramId(selectedProgramId);
          setProgramName(String(body.programName || 'Grant Program'));
          setPrograms(Array.isArray(body.programs) ? body.programs : []);
          setCycles(Array.isArray(body.cycles) ? body.cycles : []);
          setStatuses(Array.isArray(body.statuses) ? body.statuses : []);
          return;
        }
        setPrograms(Array.isArray(body.programs) ? body.programs : []);
        setProgramName(String(body.programName || 'Grant Program'));
        setCycles(Array.isArray(body.cycles) ? body.cycles : []);
        setStatuses(Array.isArray(body.statuses) ? body.statuses : []);
        const saved = readSavedSearch();
        if (saved?.criteria?.programId === selectedProgramId) {
          const criteria = saved.criteria;
          setQuery(criteria.query);
          setCycle(criteria.cycle);
          setStatus(criteria.status);
          if (criteria.cycle || criteria.status) setSearchOptionsOpen(true);
          setSubmittedCriteria(criteria);
          setResults(saved.results);
          setTotalCount(Number(saved.totalCount) || 0);
          setCapped(saved.capped === true);
          setUnavailableCount(Number(saved.unavailableCount) || 0);
          setOutsideProgramRequest(saved.outsideProgramRequest);
          setHasMore(saved.hasMore === true);
          setNextOffset(saved.nextOffset);
        }
      } catch (loadError) {
        if (!cancelled && optionsRequestRef.current === operationId) setOptionsError(loadError.message || 'Failed to load filters');
      } finally {
        if (!cancelled && optionsRequestRef.current === operationId) setOptionsBusy(false);
      }
    })();
    return () => { cancelled = true; };
  }, [optionsAttempt, programId]);

  useEffect(() => () => {
    requestIdRef.current += 1;
    optionsRequestRef.current += 1;
  }, []);

  const invalidatePending = useCallback(() => {
    requestIdRef.current += 1;
    setBusy(false);
    setError(null);
  }, []);

  const changeProgram = useCallback((nextProgramId) => {
    if (!nextProgramId || nextProgramId === programId) return;
    invalidatePending();
    setProgramId(nextProgramId);
    setOptionsBusy(true);
    setOptionsError(null);
    setCycle('');
    setStatus('');
    setResults(null);
    setSubmittedCriteria(null);
    setTotalCount(0);
    setCapped(false);
    setUnavailableCount(0);
    setOutsideProgramRequest(null);
    setHasMore(false);
    setNextOffset(null);
  }, [invalidatePending, programId]);

  const runSearch = useCallback(async (criteria, offset = 0, append = false) => {
    const normalized = {
      query: criteria.query.trim(),
      cycle: criteria.cycle.trim(),
      status: criteria.status.trim(),
      programId,
    };
    if (!normalized.query && !normalized.cycle && !normalized.status) {
      setError('Enter a request number, institution, PI, or title—or select a cycle or status.');
      return;
    }

    const operationId = ++requestIdRef.current;
    setBusy(true);
    setError(null);

    try {
      const params = new URLSearchParams();
      if (normalized.query) params.set('q', normalized.query);
      if (normalized.cycle) params.set('cycle', normalized.cycle);
      if (normalized.status) params.set('status', normalized.status);
      params.set('programId', normalized.programId);
      if (offset) params.set('offset', String(offset));
      const { ok: resOk, status: resStatus, data: body } = await requestEnvelope(`/api/workbench/search-requests?${params}`, {
        tolerantBody: true,
      });
      if (!resOk) {
        const responseError = body && typeof body === 'object' ? body.error : null;
        throw new Error(responseError || `Failed to search requests (${resStatus})`);
      }
      if (requestIdRef.current !== operationId) return;

      const returnedResults = Array.isArray(body.results) ? body.results : [];
      if (/^\d+$/.test(normalized.query) && !normalized.cycle && !normalized.status
        && returnedResults.length === 1
        && String(returnedResults[0].requestNumber) === normalized.query) {
        await router.push(
          `/workbench/${encodeURIComponent(returnedResults[0].requestId)}?n=${encodeURIComponent(normalized.query)}${backParamRef.current}`,
        );
        return;
      }
      const nextResults = append
        ? [...new Map(
          [...(results || []), ...returnedResults].map((result) => [result.requestId, result]),
        ).values()].slice(0, MAX_SAVED_RESULTS)
        : returnedResults.slice(0, MAX_SAVED_RESULTS);
      const nextOutsideProgramRequest = append
        ? outsideProgramRequest
        : sanitizeOutsideProgramRequest(body.outsideProgramRequest);
      const nextUnavailableCount = append
        ? unavailableCount + (Number(body.unavailableCount) || 0)
        : (Number(body.unavailableCount) || 0);
      const saved = {
        criteria: normalized,
        results: nextResults,
        totalCount: Number(body.totalCount) || 0,
        capped: body.capped === true,
        unavailableCount: nextUnavailableCount,
        hasMore: body.hasMore === true,
        nextOffset: [25, 50, 75].includes(Number(body.nextOffset))
          ? Number(body.nextOffset)
          : null,
        outsideProgramRequest: nextOutsideProgramRequest,
      };
      setSubmittedCriteria(normalized);
      setResults(nextResults);
      setTotalCount(saved.totalCount);
      setCapped(saved.capped);
      setUnavailableCount(saved.unavailableCount);
      setHasMore(saved.hasMore);
      setNextOffset(saved.nextOffset);
      setOutsideProgramRequest(saved.outsideProgramRequest);
      saveSearch(saved);
    } catch (searchError) {
      if (requestIdRef.current === operationId) setError(searchError.message);
    } finally {
      if (requestIdRef.current === operationId) setBusy(false);
    }
  }, [outsideProgramRequest, programId, results, router, unavailableCount]);

  const submitSearch = useCallback((event) => {
    event.preventDefault();
    void runSearch({ query, cycle, status });
  }, [cycle, query, runSearch, status]);

  const clearSearch = useCallback(() => {
    invalidatePending();
    setQuery('');
    setCycle('');
    setStatus('');
    setResults(null);
    setSubmittedCriteria(null);
    setTotalCount(0);
    setCapped(false);
    setUnavailableCount(0);
    setHasMore(false);
    setNextOffset(null);
    setOutsideProgramRequest(null);
    try { window.sessionStorage.removeItem(STORAGE_KEY); } catch { /* convenience only */ }
  }, [invalidatePending]);

  const showingCount = results?.length || 0;
  const filtersUnavailable = optionsBusy || Boolean(optionsError);
  const hasFilters = Boolean(cycle || status);
  const filtersFeedback = optionsBusy
    ? 'Loading cycle and status filters…'
    : optionsError
      ? hasFilters
        ? 'Cycle and status filters could not load. Selected filters still apply. Clear filters to search without them, or retry.'
        : 'Cycle and status filters could not load. You can still search by request number, institution, PI, or title.'
      : '';
  const searchAnnouncement = busy
    ? 'Searching requests.'
    : outsideProgramRequest
      ? `Request #${outsideProgramRequest.requestNumber} is valid, but it is outside ${programName}. Program: ${outsideProgramRequest.program}. Search for request #${outsideProgramRequest.requestNumber} in AkoyaGO for more details.`
      : results
        ? `Search complete. ${totalCount.toLocaleString()} result${totalCount === 1 ? '' : 's'}; ${showingCount} shown.`
        : '';

  return (
    <div>
      <form onSubmit={submitSearch} className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium text-gray-700">
            Request number, institution, PI, or title
            <input
              type="search"
              autoComplete="off"
              maxLength={MAX_QUERY_LENGTH}
              value={query}
              onChange={(event) => { invalidatePending(); setQuery(event.target.value); }}
              placeholder="e.g., 1002959 or University of Washington"
              className={`${COMPACT_CONTROL_HEIGHT_CLASS} block w-full rounded-lg border border-gray-300 bg-white px-3 text-base font-normal text-gray-900 placeholder:text-gray-500 sm:text-sm ${COMPACT_CONTROL_FOCUS_CLASS}`}
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className={`${COMPACT_CONTROL_HEIGHT_CLASS} inline-flex shrink-0 items-center justify-center rounded-lg bg-gray-900 px-5 text-base font-semibold text-white hover:bg-gray-800 sm:text-sm ${COMPACT_CONTROL_FOCUS_CLASS} disabled:cursor-wait disabled:opacity-50`}
          >
            {busy ? 'Searching…' : 'Search requests'}
          </button>
          {(query || cycle || status || results) && (
            <button
              type="button"
              onClick={clearSearch}
              className={`${COMPACT_CONTROL_HEIGHT_CLASS} shrink-0 rounded-lg px-2 text-base font-medium text-gray-600 hover:text-gray-900 sm:text-sm ${COMPACT_CONTROL_FOCUS_CLASS}`}
            >
              Clear
            </button>
          )}
        </div>

        <div>
          <button
            type="button"
            aria-expanded={searchOptionsOpen}
            aria-controls="request-locator-search-options"
            onClick={() => setSearchOptionsOpen((open) => !open)}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-gray-700 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-500 focus-visible:ring-offset-2 rounded"
          >
            <ChevronIcon open={searchOptionsOpen} />
            Search options
          </button>

          {searchOptionsOpen && (
            <div id="request-locator-search-options" className="mt-3 space-y-3">
              <p className="text-xs text-gray-500">
                These options do not change the Workbench&rsquo;s selected program or cycle.
              </p>
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end" aria-busy={optionsBusy}>
                <ToolbarSelect
                  id="request-locator-program"
                  label="Grant program"
                  size="compact"
                  className="sm:w-64"
                  value={programId}
                  onChange={(event) => changeProgram(event.target.value)}
                  disabled={optionsBusy || programs.length === 0}
                >
                  {programs.length === 0 && <option value="">Loading programs…</option>}
                  {programs.map((option) => (
                    <option key={option.programId} value={option.programId}>{option.name}</option>
                  ))}
                </ToolbarSelect>
                <ToolbarSelect
                  id="request-locator-cycle"
                  label="Grant cycle"
                  size="compact"
                  className="sm:w-56"
                  value={cycle}
                  onChange={(event) => { invalidatePending(); setCycle(event.target.value); }}
                  disabled={filtersUnavailable}
                  aria-describedby={filtersUnavailable ? 'request-locator-filters-status' : undefined}
                >
                  <option value="">All cycles</option>
                  {cycle && !cycles.some((option) => option.value === cycle) && (
                    <option value={cycle}>{cycle} (saved)</option>
                  )}
                  {cycles.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </ToolbarSelect>
                <ToolbarSelect
                  id="request-locator-status"
                  label="Request status"
                  size="compact"
                  className="sm:w-64"
                  value={status}
                  onChange={(event) => { invalidatePending(); setStatus(event.target.value); }}
                  disabled={filtersUnavailable}
                  aria-describedby={filtersUnavailable ? 'request-locator-filters-status' : undefined}
                >
                  <option value="">All statuses</option>
                  {status && !statuses.includes(status) && (
                    <option value={status}>{status} (saved)</option>
                  )}
                  {statuses.map((option) => <option key={option} value={option}>{option}</option>)}
                </ToolbarSelect>
              </div>
            </div>
          )}
        </div>

        <p
          id="request-locator-filters-status"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className={filtersFeedback ? `text-sm ${optionsError ? 'text-amber-800' : 'text-gray-600'}` : 'sr-only'}
        >
          {filtersFeedback}
        </p>
        {(optionsError || (optionsBusy && optionsAttempt > 0)) && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={optionsBusy}
              onClick={() => {
                if (optionsBusy) return;
                setOptionsBusy(true);
                setOptionsError(null);
                setOptionsAttempt((attempt) => attempt + 1);
              }}
              className={`${COMPACT_CONTROL_HEIGHT_CLASS} rounded-lg border border-gray-300 bg-white px-3 text-base font-medium text-gray-700 hover:bg-gray-50 sm:text-sm ${COMPACT_CONTROL_FOCUS_CLASS} disabled:cursor-wait disabled:opacity-60`}
            >
              {optionsBusy ? 'Retrying filters…' : 'Retry filters'}
            </button>
            {hasFilters && (
              <button
                type="button"
                onClick={() => { invalidatePending(); setCycle(''); setStatus(''); }}
                className={`${COMPACT_CONTROL_HEIGHT_CLASS} rounded-lg px-3 text-base font-medium text-gray-700 hover:bg-gray-50 sm:text-sm ${COMPACT_CONTROL_FOCUS_CLASS}`}
              >
                Clear filters
              </button>
            )}
          </div>
        )}
      </form>

      {error && <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>}
      <p
        className="sr-only"
        role="status"
        aria-label="Request search status"
        aria-live="polite"
        aria-atomic="true"
      >
        {searchAnnouncement}
      </p>

      {results && (
        <Card hover={false} className="mt-3" padding="p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-5 py-3">
            <div>
              <h2 className="text-sm font-semibold text-gray-900">Request search results · {programName}</h2>
              <p className="mt-0.5 text-sm text-gray-600">
                {outsideProgramRequest ? (
                    <span className="font-semibold text-gray-900">0 {programName} results</span>
                ) : (
                  <>
                    <span className="font-semibold text-gray-900">{totalCount.toLocaleString()}</span>{' '}
                    result{totalCount === 1 ? '' : 's'}
                    {showingCount > 0 ? ` · showing ${showingCount}` : ''}
                  </>
                )}
              </p>
            </div>
            {capped && (
              <span className="text-xs font-medium text-amber-700">
                Results are limited; narrow the search to see more precise matches
              </span>
            )}
            {unavailableCount > 0 && (
              <span className="text-xs font-medium text-amber-700">
                {unavailableCount} indexed {unavailableCount === 1 ? 'match is' : 'matches are'} outside this search or no longer available
              </span>
            )}
          </div>

          {results.length === 0 ? (
            <div className="px-5 py-8 text-center">
              {outsideProgramRequest ? (
                <>
                  <h3 className="text-sm font-medium text-gray-800">
                    Request #{outsideProgramRequest.requestNumber} is valid, but it is outside {programName}.
                  </h3>
                  <p className="mt-1 text-sm text-gray-600">Program: {outsideProgramRequest.program}</p>
                  <p className="mt-1 text-sm text-gray-500">
                    Search for request #{outsideProgramRequest.requestNumber} in AkoyaGO for more details.
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm font-medium text-gray-800">No requests matched.</p>
                  <p className="mt-1 text-sm text-gray-500">Check the spelling or remove one of the filters.</p>
                </>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-gray-100">
              {results.map((result) => {
                const href = `/workbench/${encodeURIComponent(result.requestId)}?n=${encodeURIComponent(result.requestNumber || '')}${backParam}`;
                return (
                  <li key={result.requestId} className="px-5 py-4 hover:bg-gray-50">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500">
                          <span className="font-semibold text-gray-900">#{result.requestNumber || 'Unknown'}</span>
                          <TestRequestBadge isTestRequest={result.isTestRequest} />
                          {result.cycleLabel && <span>{result.cycleLabel}</span>}
                          {result.program && <span>· {result.program}</span>}
                        </div>
                        <p className="mt-1 font-medium text-gray-900">{result.title}</p>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-gray-600">
                          {result.institution && <span>{result.institution}</span>}
                          {result.projectLeader && <span>PI: {result.projectLeader}</span>}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3 sm:justify-end">
                        {result.requestStatus && (
                          <span className="inline-flex min-h-7 items-center rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700">
                            {result.requestStatus}
                          </span>
                        )}
                        <Link
                          href={href}
                          className="whitespace-nowrap text-sm font-semibold text-blue-700 hover:text-blue-900 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                        >
                          Open request <span aria-hidden="true">→</span>
                        </Link>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {hasMore && nextOffset !== null && submittedCriteria && (
            <div className="border-t border-gray-200 px-5 py-3 text-center">
              <button
                type="button"
                disabled={busy}
                onClick={() => void runSearch(submittedCriteria, nextOffset, true)}
                className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-500 disabled:opacity-50"
              >
                {busy ? 'Loading…' : 'Load 25 more'}
              </button>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
