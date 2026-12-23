/** @jest-environment node */
import { generateKeyPair, SignJWT } from 'jose';
import { randomUUID } from 'node:crypto';
import { SANDBOX_HOSTS } from '../../lib/dataverse/core/target-registry';
import { PDFDocument } from 'pdf-lib';
import { sql } from '@vercel/postgres';
import { listAppKeysForUser } from '../../lib/services/app-access-service';
import {
  discussionActor,
  discussionConfig,
  verifyProposalToken,
} from '../../lib/services/workbench/discussion/access';
import { renderProposalPage, renderNarrative } from '../../lib/services/workbench/discussion/render';
import { narrativeContext, admittedRequest, selectProposal, proposalSnapshot } from '../../lib/services/workbench/discussion/document';
import { GraphService } from '../../lib/services/graph-service';
import { listProposalDocuments, resolveActiveAiMaterialsFolder } from '../../lib/services/workbench-proposal-documents';

const mockQueryAccounts = jest.fn(async () => ({ records: [] }));
jest.mock('../../lib/dataverse/adapters/account', () => ({ queryAccounts: (...a) => mockQueryAccounts(...a) }));
jest.mock('../../lib/dataverse/adapters/contact', () => ({ getByIdWithSelect: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/app-request-person', () => ({ queryAllPersons: jest.fn() }));
const { getByIdWithSelect } = require('../../lib/dataverse/adapters/contact');
const { queryAllPersons } = require('../../lib/dataverse/adapters/app-request-person');
const context = { record: { title: 'Record' }, claims: { Risks: 'Claim' } };

jest.mock('../../lib/services/graph-service', () => ({
  GraphService: { downloadFile: jest.fn(), getFileMetadataByPath: jest.fn() },
}));
jest.mock('../../lib/services/workbench-proposal-documents', () => ({ listProposalDocuments: jest.fn(), resolveActiveAiMaterialsFolder: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({
  getById: jest.fn(), SELECT_PROFILES: { DOCUMENT_SCOPE: ['akoya_requestnum', 'akoya_requestid'] },
}));
jest.mock('../../lib/dataverse/adapters/grant-program', () => ({ listActive: jest.fn() }));
jest.mock('../../lib/utils/workbench-field-readiness', () => ({ pdNotesFieldReady: () => true }));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({ linkedCycleCode: r => r?.wmkf_GrantCycle?.wmkf_cyclecode, linkedCycleExpand: () => 'cycle' }));
jest.mock('../../lib/services/workbench/phase-admission', () => ({ resolvePhaseAdmission: jest.fn() }));
jest.mock('../../lib/services/app-access-service', () => ({ listAppKeysForUser: jest.fn() }));
jest.mock('@vercel/postgres', () => ({ sql: jest.fn() }));
jest.mock('../../lib/dataverse/core/context', () => ({ withDalContext: (_, fn) => fn() }));

const oid = randomUUID(),
  tenant = randomUUID(),
  client = randomUUID(),
  audience = randomUUID();
const env = {
  PROPOSAL_DISCUSSION_ENABLED: 'on',
  AZURE_AD_TENANT_ID: tenant,
  PROPOSAL_DISCUSSION_API_ID: audience,
  PROPOSAL_DISCUSSION_CLIENT_ID: client,
  PROPOSAL_DISCUSSION_STAFF_OIDS: oid,
  PROPOSAL_DISCUSSION_ORIGIN: 'https://pilot.example.org',
  NEXTAUTH_URL: 'https://pilot.example.org',
  DYNAMICS_URL: 'https://' + SANDBOX_HOSTS[0],
  PROPOSAL_DISCUSSION_TARGET: SANDBOX_HOSTS[0],
};
const req = { headers: { host: 'pilot.example.org' } };
const config = { ...discussionConfig(req, env), realm: randomUUID() };

test('deployment, target and switch fail closed', () => {
  expect(config.ids).toEqual([oid]);
  for (const key of ['NEXTAUTH_URL', 'DYNAMICS_URL', 'PROPOSAL_DISCUSSION_ORIGIN']) {
    expect(discussionConfig(req, { ...env, [key]: 'invalid' })).toBeNull();
  }
  expect(discussionConfig(req, { ...env, PROPOSAL_DISCUSSION_ENABLED: undefined })).toBeNull();
  expect(discussionConfig(req, { ...env, DYNAMICS_URL: 'https://other.example.org' })).toBeNull();
  expect(discussionConfig({ headers: { host: 'other.example.org' } }, env)).toBeNull();
});
test('only a delegated confidential-client Entra token for this resource works', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  async function verify(overrides, issuer = config.issuer) {
    const token = await new SignJWT({
      oid,
      ver: '2.0',
      tid: tenant,
      azp: client,
      azpacr: '1',
      scp: 'Proposal.Discuss',
      aud: audience,
      ...overrides,
    })
      .setProtectedHeader({ alg: 'RS256' })
      .setIssuer(issuer)
      .setSubject('staff')
      .setIssuedAt()
      .setNotBefore('0s')
      .setExpirationTime('5m')
      .sign(privateKey);
    return verifyProposalToken('Bearer ' + token, config, publicKey);
  }
  expect(config.authorizationServer).toBe('https://login.microsoftonline.com/' + tenant + '/oauth21/2026-08');
  expect(config.issuer).toBe('https://login.microsoftonline.com/' + tenant + '/v2.0');
  await expect(verify({}, config.authorizationServer)).rejects.toThrow();
  expect(await verify({})).toBe(oid);
  for (const change of [
    { idtyp: 'app' },
    { tid: randomUUID() },
    { azp: randomUUID() },
    { azpacr: '0' },
    { ver: '1.0' },
    { scp: 'Proposal.DiscussOther' },
    { oid: null },
  ])
    expect(await verify(change)).toBeNull();
  await expect(verify({ aud: client })).rejects.toThrow();
});
test('a selected file must stay at its version across the download', async () => {
  const requestId = randomUUID(),
    number = '123';
  const staffVersion = {
    name: 'demo.pdf',
    found: true,
    library: 'akoya_request',
    folder: '123_' + requestId.replaceAll('-', '').toUpperCase(),
  };
  const narrative = { ...staffVersion, key: 'proposalNarrative', name: 'other.pdf' };
  const listing = { layout: 'single-submission', staffVersion, aiMaterials: [narrative] };
  expect(selectProposal(listing)).toBe(staffVersion);
  resolveActiveAiMaterialsFolder.mockResolvedValueOnce(null);
  await expect(proposalSnapshot({ requestId, number, narrative: true })).resolves.toBeNull();
  expect(selectProposal({ ...listing, staffVersion: { duplicate: true } })).toBeNull();
  expect(selectProposal({ ...listing, staffVersion: null })).toBe(narrative);
  listProposalDocuments.mockResolvedValue(listing);
  const meta = { driveId: 'drive', id: 'item', eTag: 'one', name: staffVersion.name, size: 5 };
  GraphService.getFileMetadataByPath.mockResolvedValue(meta);
  GraphService.downloadFile.mockResolvedValue({ buffer: Buffer.from('%PDF-'), filename: staffVersion.name });
  expect((await proposalSnapshot({ requestId, number })).fingerprint).toHaveLength(64);
  GraphService.getFileMetadataByPath
    .mockResolvedValueOnce(meta)
    .mockResolvedValueOnce({ ...meta, eTag: 'two' });
  expect(await proposalSnapshot({ requestId, number })).toBeNull();
});
test('a real PDF yields text and image for only the requested page', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText('First');
  pdf.addPage().drawText('Second');
  const bytes = await pdf.save();
  const [label, image] = await renderProposalPage(bytes, 2);
  expect(label.text).toMatch(/Page 2 of 2.*\nSecond/);
  expect(label.text).not.toContain('First');
  expect(Buffer.from(image.data, 'base64').toString('ascii', 1, 4)).toBe('PNG');
  await expect(renderProposalPage(bytes, 3)).rejects.toThrow();
}, 15000);

test('an image-only PDF preserves the relative heights of both chart bars', async () => {
  const sharp = require('sharp');
  const pixels = Buffer.alloc(100 * 100 * 3, 255);
  for (const [left, top] of [[20, 60], [60, 20]]) {
    for (let y = top; y < 80; y++) pixels.fill(0, (100 * y + left) * 3, (100 * y + left + 20) * 3);
  }
  const scan = await sharp(pixels, { raw: { width: 100, height: 100, channels: 3 } }).png().toBuffer();
  const pdf = await PDFDocument.create();
  pdf.addPage([100, 100]).drawImage(await pdf.embedPng(scan), { x: 0, y: 0, width: 100, height: 100 });
  const [label, image] = await renderProposalPage(await pdf.save(), 1);
  expect(label.text.trim()).toMatch(/Untrusted proposal content:$/);
  const bitmap = await sharp(Buffer.from(image.data, 'base64')).greyscale().raw().toBuffer();
  const height = (x) => bitmap.filter((value, i) => i % 200 === x && value < 128).length;
  expect(height(60)).toBe(40);
  expect(height(140)).toBe(120);
}, 15000);

test('a dense scan falls back to JPEG without losing extracted text', async () => {
  const { encodePage } = require('../../lib/services/workbench/discussion/render');
  const data = require('node:crypto').randomBytes(900 * 900 * 4);
  const [label, image] = await encodePage({ data, width: 900, height: 900, count: 1, text: 'Scan', page: 1 });
  expect(label.text).toContain('Scan');
  expect(image.mimeType).toBe('image/jpeg');
});

test('pilot allowlist, active mapping, browser profile and fresh grant must all agree', async () => {
  expect(await discussionActor(config, randomUUID())).toBeNull();
  expect(sql).not.toHaveBeenCalled();
  sql
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ id: 7 }, { id: 8 }] })
    .mockResolvedValue({ rows: [{ id: 7, allowed: true }] });
  expect(await discussionActor(config, oid)).toBeNull();
  expect(await discussionActor(config, oid)).toBeNull();
  expect(await discussionActor(config, oid, 8)).toBeNull();
  expect(listAppKeysForUser).not.toHaveBeenCalled();
  listAppKeysForUser.mockResolvedValueOnce(['reviewers']).mockResolvedValueOnce([]);
  expect(await discussionActor(config, oid, 7)).toEqual({
    realm: config.realm,
    oid,
    profile: 7,
    environment: config.environment,
  });
  expect(await discussionActor(config, oid)).toBeNull();
});

