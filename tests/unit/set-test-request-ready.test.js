/** @jest-environment node */
import { parseArgs, planRow, run } from '../../scripts/set-test-request-ready.mjs';

const RUN = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const argv = (...args) => ['node', 'set-test-request-ready.mjs', ...args];
const row = (n, extra = {}) => ({
  akoya_requestid: `00000000-0000-4000-8000-00000000${n.slice(-4)}`, akoya_requestnum: n, akoya_requeststatus: 'Phase I Pending',
  wmkf_istestrequest: true, wmkf_testcreationrunid: RUN, wmkf_readyforreview: false, '@odata.etag': 'W/"42"', ...extra,
});

function fakeClient(rowsByNumber) {
  const state = new Map(Object.values(rowsByNumber).map((r) => [r.akoya_requestid, { ...r }]));
  const patches = [];
  return {
    patches,
    async get(path) {
      const byNumber = /akoya_requestnum%20eq%20'(\d{7})'/.exec(path);
      if (byNumber) return { ok: true, status: 200, body: { value: rowsByNumber[byNumber[1]] ? [rowsByNumber[byNumber[1]]] : [] } };
      if (path.includes('$filter=')) return { ok: true, status: 200, body: { value: [...state.values()].filter((r) => r.wmkf_readyforreview !== true && r.wmkf_istestrequest === true) } };
      const id = /akoya_requests\(([^)]+)\)/.exec(path)[1];
      return { ok: true, status: 200, body: state.get(id) };
    },
    async patchWithOptions(path, body, headers) {
      patches.push({ path, body, headers });
      const id = /akoya_requests\(([^)]+)\)/.exec(path)[1];
      state.get(id).wmkf_readyforreview = body.wmkf_readyforreview;
      return { ok: true, status: 204 };
    },
  };
}

describe('set-test-request-ready', () => {
  test('arguments: a target, and either numbers or --all-unready', () => {
    expect(parseArgs(argv('--target=prod', '1003700,1003712'))).toMatchObject({ target: 'prod', numbers: ['1003700', '1003712'], execute: false });
    expect(() => parseArgs(argv('1003700'))).toThrow(/target/);
    expect(() => parseArgs(argv('--target=prod'))).toThrow(/numbers/);
    expect(() => parseArgs(argv('--target=prod', '--all-unready', '1003700'))).toThrow(/not both/);
    expect(() => parseArgs(argv('--target=prod', '12345'))).toThrow(/seven digits/);
  });

  test('only Factory test requests are set; ordinary and anomalous ones are refused', () => {
    expect(planRow(row('1003700'))).toEqual({ action: 'set' });
    expect(planRow(row('1003701', { wmkf_readyforreview: true }))).toEqual({ action: 'already' });
    expect(planRow(row('1003702', { wmkf_istestrequest: null, wmkf_testcreationrunid: null }))).toMatchObject({ action: 'refuse', reason: expect.stringMatching(/ordinary/) });
    expect(planRow(row('1003703', { wmkf_testcreationrunid: null }))).toMatchObject({ action: 'refuse', reason: expect.stringMatching(/anomaly/) });
  });

  test('a dry run writes nothing', async () => {
    const client = fakeClient({ 1003700: row('1003700') });
    const log = jest.fn();
    await expect(run({ options: parseArgs(argv('--target=prod', '1003700')), client, log })).resolves.toEqual({ written: 0 });
    expect(client.patches).toEqual([]);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/Dry run/));
  });

  test('execute sends one ETag-conditional single-field PATCH per eligible request and reads it back', async () => {
    const client = fakeClient({
      1003700: row('1003700'),
      1003701: row('1003701', { wmkf_readyforreview: true }),
      1003702: row('1003702', { wmkf_istestrequest: null, wmkf_testcreationrunid: null }),
    });
    const result = await run({ options: parseArgs(argv('--target=prod', '1003700,1003701,1003702', '--execute')), client, log: jest.fn() });
    expect(result).toEqual({ written: 1 });
    expect(client.patches).toEqual([{ path: `/akoya_requests(${row('1003700').akoya_requestid})`, body: { wmkf_readyforreview: true }, headers: { 'If-Match': 'W/"42"' } }]);
  });

  test('a 412 is reported and not retried', async () => {
    const client = fakeClient({ 1003700: row('1003700') });
    client.patchWithOptions = jest.fn(async () => ({ ok: false, status: 412 }));
    const log = jest.fn();
    await expect(run({ options: parseArgs(argv('--target=prod', '1003700', '--execute')), client, log })).resolves.toEqual({ written: 0 });
    expect(client.patchWithOptions).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/412.*run again/));
  });
});
