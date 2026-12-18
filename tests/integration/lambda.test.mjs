import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../../contracts/mock.mjs';
import { createHandler } from '../../infra/app.mjs';
import { seed } from '../../infra/seed.mjs';
import { createMemoryStore } from '../../src/store/memory.mjs';
import { StoreError } from '../../src/store/errors.mjs';

const call = async (store, routeKey, schoolId = 'sanskriti') => {
  const event = { routeKey, pathParameters: { schoolId } };
  const reply = await createHandler(store)(event, { awsRequestId: 'req-1' });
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
