/** @jest-environment node */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProposalLinks } from '../../shared/components/workbench/ProposalTab';
import { listWorkbenchProposalDocuments } from '../../lib/services/workbench/proposal-documents-service';
import { downloadProposalDocument } from '../../lib/services/workbench/download-proposal-document-service';
import { createSiteVisitMaterialsRecursiveReaderFilter } from '../../lib/services/site-visit-materials/recursive-reader-filter';
import { REQUEST_DOCUMENT_ARTIFACT_TYPE, REQUEST_DOCUMENT_OPERATION_STATUS, REQUEST_DOCUMENT_LIFECYCLE_STATE } from '../../shared/config/requestDocument';

const id = '11111111-1111-4111-8111-111111111111';
const number = '1234567';
const library = 'akoya_request';
const folder = number + '_' + id.replaceAll('-', '');
const staff = { id: 'staff', folder, name: 'Example_Staff-Version_' + number + '.pdf' };
const slides = { id: 'slides', folder: folder + '/Site Visit - Slides', name: number + ' Site Visit Presentation.pptx' };
const mockList = jest.fn();
const mockDownload = jest.fn();
const mockRegistry = jest.fn();
jest.mock('../../lib/services/graph-service', () => ({
  GraphService: {
    listFiles: (...args) => mockList(...args),
    getDriveId: async () => 'test-drive',
    downloadFileByPath: (...args) => mockDownload(...args),
  },
}));
jest.mock('../../lib/utils/sharepoint-buckets', () => ({
  getRequestSharePointBuckets: async () => [{ library, folder, source: 'dynamics' }],
}));
jest.mock('../../lib/dataverse/adapters/request-document', () => ({
  findByRequest: (...args) => mockRegistry(...args),
}));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({
  SELECT_PROFILES: { DOCUMENT_SCOPE: 'test scope' },
  getById: async () => ({ akoya_requestid: id, akoya_requestnum: number, wmkf_GrantCycle: { wmkf_cyclecode: 'J27' } }),
}));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({
  linkedCycleExpand: () => 'cycle',
  linkedCycleCode: record => record.wmkf_GrantCycle.wmkf_cyclecode,
}));
jest.mock('../../lib/utils/site-visit-materials-background-readiness', () => ({ isMaterialsBackgroundSchemaReady: () => true }));
jest.mock('../../lib/services/board-writeups/reader', () => ({ boardReferences: async () => [] }));

test('the real filter suppresses superseded files and every primary action passes the fresh membership check', async () => {
  const registryRow = {
    _wmkf_request_value: id, wmkf_requestdocumentid: 'row', wmkf_sharepointdriveid: 'test-drive',
    wmkf_sharepointitemid: slides.id, wmkf_filename: slides.name, wmkf_producer: 'site-visit-materials-portal',
    wmkf_artifacttype: REQUEST_DOCUMENT_ARTIFACT_TYPE.APPLICANT_SLIDES,
    wmkf_operationstatus: REQUEST_DOCUMENT_OPERATION_STATUS.READY,
    wmkf_lifecyclestate: null,
  };
  mockRegistry.mockImplementation(async () => ({ records: [registryRow], totalCount: 1, capped: false }));
  const filter = () => createSiteVisitMaterialsRecursiveReaderFilter(id, number)(library, folder, [staff, slides]);
  expect((await filter()).files).toEqual([staff, slides]);
  registryRow.wmkf_lifecyclestate = REQUEST_DOCUMENT_LIFECYCLE_STATE.SUPERSEDED;
  expect((await filter()).files).toEqual([staff]);
  mockList.mockResolvedValue([staff, slides]);
  mockDownload.mockResolvedValue({ filename: staff.name });
  const docs = await listWorkbenchProposalDocuments({ requestId: id });
  const html = renderToStaticMarkup(<ProposalLinks requestId={id} docs={docs} />);
  const links = [...html.matchAll(/href="([^"]+)"/g)].map(match => new URL(match[1].replaceAll('&amp;', '&'), 'https://example.test'));
  expect(links.map(link => link.searchParams.get('disposition'))).toEqual(['inline', null]);
  for (const link of links) {
    expect(link.pathname).toBe('/api/workbench/download-proposal-document');
    await expect(downloadProposalDocument(Object.fromEntries(link.searchParams))).resolves.toEqual({ filename: staff.name });
  }
  await expect(downloadProposalDocument({ requestId: id, library, folder: slides.folder, filename: slides.name })).rejects.toMatchObject({ httpStatus: 403 });
  expect(mockList).toHaveBeenCalledTimes(4);
  expect(mockDownload).toHaveBeenCalledTimes(2);
});
