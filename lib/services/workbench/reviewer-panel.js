/** Shared local planning only. Resolve the entire roster server-side. */
import { createHash } from 'node:crypto';
import { sql } from '@vercel/postgres';
import { findByRequest } from '../../dataverse/adapters/reviewer-suggestion';
import { emailConfidence } from '../../utils/reviewer-invite';
import { ServiceHttpError } from '../service-http-error';
import { authorizeReviewerRequestMutation } from '../reviewer-request-authorization';
import { panelMember } from './reviewer-fit';
import { INVITATION_HOLD, invitationHoldForRequest } from '../review-manager/invitation-chairs-hold';
import { isFirstManualInvitation, screenFirstManualInvitationInstitutionCOI } from '../reviewer-first-manual-invitation-coi';
import { coverage, panelStage } from './reviewer-panel-policy';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function check(ok, httpStatus = 409) {
  if (!ok) throw new ServiceHttpError('Panel unavailable or changed', { httpStatus });
}

async function resolve(access, input, write) {
  const anchor = await panelMember(access, input, write);
  const { request, host, run, actor } = anchor;
  const roster = await findByRequest(request, { selectedOnly: false, requireComplete: true });
  const hold = await invitationHoldForRequest(request);
  const all = [];
  for (const row of roster) {
    if (row.wmkf_selected === false && !['Completed', 'Declined', 'Closed', 'Released', 'Expired', 'Revoked'].includes(panelStage(row))) continue;
    const binding = { requestId: request, suggestionId: row.wmkf_appreviewersuggestionid,
      reviewerId: row._wmkf_potentialreviewer_value };
    const m = binding.suggestionId === anchor.suggestion && binding.reviewerId === anchor.reviewer
      ? anchor : await panelMember(access, binding, false);
    check(m.run === run && m.host === host && m.actor === actor);
    check(!all.some(other => other.suggestion === m.suggestion));
    check(m.saved.wmkf_selected === row.wmkf_selected && panelStage(m.saved) === panelStage(row));
    if (panelStage(m.saved) === 'Saved' && isFirstManualInvitation(m.saved)) {
      try {
        const result = await screenFirstManualInvitationInstitutionCOI({
          suggestionId: m.suggestion, expectedRequestId: request, expectedPersonId: m.reviewer,
        });
        m.conflictHold = !result.applicable || (!result.screened && result.reason !== 'institution_unknown');
      } catch {
        m.conflictHold = true;
      }
    }
    all.push(m);
  }
  check(all.includes(anchor));
  all.sort((a, b) => a.suggestion.localeCompare(b.suggestion));
  const fixture = all.find(m => m.proposalHash);
  check(fixture && all.every(m => !m.proposalHash || fixture.proposalHash === m.proposalHash), 403);
  const { proposalHash, proposal, confirmed } = fixture;
  const areas = proposal.areas.map(a => ({ priority: 'Essential', ...a }));
  const { rows: [last] } = await sql`
    SELECT revision, decisions, actor_id, recorded_at FROM reviewer_panel_history
    WHERE target_host = ${host} AND synthetic_run_id = ${run} AND request_id = ${request}
      AND proposal_hash = ${proposalHash} ORDER BY revision DESC LIMIT 1`;
  const previous = last?.decisions || [];
  const addresses = all.map(m => m.person.wmkf_emailaddress?.trim().toLowerCase());
  const members = all.map((m, i) => {
    const id = m.suggestion;
    const address = addresses[i];
    const ambiguous = !m.reviewerName?.trim() || all.some(other => other !== m && (m.reviewer === other.reviewer
      || m.person._wmkf_contact_value && m.person._wmkf_contact_value === other.person._wmkf_contact_value));
    const stage = ambiguous ? 'Needs review' : panelStage(m.saved);
    const contact = !address || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)
      || emailConfidence(m.person).action !== 'ready' ? 'Check contact'
      : addresses.indexOf(address) !== addresses.lastIndexOf(address) ? 'Duplicate address' : 'Ready';
    const blocker = stage !== 'Saved' ? null : hold !== INVITATION_HOLD.allowed ? 'Invitation hold'
      : m.conflictHold ? 'Check institution conflict' : null;
    const eligible = m.saved.wmkf_selected === true && stage === 'Saved' && contact === 'Ready' && !blocker;
    const token = digest([m.hash, m.identity, stage, address, contact, blocker]);
    const old = previous.find(p => p.id === id);
    const current = eligible && old?.token === token;
    return { id, reviewer: m.reviewer, name: m.reviewerName || 'Unknown', stage, eligible, contact, blocker, token,
      decision: current ? old.decision : 'Undecided', stale: !!old && !current && stage === 'Saved',
      cells: confirmed && m.saved.wmkf_selected && !ambiguous ? m.cells.map(c => ({ role: c.role, effective: c.effective, override: !!c.override,
        reason: c.override?.reason || c.reason })) : [] };
  });
  const decisions = previous.filter(p => members.some(m => m.id === p.id && m.decision !== 'Undecided'));
  let rank = 0;
  for (const d of decisions) {
    if (d.decision === 'Reserve') members.find(m => m.id === d.id).rank = ++rank;
  }
  const revision = last?.revision || 0;
  const inputHash = digest([host, run, request, proposalHash, confirmed, revision, members, all.map(m => [m.scienceHash, m.revision])]);
  return { host, run, request, proposalHash, actor, revision, inputHash, members, decisions, areas, confirmed,
    editedBy: last?.actor_id, recordedAt: last?.recorded_at };
}

