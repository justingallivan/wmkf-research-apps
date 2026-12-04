/**
 * Intake request fields a Test Request Factory clone copies verbatim from its
 * source (owner, 2026-12-03): what Connor's Research intake steps 1 and 3 write
 * on `akoya_request` (docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md sections 3
 * and 5), so a clone of a J27 request carries them as intake left them.
 *
 * Never copied (the Factory or staff own them, or they start Connor's flows):
 * `wmkf_phaseistatus`, `akoya_submissionaccepted`,
 * `wmkf_phistaffversioncompleteflag`, `wmkf_readyforreview`, `wmkf_grantcycle`,
 * `wmkf_projectleader`, `wmkf_type`, `wmkf_ai_riskflags`, and the status
 * tracking row's `wmkf_ingeststage`.
 *
 * Contract:
 *  - one closed, ordered allowlist; the create body's hash covers the values,
 *    so a reserved run is bound to exactly what was exported;
 *  - the export reads only the columns the source environment has, and the
 *    preflight only the target's; a column the target lacks, or of a type this
 *    module does not copy, is omitted and reported, never a blocker;
 *  - the one lookup (primary discipline, a keyword-table row) is bound only
 *    when the destination is Production, the environment every bundle comes
 *    from, since its id means nothing elsewhere;
 *  - verify reads the copied columns back and compares them exactly.
 */

/** Copied as their live type allows (String/Memo, Boolean, Picklist, Integer). */
export const INTAKE_VALUE_FIELDS = Object.freeze([
  'wmkf_excludedreviewers',
  'wmkf_wmkfprojectdescription',
  'wmkf_layabstract',
  'wmkf_ai_methodologysummary',
  'wmkf_ai_teaminfo',
  'wmkf_recommendationrationale',
  'wmkf_ai_keywords',
  'wmkf_ai_methodologies',
  'wmkf_ai_pdscores',
  'wmkf_ai_injectionflag',
  'wmkf_ai_injectionnotes',
  'wmkf_ai_compliancecheck',
  'wmkf_ai_complianceissues',
  'wmkf_ai_fitassessment',
  'wmkf_ai_fitrationale',
  'wmkf_numberofyearsoffunding',
  'wmkf_request_type',
]);

/** Lookups: logical name -> referenced entity and its entity set. */
export const INTAKE_LOOKUP_FIELDS = Object.freeze({
  wmkf_programareaserved: Object.freeze({ entity: 'wmkf_programlevel3', entitySet: 'wmkf_programlevel3s' }),
});

export const INTAKE_FIELDS = Object.freeze([...INTAKE_VALUE_FIELDS, ...Object.keys(INTAKE_LOOKUP_FIELDS)]);

const COPIED_TYPES = new Set(['String', 'Memo', 'Boolean', 'Picklist', 'Integer']);
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The largest intake text column is 100,000 characters (wmkf_ai_pdscores).
export const INTAKE_TEXT_MAX_CHARS = 100_000;

const isLookup = (field) => Object.hasOwn(INTAKE_LOOKUP_FIELDS, field);
const lookupValueKey = (field) => `_${field}_value`;

function okBody(label, response) {
  if (!response?.ok) throw new Error(`${label} failed (${response?.status ?? 'no status'}).`);
  return response.body || {};
}

/** The live akoya_request attribute rows for the intake fields an environment has (missing ones absent). */
export async function readIntakeAttributeRows(client) {
  const filter = INTAKE_FIELDS.map((field) => `LogicalName eq '${field}'`).join(' or ');
  const body = okBody('intake attribute metadata', await client.get(
    "/EntityDefinitions(LogicalName='akoya_request')/Attributes"
      + '?$select=LogicalName,AttributeType,IsValidForCreate'
      + `&$filter=${encodeURIComponent(filter)}`,
  ));
  return new Map((body.value || []).filter((row) => INTAKE_FIELDS.includes(row.LogicalName)).map((row) => [row.LogicalName, row]));
}

/**
 * Validate and canonicalise an `intakeFields` bundle section: allowlisted
 * keys only, in allowlist order; a string, boolean or integer value for a
 * value field, a GUID for a lookup. Absent and empty values are not kept.
 */
