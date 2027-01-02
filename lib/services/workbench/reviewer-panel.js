/** Shared staff planning only. Resolve the entire roster server-side. */
import { createHash } from 'node:crypto';
import { sql } from '@vercel/postgres';
import { getByIdWithSelect } from '../../dataverse/adapters/system-user';
import { findByRequest } from '../../dataverse/adapters/reviewer-suggestion';
import { applicantListedEmailFromSuggestion } from '../../utils/applicant-listed-email';
import { emailConfidence } from '../../utils/reviewer-invite';
import { ServiceHttpError } from '../service-http-error';
import { authorizeReviewerRequestMutation } from '../reviewer-request-authorization';
import { fixtureBinding, fixtureProposal } from './reviewer-fit-fixture';
import { isGuid } from '../../utils/guid';
import { panelAdmission } from './reviewer-scientific-evidence';
import { specialtyVersion } from './reviewer-specialties';
import { currentProposalRevision, panelMember } from './reviewer-fit';
import { INVITATION_HOLD, panelInvitationState } from '../review-manager/invitation-chairs-hold';
import { isFirstManualInvitation, screenPanelInstitution, screenFirstManualInvitationInstitutionCOI } from '../reviewer-first-manual-invitation-coi';
import { coverage, panelAccess, panelStage } from './reviewer-panel-policy';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function check(ok, httpStatus = 409) {
  if (!ok) throw new ServiceHttpError('Panel unavailable or changed', { httpStatus });
}

// Only person-level failures can degrade to an anonymous warning. Request
// admission, authorization, transport and database failures stay fail-closed.
async function verifiedMember(admission, request, row, document) {
  const suggestionId = row.wmkf_appreviewersuggestionid;
  const reviewerId = row._wmkf_potentialreviewer_value;
  if (!isGuid(reviewerId) || typeof row.wmkf_selected !== 'boolean') return null;
  try {
    return await panelMember(admission, { requestId: request, suggestionId, reviewerId }, document);
  } catch (err) {
    if (['reviewer_person_inactive', 'reviewer_person_unavailable',
      'reviewer_person_marker_unknown', 'synthetic_reviewer_pair_unverified'].includes(err.code)) return null;
    throw err;
  }
}

// Remember externally observed holds even when no PD edits the plan. Only
// server-derived decision fingerprints are recorded, never client selections.
async function invalidate(scope, decisions, members, actor) {
  if (!decisions.length) return;
  const hashes = decisions.map(d => digest([...scope, d.id, d.reviewer, d.token, d.since ?? 0]));
  const invalid = hashes.filter((_, i) => {
    const d = decisions[i];
    return !members.some(m => m.id === d.id && m.reviewer === d.reviewer && m.eligible && m.token === d.token);
  });
  if (invalid.length) {
    await sql`INSERT INTO reviewer_panel_invalidations (decision_hash, observed_by)
      SELECT jsonb_array_elements_text(${JSON.stringify(invalid)}::jsonb), ${actor}
      ON CONFLICT DO NOTHING`;
  }
  const { rows } = await sql`SELECT decision_hash FROM reviewer_panel_invalidations
    WHERE decision_hash IN (SELECT jsonb_array_elements_text(${JSON.stringify(hashes)}::jsonb))`;
  const blocked = new Set(rows.map(r => r.decision_hash));
  decisions.forEach((d, i) => {
    const m = members.find(row => row.id === d.id);
    if (!m || m.stage !== 'Saved') return;
    if (blocked.has(hashes[i]) || !m.eligible || d.token !== m.token || d.reviewer !== m.reviewer) {
      m.stale = true;
    } else {
      m.decision = d.decision;
    }
  });
}