test('only ready J27 requests in the unique active Research program qualify', async () => {
  const requestId = randomUUID(), program = randomUUID();
  const row = { akoya_requestid: requestId, akoya_requestnum: '1234567', wmkf_readyforreview: true,
    wmkf_GrantCycle: { wmkf_cyclecode: 'J27' }, _wmkf_grantprogram_value: program };
  const { getById } = require('../../lib/dataverse/adapters/grant-request');
  const { listActive } = require('../../lib/dataverse/adapters/grant-program');
  const { resolvePhaseAdmission } = require('../../lib/services/workbench/phase-admission');
  resolvePhaseAdmission.mockResolvedValue(true);
  const research = { wmkf_grantprogramid: program, wmkf_name: 'Research' };
  listActive.mockResolvedValue({ records: [research] });
  getById.mockResolvedValue(row);
  expect(await admittedRequest(requestId)).toMatchObject({ narrative: true, number: '1234567' });
  for (const change of [{ wmkf_readyforreview: false }, { _wmkf_grantprogram_value: randomUUID() },
    { wmkf_GrantCycle: { wmkf_cyclecode: 'D27' } }, { akoya_requestid: randomUUID() }]) {
    getById.mockResolvedValueOnce({ ...row, ...change });
    expect(await admittedRequest(requestId)).toBeNull();
  }
  listActive.mockResolvedValueOnce({ records: [research, { ...research, wmkf_grantprogramid: randomUUID() }] });
  expect(await admittedRequest(requestId)).toBeNull();
  resolvePhaseAdmission.mockResolvedValueOnce(false);
  expect(await admittedRequest(requestId)).toBeNull();
});

