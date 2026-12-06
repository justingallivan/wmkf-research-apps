/**
 * Pure classifier for the applicant re-tag repair report
 * (scripts/report-applicant-retagged-removals.mjs).
 *
 * Before #698, applicant ingestion could set Recommended on a row staff had
 * removed (unselected, no disposition, not declined), taking it off Removed in
 * Invite Reviewers. A current row in the candidate population (unselected,
 * Recommended, not declined) is `proven` only when its own audit history
 * shows, with every decisive state established rather than assumed:
 *   R  a removal: wmkf_selected true -> false while the disposition was null;
 *   T  a strictly later re-tag (distinct time and transaction): disposition
 *      null -> Recommended while unselected and not declined, with no
 *      selection between R and T;
 *   no audited change of any kind after T;
 *   T before the #698 fix (FIX_CUTOFF), alone at its instant, no later than
 *      the row's modifiedon, and exactly a delta the old writer produced (its
 *      fields only, its source serialization, fill-only descriptive fields),
 *      on a row whose sources carry the applicant token, and filling a
 *      period-valid slot match reason: the one field only slot ingestion
 *      wrote (intake and merge deltas are reported, not proposed).
 * Anything else is `legitimate`, `protected`, or `insufficient_evidence`, with
 * a reason. `proven` is still a proposal: the owner approves each repair.
 *
 * Audit semantics relied on, from this org's own responses
 * (docs/audits/audit-history-shape-2026-10-28-evidence.json): each detail
 * carries AuditRecord (auditid, createdon, operation, transactionid, userid);
 * an update usually omits OldValue for an attribute that was null before.
 * So an omitted OldValue for a changed disposition reads as null, unless the
 * replayed state says otherwise, which makes the row inconclusive. On Create,
 * an omitted attribute is its default (false / null); results say when that
 * default was relied on.
 *
 * Input events: { auditId, createdOn, operation ('Create' | 'Update' | ...),
 * transactionId, actor, oldValue, newValue, untrackedFields, auditDiagnostics }.
 */

const RECOMMENDED = 100000000;
// #698 (merge 1e888e225) stopped ingestion re-tagging staff removals. A re-tag
// after this instant is not the bug this repair targets.
const FIX_CUTOFF = '2026-12-06T15:27:02.000Z';
const INGESTION_FIELDS = new Set([
  'wmkf_applicantdisposition',
  'wmkf_sources',
  'wmkf_suggestionlabel',
  'wmkf_grantcyclecode',
  'wmkf_programarea',
  'wmkf_matchreason',
]);
const FIELDS = {
  selected: { name: 'wmkf_selected', kind: 'boolean', createDefault: false },
  disposition: { name: 'wmkf_applicantdisposition', kind: 'optionset', createDefault: null },
  declined: { name: 'wmkf_declined', kind: 'boolean', createDefault: false },
};
const UNKNOWN = Symbol('unknown');
const INVALID = Symbol('invalid');

function has(obj, key) {
  return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
}

function normalize(kind, value) {
  if (kind === 'boolean') {
    if (value === true || value === false) return value;
    return value == null ? UNKNOWN : INVALID;
  }
  if (value == null) return null;
  return Number.isInteger(value) ? value : INVALID;
}

function summarize(event) {
  return {
    auditId: event.auditId ?? null,
    createdOn: event.createdOn ?? null,
    operation: event.operation ?? null,
    transactionId: event.transactionId ?? null,
    actor: event.actor ?? null,
    oldValue: event.oldValue || {},
    newValue: event.newValue || {},
    untrackedFields: event.untrackedFields || [],
  };
}

function sourceTokens(sources) {
  return String(sources || '').split(',').map((token) => token.trim()).filter(Boolean);
}

function hasApplicantToken(sources) {
  return sourceTokens(sources).includes('applicant');
}

