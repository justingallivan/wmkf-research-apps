/**
 * PD Notes (`wmkf_pdnotes`): one shared, staff-only note per J27 request
 * (docs/plans/J27_PD_NOTES_PLAN_2026-12-09.md, owner decisions 2026-12-09).
 *
 * A save compares the notes themselves, not the whole request: the editor
 * sends the hash of the notes it loaded, and the save goes through only while
 * the stored notes still have that hash. The PATCH then carries the ETag of a
 * fresh read, so a write between the read and the PATCH is refused (412) and
 * retried once. Other writes to the request (status, the other staff fields,
 * the triage close) do not refuse a notes save.
 */
import { containsDiscussion } from '../../../shared/utils/staff-html';
import { createHash } from 'crypto';
import { readSavedAt, recordFieldSave } from './field-save-ledger';
import { getById, updateById } from '../../dataverse/adapters/grant-request';
import { linkedCycleCode, linkedCycleExpand } from '../../dataverse/adapters/operations-grant-cycle';
import { isJ27ScopeCycle } from './j27-read-model';
import { isDataverseRecordNotFound } from '../../dataverse/core/errors';
import { ServiceHttpError } from '../service-http-error';

export const PD_NOTES_MAX = 100000;
const ETAG = /^W\/"[0-9]+"$/;

/** SHA-256 hex of the stored notes; Dataverse null reads as ''. */
export function hashNotes(value) {
  return createHash('sha256').update(value ?? '', 'utf8').digest('hex');
}

const coded = (message, code, httpStatus = 409) => new ServiceHttpError(message, {
  httpStatus, code, body: { error: message, code },
});

async function readNotesRow(requestId) {
  const row = await getById(requestId, {
    select: 'akoya_requestid,wmkf_pdnotes',
    expand: linkedCycleExpand(),
  }).catch((error) => {
    if (isDataverseRecordNotFound(error)) return null;
    throw error;
  });
  if (!row?.akoya_requestid || !isJ27ScopeCycle(linkedCycleCode(row))) {
    throw new ServiceHttpError('Request not found.', { httpStatus: 404 });
  }
  return { notes: row.wmkf_pdnotes ?? '', etag: row._etag ?? null };
}

async function notesReceipt(requestId, notes) {
  const notesHash = hashNotes(notes);
  const savedAt = await readSavedAt(requestId, 'pd-notes', { notesHash });
  return { notes, notesHash, savedAt };
}

// Staff-only comparison. No note text goes to the discussion store or MCP.
export async function savedNotesContainDraft(requestId, draft) {
  const { notes } = await readNotesRow(requestId);
  return containsDiscussion(notes, draft);
}

export async function getPdNotes(requestId) {
  const { notes } = await readNotesRow(requestId);
  return notesReceipt(requestId, notes);
}

/**
 * `beforeWrite` is required: the route's admission re-check, run before each PATCH.
 * Returns the saved notes and their hash, the editor's new base.
 */
export async function savePdNotes({ requestId, notes, baseHash, actor, beforeWrite }) {
  if (typeof beforeWrite !== 'function') throw new TypeError('beforeWrite is required');
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const current = await readNotesRow(requestId);
    // Already saved (for example a repeated POST after a lost reply): nothing to write.
    if (current.notes === notes) return notesReceipt(requestId, notes);
    if (hashNotes(current.notes) !== baseHash) {
      throw coded('Someone else changed the PD Notes.', 'notes_changed');
    }
    // Without a concrete ETag the PATCH would go out unconditionally: refuse.
    if (typeof current.etag !== 'string' || !ETAG.test(current.etag)) {
      throw new Error('PD Notes save refused: the request version is missing.');
    }
    await beforeWrite();
    try {
      await updateById(requestId, { wmkf_pdnotes: notes || null }, {
        ifMatch: current.etag, actingUserSystemId: actor, noFallback: true,
      });
    } catch (error) {
      // Something else wrote the request between the read and the PATCH: read again once.
      if (error?.status !== 412) throw error;
      if (attempt === 0) continue;
      throw coded('The request is being updated. Try again.', 'busy');
    }
    break;
  }
  const notesHash = hashNotes(notes);
  const savedAt = await recordFieldSave(requestId, 'pd-notes', { notesHash }, actor);
  return { notes, notesHash, savedAt };
}