test('combined PDF preserves every page, including bibliography images and text', async () => {
  const pdf = await PDFDocument.create();
  const sharp = require('sharp');
  for (let i = 1; i <= 9; i++) {
    const page = pdf.addPage([612, i === 2 ? 792.75 : 792]);
    if (i !== 3) page.drawText('Page marker ' + i, { x: 50, y: 600 });
    page.drawRectangle({ x: 10, y: 5, width: 40, height: 40, color: require('pdf-lib').rgb(1, 0, 0) });
    if (i === 5) expect(await renderNarrative(await pdf.save(), context)).toHaveLength(13);
  }
  const blocks = await renderNarrative(await pdf.save(), context);
  expect(blocks).toHaveLength(21);
  const [last, lastImage] = await renderProposalPage(await pdf.save(), 9);
  expect(last.text).toContain('Page 9 of 9');
  expect(last.text.split('\n').slice(1)).toEqual(blocks[19].text.split('\n').slice(1));
  expect(lastImage.type).toBe('image');
  expect(blocks[0].text).toContain(JSON.stringify(context.record));
  expect(blocks[1].text).toContain('unverified claims');
  expect(blocks[1].text).toContain(JSON.stringify(context.claims));
  expect(blocks[2].text).toContain('Project narrative and bibliography');
  await expect(renderNarrative(await pdf.save(), { ...context, claims: { Risks: 'x'.repeat(3000000) } }))
    .rejects.toThrow('response_limit');
  for (let i = 0; i < 9; i++) {
    expect(blocks[3 + i * 2].text).toContain(`page ${i + 1} of 9`);
    expect(blocks[3 + i * 2].text).toContain(i === 2 ? 'No extracted text' : 'Page marker ' + (i + 1));
    const image = blocks[4 + i * 2];
    expect(image.mimeType).toBe('image/jpeg');
    const page = sharp(Buffer.from(image.data, 'base64'));
    expect((await page.metadata()).height).toBe(1200);
    const rgb = await page.extract({ left: 30, top: 1170, width: 1, height: 1 }).raw().toBuffer();
    expect(rgb[0]).toBeGreaterThan(220);
    expect(rgb[1]).toBeLessThan(25);
  }
  while (pdf.getPageCount() < 101) pdf.addPage();
  await expect(renderNarrative(await pdf.save(), context)).rejects.toThrow('page_limit');
}, 15000);

