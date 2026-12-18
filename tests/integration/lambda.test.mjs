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

test('the plan route rejects a missing body before reading the store', async () => {
  const reply = await call(createMemoryStore(), 'POST /v1/schools/{schoolId}/plans/resolve');
  assert.deepEqual([reply.statusCode, reply.body], [400, { error: 'BAD_JSON' }]);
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

test('Lambda serves the published family, checks coverage and keeps reviewer routes private', async () => {
  const store = createMemoryStore();
  await seed(store, ['S18']);
  const handle = createHandler(store, () => {});
  const send = async (routeKey, body, params) => {
    const reply = await handle({
      routeKey, pathParameters: { schoolId: 'sanskriti', ...params }, body: JSON.stringify(body),
    }, { awsRequestId: 'req-2' });
    assert.equal(reply.headers['x-request-id'], 'req-2');
    assert.equal(reply.headers['cache-control'], 'private, no-store');
    return [reply.statusCode, JSON.parse(reply.body)];
  };
  const resolve = 'POST /v1/schools/{schoolId}/plans/resolve';
  assert.deepEqual(await send(resolve, load('requests/family')), [200, load('responses/before')]);
  assert.deepEqual(await send(resolve, load('requests/test-yes')), [422, { error: 'UNSUPPORTED_DAY' }]);
  assert.deepEqual(await send('GET /v1/schools/{schoolId}/revisions/{revision}/evidence/{clauseId}',
    undefined, { revision: '1', clauseId: 'S18-exam' }), [200, load('evidence')['S18-exam']]);
  assert.deepEqual(await send('POST /v1/schools/{schoolId}/notices', load('notices/S20')),
    [403, { error: 'REVIEWER_REQUIRED' }]);
  assert.equal(await store.readDraft('sanskriti', 'S20'), null);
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

test('an unexpected error gives a plain 500 with the request ID, and one log line', async () => {
  const broken = { readHead: async () => { throw new TypeError('private detail'); } };
  const { reply, lines } = await logged(broken, statusEvent);
  assert.deepEqual([reply.statusCode, reply.body], [500, '{"error":"INTERNAL_ERROR"}']);
  assert.equal(reply.headers['x-request-id'], 'req-1');
  assert.deepEqual(lines, [
    { requestId: 'req-1', route: STATUS, status: 500, error: 'INTERNAL_ERROR', cause: 'TypeError' },
  ]);
});

test('an unfamiliar error name is never logged', async () => {
  const cause = Object.assign(Error('private detail'), { name: 'private name' });
  const down = { readHead: async () => { throw new StoreError('STORE_UNAVAILABLE', { cause }); } };
  const { lines } = await logged(down, statusEvent);
  assert.deepEqual(lines, [
    { requestId: 'req-1', route: STATUS, status: 503, error: 'STORE_UNAVAILABLE', cause: 'Error' },
  ]);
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

test('a listed reviewer can submit, inspect and publish, and a retry changes nothing', async (t) => {
  const reviewer = 'arn:aws:sts::000000000000:assumed-role/Reviewer/session';
  process.env.KSH_REVIEWER_ARNS = reviewer;
  t.after(() => { delete process.env.KSH_REVIEWER_ARNS; });
  const store = createMemoryStore();
  await store.seedSchool('sanskriti');
  const lines = [];
  const handle = createHandler(store, (line) => lines.push(JSON.parse(line)));
  const send = async (route, body, userArn = reviewer) => {
    const reply = await handle({
      routeKey: route.replace(' ', ' /v1/schools/{schoolId}'),
      pathParameters: { schoolId: 'sanskriti', noticeId: 'S18' },
      headers: { 'idempotency-key': 'demo-s18' },
      requestContext: { authorizer: { iam: { userArn } } },
      body: body && JSON.stringify(body),
    }, { awsRequestId: 'req-3' });
    return [reply.statusCode, JSON.parse(reply.body)];
  };
  const PUBLISH = 'POST /notices/{noticeId}/publish';
  const clauses = load('notices/S18').clauses.map(({ id }) => id).sort();
  const command = { draftVersion: 1, expectedRevision: 0, reviewedClauses: clauses };

  assert.deepEqual(await send('POST /notices', load('notices/S18'), reviewer + '-other'), [403, { error: 'REVIEWER_REQUIRED' }]);
  assert.deepEqual(await send('POST /notices', load('notices/S18')), [201, { noticeId: 'S18', draftVersion: 1 }]);
  const [status, held] = await send('GET /notices/{noticeId}');
  assert.deepEqual([status, held.notice, held.status], [200, load('notices/S18'), 'NEEDS_REVIEW']);
  const receipt = [200, { schoolId: 'sanskriti', noticeId: 'S18', revision: 1 }];
  assert.deepEqual(await send(PUBLISH, { ...command, reviewedClauses: clauses.slice(1) }), [422, { error: 'REVIEW_INCOMPLETE' }]);
  assert.deepEqual(await send(PUBLISH, command), receipt);
  assert.deepEqual(await send(PUBLISH, command), receipt);
  assert.equal((await store.readHead('sanskriti')).revision, 1);
  const saved = await store.readRevision('sanskriti', 1);
  assert.deepEqual([saved.reviewer, saved.review.draftVersion, saved.review.clauses], [reviewer, 1, clauses]);
  assert.deepEqual(lines.map((line) => line.status), [403, 201, 200, 422, 200, 200]);
  assert(!JSON.stringify(lines).includes('arn:'), 'who the reviewer is stays out of the log');
});
