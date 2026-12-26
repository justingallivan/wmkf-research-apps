/** Staff-only manual assessment and frozen rehearsal for verified Find and Invite suggestions. No provider, queue or delivery. */
import { createHash } from 'node:crypto';
import { sql } from '@vercel/postgres';
import { ServiceHttpError } from '../service-http-error';
import { authorizeReviewerRequestMutation } from '../reviewer-request-authorization';
import { fitEvidenceContext, evidenceVersion } from './reviewer-scientific-evidence';
import { specialtyVersion, recordSpecialties } from './reviewer-specialties';
import { archivedFit } from './reviewer-fit-archive';
import { fixtureAnswers, fitLabels, fixtureBinding, fixtureProposal, fixtureSources, fixtureReceipt, frozenWorks, validateFitAnswer } from './reviewer-fit-fixture';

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

export async function currentProposalRevision(request) {
  const { reviewerProposalRevision } = await import('../reviewer-finder/load-proposal-service');
  const revision = await reviewerProposalRevision(request);
  requireFit(/^[a-f0-9]{64}$/.test(revision), 503);
  return revision;
}

async function fitContext(scope, panelRevision) {
  const { host, run, request, suggestion, reviewer, hash, identity, works } = scope;
  const archive = !scope.staff && archivedFit(scope);
  const pinned = !scope.staff && digest([run, request, suggestion, reviewer]) === fixtureBinding;
  const film = pinned || !scope.staff && digest([run, request]) === 'e81e4593bf3a01bf4b9b180d39fd40ac9ad2825421f852c946665e598b8c725e';
  requireFit(archive || film || scope.title?.trim(), 403);
  const proposal = archive?.proposal ?? (film ? fixtureProposal : { title: scope.title, excerpt: '', areas: [] });
  const receipt = archive?.receipt ?? (pinned ? fixtureReceipt : { kind: 'manual', version: 'PD review' });
  const answers = archive?.ratings ?? (pinned ? fixtureAnswers : []);
  // Manual review is scoped to the synthetic request and its PD-defined
  // questions. The display title isn't a document version. Preserve a single
  // legacy namespace and never merge histories from ambiguous versions.
  let proposalHash = digest(proposal);
  if (scope.staff) {
    proposalHash = await (panelRevision || currentProposalRevision(request));
  } else if (!archive && !film) {
    const { rows } = await sql`
      SELECT proposal_hash FROM reviewer_specialty_history
       WHERE target_host = ${host} AND synthetic_run_id = ${run} AND request_id = ${request}
      UNION
      SELECT proposal_hash FROM reviewer_panel_history
       WHERE target_host = ${host} AND synthetic_run_id = ${run} AND request_id = ${request}
      LIMIT 2`;
    if (rows.length > 1) throw new ServiceHttpError('Multiple proposal histories need review.', { httpStatus: 409, code: 'proposal_history_conflict' });
    proposalHash = rows[0]?.proposal_hash ?? digest(['manual', host, run, request]);
  }
  // A local archive binding must stay separate from editable publication rows.
  const manual = works.filter(w => w.status === 'confirmed').map(w => ({
    id: w.workId, revision: w.revision, title: w.publication.title, authors: w.publication.authors,
    year: w.publication.year, summary: w.publication.abstract || w.publication.attribution,
  }));
  const packet = archive ? (works.length ? null : archive.packet)
    : pinned ? frozenWorks(works, scope.reviewerName) : manual.length ? manual : null;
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
  const specialties = await specialtyVersion({ ...scope, proposal, proposalHash });
  const inputHash = digest([scienceHash, hash, specialties.revision]);
  const automatic = specialties.areas.filter(a => !a.version && answers.some(c => c.role === a.role)).map(a => a.role);
  return { ...scope, automatic, specialties, packet, versions, legacyHash, scienceHash, inputHash, proposalHash,
    proposal: { ...proposal, areas: specialties.areas }, receipt, answers };
}