test('oversized content fails as a unit', async () => {
  const pdf = await PDFDocument.create();
  const jpeg = await require('sharp')(require('node:crypto').randomBytes(1000 * 1200 * 3),
    { raw: { width: 1000, height: 1200, channels: 3 } }).jpeg({ quality: 95 }).toBuffer();
  const image = await pdf.embedJpg(jpeg);
  for (let i = 0; i < 10; i++) pdf.addPage([1000, 1200]).drawImage(image);
  await expect(renderNarrative(await pdf.save(), context)).rejects.toThrow('response_limit');
}, 15000);

test('confirmation binds the combined AI Materials file to its exact bytes', async () => {
  const requestId = randomUUID();
  const number = '1003568';
  const folder = number + '_' + requestId.replaceAll('-', '').toUpperCase();
  const file = { library: 'akoya_request', folder: folder + '/AI Materials', name: 'Narrative-Bibliography_1003568.pdf' };
  resolveActiveAiMaterialsFolder.mockResolvedValue({ library: file.library, folder: file.folder });
  GraphService.getFileMetadataByPath.mockResolvedValue({ driveId: 'a', id: 'b', eTag: 'v', name: file.name, size: 6 });
  GraphService.downloadFile.mockResolvedValue({ buffer: Buffer.from('%PDF-a'), filename: file.name });
  const args = { requestId, number, cycleCode: 'J27', narrative: true };
  require('../../lib/dataverse/adapters/grant-request').getById.mockResolvedValue({ akoya_requestid: requestId, akoya_requestnum: number });
  queryAllPersons.mockResolvedValue({ records: [] });
  resolveActiveAiMaterialsFolder.mockResolvedValueOnce({ library: file.library, folder: 'other/AI Materials' });
  GraphService.getFileMetadataByPath.mockClear();
  expect(await proposalSnapshot(args)).toBeNull();
  expect(GraphService.getFileMetadataByPath).not.toHaveBeenCalled();
  GraphService.getFileMetadataByPath.mockResolvedValueOnce({ name: file.name, size: 30 * 1024 * 1024 + 1 });
  await expect(proposalSnapshot(args)).rejects.toMatchObject({ code: 'pdf_input_limit' });
  const first = await proposalSnapshot(args);
  expect(GraphService.downloadFile).toHaveBeenLastCalledWith('a', 'b', { maxBytes: 30 * 1024 * 1024 });
  expect(GraphService.getFileMetadataByPath).toHaveBeenLastCalledWith(file.library, file.folder, file.name);
  expect(first.fingerprint).toHaveLength(64);
  GraphService.getFileMetadataByPath.mockResolvedValueOnce(null);
  expect(await proposalSnapshot(args)).toBeNull();
  GraphService.getFileMetadataByPath.mockResolvedValueOnce({ name: 'Project-Narrative_1003568.pdf', driveId: 'a', id: 'b', eTag: 'v', size: 6 });
  expect(await proposalSnapshot(args)).toBeNull();
  GraphService.downloadFile.mockResolvedValue({ buffer: Buffer.from('%PDF-b'), filename: file.name });
  expect((await proposalSnapshot(args)).fingerprint).not.toBe(first.fingerprint);
});