async function resolve(access, input, write, prior) {
  const start = Date.now();
  const admission = await panelAdmission(access, input, write);
  const { request, host, staff, actor, suggestion, reviewer } = admission;
  if (prior) check(prior.request === request && prior.host === host && prior.actor === actor);
  const admitted = Date.now();
  const [roster, hold] = await Promise.all([
    findByRequest(request, { selectedOnly: false, requireComplete: true }),
    panelInvitationState(request),
  ]);
  check(roster.some(r => r.wmkf_appreviewersuggestionid === suggestion && r._wmkf_potentialreviewer_value === reviewer));
  // Missing infrastructure is not evidence of a hold. Abort before recording
  // any invalidations, including on reads and delivery rechecks.
  const provisional = hold === 'provisional';
  check(provisional || hold === INVITATION_HOLD.allowed || hold === INVITATION_HOLD.held, 503);
  const all = [];
  const unresolved = [];
  const seen = new Set();
  // Start the canonical lookup alongside the first batch of identity checks.
  // Every fit awaits this same version. A separate read at the end catches drift.
  const loaded = Date.now();
  // The previous pass just verified this exact document. Nothing asynchronous
  // occurs between passes. Always recheck after the final reviewer batch.
  const version = staff ? prior?.proposalHash ?? currentProposalRevision(request) : null;
  async function verify(row) {
    const id = row.wmkf_appreviewersuggestionid;
    check(isGuid(id) && !seen.has(id));
    seen.add(id);
    if (row.wmkf_selected === false && (panelStage(row) === 'Saved'
      || panelStage({ ...row, wmkf_selected: true }) === 'Saved')) return;
    const m = await verifiedMember(admission, request, row, version);
    if (!m) {
      unresolved.push({ id, reviewer: row._wmkf_potentialreviewer_value, name: 'Unverified reviewer',
        stage: 'Needs review', contact: 'Unavailable', eligible: false, decision: 'Undecided', cells: [] });
      return;
    }
    check(m.host === host && m.actor === actor && m.suggestion === id);
    check(m.saved.wmkf_selected === row.wmkf_selected && panelStage(m.saved) === panelStage(row));
    if (panelStage(m.saved) === 'Saved' && isFirstManualInvitation(m.saved)) {
      try {
        const result = staff && input.action !== 'drafts'
          ? await screenPanelInstitution(m)
          : await screenFirstManualInvitationInstitutionCOI({
            suggestionId: m.suggestion, expectedRequestId: request, expectedPersonId: m.reviewer,
          });
        check(result.applicable && (result.screened || result.reason === 'institution_unknown'), 503);
      } catch (error) {
        check(error?.code === 'manual_institution_coi', 503);
        m.conflictHold = true;
      }
    }
    all.push(m);
  }
  // Keep Dataverse fan-out bounded. Restore deterministic order before hashing.
  const [document] = await Promise.all([version, ...roster.slice(0, 4).map(verify)]);
  for (let i = 4; i < roster.length; i += 4) {
    await Promise.all(roster.slice(i, i + 4).map(verify));
  }
  check(all.some(m => m.suggestion === suggestion) || unresolved.some(m => m.id === suggestion));
  all.sort((a, b) => a.suggestion.localeCompare(b.suggestion));
  let fixture = all.find(m => m.proposalHash);
  // A verified sibling establishes the synthetic run. The exact pinned film
  // pair can supply public fixture questions even when its person is inactive.
  if (!fixture && all.length && unresolved.some(m =>
    digest([all[0].run, request, m.id, m.reviewer]) === fixtureBinding)) {
    const run = all[0].run;
    const proposalHash = digest(fixtureProposal);
    const { rows } = await sql`SELECT revision FROM reviewer_fit_history
      WHERE target_host = ${host} AND synthetic_run_id = ${run} AND request_id = ${request}
        AND proposal_hash = ${proposalHash} AND action = 'confirm'`;
    const specialties = await specialtyVersion({ host, run, request, proposalHash, proposal: fixtureProposal });
    fixture = { proposal: { ...fixtureProposal, areas: specialties.areas }, specialties, proposalHash, run,
      confirmed: specialties.revision > 0 || rows.length === 1 };
  }
  check(fixture && all.every(m => !m.proposalHash || fixture.proposalHash === m.proposalHash), 403);
  const { proposalHash, proposal, confirmed, run } = fixture;
  check(all.every(m => m.run === run && (!m.specialties || m.specialties.revision === fixture.specialties?.revision)));
  const areas = proposal.areas.map(a => ({ priority: 'Essential', ...a }));
  const { rows: [last] } = await sql`
    SELECT revision, decisions, actor_id, recorded_at FROM reviewer_panel_history
    WHERE target_host = ${host} AND synthetic_run_id = ${run} AND request_id = ${request}
      AND proposal_hash = ${proposalHash} ORDER BY revision DESC LIMIT 1`;
  const previous = last?.decisions || [];
  const edits = staff ? (await sql`SELECT suggestion,reviewer,email,version FROM reviewer_invitation_address
    WHERE host=${host} AND request_id=${request}`).rows : [];
  for (const m of all) {
    const edit = edits.find(e => e.suggestion === m.suggestion && e.reviewer === m.reviewer);
    if (edit && panelStage(m.saved) === 'Saved') {
      m.addressVersion = edit.version;
      m.person = { ...m.person, wmkf_emailaddress: edit.email, wmkf_emailsource: 'staff_proposal' };
    }
  }
  const addresses = all.map(m => m.person.wmkf_emailaddress?.trim().toLowerCase());
  const members = all.map((m, i) => {
    const id = m.suggestion;
    const address = addresses[i];
    const ambiguous = !m.reviewerName?.trim() || unresolved.some(row => row.reviewer === m.reviewer) || all.some(other => other !== m && (m.reviewer === other.reviewer
      || m.person._wmkf_contact_value && m.person._wmkf_contact_value === other.person._wmkf_contact_value));
    const lifecycle = panelStage(m.saved);
    const inconsistent = !m.saved.wmkf_selected && ['Awaiting', 'Accepted'].includes(lifecycle);
    const stage = ambiguous || inconsistent ? 'Needs review' : lifecycle;
    const accessIssue = stage === 'Accepted' ? panelAccess(m.saved) : null;
    const confidence = emailConfidence(m.person, { applicantListedEmail: applicantListedEmailFromSuggestion(m.saved) });
    // The listed-address exception is for panel planning only. Keep the same
    // decision token when verification improves without changing the address.
    const listed = confidence.action === 'quick_check' && confidence.listedByApplicant;
    // Pilot decisions can precede contact discovery. A missing address never
    // authorizes a draft. Explicit holds and competing recipients still block.
    const canPlan = staff && confidence.action === 'quick_check';
    const contact = staff && !address && confidence.action === 'missing' ? 'Missing email'
      : !address || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)
      || (confidence.action !== 'ready' && !listed && !canPlan) ? 'Check contact'
      : addresses.indexOf(address) !== addresses.lastIndexOf(address) ? 'Duplicate address' : 'Ready';
    const blocker = stage !== 'Saved' ? null : hold === INVITATION_HOLD.held ? 'Invitation hold'
      : m.conflictHold ? 'Check institution conflict' : null;
    const eligible = m.saved.wmkf_selected === true && stage === 'Saved' && (contact === 'Ready' || contact === 'Missing email') && !blocker;
    // Row versions guard open editors. A new plan decision follows eligibility,
    // not unrelated Dataverse writes. Existing v1 decisions keep their guard.
    const facts = [m.identity, stage, address, contact, blocker];
    // A manual re-selection can happen entirely between reads. The reset
    // leaves revocation set, but has no generation counter. Bind only these
    // restored decisions to their suggestion version, including repeat restores.
    if (stage === 'Saved' && m.saved.wmkf_externaltokenrevoked) {
      check(m.saved._etag);
      facts.push(m.saved._etag);
    }
    const token = digest(facts);
    const old = previous.find(d => d.id === id && d.reviewer === m.reviewer);
    const legacyToken = old && old.token === digest([m.hash, ...facts]) ? old.token : null;
    return { id, reviewer: m.reviewer,
      ...(staff && stage === 'Saved' && !blocker && contact !== 'Check contact' && {
        invitationEmail: address || '', addressVersion: m.addressVersion || 0 }),
      ...(listed && { listedAddress: true }), name: m.reviewerName || 'Unknown', stage, eligible, contact, blocker, token: legacyToken || token, nextToken: token,
      decision: 'Undecided', stale: false, accessIssue,
      cells: confirmed && m.saved.wmkf_selected && !ambiguous ? m.cells.map(c => ({ role: c.role, effective: c.effective, manual: !!c.manual, override: !!c.override,
        reason: c.override?.reason || c.reason })) : [] };
  });
  members.push(...unresolved.sort((a, b) => a.id.localeCompare(b.id)));
  const reviewed = Date.now();
  if (staff) check(proposalHash === document && await currentProposalRevision(request) === document);
  if (staff && process.env.NODE_ENV === 'development') console.info('[panel timing]', JSON.stringify({
    write, pass: prior ? 2 : 1, size: roster.length, admissionMs: admitted - start,
    rosterMs: loaded - admitted, reviewersAndVersionMs: reviewed - loaded, finalVersionMs: Date.now() - reviewed,
  }));
  await invalidate([host, run, request, proposalHash], previous, members, actor);
  // Approval can change between a panel read and a draft request. Never
  // authorize a draft from planning eligibility or a client-supplied flag.
  if (input.action === 'drafts') check(hold === INVITATION_HOLD.allowed, 403);
  const revision = last?.revision || 0;
  // Plan concurrency follows authoritative inputs. Row ETags still guard individual
  // evidence editors, but a notes-only update should not invalidate the whole panel.
  const science = all.map(m => [m.identity, m.person.wmkf_emailaddress, m.scienceHash, m.revision, m.specialties?.revision]);

  const evidenceKeys = new Map(all.map(m => [m.suggestion, digest([m.hash, m.scienceHash, m.revision, m.specialties?.revision])]));
  return rankAndHash({ provisional, host, run, request, proposalHash, actor, revision, members, decisions: previous, areas, confirmed, science,
    evidenceKeys, addresses: new Map(all.map(m => [m.suggestion, m.person.wmkf_emailaddress])),
    editedBy: last?.actor_id, editedByMe: last?.actor_id === actor, recordedAt: last?.recorded_at });
}

