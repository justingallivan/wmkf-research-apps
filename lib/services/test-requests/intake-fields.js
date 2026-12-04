/**
 * Intake request fields a Test Request Factory clone copies verbatim from its
 * source (owner, 2026-12-03): what Connor's Research intake steps 1 and 3 write
 * on `akoya_request` (docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md sections 3
 * and 5), so a clone of a J27 request carries them as intake left them.
 *
 * Never copied (the Factory or staff own them, or they start Connor's flows):
 * `wmkf_phaseistatus`, `akoya_submissionaccepted`,
 * `wmkf_phistaffversioncompleteflag`, `wmkf_readyforreview`, `wmkf_grantcycle`,
 * `wmkf_projectleader`, `wmkf_type`, `wmkf_request_type` (likeliest to be
 * defaulted by the platform; read only by honoraria and the Explorer),
 * `wmkf_ai_riskflags`, and the status tracking row's `wmkf_ingeststage`.
 *
 * Contract:
 *  - one closed, ordered allowlist; the create body's hash covers the values,
 *    so a reserved run is bound to exactly what was exported;
 *  - the export reads only the columns the source environment has, and skips
 *    a value of a shape it does not copy; the preflight reads the target's
 *    metadata only when the section has a value; a column the target lacks,
 *    a value that does not fit, or one naming the source Request is left out
 *    and reported (`omitted`), never a blocker, so the rest of the clone
 *    (documents, staff version) still goes ahead;
 *  - the one lookup (primary discipline, a keyword-table row) is bound only
 *    when the destination is Production, the environment every bundle comes
 *    from, since its id means nothing elsewhere;
 *  - verify reads the copied columns back and compares them exactly.
 */

/** Copied as their live type allows (String/Memo, Boolean, Picklist, Integer). */
// wmkf_request_type is deliberately absent (see the header).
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
  // Written only when a submission does not follow the instructions (map section 9).
  'wmkf_ai_compliancesummary',
  'wmkf_ai_fitassessment',
  'wmkf_ai_fitrationale',
  'wmkf_numberofyearsoffunding',
]);

/** Lookups: logical name -> referenced entity and its entity set. */
export const INTAKE_LOOKUP_FIELDS = Object.freeze({
  wmkf_programareaserved: Object.freeze({ entity: 'wmkf_programlevel3', entitySet: 'wmkf_programlevel3s' }),
});

export const INTAKE_FIELDS = Object.freeze([...INTAKE_VALUE_FIELDS, ...Object.keys(INTAKE_LOOKUP_FIELDS)]);

/** Staff-facing names, for the form's "left out" note. */
export const INTAKE_FIELD_LABELS = Object.freeze({
  wmkf_excludedreviewers: 'Excluded reviewers',
  wmkf_wmkfprojectdescription: 'Short title',
  wmkf_layabstract: 'Executive summary',
  wmkf_ai_methodologysummary: 'Methodology summary',
  wmkf_ai_teaminfo: 'Personnel summary',
  wmkf_recommendationrationale: 'Generated rationale',
  wmkf_ai_keywords: 'Keywords',
  wmkf_ai_methodologies: 'Methodologies',
  wmkf_ai_pdscores: 'PD expertise scores',
  wmkf_ai_injectionflag: 'Hidden-instruction flag',
  wmkf_ai_injectionnotes: 'Hidden-instruction notes',
  wmkf_ai_compliancecheck: 'Compliance check',
  wmkf_ai_complianceissues: 'Compliance issues',
  wmkf_ai_compliancesummary: 'Compliance summary',
  wmkf_ai_fitassessment: 'Fit assessment',
  wmkf_ai_fitrationale: 'Fit rationale',
  wmkf_numberofyearsoffunding: 'Years of funding',
  wmkf_programareaserved: 'Primary discipline',
});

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
  const fields = {};
  for (const field of INTAKE_FIELDS) {
    if (!present.has(field)) continue;
    const value = isLookup(field) ? row[lookupValueKey(field)] : row[field];
    try {
      Object.assign(fields, projectIntakeFields({ [field]: value }));
    } catch {
      // A value of a shape this module does not copy is skipped, not fatal.
    }
  }
  return projectIntakeFields(fields);
}

/** The intake fields a bundle carries values for: the target metadata a preflight reads. */
export function bundleIntakeFieldNames(bundle) {
  return bundleHasIntakeFields(bundle) ? Object.keys(bundle.intakeFields) : [];
}

/** True when a bundle carries at least one intake value (only then is target metadata read). */
export function bundleHasIntakeFields(bundle) {
  return bundle?.version === 5 && bundle.intakeFields !== undefined && Object.keys(bundle.intakeFields).length > 0;
}