// The match reasons the slot caller wrote, each in its own period: the legacy
// literal until 2001620a9, the short one after. A day of deploy overlap is
// allowed for the legacy literal. Any other filled text is someone else's.
const SHORT_REASON_FROM = '2026-11-21T01:50:57.000Z';
const DAY_MS = 24 * 60 * 60 * 1000;
function slotMatchReasonPossible(reason, at) {
  const t = Date.parse(at);
  if (reason === 'Recommended by applicant.') return t >= Date.parse(SHORT_REASON_FROM);
  if (reason === 'Recommended by applicant (legacy reviewer slot).') return t < Date.parse(SHORT_REASON_FROM) + DAY_MS;
  return false;
}

function serializeSources(sources) {
  return Array.from(new Set([...sourceTokens(sources), 'applicant'])).join(',');
}

const FILL_ONLY_FIELDS = ['wmkf_suggestionlabel', 'wmkf_grantcyclecode', 'wmkf_programarea', 'wmkf_matchreason'];
// Clock skew allowed between an audit createdon and the row's modifiedon.
const MODIFIED_TOLERANCE_MS = 2000;

/**
 * Whether a re-tag delta is one the pre-#698 ingestion writer could make: it
 * touched only its own fields, set Recommended, kept every existing source
 * token while adding `applicant`, and only filled descriptive fields that
 * were empty.
 */
function matchesIngestionWriter(event) {
  const oldValue = event.oldValue || {};
  const newValue = event.newValue || {};
  const keys = new Set([...Object.keys(oldValue), ...Object.keys(newValue)]);
  if ((event.untrackedFields || []).length > 0) return false;
  if (![...keys].every((key) => INGESTION_FIELDS.has(key))) return false;
  if (newValue.wmkf_applicantdisposition !== RECOMMENDED) return false;
  if (has(oldValue, 'wmkf_sources') || has(newValue, 'wmkf_sources')) {
    // The writer's exact serialization: deduplicated old tokens, then `applicant`.
    if (newValue.wmkf_sources !== serializeSources(oldValue.wmkf_sources)) return false;
  }
  if (has(newValue, 'wmkf_matchreason') && !slotMatchReasonPossible(newValue.wmkf_matchreason, event.createdOn)) return false;
  // The slot caller's only label shape since 79a284040: `${title} — ${name}`.
  if (has(newValue, 'wmkf_suggestionlabel') && !/^.+ — .+$/s.test(String(newValue.wmkf_suggestionlabel || ''))) return false;
  for (const field of FILL_ONLY_FIELDS) {
    if (has(oldValue, field) && oldValue[field] != null && oldValue[field] !== '') return false;
    if (has(oldValue, field) && !has(newValue, field)) return false;
  }
  return true;
}

/**
 * @param {Object} args
 * @param {Object} args.row - current suggestion row (raw Dataverse fields)
 * @param {Array} args.events - normalized audit details for this row
 * @param {boolean} args.historyComplete - every history page was read
 * @param {(row: Object) => boolean} args.isCandidateOnlyRow - engagement guard
 */
