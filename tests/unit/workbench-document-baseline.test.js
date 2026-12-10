/** @jest-environment node */
const { summarize, runBaseline, preflight, FLAGS, PROJECTION_FLAGS } = require('../../scripts/lib/workbench-document-baseline.cjs');

const { checkedFetch } = require('../../scripts/lib/workbench-document-read-guard.cjs');
const ids = Array.from({ length: 5 }, (_, n) => `00000000-0000-4000-8000-00000000000${n}`);
const metrics = ['full_list_total', 'relist_total'];
const five = (ms) => Array(5).fill(ms);

test('A/A is symmetric and accepts equality at the floor and the relative threshold', () => {
  for (const [a, b, pass] of [[1200, 1350, true], [1600, 1760, true], [1600, 1765, false], [1765, 1600, false]]) {
    expect(summarize(five(a), five(b)).pass).toBe(pass);
  }
  expect(summarize([1, 1], five(1)).pass).toBe(false);
});

function fakeRead({ id, metric, batch, attempt }) {
  const unstable = id === ids[0] && metric === 'full_list_total';
  const ms = 1200 + batch * (unstable ? (attempt === 1 ? 290 : 100) : 40);
  return { ms, digest: 'private-fingerprint', stats: { graphCalls: 1 } };
}

test('uses five fixed aliases and independent metrics, reports both batches and carries the larger repeat noise', async () => {
  const report = await runBaseline(ids, fakeRead);
  const first = report.results[0];
  expect(first.alias).toBe('A');
  expect(first.full_list_total.effectiveNoiseMs).toBe(290);
  expect(first.full_list_total.attempts.map(a => a.noiseMs)).toEqual([290, 100]);
  expect(first.relist_total.attempts).toHaveLength(1);
  expect(report.metrics.full_list_total.stable).toBe(5);
  const text = JSON.stringify(report);
  expect(text).not.toContain(ids[0]);
  expect(text).not.toContain('private-fingerprint');
});

test('drift and unstable timings exclude aliases for only the affected metric', async () => {
  const report = await runBaseline(ids, (args) => {
    const r = fakeRead(args);
    if (args.metric === metrics[0] && ids.indexOf(args.id) < 2) r.digest = String(args.batch);
    return r;
  });
  expect(report.metrics.full_list_total).toMatchObject({stable: 3, status: 'inconclusive'});
  expect(report.metrics.relist_total).toMatchObject({stable: 5, status: 'pass'});
});

test('rotates request order, discards the first pass and warmup, never runs two observations together', async () => {
  const starts = [];
  let inFlight = 0;
  await runBaseline(ids, async args => {
    expect(++inFlight).toBe(1);
    starts.push(args);
    await Promise.resolve();
    --inFlight;
    return { ms: 1, digest: 'constant', stats: {} };
  });
  expect(starts).toHaveLength(5 * 2 * 12);
  const full = starts.filter(a => a.metric === metrics[0] && a.phase === 'sample');
  expect(full[0].id).not.toBe(full[5].id);
});


function approved() {
  const sha = 'a'.repeat(40);
  const day = '2026-12-10';
  const flags = Object.fromEntries(FLAGS.map(k => [k,'off']));
  return [{ ids, approvedSha: sha, approvedDateUtc: day, approvedTenantId: ids[0], staffAuthorizedJ27Research: true, productionFlags: flags },
    { ...flags, DYNAMICS_TENANT_ID: ids[0], DYNAMICS_URL: 'https://wmkf.crm.dynamics.com', DATAVERSE_TARGET_INTERLOCK:'on', DATAVERSE_ALLOW_PROD_READS:'yes' },
    { deployment:'local', dataverse:'production', site:'akoyago-shared' }, sha, day];
}
test('preflight binds clean revision, date, five authorized requests, local target, tenant, site, schema and absent write grants', () => {
  expect(preflight(...approved())).toEqual(ids);
  for (const [i,key,value] of [[0,'approvedDateUtc','2000-01-01'],[0,'approvedSha','b'.repeat(40)], [0,'approvedTenantId',ids[1]],
    [0,'staffAuthorizedJ27Research', false], [0,'ids',[...ids.slice(1),ids[1]]], [0,'productionFlags',{}],
    [1,FLAGS[0], 'on'],[1,FLAGS[1],undefined],[1,'DATAVERSE_PROD_WRITE_ACK','yes'],[1,'DATAVERSE_REHEARSAL_GRANT',''],
    [1,'DATAVERSE_TARGET_INTERLOCK','off'],[1,'DATAVERSE_ALLOW_PROD_READS','no'],[1,'DYNAMICS_URL','http://wmkf.crm.dynamics.com'],
    [1,'DYNAMICS_URL','https://wmkf.crm.dynamics.com:8443'],[2,'dataverse','sandbox'],[2,'deployment','preview'],[2,'site',null]]) {
    const args = approved(); args[i][key] = value;
    expect(() => preflight(...args)).toThrow();
  }
});

