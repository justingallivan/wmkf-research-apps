// Local J27 rehearsal only. Input is the already scoped dashboard projection.
// Never serialize participant records, credential evidence or readiness hashes.
import { queryAllRequests } from '../../dataverse/adapters/grant-request.js';
import { queryAllSuggestions, notExcludedFilter } from '../../dataverse/adapters/reviewer-suggestion.js';
import { resolveEffectiveReviewDueDate } from '../../external/reviewer-due-date.js';
import { chunk, mapBounded } from '../../utils/chunk.js';
import { isGuid } from '../../utils/guid.js';
import { evaluateReviewSynthesisReadiness } from '../review-synthesis-readiness.js';
import { RESPONSE_TYPE_MAP as response, REVIEW_STATUS_MAP as status } from '../../../shared/config/reviewerLifecycle.js';
import { currentYmdInTimeZone } from '../../utils/date-ymd.js';
import { reviewerReplyBy } from '../../utils/reviewer-reply-by.js';
import { isOpenReviewer, isReviewerOverdue } from '../../../shared/utils/reviewer-follow-up.js';

const fields = [
  'wmkf_appreviewersuggestionid', '_wmkf_request_value', 'wmkf_selected', 'wmkf_applicantdisposition',
  'wmkf_invited', 'wmkf_emailsentat', 'wmkf_accepted', 'wmkf_declined', 'wmkf_responsetype',
  'wmkf_reviewstatus', 'wmkf_reviewreceivedat', 'wmkf_reviewduedateoverride',
  'wmkf_externaltokenhash', 'wmkf_externaltokenissued', 'wmkf_externaltokenexpires', 'wmkf_externaltokenrevoked',
].join(',');

function signals(rows, counts, defaultDate, now, offset) {
  const ids = rows.map(r => r.wmkf_appreviewersuggestionid);
  if (rows.length !== counts.candidates || !ids.every(isGuid) || new Set(ids).size !== rows.length) return ['unavailable'];
  const result = new Set();
  const today = currentYmdInTimeZone(now);
  const { blockers } = evaluateReviewSynthesisReadiness(rows, { now });
  const active = new Set(blockers.filter(b => b.reason === 'active_invitation').map(b => b.suggestionId));
  if (active.size !== blockers.length) result.add('unavailable');

  // The rollup and enrichment are separate reads. Discard mismatched snapshots.
  let received = 0, outstanding = 0, pending = 0;
  for (const row of rows) {
    const type = row.wmkf_responsetype;
    const state = row.wmkf_reviewstatus;
    if (row.wmkf_selected !== true) return ['unavailable'];
    if (row.wmkf_reviewreceivedat) {
      if (!Number.isFinite(Date.parse(row.wmkf_reviewreceivedat))) return ['unavailable'];
      received++;
      continue;
    }
    if (row.wmkf_declined || [response.declined, response.withdrawn_sufficient, response.no_response].includes(type)
      || [status.withdrew, status.released, status.did_not_submit].includes(state)) continue;
    if (row.wmkf_accepted === true || type === response.accepted) {
      outstanding++;
      const reviewer = {
        reviewStatus: state == null ? 'accepted' : Object.keys(status).find(key => status[key] === state),
        effectiveReviewDeadline: resolveEffectiveReviewDueDate({ overrideDate: row.wmkf_reviewduedateoverride, defaultDate }),
      };
      if (!isOpenReviewer(reviewer) || !reviewer.effectiveReviewDeadline) result.add('unavailable');
      else if (isReviewerOverdue(reviewer, now.toISOString().slice(0, 10))) result.add('overdue');
    } else if (row.wmkf_invited || row.wmkf_emailsentat) {
      if (row.wmkf_externaltokenrevoked === true) continue;
      pending++;
      const replyBy = row.wmkf_invited && !type && reviewerReplyBy(row.wmkf_emailsentat, offset);
      const late = replyBy && replyBy < today;
      if (late) result.add(counts.received >= counts.needed ? 'extra_reply_overdue' : 'reply_overdue');
      // Token expiry is evidence for synthesis only, never a reply deadline.
      if (active.has(row.wmkf_appreviewersuggestionid)) {
        if (counts.received >= counts.needed) result.add('blocking');
        else if (!late && counts.received + counts.outstanding >= counts.needed) result.add('awaiting');
      } else if (!row.wmkf_invited) result.add('unavailable');
    }
  }
  if (received !== counts.received || outstanding !== counts.outstanding || pending !== counts.progress.pending) return ['unavailable'];
  if (received >= counts.needed && outstanding) result.add('owed');
  return [...result];
}

export async function enrichReviewSignals(proposals, now) {
  const eligible = proposals.filter(p => (p.isTestRequest === true || p.peerReviewPilot === true) && p.cycleCode === 'J27'
    && p.j27?.phase === 'peer-review' && ['partial', 'full'].includes(p.j27.basis)
    && p.reviewers?.candidates > 0);
  for (const p of eligible) p.reviewSignals = ['unavailable'];
  await mapBounded(chunk(eligible.filter(p => isGuid(p.requestId)), 25), async group => {
    const filter = field => group.map(p => field + ' eq ' + p.requestId).join(' or ');
    try {
      const [requests, suggestions] = await Promise.all([
        queryAllRequests({ select: 'akoya_requestid,wmkf_reviewduedate,wmkf_respondoffsetdays', filter: filter('akoya_requestid') }),
        queryAllSuggestions({
          select: fields,
          filter: '(' + filter('_wmkf_request_value') + ') and wmkf_selected eq true and ' + notExcludedFilter(),
        }),
      ]);
      if ([requests, suggestions].some(r => r.capped || r.hasMore || !Array.isArray(r.records))) return;
      for (const p of group) {
        const matches = requests.records.filter(r => r.akoya_requestid === p.requestId);
        if (matches.length !== 1) continue;
        const rows = suggestions.records.filter(r => r._wmkf_request_value === p.requestId);
        p.reviewSignals = signals(rows, p.reviewers, matches[0].wmkf_reviewduedate, now, matches[0].wmkf_respondoffsetdays);
      }
    } catch {
      // Keep the independent progress counts and let the user retry the snapshot.
    }
  }, 2);
}
