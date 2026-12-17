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
import { selectProposal, proposalSnapshot } from '../../lib/services/workbench/discussion/document';
import { GraphService } from '../../lib/services/graph-service';
import { listProposalDocuments } from '../../lib/services/workbench-proposal-documents';

jest.mock('../../lib/services/graph-service', () => ({
  GraphService: { downloadFile: jest.fn(), getFileMetadataByPath: jest.fn() },
}));
jest.mock('../../lib/services/workbench-proposal-documents', () => ({ listProposalDocuments: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({}));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({}));
jest.mock('../../lib/services/workbench/phase-admission', () => ({}));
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
  expect(selectProposal(listing, true)).toBe(narrative);
  expect(selectProposal({ ...listing, aiMaterials: [] }, true)).toBeNull();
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

test('narrative worker requires all four figures, returns complete ordered text and composited figures', async () => {
  const pdf = await PDFDocument.create();
  const png = await require('sharp')({ create: { width: 320, height: 220, channels: 3, background: 'blue' } }).png().toBuffer();
  const image = await pdf.embedPng(png);
  for (let i = 1; i <= 6; i++) {
    const page = pdf.addPage([612, 792]);
    page.drawText('Page marker ' + i, { x: 50, y: 600 });
    if (i >= 2 && i <= 4) {
      const y = [0, 0, 350, 115, 325][i];
      page.drawImage(image, { x: 60, y, width: 120, height: 80 });
      page.drawRectangle({ x: 190, y, width: 15, height: 15, color: require('pdf-lib').rgb(1, 0, 0) });
    }
  }
  const incomplete = await pdf.save();
  await expect(renderNarrative(incomplete)).rejects.toThrow();
  const complete = await PDFDocument.load(incomplete);
  complete.getPage(4).drawImage(await complete.embedPng(png), { x: 60, y: 175, width: 120, height: 80 });
  const blocks = await renderNarrative(await complete.save());
  expect(blocks.map(b => b.type).join(' ')).toBe('text text image text image text image text image text');
  blocks.filter(b => b.type === 'text').forEach((b, i) => expect(b.text).toContain('Page marker ' + (i + 1)));
  const images = blocks.filter(b => b.type === 'image');
  for (const b of images) {
    expect(b.mimeType).toBe('image/jpeg');
    const pixels = await require('sharp')(Buffer.from(b.data, 'base64')).raw().toBuffer();
    const hasColor = (channel) => pixels.some((v, i) =>
      i % 3 === 0 && pixels[i + channel] > 225 && pixels[i + 1] < 25 && pixels[i + 2 - channel] < 25);
    expect(hasColor(2)).toBe(true);
    if (b !== images[3]) expect(hasColor(0)).toBe(true);
  }
});

test('the pilot refuses an unreviewed narrative even with consistent file metadata', async () => {
  const requestId = randomUUID();
  const number = '1003568';
  const folder = number + '_' + requestId.replaceAll('-', '').toUpperCase();
  const file = { library: 'akoya_request', folder, name: 'test.pdf', found: true, key: 'proposalNarrative' };
  listProposalDocuments.mockResolvedValue({ layout: 'single-submission', aiMaterials: [file] });
  GraphService.getFileMetadataByPath.mockResolvedValue({ driveId: 'a', id: 'b', eTag: 'v', name: file.name, size: 5 });
  GraphService.downloadFile.mockResolvedValue({ buffer: Buffer.from('%PDF-'), filename: file.name });
  expect(await proposalSnapshot({ requestId, number })).toBeNull();
  expect(GraphService.downloadFile).toHaveBeenCalled();
});

test.each([1000, 1200])('trial delivers six full pages at %i', async height => {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 6; i++) pdf.addPage([612, 792]).drawText('Test page ' + i, { x: 30, y: 500 });
  const blocks = await renderNarrative(await pdf.save(), height);
  expect(blocks).toHaveLength(12);
  for (let i = 0; i < 6; i++) {
    expect(blocks[2*i].text).toContain('Test page ' + i);
    expect(blocks[2*i].text).not.toContain('Figure');
    const meta = await require('sharp')(Buffer.from(blocks[2*i+1].data, 'base64')).metadata();
    expect(meta.height).toBe(height);
  }
});
