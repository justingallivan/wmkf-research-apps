/**
 * Intake request fields on Test Request Factory clones (owner, 2026-12-03):
 * a clone of a J27 request carries the fields Connor's intake writes,
 * verbatim, through export, compile, fence and verify (intake-fields.js).
 */
import {
  INTAKE_FIELDS, buildIntakeMetadata, bundleHasIntakeFields, compileIntakeBody, intakeFieldsLeftOut, intakeReadbackSelect, projectIntakeFields, readAndVerifyIntakeFields,
  readSourceIntakeFields, verifyIntakeReadback,
} from '../../lib/services/test-requests/intake-fields.js';
import { buildSourceBundle, readSourceBundle } from '../../lib/services/test-requests/source-bundle.js';
import { compileTestRequestDraft } from '../../lib/services/test-requests/policy.js';
import { fenceProductionClient } from '../../lib/services/test-requests/production-write-fence.js';

const SOURCE_ID = '11111111-1111-4111-8111-111111111111';
const DISCIPLINE = '7c7c7c7c-7c7c-4c7c-8c7c-7c7c7c7c7c7c';
const ok = (body) => ({ ok: true, status: 200, body });

const TARGET = Object.freeze({
  wmkf_layabstract: { createable: true, type: 'Memo', maxLength: 20 },
  wmkf_ai_injectionflag: { createable: true, type: 'Boolean' },
  wmkf_ai_compliancecheck: { createable: true, type: 'Picklist', optionValues: [682090000, 682090001, 682090002] },
  wmkf_numberofyearsoffunding: { createable: true, type: 'Integer', minValue: 0, maxValue: 5 },
  wmkf_ai_teaminfo: { createable: false, type: 'Memo', maxLength: 100 },
  wmkf_programareaserved: { createable: true, type: 'Lookup', lookupEntity: 'wmkf_programlevel3', navigationProperty: 'wmkf_ProgramAreaServed' },
});

describe('the bundle section', () => {
  test('keeps allowlisted, non-empty values in allowlist order', () => {
    expect(Object.keys(projectIntakeFields({
      wmkf_programareaserved: DISCIPLINE.toUpperCase(), wmkf_layabstract: 'Summary', wmkf_ai_injectionflag: false, wmkf_ai_keywords: '', wmkf_ai_pdscores: null,
    }))).toEqual(['wmkf_layabstract', 'wmkf_ai_injectionflag', 'wmkf_programareaserved']);
    expect(projectIntakeFields({ wmkf_programareaserved: DISCIPLINE.toUpperCase() }).wmkf_programareaserved).toBe(DISCIPLINE);
  });

  test.each([
    ['a field outside the allowlist', { wmkf_phaseistatus: 1 }],
    ['a trigger field', { akoya_submissionaccepted: true }],
    ['a lookup that is not a GUID', { wmkf_programareaserved: 'x' }],
    ['an object value', { wmkf_layabstract: { html: 'x' } }],
    ['a fractional number', { wmkf_numberofyearsoffunding: 2.5 }],
  ])('refuses %s', (_label, value) => {
    expect(() => projectIntakeFields(value)).toThrow();
  });

  test('never lists a status or trigger field', () => {
    for (const field of ['wmkf_phaseistatus', 'akoya_submissionaccepted', 'wmkf_phistaffversioncompleteflag', 'wmkf_readyforreview',
      'wmkf_grantcycle', 'wmkf_projectleader', 'wmkf_ingeststage', 'wmkf_type']) {
      expect(INTAKE_FIELDS).not.toContain(field);
    }
  });
});

