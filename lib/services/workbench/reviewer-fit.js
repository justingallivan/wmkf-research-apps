/** Staff-only frozen rehearsal for verified saved suggestions. No provider, queue or delivery. */
import { createHash } from 'node:crypto';
import { sql } from '@vercel/postgres';
import { ServiceHttpError } from '../service-http-error';
import { authorizeReviewerRequestMutation } from '../reviewer-request-authorization';
import { fitEvidenceContext } from './reviewer-scientific-evidence';
import { archivedFit } from './reviewer-fit-archive';
import { fixtureAnswers, fitLabels, fixtureBinding, fixtureProposal, fixtureReceipt, frozenWorks, validateFitAnswer } from './reviewer-fit-fixture';

function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function requireFit(ok, httpStatus = 409) {
  if (!ok) throw new ServiceHttpError('Fit rehearsal unavailable or changed.', { httpStatus });
}

export function effectiveFit(cell) {
  return cell.override?.fit ?? cell.fit;
}

async function context(access, input, write) {
  return fitContext(await fitEvidenceContext(access, input, write));
}

function fitContext(scope) {
  const { host, run, request, suggestion, reviewer, hash, identity, works } = scope;
  const archive = archivedFit(scope);
  requireFit(archive || digest([run, request, suggestion, reviewer]) === fixtureBinding, 403);
  const proposal = archive?.proposal ?? fixtureProposal;
  const receipt = archive?.receipt ?? fixtureReceipt;
  const answers = archive?.ratings ?? fixtureAnswers;
  const proposalHash = digest(proposal);
  // A local archive binding must stay separate from editable publication rows.
  const packet = archive ? (works.length ? null : archive.packet) : frozenWorks(works, scope.reviewerName);
  const versions = Object.fromEntries(works.map(w => [w.workId, w.revision]));
  const science = [host, proposalHash, identity, versions, packet, receipt];
  const scienceHash = digest([...science, answers]);
  // Migration 135's first fixture omitted answers from its digest. Recognize
  // it only for the unchanged film answer key and the identical saved work.
  const legacyHash = !archive && packet
    && digest(answers) === 'b2e12da5dff38f57e31e83a0838bcad126b29b8579ee0e09565af7f788e4d8bb'
    ? digest(science) : null;
  // Row versions only guard an open editor. Routine engagement updates
  // cannot change the scientific meaning of a saved assessment.
  const inputHash = digest([scienceHash, hash]);
  return { ...scope, packet, versions, legacyHash, scienceHash, inputHash, proposalHash, proposal, receipt, answers };
}

async function latest({ host, run, request, suggestion, reviewer, proposalHash, scienceHash, legacyHash, identity }) {
  const { rows } = await sql`
    SELECT suggestion_id, revision, action, snapshot, recorded_at, actor_id
      FROM reviewer_fit_history
     WHERE target_host = ${host} AND synthetic_run_id = ${run}
       AND request_id = ${request} AND proposal_hash = ${proposalHash}
       AND (action = 'confirm' OR (suggestion_id = ${suggestion} AND reviewer_id = ${reviewer}))
     ORDER BY revision DESC
  `;
  const previous = rows.find(r => r.suggestion_id);
  const legacy = s => !!legacyHash && !s.identity && s.scienceHash === legacyHash
    && s.cells.every(cell => fixtureAnswers.some(a => a.role === cell.role && a.fit === cell.fit
      && cell.reason === a.reason && digest(cell.citations) === digest(a.citations)));
  const current = s => (s.identity === identity && s.scienceHash === scienceHash) || legacy(s);
  const stale = !!previous && !current(previous.snapshot);
  const history = rows.filter(r => r.suggestion_id && (r.snapshot.identity === identity || legacy(r.snapshot)))
    .map(r => ({ revision: r.revision, action: r.action, recordedAt: r.recorded_at,
      actor: r.actor_id, edit: r.snapshot.edit, currentEvidence: current(r.snapshot),
      cells: r.snapshot.cells.map(c => ({ role: c.role, original: c.fit, effective: effectiveFit(c),
        reason: c.override?.reason || c.reason, citations: c.override?.citations ?? c.citations })) }));
  return {
    confirmed: rows.some(r => !r.suggestion_id), revision: previous?.revision || 0, stale, history,
    cells: stale ? [] : (previous?.snapshot.cells || []).map(c => ({ ...c, effective: effectiveFit(c) })),
    recordedAt: previous?.recorded_at || null,
  };
}

