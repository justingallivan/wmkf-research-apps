import { REVIEW_STATUS_MAP as status, RESPONSE_TYPE_MAP as response } from '../../../shared/config/reviewerLifecycle';
import { isCandidateOnlyRow } from '../../../shared/utils/reviewer-engagement-policy';

const unknown = 'Needs review';
const dates = ['emailsentat', 'responsereceivedat', 'materialssentat', 'reviewreceivedat',
  'completedat', 'endedat', 'withdrawnsufficientat', 'externaltokenexpires'];
const flags = ['invited', 'accepted', 'declined', 'externaltokenrevoked'];

export function panelAccess(row, now = Date.now()) {
  if (row.wmkf_externaltokenrevoked) return 'Revoked';
  if (Date.parse(row.wmkf_externaltokenexpires) <= now) return 'Expired';
  if ((row.wmkf_externaltokenhash || row.wmkf_externaltokenissued)
      && !Number.isFinite(Date.parse(row.wmkf_externaltokenexpires))) return unknown;
  return null;
}

export function panelStage(row, now = Date.now()) {
  const field = key => row['wmkf_' + key];
  const reply = field('responsetype');
  const state = field('reviewstatus');
  if (flags.some(k => ![true, false, null].includes(field(k)))
    || reply !== null && !Object.values(response).includes(reply)
    || state !== null && !Object.values(status).includes(state)
    || dates.some(k => field(k) !== null && (typeof field(k) !== 'string'
      || !Number.isFinite(Date.parse(field(k))) || (k !== 'externaltokenexpires' && Date.parse(field(k)) > now)))) return unknown;
  const [sent, answered, materials, report, completed, ended, withdrawn] = dates.map(k => Date.parse(field(k)));
  const declined = field('declined') || reply === response.declined;
  // A withdrawal can replace the earlier acceptance timestamp after materials were sent.
  const events = (declined ? [sent, materials, answered] : [sent, answered, materials, report, completed]).filter(Number.isFinite);
  if (events.some((time, i) => time < events[i - 1]) || ended < sent || withdrawn < sent) return unknown;
  const terminal = [status.released, status.withdrew, status.did_not_submit].includes(state)
    || field('endedby') != null || field('endedat') || field('withdrawnsufficientat')
    || [response.withdrawn_sufficient, response.no_response].includes(reply);
  if (field('reviewreceivedat')) return declined || terminal ? unknown : 'Completed';
  if (field('completedat') || [status.complete, status.review_received].includes(state)) return unknown;
  if (declined) return 'Declined';
  if (state === status.released) return 'Released';
  if (terminal) return 'Closed';
  if (reply === response.held) return 'Held';
  // An invitation link controls access, not the reviewer's commitment.
  if (field('accepted')) return reply == null || reply === response.accepted ? 'Accepted' : unknown;
  // Manual re-selection revokes prior access even when no link ever existed.
  // Only a fully projected, never-contacted candidate can still be planned.
  // Do not clear revocation or change the external access policy.
  if (field('externaltokenrevoked') === true && field('selected') === true
    && field('invited') === false && field('accepted') === false && field('declined') === false
    && field('externaltokenhash') === null && field('externaltokenissued') === null
    && field('externaltokenexpires') === null && field('materialssentat') === null
    && field('responsereceivedat') === null && reply === null && state === null
    && typeof field('sources') === 'string' && field('sources').split(',').some(token => token.trim() === 'staff_manual')
    && isCandidateOnlyRow(row)) return 'Saved';
  const access = panelAccess(row, now);
  if (access) return access;
  if (reply != null || state != null || field('responsereceivedat') || field('materialssentat')) return unknown;
  if (field('invited') || field('emailsentat')) return 'Awaiting';
  return isCandidateOnlyRow(row) && !field('externaltokenexpires') && !field('externaltokenissued')
    && !field('externaltokenhash') ? 'Saved' : unknown;
}

export function coverage(areas, members) {
  const confirmed = m => ['Accepted', 'Completed'].includes(m.stage);
  const planned = m => confirmed(m) || m.stage === 'Awaiting' || (m.eligible && m.decision === 'Invite now');
  const reserves = members.filter(m => m.eligible && m.decision === 'Reserve').sort((a, b) => a.rank - b.rank);
  const options = reserves.concat(members.filter(m => m.eligible && !m.stale && m.decision === 'Undecided'));
  const results = areas.map(area => {
    const fit = m => m.cells.find(c => c.role === area.role)?.effective;
    const counts = rows => ({
      direct: rows.filter(m => fit(m) === 'Strong').map(m => m.id),
      supporting: rows.filter(m => fit(m) === 'Supporting').map(m => m.id),
      pending: rows.filter(m => !fit(m)).map(m => m.id),
    });
    const total = counts(members.filter(planned));
    const alternatives = counts(options);
    return { ...area, planned: total, confirmed: counts(members.filter(confirmed)), alternatives,
      suggestion: area.priority === 'Essential' && !total.direct.length
        ? alternatives.direct.find(id => reserves.some(m => m.id === id)) || null : null };
  });
  const sole = results.filter(a => a.priority === 'Essential' && a.planned.direct.length === 1)
    .map(a => a.planned.direct[0]);
  return { areas: results, dependencies: [...new Set(sole.filter((id, i) => sole.indexOf(id) !== i))] };
}
