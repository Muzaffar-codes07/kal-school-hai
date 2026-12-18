import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createHandler } from '../../src/api/handler.mjs';
import { load } from '../mock.mjs';
import { createTestStore } from './store.mjs';
import { verify } from './proof.mjs';

const schoolId = 'sanskriti';
const reviewer = 'arn:aws:iam::000000000000:user/test-only';
const requestId = randomUUID();
const route = 'POST /v1/schools/{schoolId}/plans/resolve';
const event = message => ({ timestamp: Date.now(), message });
const line = revision => JSON.stringify({ requestId, route, status: 200, revision });

async function replay(order) {
  const store = createTestStore();
  await store.seedSchool(schoolId);
  const handle = createHandler(store, { reviewers: [reviewer], audit: () => {} });
  const send = async (path, body, params = {}) => {
    const reply = await handle({
      routeKey: (body ? 'POST' : 'GET') + ' /v1/schools/{schoolId}' + path,
      pathParameters: { schoolId, ...params }, body: JSON.stringify(body),
      headers: { 'idempotency-key': params.noticeId },
      requestContext: { authorizer: { iam: { userArn: reviewer } } },
    }, { awsRequestId: randomUUID() });
    assert(reply.statusCode < 300);
    return JSON.parse(reply.body);
  };
  for (const [expectedRevision, noticeId] of order.entries()) {
    const notice = load('notices/' + noticeId);
    const { draftVersion } = await send('/notices', notice);
    await send('/notices/{noticeId}/publish', {
      expectedRevision, draftVersion, reviewedClauses: notice.clauses.map(c => c.id),
    }, { noticeId });
  }
  return {
    // Simulate CloudWatch transport only. Exercise the actual API and store.
    logs: async () => ['START', 'INFO\t' + line(order.length), 'END'].map(event),
    read: revision => store.readRevision(schoolId, revision),
    api(path, body) {
      if (body) return send(path, body);
      const [, , revision, , clauseId] = path.split('/');
      return send('/revisions/{revision}/evidence/{clauseId}', undefined, { revision, clauseId });
    },
  };
}

test('proof checks each arrival order independently and compares the full final plan', async () => {
  const before = await replay(['S18']);
  await verify({ scenario: 'before', requestId, revision: 1 }, before);
  const full = { requestId, revision: 2 };
  const after = await verify({ ...full, scenario: 'after' }, await replay(['S18', 'S20']));
  const late = await verify({ ...full, scenario: 'late' }, await replay(['S20', 'S18']));
  assert.equal(after.planSHA256, late.planSHA256);
});

test('proof rejects a wrong trace, stale revision, reversed order, seed or bad historical source', async () => {
  const input = { scenario: 'after', requestId, revision: 2 };
  const deps = await replay(['S18', 'S20']);
  await assert.rejects(verify({ ...input, scenario: 'late' }, deps), /order/);
  await assert.rejects(verify({ ...input, requestId: randomUUID() }, deps), /log/);
  const stale = { timestamp: 0, message: line(2) };
  await assert.rejects(verify(input, { ...deps, logs: async () => [stale] }), /predates/);
  for (const lines of [[], [line(1)], [line(2), line(2)], [JSON.stringify({ ...JSON.parse(line(2)), pupil: 'private' })]]) {
    await assert.rejects(verify(input, { ...deps, logs: async () => lines.map(event) }), /log/);
  }
  await assert.rejects(verify(input, { ...deps, read: async n => ({ ...await deps.read(n), reviewer: 'seed-script' }) }), /reviewer/);
  await assert.rejects(verify(input, { ...deps, api: (path, body) =>
    path.startsWith('/revisions/1/') ? {} : deps.api(path, body) }), /evidence/);
});