export async function readFit(access, input) {
  const scope = await context(access, input, false);
  const state = await latest(scope);
  let canEdit = false;
  try {
    await authorizeReviewerRequestMutation({
      profileId: access.profileId, callerSystemId: scope.actor, requestIds: [scope.request],
    });
    canEdit = true;
  } catch (err) {
    if (err?.httpStatus !== 403) throw err;
  }
  requireFit((await context(access, input, false)).inputHash === scope.inputHash);
  return { ...state, canEdit, proposal: scope.proposal, labels: fitLabels, receipt: scope.receipt,
    inputHash: scope.inputHash, packet: scope.packet };
}

export async function changeFit(access, input) {
  const scope = await context(access, input, true);
  const { host, run, request, suggestion, reviewer, actor, inputHash, packet, versions, proposalHash, proposal, receipt, answers } = scope;
  const state = await latest(scope);
  const { action, roles } = input;
  requireFit(['confirm', 'assess', 'override', 'reset'].includes(action), 400);
  requireFit(input.inputHash === inputHash && input.expectedRevision === state.revision);
  const confirming = action === 'confirm';
  requireFit(confirming ? !state.confirmed : state.confirmed && packet);
  const revision = state.revision + 1;
  const cells = state.cells.map(({ role, fit, citations, reason, override }) => ({ role, fit, citations, reason, override }));
  const snapshot = confirming ? { proposal } : {
    inputHash, identity: scope.identity, scienceHash: scope.scienceHash, packet, receipt, cells,
  };
  if (action === 'assess') {
    requireFit(Array.isArray(roles) && roles.length > 0 && roles.length <= proposal.areas.length
      && new Set(roles).size === roles.length && roles.every(role => proposal.areas.some(a => a.role === role)), 400);
    const result = validateFitAnswer({ ratings: answers.filter(a => roles.includes(a.role)) },
      roles, new Set(packet.map(w => w.id)), receipt);
    requireFit(result, 422);
    snapshot.roles = roles;
    for (const rating of result) {
      const index = cells.findIndex(c => c.role === rating.role);
      if (index < 0) cells.push(rating);
      else cells[index] = { ...rating, override: cells[index].override };
    }
  } else if (!confirming) {
    const cell = cells.find(c => c.role === input.role);
    requireFit(cell && typeof input.reason === 'string' && input.reason.trim()
      && input.reason.length <= 500 && !input.reason.includes('\0'), 400);
    snapshot.edit = { role: input.role, reason: input.reason.trim() };
    if (action === 'reset') {
      requireFit(cell.override);
      delete cell.override;
    } else {
      requireFit(fitLabels.includes(input.fit), 400);
      const citations = input.citations;
      requireFit(Array.isArray(citations) && (citations.length || input.fit === 'Insufficient evidence')
        && citations.length <= packet.length && new Set(citations).size === citations.length
        && citations.every(id => packet.some(w => w.id === id)), 400);
      cell.override = { fit: input.fit, reason: snapshot.edit.reason, citations };
    }
  }

  // Reauthorize at commit. The SQL predicate also closes the local gap if
  // a new work, withdrawal or correction landed during the Dataverse read.
  requireFit((await context(access, input, true)).inputHash === inputHash);
  const { rows } = await sql`
    INSERT INTO reviewer_fit_history
      (target_host, synthetic_run_id, request_id, proposal_hash, suggestion_id, reviewer_id,
       revision, action, snapshot, actor_id)
    SELECT ${host}, ${run}, ${request}, ${proposalHash}, ${confirming ? null : suggestion},
           ${confirming ? null : reviewer}, ${revision}, ${action}, ${JSON.stringify(snapshot)}::jsonb, ${actor}
     WHERE ${JSON.stringify(versions)}::jsonb = (
       SELECT COALESCE(jsonb_object_agg(work_id, latest_revision), '{}'::jsonb)
       FROM (SELECT work_id, max(revision) AS latest_revision FROM reviewer_scientific_evidence
             WHERE target_host = ${host} AND synthetic_run_id = ${run} AND request_id = ${request}
               AND suggestion_id = ${suggestion} AND reviewer_id = ${reviewer}
             GROUP BY work_id) current_works
     )
    ON CONFLICT DO NOTHING RETURNING revision
  `;
  requireFit(rows.length === 1);
  return { revision: rows[0].revision };
}

// Only a verified fixture supplies specialties. Other saved synthetic reviewers
// can participate in planning but cannot inherit the fixture's answers.
export async function panelMember(access, input, write) {
  const scope = await fitEvidenceContext(access, input, write, true);
  if (!scope) return null;
  const { run, request, suggestion, reviewer } = scope;
  if (!archivedFit(scope) && digest([run, request, suggestion, reviewer]) !== fixtureBinding) {
    return { ...scope, cells: [], revision: 0 };
  }
  const bound = fitContext(scope);
  return { ...bound, ...await latest(bound) };
}