function classifyRetaggedRemoval({ row, events, historyComplete, isCandidateOnlyRow }) {
  const result = (decision, reason, extra = {}) => ({ decision, reason, ...extra });

  if (!(row?.wmkf_selected === false
    && row?.wmkf_applicantdisposition === RECOMMENDED
    && row?.wmkf_declined !== true)) {
    return result('legitimate', 'not_in_candidate_population');
  }
  if (!isCandidateOnlyRow(row)) return result('protected', 'engagement_recorded');
  if (!historyComplete) return result('insufficient_evidence', 'history_incomplete');
  if (!Array.isArray(events) || events.length === 0) {
    return result('insufficient_evidence', 'no_history');
  }
  if (events.some((e) => !e?.auditId || !e?.createdOn || !e?.operation || Number.isNaN(Date.parse(e.createdOn)))) {
    return result('insufficient_evidence', 'audit_record_missing');
  }
  // Dataverse flags attributes it could not render in a detail
  // (InvalidNewValueAttributes, DeletedAttributes): that delta is incomplete.
  const flagged = events.filter((e) => (e.auditDiagnostics || []).length > 0);
  if (flagged.length > 0) {
    return result('insufficient_evidence', 'audit_detail_incomplete', {
      flaggedDetails: flagged.map((e) => ({ auditId: e.auditId, createdOn: e.createdOn, attributes: e.auditDiagnostics })),
    });
  }

  const ordered = events
    .map((event, index) => ({ event, index }))
    .sort((a, b) => (Date.parse(a.event.createdOn) - Date.parse(b.event.createdOn)) || (a.index - b.index))
    .map(({ event }) => event);

  const state = { selected: UNKNOWN, disposition: UNKNOWN, declined: UNKNOWN };
  // Last evidenced value of each field the old writer wrote (null when the
  // row was created without it; this org omits a null old value).
  const TEXT_FIELDS = ['wmkf_sources', ...FILL_ONLY_FIELDS];
  const text = Object.fromEntries(TEXT_FIELDS.map((field) => [field, UNKNOWN]));
  let textBeforeRetag = null;
  const blank = (value) => value == null || value === '';
  const assumptions = new Set();
  const touches = (event, field) => has(event.oldValue, field) || has(event.newValue, field)
    || (event.operation === 'Create');
  // Events at the same instant have no order: if one touches selection and
  // another the disposition, which came first can't be read from the audit.
  const byInstant = new Map();
  for (const event of ordered) {
    const key = Date.parse(event.createdOn);
    byInstant.set(key, [...(byInstant.get(key) || []), event]);
  }
  const tiedDecisive = [...byInstant.values()].some((group) => group.length > 1
    && group.some((e) => touches(e, FIELDS.selected.name))
    && group.some((e) => touches(e, FIELDS.disposition.name)));
  let sawCreate = false;
  let recommendedBeforeRemoval = false;
  let removal = null;
  let retag = null;
  let selectedSinceRemoval = false;
  let afterRetag = null;
  let inconclusive = null;
  const flag = (reason) => { inconclusive = inconclusive || reason; };
  if (tiedDecisive) flag('tied_selection_and_disposition_events');

  for (const event of ordered) {
    const oldValue = event.oldValue || {};
    const newValue = event.newValue || {};

    if (retag) {
      // Nothing may follow the re-tag the repair would undo.
      afterRetag = afterRetag || summarize(event);
      continue;
    }

    const before = { ...state };
    const textBefore = { ...text };
    for (const field of TEXT_FIELDS) {
      if (event.operation === 'Create') {
        text[field] = has(newValue, field) ? (newValue[field] ?? null) : null;
      } else if (has(newValue, field) || has(oldValue, field)) {
        const old = has(oldValue, field) ? (oldValue[field] ?? null) : null;
        if (text[field] !== UNKNOWN && !(blank(text[field]) && blank(old)) && text[field] !== old) {
          flag(`contradictory_${field}_history`);
        }
        text[field] = has(newValue, field) ? (newValue[field] ?? null) : null;
      }
    }

    if (event.operation === 'Create') {
      sawCreate = true;
      for (const [key, field] of Object.entries(FIELDS)) {
        if (has(newValue, field.name)) {
          const value = normalize(field.kind, newValue[field.name]);
          if (value === INVALID || value === UNKNOWN) flag(`unsupported_${key}_value`);
          state[key] = value === INVALID || value === UNKNOWN ? UNKNOWN : value;
        } else {
          state[key] = field.createDefault;
          assumptions.add(`create_default_${key}`);
        }
      }
      if (state.disposition === RECOMMENDED) recommendedBeforeRemoval = true;
      continue;
    }

    for (const [key, field] of Object.entries(FIELDS)) {
      const inOld = has(oldValue, field.name);
      const inNew = has(newValue, field.name);
      if (!inOld && !inNew) continue;
      let old;
      if (inOld) {
        old = normalize(field.kind, oldValue[field.name]);
      } else if (field.kind === 'optionset') {
        // This org omits a null old value from an update's OldValue.
        old = null;
        assumptions.add(`omitted_old_${key}_read_as_null`);
      } else {
        old = UNKNOWN;
      }
      if (old === INVALID) { flag(`unsupported_${key}_value`); old = UNKNOWN; }
      if (old !== UNKNOWN) {
        if (before[key] === UNKNOWN) before[key] = old;
        else if (before[key] !== old) flag(`contradictory_${key}_history`);
      }
      let next = inNew ? normalize(field.kind, newValue[field.name]) : (field.kind === 'optionset' ? null : UNKNOWN);
      if (next === INVALID) { flag(`unsupported_${key}_value`); next = UNKNOWN; }
      state[key] = next;
    }

    if (removal && state.selected !== false) selectedSinceRemoval = true;

    if (before.selected === true && state.selected === false) {
      if (before.disposition === null) {
        removal = summarize(event);
        selectedSinceRemoval = false;
      } else if (before.disposition === RECOMMENDED) {
        recommendedBeforeRemoval = true;
      } else {
        flag('disposition_unknown_at_removal');
      }
    }

    const dispositionTouched = has(newValue, FIELDS.disposition.name) || has(oldValue, FIELDS.disposition.name);
    if (dispositionTouched && state.disposition === RECOMMENDED && before.disposition !== RECOMMENDED) {
      if (before.disposition !== null) {
        flag('disposition_unknown_at_retag');
      } else if (!removal) {
        recommendedBeforeRemoval = true;
      } else if (selectedSinceRemoval) {
        flag('selected_between_removal_and_retag');
      } else if (state.selected !== false || state.declined !== false) {
        flag('selection_or_decline_unknown_at_retag');
      } else {
        retag = summarize(event);
        textBeforeRetag = textBefore;
      }
    }
  }

  const evidence = { removal, retag, afterRetag, assumptions: [...assumptions].sort() };
  if (retag) {
    if (inconclusive) return result('insufficient_evidence', inconclusive, evidence);
    if (afterRetag) return result('insufficient_evidence', 'changed_after_retag', evidence);
    if (removal.createdOn === retag.createdOn
      || (removal.transactionId && removal.transactionId === retag.transactionId)) {
      return result('insufficient_evidence', 'removal_and_retag_not_ordered', evidence);
    }
    // T must be last for certain: alone at its instant.
    if ((byInstant.get(Date.parse(retag.createdOn)) || []).length > 1) {
      return result('insufficient_evidence', 'retag_shares_its_timestamp', evidence);
    }
    if (Date.parse(retag.createdOn) >= Date.parse(FIX_CUTOFF)) {
      return result('insufficient_evidence', 'retag_after_fix', evidence);
    }
    // An unaudited write after T would leave the history ending at T while
    // the current version (and its ETag) is newer.
    const modifiedOn = Date.parse(row.modifiedon);
    if (Number.isNaN(modifiedOn) || modifiedOn - Date.parse(retag.createdOn) > MODIFIED_TOLERANCE_MS) {
      return result('insufficient_evidence', 'row_modified_after_retag', evidence);
    }
    // The current sources must be exactly what T left: T's own value when it
    // changed them, otherwise a value the writer's serializer leaves as is.
    // When the sources before T are evidenced, the writer's serializer must
    // explain T's (non-)change from them.
    const sourcesBeforeRetag = textBeforeRetag.wmkf_sources;
    const sourcesConsistent = has(retag.newValue, 'wmkf_sources')
      ? row.wmkf_sources === retag.newValue.wmkf_sources
      : typeof row.wmkf_sources === 'string'
        && row.wmkf_sources === serializeSources(row.wmkf_sources)
        && (sourcesBeforeRetag === UNKNOWN || sourcesBeforeRetag === row.wmkf_sources);
    // Each descriptive field T filled must have been empty before (as far as
    // the history shows) and must still hold what T wrote.
    const fillsValid = FILL_ONLY_FIELDS.every((field) => (
      !has(retag.newValue, field)
      || (row[field] === retag.newValue[field]
        && (textBeforeRetag[field] === UNKNOWN || blank(textBeforeRetag[field])))
    ));
    // Slot ingestion always supplied a match reason and filled it when empty,
    // so a slot-shaped T (any descriptive fill) leaves one on the row, and
    // fills it itself when the history shows it was blank.
    const slotShaped = FILL_ONLY_FIELDS.some((field) => has(retag.newValue, field));
    const reasonPresent = !slotShaped || (
      !blank(row.wmkf_matchreason)
      && (has(retag.newValue, 'wmkf_matchreason') || !blank(textBeforeRetag.wmkf_matchreason))
    );
    // Since nothing followed T, every field the history evidences must equal
    // the current row.
    const replayMatchesRow = TEXT_FIELDS.every((field) => (
      text[field] === UNKNOWN || (blank(text[field]) && blank(row[field])) || text[field] === row[field]
    ));
    if (!matchesIngestionWriter(retag) || !sourcesConsistent || !fillsValid || !reasonPresent || !replayMatchesRow) {
      return result('insufficient_evidence', 'retag_writer_unclear', evidence);
    }
    // Only a filled slot match reason pins T to applicant ingestion. The Power
    // Automate intake flow also appends `applicant`, sets Recommended and
    // writes a `{title} — {name}` label, but never a match reason
    // (docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md); a pre-8661f0eaa merge
    // and ingestion's create-race path wrote sources and disposition only.
    // Those shapes stay visible to the owner, not proposed for repair.
    if (!has(retag.newValue, 'wmkf_matchreason')) {
      return result('insufficient_evidence', 'writer_ambiguous_ingestion_merge_or_intake', evidence);
    }
    return result('proven', 'staff_removal_then_retag', { ...evidence, writer: 'applicant_ingestion' });
  }
  if (inconclusive) return result('insufficient_evidence', inconclusive, evidence);
  if (recommendedBeforeRemoval) return result('legitimate', 'recommended_before_any_staff_removal', evidence);
  if (!sawCreate) return result('insufficient_evidence', 'history_starts_after_create', evidence);
  return result('insufficient_evidence', 'no_ordered_removal_and_retag', evidence);
}