describe('the export read', () => {
  test('selects only the columns the source environment has', async () => {
    const paths = [];
    const client = {
      get: async (path) => {
        paths.push(path);
        if (path.startsWith('/EntityDefinitions')) {
          return ok({ value: [{ LogicalName: 'wmkf_layabstract' }, { LogicalName: 'wmkf_programareaserved' }] });
        }
        return ok({ wmkf_layabstract: 'Summary', _wmkf_programareaserved_value: DISCIPLINE });
      },
    };
    expect(await readSourceIntakeFields(client, SOURCE_ID)).toEqual({ wmkf_layabstract: 'Summary', wmkf_programareaserved: DISCIPLINE });
    expect(paths[1]).toBe(`/akoya_requests(${SOURCE_ID})?$select=wmkf_layabstract,_wmkf_programareaserved_value`);
  });

  test('a value of a shape it does not copy is skipped, not fatal to the export', async () => {
    const client = {
      get: async (path) => (path.startsWith('/EntityDefinitions')
        ? ok({ value: [{ LogicalName: 'wmkf_layabstract' }, { LogicalName: 'wmkf_numberofyearsoffunding' }] })
        : ok({ wmkf_layabstract: 'Summary', wmkf_numberofyearsoffunding: 2.5 })),
    };
    expect(await readSourceIntakeFields(client, SOURCE_ID)).toEqual({ wmkf_layabstract: 'Summary' });
  });

  test('a source environment with none of the columns reads nothing more', async () => {
    const get = jest.fn(async () => ok({ value: [] }));
    expect(await readSourceIntakeFields({ get }, SOURCE_ID)).toEqual({});
    expect(get).toHaveBeenCalledTimes(1);
  });
});

describe('reading the target metadata', () => {
  test('reads details only for the carried fields, and a failed detail read leaves that field out rather than failing', async () => {
    const paths = [];
    const client = {
      get: async (path) => {
        paths.push(path);
        if (path.includes('/Attributes?')) {
          return ok({ value: [
            { LogicalName: 'wmkf_layabstract', AttributeType: 'Memo', IsValidForCreate: true },
            { LogicalName: 'wmkf_ai_teaminfo', AttributeType: 'Memo', IsValidForCreate: true },
            { LogicalName: 'wmkf_ai_compliancecheck', AttributeType: 'Picklist', IsValidForCreate: true },
          ] });
        }
        if (path.includes("LogicalName='wmkf_layabstract'")) return { ok: false, status: 503 };
        if (path.includes("LogicalName='wmkf_ai_compliancecheck'")) return ok({ OptionSet: { Options: [{ Value: 682090000 }, { Value: 682090001 }] } });
        throw new Error(`unexpected read ${path}`);
      },
    };
    const metadata = await buildIntakeMetadata(client, ['wmkf_layabstract', 'wmkf_ai_compliancecheck']);
    expect(Object.keys(metadata)).toEqual(['wmkf_layabstract', 'wmkf_ai_compliancecheck']);
    expect(paths.some((path) => path.includes("'wmkf_ai_teaminfo')"))).toBe(false);
    expect(metadata.wmkf_ai_compliancecheck.optionValues).toEqual([682090000, 682090001]);
    const { body, omitted } = compileIntakeBody({ wmkf_layabstract: 'x', wmkf_ai_compliancecheck: 682090001 }, metadata, { bindLookups: true, sourceRequestId: SOURCE_ID });
    expect(body).toEqual({ wmkf_ai_compliancecheck: 682090001 });
    expect(omitted).toEqual([{ field: 'wmkf_layabstract', reason: 'target details could not be read' }]);
  });

  test('the compliance summary is carried (written when a submission does not follow the instructions)', () => {
    expect(INTAKE_FIELDS).toContain('wmkf_ai_compliancesummary');
    expect(projectIntakeFields({ wmkf_ai_compliancesummary: 'Over the page limit.' })).toEqual({ wmkf_ai_compliancesummary: 'Over the page limit.' });
  });
});

describe('the bundle', () => {
  const base = {
    sourceRow: {
      akoya_requestid: SOURCE_ID, akoya_requestnum: '9000001', akoya_requesttype: 100000000, akoya_purpose: 'P', akoya_request: 1,
      akoya_fiscalyear: 'December 2026', wmkf_meetingdate: '2026-12-01', versionnumber: 7,
    },
    documents: [], dataverseHost: 'wmkf.crm.dynamics.com', exportedAt: new Date('2026-12-03T00:00:00Z'), applicantAbstract: 'A',
  };

  test('a v5 bundle without the section reads back without it (earlier bundles unchanged)', () => {
    const bundle = buildSourceBundle(base);
    expect(bundle).not.toHaveProperty('intakeFields');
    expect(readSourceBundle(JSON.parse(JSON.stringify(bundle)))).toEqual(bundle);
  });

  test('a v5 bundle with the section round-trips it', () => {
    const bundle = buildSourceBundle({ ...base, intakeFields: { wmkf_layabstract: 'Summary' } });
    expect(readSourceBundle(JSON.parse(JSON.stringify(bundle))).intakeFields).toEqual({ wmkf_layabstract: 'Summary' });
  });

  test('an earlier bundle version may not carry the section', () => {
    const { applicantAbstract: _a, ...v2 } = base;
    expect(() => buildSourceBundle({ ...v2, intakeFields: {} })).toThrow(/version 5/);
    const bundle = { ...buildSourceBundle(v2), intakeFields: {} };
    expect(() => readSourceBundle(JSON.parse(JSON.stringify(bundle)))).toThrow(/must not carry intake fields/);
  });
});

