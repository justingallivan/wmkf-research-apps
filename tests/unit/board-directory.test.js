/** @jest-environment node */
import { getById } from '../../lib/dataverse/adapters/grant-request';
import { listAll } from '../../lib/dataverse/adapters/keyword';
import { prepare, staffFiles, inventory } from '../../lib/services/board-directory/inventory';
import { directoryScope, cycleOfScope, publicDirectory, directoryDocument, verifyBoardDirectoryToken } from '../../lib/services/board-directory/access';
import { validateApproval, manageDirectory } from '../../lib/services/board-directory/staff';
import { verifyToken } from '../../lib/services/external-token';
import { sql } from '@vercel/postgres';
import { GraphService } from '../../lib/services/graph-service';
import { getRequestSharePointBuckets } from '../../lib/utils/sharepoint-buckets';

jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ getById: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/keyword', () => ({ listAll: jest.fn() }));
jest.mock('../../lib/services/board-directory/inventory', () => ({
  ...jest.requireActual('../../lib/services/board-directory/inventory'), inventory: jest.fn(),
}));
jest.mock('@vercel/postgres', () => ({ sql: jest.fn() }));
jest.mock('../../lib/services/external-token', () => ({ verifyToken: jest.fn(), hashToken: () => 'digest' }));
jest.mock('../../lib/services/graph-service', () => ({ GraphService: { listFiles: jest.fn(), downloadFileByPath: jest.fn() } }));
jest.mock('../../lib/utils/sharepoint-buckets', () => ({ getRequestSharePointBuckets: jest.fn() }));

const id = '11111111-2222-4333-8444-555555555555';
const taxonomy = [{ wmkf_programlevel3id: id, wmkf_keywordtype_formatted: 'Discipline', wmkf_name: 'Optics',
  wmkf_keyworddisciplinebranch_formatted: 'Physical Sciences', wmkf_keyworddisciplinegroup_formatted: 'Physics' }];
const row = n => ({ akoya_requestid: String(n).padStart(8,'0') + id.slice(8), akoya_requestnum: String(n),
  akoya_title: 'Study', _akoya_applicantid_value_formatted: 'School', _wmkf_projectleader_value_formatted: 'Leader',
  _wmkf_programareaserved_value: id, wmkf_GrantCycle: { wmkf_cyclecode: 'J27' }, wmkf_readyforreview: true,
  wmkf_istestrequest: false, wmkf_testcreationrunid: null });
const ok = async () => ({ staffVersion: { found: true } });
const env = { BOARD_DIRECTORY_READY: 'on', DYNAMICS_URL: 'https://wmkf.crm.dynamics.com', VERCEL_ENV: 'production' };
const original = process.env;
beforeEach(() => { process.env = { ...original, ...env }; jest.clearAllMocks(); });
afterEach(() => { process.env = original; });

test('ready, regardless of scoring, with more than 600 items and no test or pending leakage', async () => {
  const rows = Array.from({length:601}, (_,i) => row(i+1));
  rows[0]._wmkf_programareaserved_value = null;
  const result = await prepare([...rows, {...row(602), wmkf_readyforreview:false},
    {...row(603), wmkf_istestrequest:true, wmkf_testcreationrunid:id}, {...row(604), wmkf_istestrequest:true}], taxonomy, ok, 'J27');
  expect(result.items).toHaveLength(601);
  expect(result.items[0].branch).toBe('Unassigned');
  expect(result.items[1].subject).toBe('Optics');
  expect(result.pending).toEqual(['602']);
  expect(result.excluded.map(r => r.number)).toEqual(['603','604']);
});

test('missing markers, duplicate membership and failed reads cannot be approved', async () => {
  const bad = row(1);
  delete bad.wmkf_testcreationrunid;
  await expect(prepare([bad],taxonomy,ok,'J27')).rejects.toThrow(/marker/);
  await expect(prepare([row(1),row(1)],taxonomy,ok,'J27')).rejects.toThrow(/duplicate/);
  const snap = await prepare([row(1)],taxonomy,async () => { throw Error(); },'J27');
  expect(() => validateApproval(snap,{checkInComplete:true, hash:snap.hash, acknowledged:['1']})).toThrow(/incomplete/);
});

