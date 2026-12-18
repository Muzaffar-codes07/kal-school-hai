import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { base, mock } from '../../contracts/mock.mjs';
import { UNCOVERED_DAY, checkLive } from './check-live.mjs';

const SITE = 'https://main.example.amplifyapp.com';

// A service that behaves as agreed, using the sample plans. `broken` changes one thing.
const service = async (t, { mode = 'after', broken = {} } = {}) => {
  const [samples] = mock(mode).listeners('request');
  const server = createServer(async (req, res) => {
    res.setHeader('x-request-id', 'req-1');
    const { allowOrigin = SITE, signedOut = 403, unknownDay = [422, { error: 'UNSUPPORTED_DAY' }] } = broken;
    const send = (status, body) => {
      res.writeHead(status, {
        'content-type': 'application/json',
        'access-control-allow-origin': allowOrigin,
        'access-control-allow-methods': 'GET,POST',
        'access-control-allow-headers': 'content-type',
        'access-control-expose-headers': 'x-request-id',
      });
      res.end(JSON.stringify(body));
    };
    if (broken.plans && req.method === 'POST' && req.url.endsWith('/plans/resolve')) return send(501, { error: 'NOT_BUILT_YET' });
    if (req.method === 'OPTIONS') return send(204);
    if (req.url === base + '/status') return send(200, { schoolId: 'sanskriti', revision: 2 });
    if (req.url.startsWith(base + '/notices')) return send(signedOut, {});
    if (req.method === 'GET') return samples(req, res);
    if (req.method !== 'POST' || req.url !== base + '/plans/resolve') return send(404, {});
    const body = await text(req);
    if (JSON.parse(body).day === UNCOVERED_DAY) return send(...unknownDay);
    return samples(Object.assign(Readable.from([body]), { method: req.method, url: req.url }), res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  return `http://127.0.0.1:${server.address().port}`;
};
const failures = async (t, options, scenario = 'after') => {
  const results = await checkLive({ apiUrl: await service(t, options), siteUrl: SITE, scenario });
  assert.equal(results.length, 5);
  return results.filter((r) => r.problem).map((r) => r.name);
};

test('a service that follows the contract passes every check', async (t) => {
  assert.deepEqual(await failures(t), []);
});

test('the checks work for the other demo states', async (t) => {
  assert.deepEqual(await failures(t, { mode: 'before' }, 'before'), []);
  assert.deepEqual(await failures(t, { mode: 'test' }, 'test-unknown'), []);
});

test('the wrong notices being live is caught', async (t) => {
  assert.deepEqual(await failures(t, { mode: 'before' }, 'after'), ['plan and sources match "after"']);
});

test('routes that are not built are caught, with the status they returned', async (t) => {
  const results = await checkLive({ apiUrl: await service(t, { broken: { plans: true } }), siteUrl: SITE, scenario: 'after' });
  const failed = results.filter((r) => r.problem);
  assert.deepEqual(failed.map((r) => r.name), ['a day with no notices is refused', 'plan and sources match "after"']);
  for (const { problem } of failed) assert.match(problem, /501/);
});

test('a reviewer route open to everyone is caught', async (t) => {
  assert.deepEqual(await failures(t, { broken: { signedOut: 201 } }), ['reviewer routes refuse a signed-out caller']);
});

test('a website the API does not allow is caught', async (t) => {
  assert.deepEqual(await failures(t, { broken: { allowOrigin: 'https://elsewhere.example' } }), ['the website may call the API']);
});

test('a wrong answer for an uncovered day is caught', async (t) => {
  assert.deepEqual(await failures(t, { broken: { unknownDay: [200, {}] } }), ['a day with no notices is refused']);
});

test('a stray request, such as an editor looking for open ports, does not break the sample service', { timeout: 5000 }, async (t) => {
  const url = await service(t);
  assert.equal((await fetch(url, { method: 'HEAD' })).status, 404);
  assert.equal((await fetch(url, { method: 'POST' })).status, 404);
});

test('a service that is down fails every check instead of crashing', async () => {
  const results = await checkLive({ apiUrl: 'http://127.0.0.1:9', siteUrl: SITE, scenario: 'after' });
  assert.equal(results.filter((r) => r.problem).length, 5);
});
