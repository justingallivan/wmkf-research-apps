/** Offline HTTP fixtures exercise the real Graph walker, adapters, flags and reader. */
const { FLAGS, PROJECTION_FLAGS } = require('./workbench-document-baseline.cjs');
function fixtureRun(sha, today, fault) {
  const ids = Array.from({ length: 5 }, (_, i) => '00000000-0000-4000-8000-00000000000' + i);
  const tenant = ids[0];
  const flags = Object.fromEntries([...FLAGS, ...PROJECTION_FLAGS].map(k => [k, 'on']));
  if (fault === 'projection-off') {
    for (const key of PROJECTION_FLAGS) flags[key] = 'off';
  }
  Object.assign(process.env, flags, { DYNAMICS_URL: 'https://wmkf.crm.dynamics.com', DYNAMICS_TENANT_ID: tenant,
    DYNAMICS_CLIENT_ID: 'synthetic', DYNAMICS_CLIENT_SECRET: 'synthetic', DATAVERSE_ALLOW_PROD_READS: 'yes', DATAVERSE_TARGET_INTERLOCK: 'on' });
  const input = { approvedSha: sha, approvedDateUtc: today, approvedTenantId: tenant, productionFlags: flags,
    staffAuthorizedJ27Research: true, allowRepeat: true, ids };
  const libs = ['akoya_request', 'RequestArchive1', 'RequestArchive2', 'RequestArchive3'];
  const list = value => Response.json({ value, '@odata.count': value.length });
  const parent = 'aaaaaaaa-0000-4000-8000-aaaaaaaaaaaa';
  let fileRevision = 0, folderRevision = 0, registryRevision = 0;
  async function send(address) {
    const url = new URL(address);
    if (url.hostname === 'login.microsoftonline.com') return Response.json({ access_token: 'synthetic', expires_in: 3600 });
    const pathname = url.pathname;
    const id = ids.find(item => pathname.endsWith('akoya_requests(' + item + ')'));
    if (id && ids.indexOf(id) === 1 && ['permission','unavailable'].includes(fault)) {
      return Response.json({error: 'private-fixture-diagnostic'}, {status: fault === 'permission' ? 403 : 503});
    }
    if (id) return Response.json({ akoya_requestid: id, akoya_requestnum: String(10000 + ids.indexOf(id)), wmkf_GrantCycle: {wmkf_cyclecode: 'J27'} });
    if (pathname.endsWith('/sharepointdocumentlocations')) {
      if (url.searchParams.get('$filter').startsWith('sharepointdocumentlocationid')) return list([{sharepointdocumentlocationid: parent, relativeurl: libs[0]}]);
      return list([{ relativeurl: 'private-fixture-folder', _parentsiteorlocation_value: parent }]);
    }
    if (pathname.endsWith('/wmkf_requestdocuments')) {
      const selected = url.searchParams.get('$select').split(',');
      const gated = ['wmkf_reopencycleid', 'wmkf_groupreviewstartedat', 'wmkf_initiatedat', 'wmkf_slotversion'];
      if (gated.some(key => selected.includes(key) !== (fault !== 'projection-off'))) throw Error('fixture projection mismatch');
      if (fault === 'registry-drift') return list([{wmkf_attemptcount: ++registryRevision}]);
      return list([]);
    }
    if (pathname.includes(':/sites/akoyaGO')) return Response.json({ id: 'synthetic-site' });
    if (pathname === '/v1.0/sites/synthetic-site/drives') return list(libs.map(name => ({ id: name, name })));
    if (pathname.includes('/drives/akoya_request/root:')) {
      if (fault === 'throttle') return Response.json({ error: 'private-fixture-diagnostic' }, { status: 429 });
      if (pathname.includes('/empty-child')) return list([]);
      if (!pathname.includes('Site%20Visit')) return list([
        { name: 'Site Visit - Slides', folder: {} },
        ...(fault === 'empty-folder-drift' && Math.floor(folderRevision++ / 10) % 2 ? [{name:'empty-child',folder:{}}] : []),
        { id: 'physical-only', name: 'private-fixture-hidden-file.txt', size: fault === 'drift' ? ++fileRevision : 2, file: {mimeType: 'text/plain'} },
      ]);
      return list([{ id: 'synthetic-file', name: 'private-fixture-file.pdf', file: { mimeType: 'application/pdf' }, size: 123 }]);
    }
    if (libs.slice(1).some(name => pathname.startsWith('/v1.0/drives/' + name + '/root:'))) {
      if (fault === 'pagination' && !url.searchParams.has('$skiptoken')) {
        url.searchParams.set('$skiptoken', 'synthetic-continuation');
        return Response.json({value: [], '@odata.nextLink': url.href});
      }
      return Response.json({ error: { code: fault === 'archive' ? 'unknown' : 'itemNotFound', message: 'private-fixture-diagnostic' } }, { status: 404 });
    }
    throw Error('private-fixture-diagnostic');
  }
  return { input, send };
}
module.exports = { fixtureRun };