export function projectIntakeFields(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Source bundle intake fields are invalid.');
  for (const key of Object.keys(value)) {
    if (!INTAKE_FIELDS.includes(key)) throw new Error(`Source bundle intake field ${key} is not allowed.`);
  }
  const projected = {};
  for (const field of INTAKE_FIELDS) {
    const fieldValue = value[field];
    if (fieldValue === undefined || fieldValue === null || fieldValue === '') continue;
    if (isLookup(field)) {
      if (typeof fieldValue !== 'string' || !GUID.test(fieldValue)) throw new Error(`Source bundle intake field ${field} is not a GUID.`);
      projected[field] = fieldValue.toLowerCase();
    } else if (typeof fieldValue === 'string') {
      if (fieldValue.length > INTAKE_TEXT_MAX_CHARS) throw new Error(`Source bundle intake field ${field} is too long.`);
      projected[field] = fieldValue;
    } else if (typeof fieldValue === 'boolean' || Number.isSafeInteger(fieldValue)) {
      projected[field] = fieldValue;
    } else {
      throw new Error(`Source bundle intake field ${field} has an unsupported value.`);
    }
  }
  return projected;
}

/**
 * Export side: read the source Request's intake fields, selecting only the
 * columns the source environment has. Returns the canonical section.
 */
export async function readSourceIntakeFields(client, requestId) {
  if (!GUID.test(requestId || '')) throw new Error('Source Request id is invalid.');
  const present = await readIntakeAttributeRows(client);
  const select = INTAKE_FIELDS.filter((field) => present.has(field))
    .map((field) => (isLookup(field) ? lookupValueKey(field) : field));
  if (!select.length) return {};
  const row = okBody('source intake fields', await client.get(`/akoya_requests(${requestId})?$select=${select.join(',')}`));
  const raw = {};
  for (const field of INTAKE_FIELDS) {
    if (!present.has(field)) continue;
    raw[field] = isLookup(field) ? row[lookupValueKey(field)] : row[field];
  }
  return projectIntakeFields(raw);
}

/**
 * Preflight side: the target's metadata for the intake fields, keyed by
 * logical name. A field the target lacks is absent. String/Memo carry
 * maxLength, Integer its range, a lookup its verified navigation property.
 */
export async function buildIntakeMetadata(client) {
  const rows = await readIntakeAttributeRows(client);
  const metadata = {};
  for (const [field, row] of rows) {
    metadata[field] = { createable: row.IsValidForCreate === true, type: row.AttributeType };
  }
  const ofType = (...types) => [...rows.values()].filter((row) => types.includes(row.AttributeType)).map((row) => row.LogicalName);
  for (const [cast, fields, select] of [
    ['String', ofType('String'), 'MaxLength'],
    ['Memo', ofType('Memo'), 'MaxLength'],
    ['Integer', ofType('Integer'), 'MinValue,MaxValue'],
  ]) {
    if (!fields.length) continue;
    const filter = fields.map((field) => `LogicalName eq '${field}'`).join(' or ');
    const body = okBody(`intake ${cast} metadata`, await client.get(
      "/EntityDefinitions(LogicalName='akoya_request')/Attributes"
        + `/Microsoft.Dynamics.CRM.${cast}AttributeMetadata?$select=LogicalName,${select}`
        + `&$filter=${encodeURIComponent(filter)}`,
    ));
    for (const row of body.value || []) {
      if (!metadata[row.LogicalName]) continue;
      if (cast === 'Integer') Object.assign(metadata[row.LogicalName], { minValue: row.MinValue, maxValue: row.MaxValue });
      else metadata[row.LogicalName].maxLength = row.MaxLength;
    }
  }
  for (const [field, { entity }] of Object.entries(INTAKE_LOOKUP_FIELDS)) {
    if (!metadata[field]) continue;
    const body = okBody(`${field} relationship metadata`, await client.get(
      "/EntityDefinitions(LogicalName='akoya_request')/ManyToOneRelationships"
        + '?$select=ReferencedEntity,ReferencingAttribute,ReferencingEntityNavigationPropertyName'
        + `&$filter=${encodeURIComponent(`ReferencingAttribute eq '${field}'`)}`,
    ));
    const relationships = body.value || [];
    if (relationships.length === 1 && relationships[0].ReferencedEntity === entity
        && /^\w+$/.test(relationships[0].ReferencingEntityNavigationPropertyName || '')) {
      Object.assign(metadata[field], { lookupEntity: entity, navigationProperty: relationships[0].ReferencingEntityNavigationPropertyName });
    }
  }
  return metadata;
}