test('file exceptions require exact acknowledgment and a fresh preview', async () => {
  const snap = await prepare([row(1), row(2)],taxonomy,async (_,n) => ({staffVersion:{found:false,duplicate:n==='2'}}),'J27');
  const args = {checkInComplete:true, hash:snap.hash, acknowledged:['2','1']};
  validateApproval(snap,args);
  expect(() => validateApproval(snap,{...args,acknowledged:['2']})).toThrow();
  const corrected = await prepare([row(1),row(2)],taxonomy,ok,'J27');
  expect(() => validateApproval(corrected,args)).toThrow(/changed/);
});

test('member-specific flags do not remove rows or expose internal attributes', () => {
  const link = {items:[{id, number:'1', institution:'School', problem:'Multiple matches'}],institutions:['School']};
  expect(JSON.parse(JSON.stringify(publicDirectory(link))).items).toEqual([{number:'1',institution:'School',own:true,unavailable:true}]);
  expect(publicDirectory({...link,institutions:[]}).items[0].own).toBe(false);
});

test('active-root duplicate is unavailable, then a corrected staff PDF opens without a rebuild', async () => {
  const link = {cycle:'J27',items:[{id,number:'1',problem:'Multiple matches'}]};
  await expect(directoryDocument(link,'2')).rejects.toMatchObject({httpStatus:404});
  expect(getRequestSharePointBuckets).not.toHaveBeenCalled();
  getRequestSharePointBuckets.mockResolvedValue([{source:'dynamics',library:'akoya_request',folder:'A'}]);
  const staff = {name:'U_Staff-Version_1.pdf'};
  GraphService.listFiles.mockResolvedValueOnce([staff,staff]).mockResolvedValue([staff,{name:'Proposal_1.pdf'}]);
  await expect(directoryDocument(link,'1')).rejects.toMatchObject({httpStatus:404});
  expect(GraphService.downloadFileByPath).not.toHaveBeenCalled();
  GraphService.downloadFileByPath.mockResolvedValue({buffer:Buffer.from('%PDF-approved')});
  await expect(directoryDocument(link,'1')).resolves.toMatchObject({mimeType:'application/pdf'});
  expect(GraphService.downloadFileByPath).toHaveBeenCalledWith('akoya_request','A',staff.name);
  GraphService.downloadFileByPath.mockResolvedValue({buffer:Buffer.from('invalid')});
  await expect(directoryDocument(link,'1')).rejects.toMatchObject({httpStatus:404});
  expect((await staffFiles(id,'1')).staffVersion.found).toBe(true);
});

test('deployment and credential boundaries precede lookup and actor is mandatory', async () => {
  expect(directoryScope('J27', {...env, VERCEL_ENV:'preview'})).toBeNull();
  expect(directoryScope('J27', {...env, BOARD_DIRECTORY_READY:''})).toBeNull();
  expect(directoryScope('J27', env)).toBe('production:J27');
  await expect(manageDirectory(null,{action:'approve'})).rejects.toMatchObject({httpStatus:403});
  verifyToken.mockResolvedValue({valid:true,payload:{aud:'proposal-list',subject:id}});
  expect(await verifyBoardDirectoryToken('other')).toBeNull();
  expect(sql).not.toHaveBeenCalled();
  verifyToken.mockResolvedValue({valid:true,payload:{aud:'board-directory',subject:id}});
  sql.mockResolvedValueOnce({rows:[{id,scope:'production:J27'}]}).mockResolvedValueOnce({rows:[]});
  expect(await verifyBoardDirectoryToken('valid')).toEqual({id,scope:'production:J27',cycle:'J27',kind:'courtesy'});
  expect(await verifyBoardDirectoryToken('valid')).toBeNull();
  expect(sql.mock.calls[0][0].join('')).toMatch(/revoked_at IS NULL AND l.expires_at > now/);
});

test('missing institution is safe to preview, but a publication blocker', async () => {
  const snapshot = await prepare([{...row(1), _akoya_applicantid_value_formatted:null},row(2)],taxonomy,ok,'J27');
  expect(snapshot.items[0].institution).toBe('');
  expect(snapshot.incomplete).toEqual(['1']);
  expect(() => validateApproval(snapshot,{hash:snapshot.hash,checkInComplete:true,acknowledged:[]})).toThrow(/incomplete/);
});