/**
 * Preflight side: the target's metadata for the intake fields, keyed by
 * logical name. A field the target lacks is absent. String/Memo carry
 * maxLength, Integer its range, a lookup its verified navigation property.
 */
export async function buildIntakeMetadata(client, fields = INTAKE_FIELDS) {
  const wanted = new Set(fields);
  const rows = new Map([...(await readIntakeAttributeRows(client))].filter(([field]) => wanted.has(field)));
  const metadata = {};
  for (const [field, row] of rows) {
    metadata[field] = { createable: row.IsValidForCreate === true, type: row.AttributeType };
  }
  // Details only for the fields this bundle carries, one read per attribute
  // (the form basic-clone-steps.js getMaxLength uses). A read that fails
  // leaves that field without details, so it is left out, not fatal.
  const attribute = (field, cast, query) => client.get(
    `/EntityDefinitions(LogicalName='akoya_request')/Attributes(LogicalName='${field}')`
      + `/Microsoft.Dynamics.CRM.${cast}AttributeMetadata?${query}`,
  );
  for (const [field, row] of rows) {
    const cast = row.AttributeType;
    try {
      if (cast === 'String' || cast === 'Memo') {
        metadata[field].maxLength = okBody(`${field} metadata`, await attribute(field, cast, '$select=MaxLength')).MaxLength;
      } else if (cast === 'Integer') {
        const body = okBody(`${field} metadata`, await attribute(field, cast, '$select=MinValue,MaxValue'));
        Object.assign(metadata[field], { minValue: body.MinValue, maxValue: body.MaxValue });
      } else if (cast === 'Picklist') {
        // The target's own option values: a source choice it lacks is left out.
        const body = okBody(`${field} options`, await attribute(field, cast, '$expand=OptionSet'));
        const values = (body.OptionSet?.Options || []).map((option) => option?.Value).filter(Number.isSafeInteger);
        if (values.length) metadata[field].optionValues = values;
      } else if (cast === 'Lookup' && Object.hasOwn(INTAKE_LOOKUP_FIELDS, field)) {
        const { entity } = INTAKE_LOOKUP_FIELDS[field];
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
    } catch {
      metadata[field].detailsUnavailable = true;
    }
  }
  return metadata;
}

function valueFits(spec, value) {
  if (!spec || spec.createable !== true || !COPIED_TYPES.has(spec.type)) return 'not copyable on the target';
  if (spec.detailsUnavailable) return 'target details could not be read';
  if (spec.type === 'String' || spec.type === 'Memo') {
    if (typeof value !== 'string') return 'not text';
    if (!Number.isInteger(spec.maxLength) || spec.maxLength < 1) return 'target length unknown';
    if (value.length > spec.maxLength) return 'longer than the target column';
    return null;
  }
  if (spec.type === 'Boolean') return typeof value === 'boolean' ? null : 'not a yes/no value';
  if (!Number.isSafeInteger(value)) return 'not a whole number';
  if (spec.type === 'Picklist') {
    if (!Array.isArray(spec.optionValues)) return 'target choices unknown';
    return spec.optionValues.includes(value) ? null : 'not a choice on the target';
  }
  if (spec.type === 'Integer' && (!Number.isFinite(spec.minValue) || !Number.isFinite(spec.maxValue)
      || value < spec.minValue || value > spec.maxValue)) return 'outside the target range';
  return null;
}

/**
 * The create-body entries for a bundle's intake fields, in allowlist order,
 * and the fields left out with the reason. `bindLookups` is true only for a
 * Production destination. A value naming the source Request is left out: the
 * production write fence refuses any body that does. `blockers` stays for the
 * policy's contract and is always empty.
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
      omitted.push({ field, reason: 'names the source Request' });
      continue;
    }
    body[field] = value;
  }
  return { body, omitted, blockers };
}

/**
 * The intake fields a manifest's bundle carries that its create body does not
 * (the target lacked the column, the value did not fit, or a lookup outside
 * Production), as staff-facing names in allowlist order.
 */
export function intakeFieldsLeftOut(manifest) {
  const fields = manifest?.bundle?.version === 5 ? manifest.bundle.intakeFields : undefined;
  if (!fields) return [];
  const body = manifest.createBody || {};
  return Object.keys(fields).filter((field) => (isLookup(field)
    ? !intakeBoundLookupId(body, field)
    : !Object.hasOwn(body, field))).map((field) => INTAKE_FIELD_LABELS[field]);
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