export async function readPanel(access, input) {
  const s = await resolve(access, input, false);
  let canEdit = true;
  try {
    await authorizeReviewerRequestMutation({ profileId: access.profileId, callerSystemId: s.actor, requestIds: [s.request] });
  } catch (err) {
    if (err.httpStatus !== 403) throw err;
    canEdit = false;
  }
  const members = s.members.map(({ token, reviewer, ...row }) => row);
  return { members, ...coverage(s.areas, members), canEdit, confirmed: s.confirmed,
    revision: s.revision, inputHash: s.inputHash, editedBy: s.editedBy, recordedAt: s.recordedAt };
}

export async function changePanel(access, input) {
  const s = await resolve(access, input, true);
  const { host, run, request, proposalHash, revision, actor, decisions } = s;
  check(input.expectedRevision === revision && input.inputHash === s.inputHash);
  const { id, decision, move } = input;
  const member = s.members.find(m => m.id === id);
  check(member?.eligible);
  if (move !== undefined) {
    check(decision === undefined && [-1, 1].includes(move) && member.rank, 400);
    const other = s.members.find(m => m.rank === member.rank + move);
    check(other, 400);
    const a = decisions.findIndex(d => d.id === id);
    const b = decisions.findIndex(d => d.id === other.id);
    [decisions[a], decisions[b]] = [decisions[b], decisions[a]];
  } else {
    check(['Undecided', 'Reserve', 'Invite now', 'Not a fit'].includes(decision) && decision !== member.decision, 400);
    const index = decisions.findIndex(d => d.id === id);
    if (index >= 0) decisions.splice(index, 1);
    if (decision !== 'Undecided') decisions.push({ id, reviewer: member.reviewer, decision, token: member.token });
  }
  check((await resolve(access, input, true)).inputHash === s.inputHash);
  // Competing editors target the same unique revision. Only one can win.
  const { rows } = await sql`
    INSERT INTO reviewer_panel_history
      (target_host, synthetic_run_id, request_id, proposal_hash, revision, decisions, actor_id)
    VALUES (${host}, ${run}, ${request}, ${proposalHash}, ${revision + 1}, ${JSON.stringify(decisions)}::jsonb, ${actor})
    ON CONFLICT DO NOTHING RETURNING revision`;
  check(rows.length === 1);
  return { revision: rows[0].revision };
}