function rankAndHash(state) {
  const { host, run, request, proposalHash, confirmed, areas, revision, members, decisions, science } = state;
  for (const m of members) delete m.rank;
  let rank = 0;
  for (const d of decisions) {
    const member = members.find(m => m.id === d.id);
    if (member?.decision === 'Reserve') member.rank = ++rank;
  }
  // The address already participates in science and the decision token.
  // Keep the pre-edit hash stable across readers until an override exists.
  const guarded = members.map(({ invitationEmail, addressVersion, ...member }) =>
    addressVersion ? { ...member, addressVersion } : member);
  return { ...state, inputHash: digest([host, run, request, proposalHash, confirmed, areas, revision, guarded, science, state.provisional]) };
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
  let editorName;
  if (!s.editedByMe && isGuid(s.editedBy)) {
    try {
      editorName = (await getByIdWithSelect(s.editedBy, 'fullname'))?.fullname?.trim();
    } catch { /* A display label must not change plan authority or availability. */ }
  }
  return panelView(s, canEdit, editorName);
}

function panelView(s, canEdit, editorName) {
  const members = s.members.map(({ token, nextToken, reviewer, ...row }) =>
    row.stage === 'Needs review' ? row : { ...row, reviewerId: reviewer, evidenceKey: s.evidenceKeys.get(row.id) });
  // Preserve the saved order separately from the currently usable ranks.
  // Never attach the old decision to a replacement person on the same suggestion.
  const unavailableReserves = [];
  let rank = 0;
  for (const decision of s.decisions) {
    if (decision.decision !== 'Reserve') continue;
    rank++;
    const m = members.find(row => row.id === decision.id && row.reviewerId === decision.reviewer);
    if (m?.rank) continue;
    const reason = !m ? 'Reviewer unavailable' : m.stage !== 'Saved' ? m.stage
      : m.blocker || (m.contact !== 'Ready' ? m.contact : 'Decision paused');
    unavailableReserves.push({ rank, name: m?.name, reason });
  }
  return { provisional: s.provisional, members, unavailableReserves, ...coverage(s.areas, members), canEdit, confirmed: s.confirmed,
    revision: s.revision, inputHash: s.inputHash, editedBy: s.editedBy, editorName, editedByMe: s.editedByMe, recordedAt: s.recordedAt };
}