describe('compiling the create body', () => {
  const compile = (fields, { bindLookups = true, metadata = TARGET } = {}) => compileIntakeBody(fields, metadata, { bindLookups, sourceRequestId: SOURCE_ID });

  test('copies what the target takes, binds the discipline on Production, and reports the rest', () => {
    const { body, omitted, blockers } = compile({
      wmkf_layabstract: 'Short', wmkf_ai_injectionflag: true, wmkf_ai_compliancecheck: 682090000, wmkf_numberofyearsoffunding: 3,
      wmkf_ai_teaminfo: 'Not createable', wmkf_ai_pdscores: '{}', wmkf_programareaserved: DISCIPLINE,
    });
    expect(blockers).toEqual([]);
    expect(body).toEqual({
      wmkf_layabstract: 'Short', wmkf_ai_injectionflag: true, wmkf_ai_compliancecheck: 682090000, wmkf_numberofyearsoffunding: 3,
      'wmkf_ProgramAreaServed@odata.bind': `/wmkf_programlevel3s(${DISCIPLINE})`,
    });
    expect(omitted.map((entry) => entry.field)).toEqual(['wmkf_ai_teaminfo', 'wmkf_ai_pdscores']);
  });

  test.each([
    ['a choice the target does not have', { wmkf_ai_compliancecheck: 682090003 }, TARGET],
    ['a choice when the target choices are unknown', { wmkf_ai_compliancecheck: 682090000 }, { wmkf_ai_compliancecheck: { createable: true, type: 'Picklist' } }],
    ['a field whose target details could not be read', { wmkf_layabstract: 'x' }, { wmkf_layabstract: { createable: true, type: 'Memo', detailsUnavailable: true } }],
  ])('%s is left out', (_label, fields, metadata) => {
    const { body, omitted } = compile(fields, { metadata });
    expect(body).toEqual({});
    expect(omitted).toHaveLength(1);
  });

  test('outside Production the discipline is left out', () => {
    const { body, omitted } = compile({ wmkf_programareaserved: DISCIPLINE }, { bindLookups: false });
    expect(body).toEqual({});
    expect(omitted).toEqual([{ field: 'wmkf_programareaserved', reason: 'lookup ids are bound only on Production' }]);
  });

  test.each([
    ['too long for the target', { wmkf_layabstract: 'x'.repeat(21) }],
    ['the wrong type for the target', { wmkf_ai_injectionflag: 'yes' }],
    ['outside the target range', { wmkf_numberofyearsoffunding: 6 }],
  ])('a value %s is left out', (_label, fields) => {
    const { body, omitted } = compile(fields);
    expect(body).toEqual({});
    expect(omitted).toHaveLength(1);
  });

  test('a value naming the source Request is left out (the fence refuses such a body), not a blocker', () => {
    const { blockers } = compile({ wmkf_layabstract: SOURCE_ID.toUpperCase().slice(0, 20) });
    expect(blockers).toEqual([]); // a partial id is not the id
    const named = compileIntakeBody({ wmkf_layabstract: `see ${SOURCE_ID}` }, { wmkf_layabstract: { createable: true, type: 'Memo', maxLength: 100 } },
      { bindLookups: true, sourceRequestId: SOURCE_ID });
    expect(named.blockers).toEqual([]);
    expect(named.body).toEqual({});
    expect(named.omitted).toEqual([{ field: 'wmkf_layabstract', reason: 'names the source Request' }]);
  });

  test('the policy refuses intake values when the target metadata was not read', () => {
    const draft = compileTestRequestDraft({ recipe: 'basic', intake: { fields: { wmkf_layabstract: 'x' }, metadata: undefined, bindLookups: true } });
    expect(draft.blockers.map((entry) => entry.code)).toContain('METADATA_UNKNOWN');
  });
});