test('transport refuses any write, unknown target, wrong scope, absent interlock receipt, content or redirect', async () => {
  const send = jest.fn(async () => new Response('{}'));
  const origin = 'https://wmkf.crm.dynamics.com';
  const config = { origin, tenant: ids[0], siteUrl:'https://fixture.example/sites/a', scope:{id:ids[0],siteId:'test'},
    send, stats:()=>({ graphCalls:0, dataverseCalls:0, successes:0 }), activated:()=>false };
  const site = 'https://graph.microsoft.com/v1.0/sites/test/drives';
  await checkedFetch(config).fetch(site);
  expect(send.mock.calls[0][1].redirect).toBe('error');
  for (const [url,opts] of [[site,{method:'PATCH'}],['https://example.org'],[site.replace('/test/', '/foreign/')],
    ['https://graph.microsoft.com/v1.0/drives/d/items/i/content'],[origin + '/api/data/v9.2/akoya_requests'],
    [origin + '/api/data/v9.2/akoya_requests(' + ids[1] + ')'],
    [origin + '/api/data/v9.2/akoya_requests(' + ids[0] + ')?$expand=wmkf_GrantCycle($select=wmkf_cyclecode)']]) {
    const guarded = checkedFetch(config);
    await expect(guarded.fetch(url,opts)).rejects.toThrow();
    await expect(guarded.fetch(site)).rejects.toThrow();
  }
  expect(send).toHaveBeenCalledTimes(1);
  const active = { ...config, activated: () => true };
  const request = id => origin + '/api/data/v9.2/akoya_requests(' + id + ')?$select=akoya_requestid,akoya_requestnum&$expand=wmkf_GrantCycle($select=wmkf_cyclecode)';
  await checkedFetch(active).fetch(request(ids[0]));
  await expect(checkedFetch(active).fetch(request(ids[1]))).rejects.toThrow('request_denied');
  await expect(checkedFetch(config).fetch(request(ids[0]))).rejects.toThrow('interlock_unconfirmed');
  expect(send).toHaveBeenCalledTimes(2);
});

const {spawnSync} = require('node:child_process');
const cli = require.resolve('../../scripts/probe-workbench-document-baseline.cjs');
function fixture(fault) {
  const args = [cli,'--fixture'];
  if (fault) args.push(fault);
  const r = spawnSync(process.execPath,args,{encoding:'utf8',maxBuffer:2*1024*1024});
  expect(r.stderr + r.stdout).not.toMatch(/private-fixture|00000000-0000|Bearer|access_token|sharepoint\.com/);
  expect(r.stderr).toBe('');
  const expectedStatus = { drift: 2, 'empty-folder-drift': 2, 'registry-drift': 2, throttle: 1, archive: 1, pagination: 1, permission: 1, unavailable: 1 };
  expect(r.status).toBe(expectedStatus[fault] ?? 0);
  return JSON.parse(r.stdout);
}
test('offline CLI drives both real readers through the interlock, Graph walker, filter and Board path', () => {
  const report = fixture();
  expect(report.interlockConfirmed).toBe(true);
  for (const row of report.results) {
    const full = row.full_list_total.attempts[0].observations[0][0];
    expect(full.stats).toMatchObject({boardReads:1, archiveRootMisses:3, graphCalls:5, filterReads:1});
    expect(Object.keys(full.spans).sort()).toEqual(['scope_lookup','bucket_lookup','active_walk','archive_a','archive_b','archive_c','filtering','board_refs'].sort());
    const relist = row.relist_total.attempts[0].observations[0][0];
    expect(relist.stats.boardReads).toBe(0);
    expect(relist.spans.scope_lookup).toBeUndefined();
    expect(report.metrics.relist_total.status).toBe('pass');
  }
}, 30000);

test.each([['throttle','throttled','throttles'],['archive','archive_unknown','otherArchive404'],['pagination','archive_unknown','otherArchive404']])(
  'offline CLI stops and redacts downstream failure %s', (fault,reason,count) => {
    const report = fixture(fault);
    expect(report).toMatchObject({status:'stopped',reason,failure:{alias:'A', metric:metrics[0],stats:{[count]:1}}});
    expect(report.failure.ms).toBeGreaterThan(0);
    expect(report.metrics).toBeUndefined();
  }, 30000);


test.each(['drift','empty-folder-drift','registry-drift'])('physical or registry change %s invalidates both pairs even with a stable DTO', fault => {
  const report = fixture(fault);
  expect(report.metrics).toEqual(Object.fromEntries(metrics.map(m => [m, {stable:0,status:'inconclusive'}])));
  for (const metric of metrics) expect(report.results[0][metric].attempts.map(a => a.reason))
    .toEqual(['content_changed_or_unknown','content_changed_or_unknown']);
}, 30000);