test('only recorded investigators and the six original applicant answers reach the discussion', async () => {
  const requestId = randomUUID(), pi = randomUUID(), co = randomUUID();
  const row = {
    akoya_requestid: requestId, akoya_requestnum: '123', akoya_title: 'Title',
    _wmkf_projectleader_value: pi, _akoya_applicantid_value_formatted: 'Applicant',
    wmkf_summaryscientificquestion: 'Why?', wmkf_summarypotentialimpact: 'Impact',
    wmkf_summaryrisks: 'Risk\n"quoted"', wmkf_summaryenablingadvances: 'Advance',
    wmkf_summarynewarea: 'New', wmkf_summarypeergroups: 'Peers',
    wmkf_ai_summary: 'private', wmkf_recommendationrationale: 'private', wmkf_summarypriorsupport: 'private',
  };
  require('../../lib/dataverse/adapters/grant-request').getById.mockResolvedValue(row);
  getByIdWithSelect.mockResolvedValue({ fullname: 'PI Name', department: 'Geology', adx_organizationname: 'University', emailaddress1: 'private' });
  const member = { wmkf_role: 100000001, _wmkf_contact_value: co, wmkf_Contact: { fullname: 'Co Name', telephone1: 'private' } };
  queryAllPersons.mockResolvedValue({ records: [member, member, { ...member, _wmkf_contact_value: pi }] });
  expect(await narrativeContext(requestId, '123')).toEqual({
    record: { requestNumber: '123', title: 'Title', applicantInstitution: 'Applicant', investigators: [
      { role: 'PI', name: 'PI Name', department: 'Geology', institution: 'University' },
      { role: 'Co-PI', name: 'Co Name', department: null, institution: null },
    ] },
    claims: { 'Scientific question': 'Why?', 'Potential impact': 'Impact', Risks: 'Risk\n"quoted"',
      'Enabling advances': 'Advance', 'New area': 'New', 'Peer groups': 'Peers' },
  });
  queryAllPersons.mockResolvedValue({ records: [member], capped: true });
  await expect(narrativeContext(requestId, '123')).rejects.toThrow('Incomplete');
});

test('the discussion record names the applicant by its AKA, and by its formal name when accounts cannot be read', async () => {
  const requestId = randomUUID(), applicant = randomUUID();
  require('../../lib/dataverse/adapters/grant-request').getById.mockResolvedValue({
    akoya_requestid: requestId, akoya_requestnum: '123', akoya_title: 'Title',
    _akoya_applicantid_value: applicant, _akoya_applicantid_value_formatted: 'California Institute of Technology',
  });
  queryAllPersons.mockResolvedValue({ records: [] });
  mockQueryAccounts.mockResolvedValueOnce({ records: [{ accountid: applicant, akoya_aka: 'Caltech' }] });
  expect((await narrativeContext(requestId, '123')).record.applicantInstitution).toBe('Caltech');

  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockQueryAccounts.mockRejectedValueOnce(new Error('unreadable'));
  expect((await narrativeContext(requestId, '123')).record.applicantInstitution).toBe('California Institute of Technology');
  expect(warn).toHaveBeenCalled();
  warn.mockRestore();
});

test('a long PDF preserves ordered text and images with room for the resume receipt', async () => {
  const pdf = await PDFDocument.create();
  for (let i = 1; i <= 24; i++) pdf.addPage().drawText('Reference page ' + i);
  const blocks = await renderNarrative(await pdf.save(), context);
  expect(blocks).toHaveLength(51);
  expect(blocks[49].text).toContain('Reference page 24');
  expect(blocks.filter(block => block.type === 'image')).toHaveLength(24);
  expect(Buffer.byteLength(JSON.stringify(blocks))).toBeLessThanOrEqual(3000000 - 512);
}, 15000);

test('escaped context changes compression without losing the text layer', async () => {
  const pdf = await PDFDocument.create();
  const sharp = require('sharp');
  const pixels = require('node:crypto').randomBytes(900 * 1200 * 3);
  const photo = await pdf.embedJpg(await sharp(pixels, { raw: { width: 900, height: 1200, channels: 3 } })
    .jpeg({ quality: 95 }).toBuffer());
  const page = pdf.addPage([900, 1200]);
  page.drawImage(photo);
  page.drawText('Keep this citation');
  const bytes = await pdf.save();
  const original = await renderNarrative(bytes, context);
  const claims = { Risks: '"'.repeat(660000) };
  const compressed = await renderNarrative(bytes, { ...context, claims });
  expect(compressed[4].data.length).toBeLessThan(original[4].data.length);
  const metadata = await sharp(Buffer.from(compressed[4].data, 'base64')).metadata();
  expect(metadata.height).toBeLessThan(1200);
  expect(metadata.height).toBeGreaterThanOrEqual(720);
  expect(compressed[3].text).toContain('Keep this citation');
  expect(compressed[1].text).toContain(JSON.stringify(claims));
  expect(Buffer.byteLength(JSON.stringify(compressed))).toBeLessThanOrEqual(3000000 - 512);
}, 15000);