function valueFits(spec, value) {
  if (!spec || spec.createable !== true || !COPIED_TYPES.has(spec.type)) return 'not copyable on the target';
  if (spec.type === 'String' || spec.type === 'Memo') {
    if (typeof value !== 'string') return 'not text';
    if (!Number.isInteger(spec.maxLength) || spec.maxLength < 1) return 'target length unknown';
    if (value.length > spec.maxLength) return 'longer than the target column';
    return null;
  }
  if (spec.type === 'Boolean') return typeof value === 'boolean' ? null : 'not a yes/no value';
  if (!Number.isSafeInteger(value)) return 'not a whole number';
  if (spec.type === 'Integer' && (!Number.isFinite(spec.minValue) || !Number.isFinite(spec.maxValue)
      || value < spec.minValue || value > spec.maxValue)) return 'outside the target range';
  return null;
}

/**
 * The create-body entries for a bundle's intake fields, in allowlist order,
 * and the fields left out with the reason. `bindLookups` is true only for a
 * Production destination. A copied value that names the source Request is a
 * blocker: the production write fence refuses any body that does.
 */
export function compileIntakeBody(intakeFields, intakeMetadata, { bindLookups, sourceRequestId }) {
  const fields = projectIntakeFields(intakeFields ?? {});
  const body = {};
  const omitted = [];
  const blockers = [];
  for (const [field, value] of Object.entries(fields)) {
    const spec = intakeMetadata?.[field];
    if (isLookup(field)) {
      const { entity, entitySet } = INTAKE_LOOKUP_FIELDS[field];
      if (!bindLookups) { omitted.push({ field, reason: 'lookup ids are bound only on Production' }); continue; }
      if (!spec || spec.createable !== true || spec.lookupEntity !== entity || !spec.navigationProperty) {
        omitted.push({ field, reason: 'not copyable on the target' });
        continue;
      }
      body[`${spec.navigationProperty}@odata.bind`] = `/${entitySet}(${value})`;
      continue;
    }
    const reason = valueFits(spec, value);
    if (reason) { omitted.push({ field, reason }); continue; }
    if (typeof value === 'string' && sourceRequestId && value.toLowerCase().includes(String(sourceRequestId).toLowerCase())) {
      blockers.push({ code: 'INTAKE_NAMES_SOURCE', field, detail: 'The copied value names the source Request.' });
      continue;
    }
    body[field] = value;
  }
  return { body, omitted, blockers };
}

/** The `$select` for reading a clone's copied intake fields back. */
export function intakeReadbackSelect(createBody) {
  const select = INTAKE_VALUE_FIELDS.filter((field) => Object.hasOwn(createBody || {}, field));
  for (const field of Object.keys(INTAKE_LOOKUP_FIELDS)) {
    if (intakeBoundLookupId(createBody, field)) select.push(lookupValueKey(field));
  }
  return select;
}

function intakeBoundLookupId(createBody, field) {
  const { entitySet } = INTAKE_LOOKUP_FIELDS[field];
  for (const [key, value] of Object.entries(createBody || {})) {
    if (!key.endsWith('@odata.bind')) continue;
    const match = new RegExp(`^/${entitySet}\\(([0-9a-f-]{36})\\)$`, 'i').exec(String(value));
    if (match) return match[1].toLowerCase();
  }
  return null;
}

/** Exact comparison of the clone's read-back intake fields with what the create body sent. */
export function verifyIntakeReadback(createBody, row) {
  const failures = [];
  for (const field of INTAKE_VALUE_FIELDS) {
    if (!Object.hasOwn(createBody || {}, field)) continue;
    if (row?.[field] !== createBody[field]) failures.push(`intake field ${field} mismatch`);
  }
  for (const field of Object.keys(INTAKE_LOOKUP_FIELDS)) {
    const expected = intakeBoundLookupId(createBody, field);
    if (expected && String(row?.[lookupValueKey(field)] ?? '').toLowerCase() !== expected) failures.push(`intake field ${field} mismatch`);
  }
  return failures;
}

/** Verify step: read the copied intake columns back (none copied -> no read). */
export async function readAndVerifyIntakeFields(client, requestId, createBody) {
  const select = intakeReadbackSelect(createBody);
  if (!select.length) return [];
  const row = okBody('clone intake readback', await client.get(`/akoya_requests(${requestId})?$select=${select.join(',')}`));
  return verifyIntakeReadback(createBody, row);
}
