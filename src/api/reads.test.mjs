import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../../contracts/mock.mjs';
import { createMemoryStore } from '../store/memory.mjs';
import { candidate } from '../domain/snapshot.mjs';
import { createHandler } from './handler.mjs';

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
  const store = createMemoryStore();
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
  const store = createMemoryStore();
  assert.equal((await call(store)).statusCode, 404);
  await store.seedSchool(schoolId);
  const empty = JSON.parse((await call(store)).body);
  assert.equal(empty.revision, 0);
  assert.equal(empty.children[0].lessons.state, 'UNKNOWN');
  assert.equal((await call(store, '{')).statusCode, 400);
  assert.equal((await call(store, 'x'.repeat(33000))).statusCode, 413);
  for (const invalid of [null, { day: '2026-02-30' }, { day: '2026-12-18' }, { children: [] },
    { children: [family.children[0], family.children[0]] }, { schoolId }, { children: [{ ...family.children[0], grade: 0 }] },
    { children: [{ ...family.children[0], exam: null }] }]) {
    assert.equal((await call({}, invalid ? { ...family, ...invalid } : invalid)).statusCode, 422);
  }
  const failed = await call({ readHead() { throw new Error('private detail'); } });
  assert.equal(failed.statusCode, 503);
  assert.deepEqual(JSON.parse(failed.body), { error: 'STORE_UNAVAILABLE' });
});