test('confirmed absent folder is an acknowledgeable exception, transient failures are retried', async () => {
  getRequestSharePointBuckets.mockResolvedValue([{source:'dynamics',library:'akoya_request',folder:'A'}]);
  GraphService.listFiles.mockRejectedValueOnce(Object.assign(Error('missing'),{code:'graph_folder_not_found'}));
  const snap = await prepare([row(1)],taxonomy,staffFiles,'J27');
  expect(snap.incomplete).toEqual([]);
  expect(snap.items[0].problem).toBe('Missing PDF');
  expect(() => validateApproval(snap,{hash:snap.hash,acknowledged:['1']})).toThrow(/Confirm/);
  validateApproval(snap,{hash:snap.hash,acknowledged:['1'],checkInComplete:true});
  const temporary = jest.fn().mockRejectedValueOnce(Error('temporary')).mockResolvedValueOnce({staffVersion:{found:true}});
  expect((await prepare([row(1)],taxonomy,temporary,'J27')).items[0].problem).toBeNull();
  expect(temporary).toHaveBeenCalledTimes(2);
});

describe('directory staff PDF selection', () => {
  const current = {name:'Sample_Optics_Staff-Version_1.pdf'};
  const other = {name:'Sample_Quantum Optics_Staff-Version_1.pdf'};
  const link = {cycle:'J27',items:[{id,number:'1',subject:'Quantum Optics'}]};
  beforeEach(() => {
    getRequestSharePointBuckets.mockResolvedValue([{source:'dynamics',library:'akoya_request',folder:'A'}]);
    GraphService.listFiles.mockResolvedValue([other,current]);
    GraphService.downloadFileByPath.mockResolvedValue({buffer:Buffer.from('%PDF-sample')});
    getById.mockResolvedValue(row(1));
    listAll.mockResolvedValue({records:taxonomy});
  });

  test('inventory and open use the live discipline even when the edition shows an older label', async () => {
    const preview = await prepare([row(1)],taxonomy,staffFiles,'J27');
    expect(preview.items[0].problem).toBeNull();
    expect(getById).not.toHaveBeenCalled();
    await directoryDocument(link,'1');
    expect(GraphService.downloadFileByPath).toHaveBeenCalledWith('akoya_request','A',current.name);
    listAll.mockResolvedValue({records:[{...taxonomy[0],wmkf_name:'Quantum Optics'}]});
    await directoryDocument(link,'1');
    expect(GraphService.downloadFileByPath).toHaveBeenLastCalledWith('akoya_request','A',other.name);
  });

  test.each([
    ['two exact matches',[current,{name:'Other_OPTICS_staff-version_1.PDF'}]],
    ['only partial matches',[other,{name:'Sample_Optics II_Staff-Version_1.pdf'}]],
    ['ambiguous keyword boundary',[other,{name:'Sample_Nonlinear_Optics_Staff-Version_1.pdf'}]],
    ['missing institution prefix',[other,{name:'_Optics_Staff-Version_1.pdf'}]],
  ])('%s remains unavailable', async (_,files) => {
    GraphService.listFiles.mockResolvedValue(files);
    expect((await staffFiles(id,'1')).staffVersion).toEqual({found:false,duplicate:true});
    await expect(directoryDocument(link,'1')).rejects.toMatchObject({httpStatus:404});
    expect(GraphService.downloadFileByPath).not.toHaveBeenCalled();
  });

  test.each([
    ['missing lookup', {...row(1),_wmkf_programareaserved_value:null},taxonomy],
    ['wrong request number',row(2),taxonomy],
    ['unknown ID',row(1),[]],
    ['non-discipline',row(1),[{...taxonomy[0],wmkf_keywordtype_formatted:'Method'}]],
    ['no discipline branch',row(1),[{...taxonomy[0],wmkf_keyworddisciplinebranch_formatted:null}]],
  ])('%s never selects a file', async (_,request,records) => {
    getById.mockResolvedValue(request);
    listAll.mockResolvedValue({records});
    await expect(directoryDocument(link,'1')).rejects.toMatchObject({httpStatus:404});
    expect(GraphService.downloadFileByPath).not.toHaveBeenCalled();
  });

  test('live lookup errors are retryable, not an excuse to use the frozen subject', async () => {
    getById.mockRejectedValueOnce(Error('temporary'));
    await expect(directoryDocument(link,'1')).rejects.toMatchObject({httpStatus:502});
    expect(GraphService.downloadFileByPath).not.toHaveBeenCalled();
  });

  test('keyword type normalization matches the directory index', async () => {
    listAll.mockResolvedValue({records:[{...taxonomy[0],wmkf_keywordtype_formatted:' discipline '}]});
    expect((await staffFiles(id,'1')).staffVersion.name).toBe(current.name);
  });

  test('incomplete reads block selection, while single candidates need no classification read', async () => {
    listAll.mockResolvedValue({records:taxonomy,capped:true});
    await expect(staffFiles(id,'1')).rejects.toThrow(/Incomplete/);
    GraphService.listFiles.mockResolvedValue([other,{name:'Sample_Optics_Staff-Version_2.pdf'}]);
    expect((await staffFiles(id,'1')).staffVersion.name).toBe(other.name);
    expect(getById).toHaveBeenCalledTimes(1);
  });
});

