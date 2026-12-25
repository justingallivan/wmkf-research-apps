/** Staff-only frozen rehearsal for verified saved suggestions. No provider, queue or delivery. */
import { createHash } from 'node:crypto';
import { sql } from '@vercel/postgres';
import { ServiceHttpError } from '../service-http-error';
import { authorizeReviewerRequestMutation } from '../reviewer-request-authorization';
import { fitEvidenceContext } from './reviewer-scientific-evidence';
import { fitLabels, fixtureBinding, fixtureProposal, fixtureReceipt, frozenWorks, replayFit } from './reviewer-fit-fixture';

function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function requireFit(ok, httpStatus = 409) {
  if (!ok) throw new ServiceHttpError('Fit rehearsal unavailable or changed.', { httpStatus });
}

const proposalHash = digest(fixtureProposal);

async function context(access, input, write) {
  const scope = await fitEvidenceContext(access, input, write);
  const { host, run, request, suggestion, reviewer, hash, identity, works } = scope;
  requireFit(digest([run, request, suggestion, reviewer]) === fixtureBinding, 403);
  const packet = frozenWorks(works, scope.reviewerName);
  const versions = Object.fromEntries(works.map(w => [w.workId, w.revision]));
  const scienceHash = digest([host, proposalHash, identity, versions, packet, fixtureReceipt]);
  const inputHash = digest([scienceHash, hash]);
  return { ...scope, packet, versions, scienceHash, inputHash };
}

async function latest({ host, run, request, suggestion, reviewer, inputHash, scienceHash }) {
  const { rows } = await sql`
    SELECT DISTINCT ON (suggestion_id) suggestion_id, revision, snapshot, recorded_at
      FROM reviewer_fit_history
     WHERE target_host = ${host} AND synthetic_run_id = ${run}
       AND request_id = ${request} AND proposal_hash = ${proposalHash}
       AND (action = 'confirm' OR (suggestion_id = ${suggestion} AND reviewer_id = ${reviewer}))
     ORDER BY suggestion_id, revision DESC
  `;
  const previous = rows.find(r => r.suggestion_id);
  const stale = !!previous && previous.snapshot.inputHash !== inputHash;
  return {
    confirmed: rows.some(r => !r.suggestion_id), revision: previous?.revision || 0, stale,
    // A membership version change alone requires explicit review. Never
    // expose previous judgments after a scientific or identity change.
    priorCells: stale && previous.snapshot.scienceHash === scienceHash ? previous.snapshot.cells : [],
    cells: stale ? [] : previous?.snapshot.cells || [],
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
  return { ...state, canEdit, proposal: fixtureProposal, labels: fitLabels, receipt: fixtureReceipt,
    inputHash: scope.inputHash, packet: scope.packet };
}

export async function changeFit(access, input) {
  const scope = await context(access, input, true);
  const { host, run, request, suggestion, reviewer, actor, inputHash, packet, versions } = scope;
  const state = await latest(scope);
  const { action, roles } = input;
  requireFit(['confirm', 'assess', 'override', 'reset'].includes(action), 400);
  requireFit(input.inputHash === inputHash && input.expectedRevision === state.revision);
  const confirming = action === 'confirm';
  requireFit(confirming ? !state.confirmed : state.confirmed && packet);
  const revision = state.revision + 1;
  if (state.priorCells.length) {
    requireFit(action === 'assess' && input.reviewPrior === true && roles?.length === fixtureProposal.areas.length);
  }
  const cells = [...(state.priorCells.length ? state.priorCells : state.cells)];
  const snapshot = confirming ? { proposal: fixtureProposal } : { inputHash, scienceHash: scope.scienceHash, packet, receipt: fixtureReceipt, cells };
  if (action === 'assess') {
    requireFit(Array.isArray(roles) && roles.length > 0 && roles.length <= fixtureProposal.areas.length
      && new Set(roles).size === roles.length && roles.every(role => fixtureProposal.areas.some(a => a.role === role)), 400);
    const result = replayFit(roles, packet);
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