export async function changePanel(access, input) {
  const s = await resolve(access, input, true);
  const { host, run, request, proposalHash, revision, actor, decisions } = s;
  check(input.expectedRevision === revision && input.inputHash === s.inputHash);
  if (input.action === 'address') {
    const m = s.members.find(row => row.id === input.id);
    const email = typeof input.email === 'string' && input.email.trim().toLowerCase();
    check(m?.addressVersion !== undefined && m.reviewer === input.reviewerId);
    check(email && email.length <= 254 && /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/.test(email), 400);
    check(![...s.addresses.values()].some(a => a?.trim().toLowerCase() === email));
    const saved = await sql`INSERT INTO reviewer_invitation_address (host,request_id,suggestion,reviewer,email,actor)
      VALUES (${host},${request},${m.id},${m.reviewer},${email},${actor})
      ON CONFLICT (host,request_id,suggestion,reviewer) DO UPDATE SET email=excluded.email,
        actor=excluded.actor, version=reviewer_invitation_address.version+1
      WHERE reviewer_invitation_address.version=${m.addressVersion} RETURNING version`;
    check(saved.rows.length);
    return { revision };
  }
  // Authorize the exact displayed batch without changing the plan or sending mail.
  if (input.action === 'drafts') {
    check(input.reserveIds === undefined, 400);
    const rows = s.members.filter(m => m.eligible && m.decision === 'Invite now');
    const batch = input.recipients;
    check(rows.length && rows.every(m => m.contact === 'Ready') && Array.isArray(batch) && rows.length === batch.length);
    check(rows.every(m => batch.some(r => r?.suggestionId === m.id && r.potentialReviewerId === m.reviewer
      && r.name === m.name && r.email === s.addresses.get(m.id))));
    return { revision, draftIds: rows.map(m => m.id) };
  }
  const reorder = input.action === 'reorder';
  check(reorder || (input.action === undefined && input.reserveIds === undefined), 400);
  const { id, decision, move } = input;
  const member = s.members.find(m => m.id === id);
  if (reorder) {
    check(id === undefined && decision === undefined && move === undefined && input.recipients === undefined, 400);
    const ranked = s.members.filter(m => m.rank).sort((a, b) => a.rank - b.rank);
    const requested = input.reserveIds;
    if (!Array.isArray(requested) || requested.length !== ranked.length) {
      throw new ServiceHttpError('Expected a complete reserve order', { httpStatus: 400 });
    }
    const remaining = new Set(ranked.map(m => m.id));
    const ids = [];
    for (const key of requested) {
      check(typeof key === 'string' && remaining.delete(key), 400);
      ids.push(key);
    }
    const target = ranked.find(m => m.id === input.suggestionId && m.reviewer === input.reviewerId);
    check(target);
    check(ids[target.rank - 1] !== target.id, 400);
    const slots = ranked.map(m => decisions.findIndex(d =>
      d.id === m.id && d.reviewer === m.reviewer && d.decision === 'Reserve'));
    check(slots.every(index => index >= 0));
    const byId = new Map(slots.map(index => [decisions[index].id, decisions[index]]));
    slots.forEach((index, i) => { decisions[index] = byId.get(ids[i]); });
  } else {
    check(member?.eligible);
  }
  if (!reorder && move !== undefined) {
    check(decision === undefined && [-1, 1].includes(move) && member.rank, 400);
    const other = s.members.find(m => m.rank === member.rank + move);
    check(other, 400);
    const a = decisions.findIndex(d => d.id === id);
    const b = decisions.findIndex(d => d.id === other.id);
    [decisions[a], decisions[b]] = [decisions[b], decisions[a]];
  } else if (!reorder) {
    check(['Undecided', 'Reserve', 'Invite now', 'Not a fit'].includes(decision) && (member.stale || decision !== member.decision), 400);
    const index = decisions.findIndex(d => d.id === id);
    if (index >= 0) decisions.splice(index, 1);
    if (decision !== 'Undecided') decisions.push({ id, reviewer: member.reviewer, decision, token: member.nextToken, since: revision + 1 });
  }
  const fresh = await resolve(access, input, true, s);
  check(fresh.inputHash === s.inputHash);
  // Competing editors target the same unique revision. Only one can win.
  const { rows } = await sql`
    INSERT INTO reviewer_panel_history
      (target_host, synthetic_run_id, request_id, proposal_hash, revision, decisions, actor_id)
    VALUES (${host}, ${run}, ${request}, ${proposalHash}, ${revision + 1}, ${JSON.stringify(decisions)}::jsonb, ${actor})
    ON CONFLICT DO NOTHING RETURNING revision, recorded_at`;
  check(rows.length === 1);
  // The second full check already has the authoritative members. Apply only
  // the committed decision and ranks, using the same projection as GET.
  if (!reorder && move === undefined) {
    const edited = fresh.members.find(m => m.id === id);
    Object.assign(edited, { decision, stale: false, token: edited.nextToken });
  }
  const committed = rankAndHash({ ...fresh, decisions, revision: rows[0].revision,
    recordedAt: rows[0].recorded_at, editedBy: actor, editedByMe: true });
  return { revision: committed.revision, panel: panelView(committed, true) };
}
