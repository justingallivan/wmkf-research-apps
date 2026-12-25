/**
 * Review Manager — J27 invitation hold (owner, 2026-12-05).
 *
 * A J27 Research request may search for and save reviewer candidates at any
 * time, but no reviewer is invited until the Chairs have invited the request:
 * Phase I Status Invited and request status Phase II Pending, the same pair
 * the J27 stage model requires before it offers `send-invitations`
 * (`lib/services/workbench/j27-read-model.js`, the `send-invitations` rule and
 * the `phase-two-status-pending` blocker). Only new invitations are held;
 * reminders, materials and replacement links for reviewers already invited
 * are not.
 *
 * Scope mirrors the stage model's rows (`isJ27StageRow`): a 2027-or-later
 * cycle in the Research program, and only where the J27 Workbench release is
 * admitted. Unlike the stage model's discovery scope, a failed program
 * catalog read is not read as "outside the scope": it is `unavailable`, and
 * callers refuse the invitation with a try-again reason (as the D48 proposal
 * PDF check does) rather than send it.
 *
 * Enforced at every first-invitation seam: send-emails (invitation),
 * regenerate-token (first copyable link), my-candidates (recording a
 * manually sent invitation) and correct-response (a staff correction that
 * first marks a never-contacted reviewer invited). The candidates read returns the same answer so
 * the Invite panel's button mirrors the server.
 */

import { getById as getRequestById } from '../../dataverse/adapters/grant-request.js';
import * as grantProgramAdapter from '../../dataverse/adapters/grant-program.js';
import { linkedCycleCode, linkedCycleExpand } from '../../dataverse/adapters/operations-grant-cycle.js';
import { deriveRecorded, deriveOutcome, isJ27ScopeCycle, PHASE_I_CHAIRS, PHASE_II_PENDING } from '../workbench/j27-read-model.js';
import { readinessOnlyProgramIds, WORKBENCH_PROGRAM_MAX } from '../workbench/program-scope-service.js';
import { workbenchPhaseReleaseAdmitted } from '../../utils/workbench-phase-release.js';

export { INVITATION_HOLD_MESSAGE } from '../../../shared/config/invitationHold.js';

export const INVITATION_HOLD = Object.freeze({ allowed: 'allowed', held: 'held', unavailable: 'unavailable' });

const HOLD_SELECT = 'akoya_requestid,wmkf_phaseistatus,akoya_requeststatus,_wmkf_grantprogram_value';

/**
 * Pure decision for one request row (needs HOLD_SELECT and the linked cycle).
 * `programIds` is the Research scope, or null when the catalog read failed.
 */
export function invitationHoldForRow(row, programIds) {
  if (!row || !isJ27ScopeCycle(linkedCycleCode(row))) return INVITATION_HOLD.allowed;
  if (chairsInvited(row)) return INVITATION_HOLD.allowed;
  if (!Array.isArray(programIds)) return INVITATION_HOLD.unavailable;
  const program = String(row._wmkf_grantprogram_value || '').toLowerCase();
  return programIds.includes(program) ? INVITATION_HOLD.held : INVITATION_HOLD.allowed;
}

function chairsInvited(row) {
  return row.wmkf_phaseistatus === PHASE_I_CHAIRS.invited && row.akoya_requeststatus === PHASE_II_PENDING;
}

/**
 * The hold for one request, read fresh. Any read failure is `unavailable`.
 * @param {string} requestId
 * @returns {Promise<'allowed'|'held'|'unavailable'>}
 */
export async function invitationHoldForRequest(requestId, deps = {}) {
  return readHold(requestId, deps, false);
}

// Only the panel planner can receive 'provisional'. Every delivery path still
// receives 'held' for exactly the same request.
export function panelInvitationState(requestId, deps = {}) {
  return readHold(requestId, deps, true);
}

async function readHold(requestId, deps, panel) {
  if (!(deps.releaseAdmitted ?? workbenchPhaseReleaseAdmitted)()) {
    return panel ? INVITATION_HOLD.unavailable : INVITATION_HOLD.allowed;
  }
  const readRequest = deps.getRequestById ?? getRequestById;
  const listPrograms = deps.listPrograms ?? (() => grantProgramAdapter.listActive({ top: WORKBENCH_PROGRAM_MAX }));
  let row;
  try {
    row = await readRequest(requestId, { select: panel ? HOLD_SELECT + ',statecode,wmkf_phaseiistatus' : HOLD_SELECT, expand: linkedCycleExpand() });
  } catch (error) {
    console.warn('[invitation-hold] request read failed:', error?.code || '', error?.message || error);
    return INVITATION_HOLD.unavailable;
  }
  if (!row) return INVITATION_HOLD.unavailable;
  if (panel && (linkedCycleCode(row) !== 'J27' || row.akoya_requestid?.toLowerCase() !== requestId.toLowerCase()
    || !row._wmkf_grantprogram_value || row.statecode !== 0 || !row.akoya_requeststatus
    || row.wmkf_phaseistatus === undefined || row.wmkf_phaseiistatus === undefined)) return INVITATION_HOLD.unavailable;
  // Invited and Phase II Pending is enough whatever the program: only a request
  // that would be held needs the program catalog.
  if (!isJ27ScopeCycle(linkedCycleCode(row)) || chairsInvited(row)) return INVITATION_HOLD.allowed;
  let programIds = null;
  try {
    const result = await listPrograms();
    programIds = readinessOnlyProgramIds(result?.records || result);
    // An ambiguous or missing Research row cannot place the request: refuse, do not send.
    if (programIds.length === 0) programIds = null;
  } catch (error) {
    console.warn('[invitation-hold] program catalog read failed:', error?.code || '', error?.message || error);
  }
  const hold = invitationHoldForRow(row, programIds);
  if (panel && hold === INVITATION_HOLD.held
    && ['Phase I Pending', 'Proposal Invited', PHASE_II_PENDING].includes(row.akoya_requeststatus)) {
    const recorded = deriveRecorded(row.wmkf_phaseistatus);
    if (recorded.unmapped) return INVITATION_HOLD.unavailable;
    // The two approval fields may arrive separately. Keep the plan intact
    // while the request still awaits Phase II, without releasing invitations.
    if (deriveOutcome(null, recorded, row.wmkf_phaseiistatus) === 'none') {
      return 'provisional';
    }
  }
  return hold;
}
