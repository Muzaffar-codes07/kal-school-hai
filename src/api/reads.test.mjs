import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../../contracts/mock.mjs';
import { StoreError } from '../store/errors.mjs';
import { createTestStore } from '../../contracts/acceptance/store.mjs';
import { candidate } from '../domain/snapshot.mjs';
import { answer, createHandler } from './handler.mjs';

const schoolId = 'sanskriti';
const family = load('requests/family');
function call(store, body = family, params = {}) {
  const routeKey = params.clauseId
    ? 'GET /v1/schools/{schoolId}/revisions/{revision}/evidence/{clauseId}'
    : 'POST /v1/schools/{schoolId}/plans/resolve';
  return createHandler(store)({ routeKey, pathParameters: { schoolId, ...params },
    body: typeof body === 'string' ? body : JSON.stringify(body) }, { awsRequestId: 'test-id' });
}

async function publish(store, noticeId) {
  const head = await store.readHead(schoolId);
  const notice = load('notices/' + noticeId);
  const draft = await store.saveDraft(schoolId, notice, noticeId);
  return store.commitRevision({ ...candidate(head, notice, load('evidence')), ...draft,
    expectedRevision: head.revision, reviewer: 'test', idempotencyKey: noticeId, digest: noticeId });
}

test('both siblings use the same snapshot even if the next publication finishes mid-request', async () => {
  const store = createTestStore();
  await store.seedSchool(schoolId);
  await publish(store, 'S18');
  let reads = 0;
  const result = await call({ async readHead(id) {
    reads++;
    const head = await store.readHead(id);
    await publish(store, 'S20');
    return head;
  } });
  assert.equal(reads, 1);
  assert.equal(result.headers['x-request-id'], 'test-id');
  assert.equal(result.headers['cache-control'], 'private, no-store');
  assert.deepEqual(JSON.parse(result.body), load('responses/before'));
  assert.deepEqual(JSON.parse((await call(store)).body), load('responses/after'));
  const source = clauseId => call(store, null, { revision: '1', clauseId });
  assert.deepEqual(JSON.parse((await source('S18-exam')).body), load('evidence')['S18-exam']);
  for (const id of ['S20-exam', 'constructor', '../S18-exam']) assert.equal((await source(id)).statusCode, 404);
});

test('reject invalid input before reading. Distinguish an empty school from missing or unavailable storage', async () => {
  const store = createTestStore();
  assert.equal((await call(store)).statusCode, 404);
  await store.seedSchool(schoolId);
  const empty = await call(store);
  assert.equal(empty.statusCode, 422);
  assert.deepEqual(JSON.parse(empty.body), { error: 'UNSUPPORTED_DAY' });
  assert.equal((await call(store, '{')).statusCode, 400);
  assert.equal((await call(store, 'x'.repeat(33000))).statusCode, 413);
  for (const invalid of [null, { day: '2026-02-30' }, { day: '2026-12-18' }, { children: [] },
    { children: [family.children[0], family.children[0]] }, { schoolId }, { children: [{ ...family.children[0], grade: 0 }] },
    { children: [{ ...family.children[0], exam: null }] }]) {
    assert.equal((await call({}, invalid ? { ...family, ...invalid } : invalid)).statusCode, 422);
  }
  const failed = await call({ readHead() { throw new StoreError('STORE_UNAVAILABLE'); } });
  assert.equal(failed.statusCode, 503);
  assert.deepEqual(JSON.parse(failed.body), { error: 'STORE_UNAVAILABLE' });
});

test('coverage follows approved school notices, independently of the replay calendar and pupil scope', async () => {
  const store = createTestStore();
  await store.seedSchool(schoolId);
  await publish(store, 'S18');
  const december = load('requests/test-yes');
  await store.saveDraft(schoolId, load('notices/S14'), 'S14');
  for (const body of [december, { ...family, day: '2026-01-23' }]) {
    const result = await call(store, body);
    assert.equal(result.statusCode, 422);
    assert.deepEqual(JSON.parse(result.body), { error: 'UNSUPPORTED_DAY' });
  }
  // A day can be covered while a whole grade or a topic lacks evidence.
  const child = { ...family.children[0], grade: 10 };
  const covered = await call(store, { ...family, children: [child, family.children[1]] });
  assert.equal(covered.statusCode, 200);
  const [first, second] = JSON.parse(covered.body).children;
  assert.equal(first.lessons.state, 'UNKNOWN');
  assert.equal(second.lessons.value, 'HYBRID');
  assert.equal(second.transport.state, 'UNKNOWN');
  await publish(store, 'S14');
  assert.equal((await call(store, december)).statusCode, 200);
});

test('a missing citation alone does not make an approved day unsupported', async () => {
  const head = candidate({ schoolId, revision: 0, clauses: [], evidence: {} }, load('notices/S18'), load('evidence'));
  const result = await call({ readHead: async () => ({ ...head, evidence: {} }) });
  assert.equal(result.statusCode, 200);
  assert.equal(JSON.parse(result.body).children[0].lessons.state, 'UNKNOWN');
});

test('the Lambda wrapper receives status and body for both coverage outcomes', async () => {
  const store = createTestStore();
  await store.seedSchool(schoolId);
  const event = { routeKey: 'POST /v1/schools/{schoolId}/plans/resolve', pathParameters: { schoolId },
    body: JSON.stringify(family) };
  assert.deepEqual(await answer(store, event), { status: 422, body: { error: 'UNSUPPORTED_DAY' } });
  await publish(store, 'S18');
  assert.deepEqual(await answer(store, event), { status: 200, body: load('responses/before') });
});

test('both error paths preserve only safe diagnostic names and return generic error bodies', async () => {
  const event = { routeKey: 'POST /v1/schools/{schoolId}/plans/resolve', pathParameters: { schoolId },
    body: JSON.stringify(family), headers: { authorization: 'private' } };
  const denied = Object.assign(new Error('private'), { name: 'AccessDeniedException' });
  for (const [failure, status, error, cause] of [
    [new StoreError('STORE_UNAVAILABLE', { cause: denied }), 503, 'STORE_UNAVAILABLE', 'AccessDeniedException'],
    [new TypeError('private'), 500, 'INTERNAL_ERROR', 'TypeError'],
    [Object.assign(new Error('private'), { name: 'private\nforged' }), 500, 'INTERNAL_ERROR', 'Error'],
  ]) {
    const store = { readHead() { throw failure; } };
    const logs = [];
    const handle = createHandler(store, { audit: entry => logs.push(entry) });
    const reply = await handle(event, { awsRequestId: 'test-id' });
    assert.equal(reply.statusCode, status);
    assert.deepEqual(JSON.parse(reply.body), { error });
    assert.deepEqual(logs, [{ requestId: 'test-id', status, error, cause }]);
    assert.deepEqual(await answer(store, event), { status, body: { error }, cause });
  }
});