describe('approved directory replacement', () => {
  const edition = {revision:'123.456789',items:[row(1)]};
  const body = {action:'replace', cycle:'J27', revision:edition.revision, checkInComplete:true, hash:'new', acknowledged:[]};
  const snapshot = {items:[row(2)], hash:'new', incomplete:[]};
  beforeEach(() => {
    inventory.mockResolvedValue(snapshot);
    sql.mockResolvedValueOnce({rows:[edition]});
  });
  afterEach(() => { inventory.mockReset(); sql.mockReset(); });

  test('checking a replacement is read only', async () => {
    await expect(manageDirectory(id,{action:'check',cycle:'J27',revision:edition.revision})).resolves.toEqual({snapshot});
    expect(sql).toHaveBeenCalledTimes(1);
    expect(sql.mock.calls[0][0].join('')).toMatch(/SELECT items/);
  });
  test.each([{revision:null},{revision:'old'},{action:'approve'},{hash:'stale'},{checkInComplete:false}])(
    'rejects invalid replacement before writing %j', async change => {
      await expect(manageDirectory(id,{...body,...change})).rejects.toMatchObject({httpStatus:409});
      expect(sql).toHaveBeenCalledTimes(1);
    });
  test('only updates the version reviewed and never rewrites recipient links', async () => {
    sql.mockResolvedValueOnce({rows:[{scope:'production:J27'}]});
    await manageDirectory(id,body);
    expect(sql).toHaveBeenCalledTimes(2);
    const [query,...values] = sql.mock.calls[1];
    expect(query.join('')).toMatch(/UPDATE board_directory_editions[\s\S]*WHERE scope =[\s\S]*approved_at/);
    expect(values).toEqual([JSON.stringify(snapshot.items),id,'production:J27',edition.revision]);
  });
  test('a concurrent approval during verification cannot be overwritten', async () => {
    sql.mockResolvedValueOnce({rows:[]});
    await expect(manageDirectory(id,body)).rejects.toThrow(/Another approval/);
  });
});