/**
 * Attribute names Dataverse flags as unrenderable in one audit detail
 * (InvalidNewValueAttributes, DeletedAttributes); any makes the delta
 * incomplete. The Web API serializes these as arrays or as a collection
 * object `{ Count, Keys, Values }` (see tests/unit/cycle-calendar-service.test.js),
 * so the names are the array items or `Keys`, never the object's own keys.
 * A collection that reports a count but no readable keys counts as flagged.
 */
function auditDiagnostics(detail) {
  const names = (value) => {
    if (value == null) return [];
    if (Array.isArray(value)) return value.map(String);
    if (typeof value !== 'object') return ['unreadable'];
    const hasValues = Array.isArray(value.Values) ? value.Values.length > 0 : value.Values != null;
    if (Array.isArray(value.Keys) && value.Keys.length > 0) return value.Keys.map(String);
    // No readable names, but a count or values say something is there.
    if (Number(value.Count) > 0 || hasValues) return ['unreadable'];
    if (Array.isArray(value.Keys)) return [];
    return Object.keys(value).filter((key) => !key.startsWith('@') && !['Count', 'Keys', 'Values'].includes(key));
  };
  return [...names(detail?.InvalidNewValueAttributes), ...names(detail?.DeletedAttributes)].sort();
}

module.exports = { classifyRetaggedRemoval, auditDiagnostics, RECOMMENDED, FIX_CUTOFF };
