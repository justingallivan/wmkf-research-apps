/** @jest-environment node */
import { prepare, staffFiles } from '../../lib/services/board-directory/inventory';
import { directoryScope, publicDirectory, directoryDocument, verifyBoardDirectoryToken } from '../../lib/services/board-directory/access';
import { validateApproval, manageDirectory } from '../../lib/services/board-directory/staff';
import { verifyToken } from '../../lib/services/external-token';
import { sql } from '@vercel/postgres';
import { GraphService } from '../../lib/services/graph-service';
import { getRequestSharePointBuckets } from '../../lib/utils/sharepoint-buckets';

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
    {...row(603), wmkf_istestrequest:true, wmkf_testcreationrunid:id}, {...row(604), wmkf_istestrequest:true}], taxonomy, ok);
  expect(result.items).toHaveLength(601);
  expect(result.items[0].branch).toBe('Unassigned');
  expect(result.items[1].subject).toBe('Optics');
  expect(result.pending).toEqual(['602']);
  expect(result.excluded.map(r => r.number)).toEqual(['603','604']);
});

test('missing markers, duplicate membership and failed reads cannot be approved', async () => {
  const bad = row(1);
  delete bad.wmkf_testcreationrunid;
  await expect(prepare([bad],taxonomy,ok)).rejects.toThrow(/marker/);
  await expect(prepare([row(1),row(1)],taxonomy,ok)).rejects.toThrow(/duplicate/);
  const snap = await prepare([row(1)],taxonomy,async () => { throw Error(); });
  expect(() => validateApproval(snap,{checkInComplete:true, hash:snap.hash, acknowledged:['1']})).toThrow(/incomplete/);
});

test('file exceptions require exact acknowledgment and a fresh preview', async () => {
  const snap = await prepare([row(1), row(2)],taxonomy,async (_,n) => ({staffVersion:{found:false,duplicate:n==='2'}}));
  const args = {checkInComplete:true, hash:snap.hash, acknowledged:['2','1']};
  validateApproval(snap,args);
  expect(() => validateApproval(snap,{...args,acknowledged:['2']})).toThrow();
  const corrected = await prepare([row(1),row(2)],taxonomy,ok);
  expect(() => validateApproval(corrected,args)).toThrow(/changed/);
});

test('member-specific flags do not remove rows or expose internal attributes', () => {
  const link = {items:[{id, number:'1', institution:'School', problem:'Multiple matches'}],institutions:['School']};
  expect(JSON.parse(JSON.stringify(publicDirectory(link))).items).toEqual([{number:'1',institution:'School',own:true,unavailable:true}]);
  expect(publicDirectory({...link,institutions:[]}).items[0].own).toBe(false);
});

test('active-root duplicate is unavailable, then a corrected staff PDF opens without a rebuild', async () => {
  const link = {items:[{id,number:'1',problem:'Multiple matches'}]};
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
  expect(directoryScope({...env, VERCEL_ENV:'preview'})).toBeNull();
  expect(directoryScope({...env, BOARD_DIRECTORY_READY:''})).toBeNull();
  expect(directoryScope(env)).toBe('production:J27');
  await expect(manageDirectory(null,{action:'approve'})).rejects.toMatchObject({httpStatus:403});
  verifyToken.mockResolvedValue({valid:true,payload:{aud:'proposal-list',subject:id}});
  expect(await verifyBoardDirectoryToken('other')).toBeNull();
  expect(sql).not.toHaveBeenCalled();
  verifyToken.mockResolvedValue({valid:true,payload:{aud:'board-directory',subject:id}});
  sql.mockResolvedValueOnce({rows:[{id}]}).mockResolvedValueOnce({rows:[]});
  expect(await verifyBoardDirectoryToken('valid')).toEqual({id});
  expect(await verifyBoardDirectoryToken('valid')).toBeNull();
  expect(sql.mock.calls[0][0].join('')).toMatch(/revoked_at IS NULL AND l.expires_at > now/);
});

test('missing institution is safe to preview, but a publication blocker', async () => {
  const snapshot = await prepare([{...row(1), _akoya_applicantid_value_formatted:null},row(2)],taxonomy,ok);
  expect(snapshot.items[0].institution).toBe('');
  expect(snapshot.incomplete).toEqual(['1']);
  expect(() => validateApproval(snapshot,{hash:snapshot.hash,checkInComplete:true,acknowledged:[]})).toThrow(/incomplete/);
});

test('confirmed absent folder is an acknowledgeable exception, transient failures are retried', async () => {
  getRequestSharePointBuckets.mockResolvedValue([{source:'dynamics',library:'akoya_request',folder:'A'}]);
  GraphService.listFiles.mockRejectedValueOnce(Object.assign(Error('missing'),{code:'graph_folder_not_found'}));
  const snap = await prepare([row(1)],taxonomy,staffFiles);
  expect(snap.incomplete).toEqual([]);
  expect(snap.items[0].problem).toBe('Missing PDF');
  expect(() => validateApproval(snap,{hash:snap.hash,acknowledged:['1']})).toThrow(/Confirm/);
  validateApproval(snap,{hash:snap.hash,acknowledged:['1'],checkInComplete:true});
  const temporary = jest.fn().mockRejectedValueOnce(Error('temporary')).mockResolvedValueOnce({staffVersion:{found:true}});
  expect((await prepare([row(1)],taxonomy,temporary)).items[0].problem).toBeNull();
  expect(temporary).toHaveBeenCalledTimes(2);
});