describe('any cycle from June 2027 (plan step A)', () => {
  test('scopes name the environment and a June 2027 or later cycle', () => {
    expect(directoryScope('D27', env)).toBe('production:D27');
    const sandbox = {...env, VERCEL_ENV:'preview', DYNAMICS_URL:'https://orgd9e66399.crm.dynamics.com'};
    expect(directoryScope('J28', sandbox)).toBe('sandbox:J28');
    expect(cycleOfScope('sandbox:J28', sandbox)).toBe('J28');
    expect(cycleOfScope('production:J28', sandbox)).toBeNull();
    expect(directoryScope('J26', env)).toBeNull();
    expect(directoryScope('j27', env)).toBeNull();
    expect(directoryScope(undefined, env)).toBeNull();
    expect(cycleOfScope('production:D27', env)).toBe('D27');
    expect(cycleOfScope('sandbox:D27', env)).toBeNull();
    expect(cycleOfScope('production:D27:scored', env)).toBeNull();
    expect(cycleOfScope('production:J26', env)).toBeNull();
    expect(cycleOfScope('production:J27x', env)).toBeNull();
  });

  test.each([
    ['another environment', {id, scope:'sandbox:J27'}],
    ['a Scored scope', {id, scope:'production:J27:scored'}],
    ['a cycle before June 2027', {id, scope:'production:J26'}],
    ['another link id', {id:'99999999-2222-4333-8444-555555555555', scope:'production:J27'}],
  ])('the courtesy reader refuses a row with %s', async (_, found) => {
    verifyToken.mockResolvedValue({valid:true,payload:{aud:'board-directory',subject:id}});
    sql.mockResolvedValueOnce({rows:[found]});
    expect(await verifyBoardDirectoryToken('valid')).toBeNull();
  });

  test('a later cycle verifies and reads its own PDFs and label', async () => {
    verifyToken.mockResolvedValue({valid:true,payload:{aud:'board-directory',subject:id}});
    sql.mockResolvedValueOnce({rows:[{id, scope:'production:D27', recipient_name:'Ada', institutions:[], items:[]}]});
    const link = await verifyBoardDirectoryToken('valid');
    expect(link.cycle).toBe('D27');
    expect(publicDirectory(link).cycleLabel).toBe('December 2027');
    expect(sql.mock.calls[0][0].join('')).not.toMatch(/l\.scope =/);
  });

  test('staff actions need a June 2027 or later cycle before any read', async () => {
    for (const cycle of [undefined, 'J26', 'x']) {
      await expect(manageDirectory(id,{action:'overview',cycle})).rejects.toMatchObject({httpStatus:400});
    }
    expect(sql).not.toHaveBeenCalled();
  });

  test('the inventory keeps only rows linked to the chosen cycle', async () => {
    const other = {...row(2), wmkf_GrantCycle:{wmkf_cyclecode:'D27'}};
    await expect(prepare([row(1), other],taxonomy,ok,'J27')).rejects.toThrow(/invalid or duplicate/);
    const later = await prepare([other],taxonomy,ok,'D27');
    expect(later.items.map(item => item.number)).toEqual(['2']);
    await expect(prepare([row(1)],taxonomy,ok)).rejects.toMatchObject({httpStatus:400});
  });
});

describe('institution common names (akoya_aka)', () => {
  const { loadApplicantAkas: applicantCommonNames } = require('../../lib/services/institution-names');
  const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
  const withApplicant = (n, applicant, formal) => ({ ...row(n), _akoya_applicantid_value: applicant, _akoya_applicantid_value_formatted: formal });

  test('the directory shows the common name and keeps the formal name when an account has none', async () => {
    const query = jest.fn(async () => ({ records: [{ accountid: A.toUpperCase(), akoya_aka: ' Boston University ' }, { accountid: B, akoya_aka: '' }] }));
    const names = await applicantCommonNames([withApplicant(1, A, 'Trustees of Boston University'), withApplicant(2, B, 'Rice University'), withApplicant(3, A, 'Trustees of Boston University')], query);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0]).toMatchObject({ select: 'accountid,akoya_aka', filter: `accountid eq ${A} or accountid eq ${B}` });
    const snap = await prepare([withApplicant(1, A, 'Trustees of Boston University'), withApplicant(2, B, 'Rice University')], taxonomy, ok, 'J27', names);
    expect(snap.items.map(item => item.institution)).toEqual(['Boston University', 'Rice University']);
  });

  test('accounts are read 25 at a time, and an incomplete read stops the check', async () => {
    const rows = Array.from({ length: 30 }, (_, i) => withApplicant(i + 1, `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`, 'X'));
    const echo = jest.fn(async ({ filter }) => ({ records: filter.split(' or ').map(part => ({ accountid: part.slice('accountid eq '.length), akoya_aka: '' })) }));
    await applicantCommonNames(rows, echo);
    expect(echo).toHaveBeenCalledTimes(2);
    // A response that is internally consistent but leaves out one account, in the second chunk.
    const missing = jest.fn(async (args) => { const page = await echo(args); return args.filter.includes(rows[27]._akoya_applicantid_value) ? { records: page.records.filter(r => r.accountid !== rows[27]._akoya_applicantid_value), totalCount: page.records.length - 1 } : page; });
    await expect(applicantCommonNames(rows, missing)).rejects.toThrow(/could not be read/);
    await expect(applicantCommonNames(rows, async () => ({ records: [], hasMore: true }))).rejects.toThrow(/Incomplete read/);
  });
});
