import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../../contracts/mock.mjs';
import { createHandler } from '../../infra/app.mjs';
import { seed } from '../../infra/seed.mjs';
import { createMemoryStore } from '../../src/store/memory.mjs';
import { StoreError } from '../../src/store/errors.mjs';

const call = async (store, routeKey, schoolId = 'sanskriti') => {
  const event = { routeKey, pathParameters: { schoolId } };
  const reply = await createHandler(store, () => {})(event, { awsRequestId: 'req-1' });
  return { ...reply, body: JSON.parse(reply.body) };
};
const STATUS = 'GET /v1/schools/{schoolId}/status';

test('status shows the live revision and the Lambda request ID', async () => {
  const store = createMemoryStore();
  await seed(store, ['S18']);
  const reply = await call(store, STATUS);
  assert.equal(reply.statusCode, 200);
  assert.deepEqual(reply.body, { schoolId: 'sanskriti', revision: 1 });
  assert.equal(reply.headers['x-request-id'], 'req-1');
  assert.equal(reply.headers['cache-control'], 'private, no-store');
});

test('status for an unknown school is 404', async () => {
  const reply = await call(createMemoryStore(), STATUS, 'nowhere');
  assert.deepEqual([reply.statusCode, reply.body], [404, { error: 'SCHOOL_NOT_FOUND' }]);
});

test('a store failure is the agreed 503', async () => {
  const down = { readHead: async () => { throw new StoreError('STORE_UNAVAILABLE'); } };
  const agreed = load('errors').find((e) => e.status === 503);
  const reply = await call(down, STATUS);
  assert.deepEqual([reply.statusCode, reply.body], [503, agreed.body]);
});

test('routes that are not built yet say so', async () => {
  const reply = await call(createMemoryStore(), 'POST /v1/schools/{schoolId}/plans/resolve');
  assert.deepEqual([reply.statusCode, reply.body], [501, { error: 'NOT_BUILT_YET' }]);
});

test('seeding S18 then S20 gives revision 2 with both notices approved', async () => {
  const store = createMemoryStore();
  await seed(store, ['S18', 'S20']);
  const head = await store.readHead('sanskriti');
  assert.equal(head.revision, 2);
  assert.deepEqual(
    head.clauses.map((c) => c.id),
    [...load('notices/S18').clauses, ...load('notices/S20').clauses].map((c) => c.id),
  );
  assert(head.clauses.every((c) => c.approved === true));
  assert.deepEqual(head.evidence['S20-exam'], load('evidence')['S20-exam']);
  assert.equal(head.evidence['S14-exam'], undefined);
});

test('seeding twice changes nothing', async () => {
  const store = createMemoryStore();
  await seed(store, ['S18']);
  await seed(store, ['S18']);
  assert.equal((await store.readHead('sanskriti')).revision, 1);
});

// One request, returning the reply and every line it logged.
const logged = async (store, event) => {
  const lines = [];
  const handler = createHandler(store, (line) => lines.push(line));
  const reply = await handler(event, { awsRequestId: 'req-1' }).catch((error) => ({ error }));
  return { reply, lines: lines.map((line) => JSON.parse(line)) };
};
const statusEvent = { routeKey: STATUS, pathParameters: { schoolId: 'sanskriti' } };

test('each request logs one line with its ID, route, status and revision', async () => {
  const store = createMemoryStore();
  await seed(store, ['S18']);
  const { lines } = await logged(store, statusEvent);
  assert.deepEqual(lines, [{ requestId: 'req-1', route: STATUS, status: 200, revision: 1 }]);
});

test('a failed request logs the error code and what caused it', async () => {
  const cause = Object.assign(Error('private detail'), { name: 'TimeoutError' });
  const down = { readHead: async () => { throw new StoreError('STORE_UNAVAILABLE', { cause }); } };
  const { lines } = await logged(down, statusEvent);
  assert.deepEqual(lines, [
    { requestId: 'req-1', route: STATUS, status: 503, error: 'STORE_UNAVAILABLE', cause: 'TimeoutError' },
  ]);
});

test('an unexpected error is logged as a 500 and still reaches Lambda', async () => {
  const broken = { readHead: async () => { throw new TypeError('bug'); } };
  const { reply, lines } = await logged(broken, statusEvent);
  assert.equal(reply.error.message, 'bug');
  assert.deepEqual(lines, [{ requestId: 'req-1', route: STATUS, status: 500, error: 'TypeError' }]);
});

test('what a family sends is never logged', async () => {
  const { lines } = await logged(createMemoryStore(), {
    routeKey: 'POST /v1/schools/{schoolId}/plans/resolve',
    rawPath: '/v1/schools/sanskriti/plans/resolve',
    rawQueryString: 'child=Kabir',
    pathParameters: { schoolId: 'sanskriti' },
    requestContext: { http: { sourceIp: '203.0.113.7' } },
    body: JSON.stringify(load('requests/family')),
  });
  assert.deepEqual(Object.keys(lines[0]).sort(), ['error', 'requestId', 'route', 'status']);
});