describe('when target metadata is read, and what the form is told', () => {
  test('only a v5 bundle with at least one intake value asks for target metadata', () => {
    expect(bundleHasIntakeFields({ version: 5, intakeFields: { wmkf_layabstract: 'x' } })).toBe(true);
    expect(bundleHasIntakeFields({ version: 5, intakeFields: {} })).toBe(false);
    expect(bundleHasIntakeFields({ version: 5 })).toBe(false);
    expect(bundleHasIntakeFields({ version: 4, intakeFields: { wmkf_layabstract: 'x' } })).toBe(false);
  });

  test('names the bundle fields the create body does not carry', () => {
    const manifest = {
      bundle: { version: 5, intakeFields: { wmkf_layabstract: 'x', wmkf_ai_pdscores: '{}', wmkf_programareaserved: DISCIPLINE } },
      createBody: { wmkf_layabstract: 'x' },
    };
    expect(intakeFieldsLeftOut(manifest)).toEqual(['PD expertise scores', 'Primary discipline']);
    expect(intakeFieldsLeftOut({ bundle: { version: 5 }, createBody: {} })).toEqual([]);
  });
});

describe('the production write fence', () => {
  const fence = { sourceRequestId: SOURCE_ID, destinationRequestId: '22222222-2222-4222-8222-222222222222', destinationLocationId: '33333333-3333-4333-8333-333333333333' };
  const post = (body) => {
    const fenced = fenceProductionClient({ baseUrl: 'x', post: async () => ({ ok: true }) }, fence);
    return fenced.post('/akoya_requests', { akoya_requestid: fence.destinationRequestId, ...body });
  };

  test('admits the intake columns and the discipline bind', async () => {
    await expect(post({ wmkf_layabstract: 'x', wmkf_ai_pdscores: '{}', 'wmkf_ProgramAreaServed@odata.bind': `/wmkf_programlevel3s(${DISCIPLINE})` })).resolves.toBeTruthy();
  });

  test('still refuses a column outside the list and a bind to an unapproved set', () => {
    expect(() => post({ wmkf_phaseistatus: 1 })).toThrow(/fence/);
    expect(() => post({ 'wmkf_Type@odata.bind': `/wmkf_types(${DISCIPLINE})` })).toThrow(/fence/);
  });
});

describe('verify', () => {
  const body = {
    akoya_title: 'TEST: x', wmkf_layabstract: 'Summary', wmkf_ai_injectionflag: false,
    'wmkf_ProgramAreaServed@odata.bind': `/wmkf_programlevel3s(${DISCIPLINE})`,
  };

  test('reads back only the copied columns and passes when they match', async () => {
    expect(intakeReadbackSelect(body)).toEqual(['wmkf_layabstract', 'wmkf_ai_injectionflag', '_wmkf_programareaserved_value']);
    const get = jest.fn(async () => ok({ wmkf_layabstract: 'Summary', wmkf_ai_injectionflag: false, _wmkf_programareaserved_value: DISCIPLINE.toUpperCase() }));
    expect(await readAndVerifyIntakeFields({ get }, 'req', body)).toEqual([]);
  });

  test('names every column that did not read back as sent', () => {
    expect(verifyIntakeReadback(body, { wmkf_layabstract: 'Summary ', wmkf_ai_injectionflag: null, _wmkf_programareaserved_value: null })).toEqual([
      'intake field wmkf_layabstract mismatch', 'intake field wmkf_ai_injectionflag mismatch', 'intake field wmkf_programareaserved mismatch',
    ]);
  });

  test('a clone that copied nothing reads nothing', async () => {
    const get = jest.fn();
    expect(await readAndVerifyIntakeFields({ get }, 'req', { akoya_title: 'TEST: x' })).toEqual([]);
    expect(get).not.toHaveBeenCalled();
  });
});