test.each([['permission','access_denied'],['unavailable','dependency_unavailable']])(
  'a %s failure keeps completed observations private and available for diagnosis', (fault,reason) => {
    const report = fixture(fault);
    expect(report).toMatchObject({status:'stopped',reason,failure:{alias:'B'}});
    expect(report.completed.map(s => s.alias)).toEqual(['A','A']);
    expect(report.completed[0]).toMatchObject({phase:'first_pass',attempt:0,batch:0});
    expect(report).toMatchObject({condition:'fixture', interlockConfirmed:true, target:{postgres:'unused'}});
    expect(report.sha).toMatch(/^[0-9a-f]{40}$/);
    expect(report.metrics).toBeUndefined();
  }, 30000);

test('an ID-addressed continuation must come from a prior children page in this walk', async () => {
  const base = 'https://graph.microsoft.com/v1.0/drives/drive/';
  const first = base + 'root:/request-folder:/children?$select=name,size,lastModifiedDateTime,file,folder,webUrl,id';
  const next = base + 'items/folder-id/children?$skiptoken=page2';
  const scope = { pages: [], driveId: 'drive', walk: { source: 'dynamics', folder: 'request-folder' } };
  const send = jest.fn(async () => Response.json({ value: [], '@odata.nextLink': next }));
  const config = { origin: 'https://wmkf.crm.dynamics.com', tenant: ids[0], siteUrl: 'https://fixture.example/sites/a',
    scope, send, stats: () => ({graphCalls: 0, successes: 0}), activated: () => true };
  for (const address of [next, first.replace('request-folder','other-folder'), first + '&$expand=permissions']) {
    await expect(checkedFetch(config).fetch(address)).rejects.toThrow('request_denied');
  }
  expect(send).toHaveBeenCalledTimes(0);
  const allowed = checkedFetch(config);
  await (await allowed.fetch(first)).json();
  await allowed.fetch(next);
  expect(send).toHaveBeenCalledTimes(2);
  scope.walk = {source:'dynamics', folder:'another-folder'};
  await expect(allowed.fetch(next)).rejects.toThrow('request_denied');
});

test('declining a repeat retains its failed pair and still reports any metric with four stable aliases', async () => {
  const confirmRepeat = jest.fn(() => false);
  const report = await runBaseline(ids, fakeRead, {confirmRepeat});
  expect(confirmRepeat).toHaveBeenCalledTimes(1);
  expect(report.results[0].full_list_total).toMatchObject({exclusion:'noise', effectiveNoiseMs:null});
  expect(report.results[0].full_list_total.attempts).toHaveLength(1);
  expect(report.metrics.full_list_total).toEqual({stable:4,status:'pass'});
});

test('registry column flags require local parity only while a registry reader can run', () => {
  const args = approved();
  args[0].productionFlags[FLAGS[0]] = args[1][FLAGS[0]] = 'on';
  expect(() => preflight(...args)).toThrow('schema');
  for (const key of PROJECTION_FLAGS) args[0].productionFlags[key] = 'unset';
  expect(preflight(...args)).toEqual(ids);
  for (const key of PROJECTION_FLAGS) {
    args[1][key] = 'on';
    expect(() => preflight(...args)).toThrow('schema');
    delete args[1][key];
  }
  expect(fixture('projection-off').metrics.full_list_total.status).toBe('pass');
}, 30000);

test('registry pagination stays on the original projection and stops on an empty or repeated continuation', async () => {
  const origin = 'https://wmkf.crm.dynamics.com';
  const initial = new URL('/api/data/v9.2/wmkf_requestdocuments', origin);
  initial.search = new URLSearchParams({$select:'safe_field', $filter:'_wmkf_request_value eq ' + ids[0],
    $count:'true', $orderby:'createdon desc'}).toString();
  const next = new URL(initial);
  next.searchParams.set('$skiptoken', 'opaque');
  const config = {origin, tenant:ids[0], siteUrl:'https://fixture.example/sites/a', scope:{id:ids[0], pages:[]},
    registrySelect:'safe_field', boardType:1, stats:()=>({dataverseCalls:0,successes:0}), activated:()=>true};
  const paged = (link, value = [{}]) => jest.fn(async () => Response.json({value, '@odata.nextLink':link}));
  const allowed = checkedFetch({...config, send:paged(next.href)});
  await (await allowed.fetch(initial)).json();
  await expect((await allowed.fetch(next)).json()).rejects.toThrow('incomplete_inventory');
  const empty = checkedFetch({...config, send:paged(next.href, [])});
  await expect((await empty.fetch(initial)).json()).rejects.toThrow('incomplete_inventory');
  const broader = new URL(next);
  broader.searchParams.delete('$select');
  const send = paged(broader.href);
  const guarded = checkedFetch({...config, send});
  await (await guarded.fetch(initial)).json();
  await expect(guarded.fetch(broader)).rejects.toThrow('request_denied');
  expect(send).toHaveBeenCalledTimes(1);
});