async function latest({ host, run, request, suggestion, reviewer, proposalHash, scienceHash, legacyHash, identity, specialties }) {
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
  const validRole = c => specialties.areas.some(a => a.role === c.role && (a.version || 0) === (c.version || 0));
  const history = rows.filter(r => r.suggestion_id && (r.snapshot.identity === identity || legacy(r.snapshot)))
    .map(r => ({ revision: r.revision, action: r.action, recordedAt: r.recorded_at,
      actor: r.actor_id, edit: r.snapshot.edit, currentEvidence: current(r.snapshot) && r.snapshot.cells.every(validRole),
      cells: r.snapshot.cells.map(c => ({ role: c.role, original: c.fit, effective: effectiveFit(c),
        reason: c.override?.reason || c.reason, citations: c.override?.citations ?? c.citations })) }));
  return {
    confirmed: specialties.revision > 0 || rows.some(r => !r.suggestion_id), revision: previous?.revision || 0, stale, history,
    cells: stale ? [] : (previous?.snapshot.cells || []).filter(validRole).map(c => ({ ...c, effective: effectiveFit(c) })),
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
  // Keep one admission and file snapshot per GET. Recheck the reviewer,
  // publications and specialties. Mutations establish fresh snapshots.
  const checked = await fitContext(await scope.readPair(), scope.proposalHash);
  requireFit(checked.inputHash === scope.inputHash);
  const proposal = scope.proposalHash === digest(fixtureProposal)
    ? { ...scope.proposal, areas: scope.proposal.areas.map(a => a.version ? a : { ...a, source: fixtureSources[a.role] }) }
    : scope.proposal;
  return { ...state, ...(scope.staff ? { documentRevision: scope.proposalHash } : {}), canEdit, evidenceVersion: evidenceVersion(scope, scope.works), automatic: scope.automatic, specialtyRevision: scope.specialties.revision, proposal, labels: fitLabels, receipt: scope.receipt,
    inputHash: scope.inputHash, packet: scope.packet };
}

export async function changeFit(access, input) {
  const scope = await context(access, input, true);
  const { host, run, request, suggestion, reviewer, actor, inputHash, packet, versions, proposalHash, proposal, receipt, answers } = scope;
  const state = await latest(scope);
  const { action } = input;
  requireFit(['confirm', 'specialties', 'assess', 'rate', 'override', 'reset'].includes(action), 400);
  requireFit(input.inputHash === inputHash && input.expectedRevision === state.revision);
  if (action === 'specialties') {
    requireFit(receipt.kind !== 'archive', 400);
    requireFit((await context(access, input, true)).inputHash === inputHash);
    return recordSpecialties(scope, input.areas);
  }
  const confirming = action === 'confirm';
  requireFit(proposal.areas.length, 400);
  requireFit(confirming ? !state.confirmed : state.confirmed && packet);
  const revision = state.revision + 1;
  const cells = state.cells.map(({ effective, ...cell }) => cell);
  const snapshot = confirming ? { proposal } : {
    inputHash, proposal, identity: scope.identity, scienceHash: scope.scienceHash, packet, receipt, cells,
  };
  if (action === 'assess') {
    if (!Array.isArray(input.roles)) {
      throw new ServiceHttpError('Expected an array of specialty roles.', { httpStatus: 400 });
    }
    const roles = [...input.roles];
    requireFit(roles.length > 0 && roles.length <= proposal.areas.length, 400);
    const selectedRoles = new Set(roles);
    requireFit(selectedRoles.size === roles.length && roles.every(role => scope.automatic.includes(role)), 400);
    const result = validateFitAnswer({ ratings: answers.filter(a => selectedRoles.has(a.role)) },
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
    const area = proposal.areas.find(a => a.role === input.role);
    const initial = action === 'rate';
    requireFit(area && (initial ? !cell && !scope.automatic.includes(input.role) : cell) && typeof input.reason === 'string' && input.reason.trim()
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
      const rating = { fit: input.fit, reason: snapshot.edit.reason, citations };
      if (initial) cells.push({ role: input.role, version: area.version || 0, manual: true, ...rating });
      else cell.override = rating;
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
           ${confirming ? null : reviewer}, ${revision}, ${action === 'rate' ? 'assess' : action}, ${JSON.stringify(snapshot)}::jsonb, ${actor}
     WHERE ${scope.specialties.revision}::integer = COALESCE((
       SELECT max(revision) FROM reviewer_specialty_history WHERE target_host = ${host}
         AND synthetic_run_id = ${run} AND request_id = ${request} AND proposal_hash = ${proposalHash}
     ), 0) AND ${JSON.stringify(versions)}::jsonb = (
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

// Reviewers share proposal specialties. Only the pinned reviewer inherits frozen answers.
export async function panelMember(admission, input, panelRevision) {
  const scope = await admission.member(input);
  if (!scope) return null;
  const { run, request, suggestion, reviewer } = scope;
  if (!scope.title && !archivedFit(scope) && digest([run, request, suggestion, reviewer]) !== fixtureBinding) {
    return { ...scope, cells: [], revision: 0 };
  }
  const bound = await fitContext(scope, panelRevision);
  return { ...bound, ...await latest(bound) };
}
