import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createHandler } from '../../infra/app.mjs';
import { describeHeader, validatePlan } from '../../web/view.js';
import { plan } from '../../src/domain/plan.mjs';
import { load } from '../mock.mjs';
import { createTestStore } from './store.mjs';

const schoolId = 'sanskriti';
const canary = 'private-test-marker';
const reviewer = canary + '-reviewer';
const publish = 'POST /notices/{noticeId}/publish';
const resolve = 'POST /plans/resolve';

test('Lambda retry, reviewer denial, displayed revision, request ID and log privacy', async t => {
  const store = createTestStore();
  await store.seedSchool(schoolId);
  const previous = process.env.KSH_REVIEWER_ARNS;
  process.env.KSH_REVIEWER_ARNS = reviewer;
  t.after(() => {
    if (previous === undefined) delete process.env.KSH_REVIEWER_ARNS;
    else process.env.KSH_REVIEWER_ARNS = previous;
  });

  // #38 writes console records. The #36 wrapper takes a log sink.
  const lines = [];
  const capture = (...args) => lines.push(args.join(' '));
  for (const method of ['info', 'log', 'error', 'warn', 'debug']) t.mock.method(console, method, capture);
  const handle = createHandler(store, capture);
  async function send(route, body, noticeId, userArn, expected) {
    const requestId = randomUUID();
    const reply = await handle({
      routeKey: route.replace(' /', ' /v1/schools/{schoolId}/'),
      pathParameters: { schoolId, noticeId },
      headers: { 'idempotency-key': canary + '-' + noticeId, authorization: canary, userArn: reviewer },
      requestContext: { authorizer: { iam: { userArn } } },
      body: JSON.stringify(body),
    }, { awsRequestId: requestId });
    assert.equal(reply.statusCode, expected);
    assert.equal(reply.headers['x-request-id'], requestId);
    assert(!reply.body.includes(canary + '-reviewer'));
    return { requestId, body: JSON.parse(reply.body) };
  }

  const id = 'S18';
  const notice = load('notices/S18');
  await send('POST /notices', notice, id, reviewer, 201);
  const { body: held } = await send('GET /notices/{noticeId}', undefined, id, reviewer, 200);
  const command = { expectedRevision: held.currentRevision, draftVersion: held.draftVersion,
    reviewedClauses: held.notice.clauses.map(c => c.id) };
  const attempt = user => send(publish, command, id, user, user === reviewer ? 200 : 403);
  await attempt(undefined); // A forged userArn header must not be enough.
  assert.equal((await store.readHead(schoolId)).revision, 0);
  await attempt(reviewer); // Discard the successful response before the client sees it.
  const original = await store.readRevision(schoolId, 1);
  await attempt('unlisted'); // Authorization must precede receipt lookup too.
  const retry = await attempt(reviewer);
  assert.deepEqual(retry.body, { schoolId, noticeId: id, revision: 1 });
  assert.deepEqual(await store.readRevision(schoolId, 1), original);
  assert.equal(await store.readRevision(schoolId, 2), null);

  const family = load('requests/family');
  family.children[0].ref = canary + '-pupil';
  const { requestId, body } = await send(resolve, family, undefined, undefined, 200);
  const shown = validatePlan(body, family, schoolId);
  assert.match(describeHeader(shown).basis, /revision 1$/);
  assert.deepEqual(shown, plan(original, { ...family, schoolId }));
  store.readHead = async () => { throw Object.assign(Error(canary), { name: canary }); };
  const failure = await send(resolve, family, undefined, undefined, 500);
  assert.deepEqual(failure.body, { error: 'INTERNAL_ERROR' });
  assert(!lines.some(line => line.includes(canary)), 'private marker in logs');
  const logs = lines.map(line => JSON.parse(line));
  const permitted = ['requestId', 'route', 'schoolId', 'status', 'revision', 'error', 'cause'];
  assert(logs.every(entry => Object.keys(entry).every(key => permitted.includes(key))));
  const match = logs.filter(entry => entry.requestId === requestId);
  assert.equal(match.length, 1);
  assert.equal(match[0].revision, original.revision);
  assert.equal(logs.filter(entry => entry.requestId === failure.requestId && entry.cause === 'Error').length, 1);
});
