import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../../contracts/mock.mjs';
import { createTestStore } from '../../contracts/acceptance/store.mjs';
import { createHandler } from './handler.mjs';
import { replaySources } from './sources.mjs';
import { validatePlan, validateEvidence, describeChild } from '../../web/view.js';
import { pupils, request } from '../../web/family.js';

const schoolId = 'sanskriti';
const reviewer = 'arn:aws:iam::000000000000:user/test-reviewer';
const submit = 'POST /notices', inspect = 'GET /notices/{noticeId}';
const publish = 'POST /notices/{noticeId}/publish', resolve = 'POST /plans/resolve';
const evidence = 'GET /revisions/{revision}/evidence/{clauseId}';
const command = (notice, expectedRevision, draftVersion = 1) => ({
  expectedRevision, draftVersion, reviewedClauses: notice.clauses.map(c => c.id),
});
const s18 = load('notices/S18'), s20 = load('notices/S20');

// The acceptance runner uses a fresh DynamoDB Local namespace per case.
async function setup(store = createTestStore(), sources = replaySources) {
  await store.seedSchool(schoolId);
  const logs = [];
  const handle = createHandler(store, { reviewers: [reviewer], sources, audit: entry => logs.push(entry) });
  const call = async (route, body, { noticeId, key, user = reviewer, ...params } = {}) => {
    const response = await handle({
      routeKey: route.replace(' /', ' /v1/schools/{schoolId}/'),
      pathParameters: { schoolId, noticeId, ...params },
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify(body),
      requestContext: { authorizer: { iam: { userArn: user } } },
    }, { awsRequestId: 'request-42' });
    return { status: response.statusCode, body: JSON.parse(response.body), headers: response.headers };
  };
  const install = async (noticeId, revision, notice = load('notices/' + noticeId)) => {
    const draft = await call(submit, notice);
    assert.equal(draft.status, 201);
    const inspection = await call(inspect, null, { noticeId });
    assert.deepEqual(inspection.body.notice, notice);
    assert.equal(inspection.body.currentRevision, revision);
    assert.equal(inspection.body.status, 'NEEDS_REVIEW');
    const receipt = await call(publish, command(inspection.body.notice, revision, draft.body.draftVersion), { noticeId, key: noticeId + revision });
    assert.deepEqual(receipt.body, { schoolId, noticeId, revision: revision + 1 });
  };
  return { store, call, install, logs };
}

for (const order of [['S18', 'S20'], ['S20', 'S18'], ['S14']]) {
  test('publish through the reviewer API and render ' + order.join(' then '), async () => {
    const { call, install, store, logs } = await setup();
    for (const [i, id] of order.entries()) {
      await install(id, i);
      if (id === 'S14') {
        for (const key of ['test-yes', 'test-no', 'test-unknown']) {
          assert.deepEqual((await call(resolve, load('requests/' + key))).body, load('responses/' + key));
        }
        continue;
      }
      const { body, headers } = await call(resolve, request, { user: null });
      assert.equal(headers['x-request-id'], 'request-42');
      assert.deepEqual(logs.at(-1), { requestId: headers['x-request-id'], schoolId, revision: body.revision });
      const expected = load('responses/' + (!i && id === 'S18' ? 'before' : 'after'));
      assert.deepEqual(validatePlan(body, request, schoolId), { ...expected, revision: i + 1 });
      assert.deepEqual(body.children.map((c, j) => describeChild(c, pupils[j])),
        expected.children.map((c, j) => describeChild(c, pupils[j])));
      assert.equal((await store.readRevision(schoolId, body.revision)).noticeId, id);
    }
    for (const [i, id] of order.entries()) {
      for (const { id: clauseId } of load('notices/' + id).clauses) {
        const result = await call(evidence, null, { revision: String(i + 1), clauseId, user: null });
        assert.deepEqual(validateEvidence(result.body, clauseId), load('evidence')[clauseId]);
      }
    }
  });
}

test('missing and unassigned reviewers cannot create, inspect or publish. No self-approval', async () => {
  const { call, store } = await setup();
  const draft = load('notices/S20');
  assert.deepEqual((await call(submit, draft)).body, load('responses/draft-s20'));
  for (const user of [null, '', reviewer + '-other']) {
    for (const route of [submit, inspect, publish]) {
      const res = await call(route, command(s20, 0), { noticeId: 'S20', key: 'x', user });
      assert.equal(res.status, 403);
      assert.deepEqual(res.body, { error: 'REVIEWER_REQUIRED' });
    }
  }
  for (const patch of [{ reviewer }, { approved: true }]) {
    assert.equal((await call(publish, { ...command(s20, 0), ...patch }, { noticeId: 'S20', key: 'x' })).status, 422);
  }
  assert.equal((await store.readHead(schoolId)).revision, 0);
  assert.equal((await store.readDraft(schoolId, 'S20')).draftVersion, 1);
});

test('invalid imports cannot change the last publication or replace a saved draft', async () => {
  const { call, install, store } = await setup();
  await install('S18', 0);
  const previous = await store.readHead(schoolId);
  for (const patch of [
    { approved: true }, { sourceUrl: 'https://example.org/changed' }, { schoolId: 'other' },
    { clauses: [] }, { document: 'constructor' }, { issued: '2026-02-30' },
  ]) {
    assert.equal((await call(submit, { ...load('notices/S20'), ...patch })).status, 422);
  }
  for (const patch of [
    { approved: true }, { issued: '2026-01-19' }, { grades: [8, 8] }, { grades: [4] }, { grades: [] },
    { from: '2026-01-23' }, { through: '2026-01-20' }, { newDate: '2026-01-23' },
    { originalDates: ['2026-01-20'] }, { anchor: 'other' }, { id: 'S20-junior' },
    { topic: 'transport' }, { issuer: 'other' }, { series: 'other' }, { section: 'A' },
  ]) {
    const draft = load('notices/S20');
    Object.assign(draft.clauses.find(c => c.topic === 'exam'), patch);
    assert.equal((await call(submit, draft)).status, 422);
  }
  assert.equal(await store.readDraft(schoolId, 'S20'), null);
  assert.deepEqual(await store.readHead(schoolId), previous);
  assert.deepEqual((await call(resolve, request)).body, load('responses/before'));
});

test('narrowing reviewed scope cannot replace a valid draft or change either sibling', async () => {
  const { call, install, store } = await setup();
  await install('S18', 0);
  assert.equal((await call(submit, s20)).status, 201);
  const prior = await store.readDraft(schoolId, 'S20');
  for (const [id, patch] of [
    ['S20-senior', { grades: [6, 7, 9, 11] }],
    ['S20-senior', { grades: [6, 7, 9, 11, 11] }],
    ['S20-senior', { from: '2026-01-22' }],
    ['S20-junior', { through: '2026-01-21' }],
    ['S20-exam', { originalDates: ['2026-01-19'] }],
    ['S20-exam', { originalDates: ['2026-01-21', '2026-01-21'] }],
  ]) {
    const draft = structuredClone(s20);
    Object.assign(draft.clauses.find(c => c.id === id), patch);
    const reply = await call(submit, draft);
    assert.deepEqual([reply.status, reply.body.error], [422, 'INVALID_NOTICE'], JSON.stringify(patch));
  }
  assert.deepEqual(await store.readDraft(schoolId, 'S20'), prior);
  assert.deepEqual((await call(resolve, request)).body, load('responses/before'));
  const result = await call(publish, command(s20, 1), { noticeId: 'S20', key: 'original' });
  assert.equal(result.status, 200);
  assert.deepEqual((await call(resolve, request)).body, load('responses/after'));
});

test('an old incomplete draft fails revalidation before preview or publication', async () => {
  const { call, install, store } = await setup();
  await install('S18', 0);
  const legacy = structuredClone(s20);
  legacy.clauses.find(c => c.topic === 'exam').originalDates.pop();
  await store.saveDraft(schoolId, legacy, 'S20');
  const opts = { noticeId: 'S20', key: 'legacy' };
  for (const res of [await call(inspect, null, opts), await call(publish, command(legacy, 1), opts)]) {
    assert.deepEqual([res.status, res.body.error], [422, 'INVALID_NOTICE']);
  }
  assert.equal(await store.readRevision(schoolId, 2), null);
  const complete = structuredClone(s20);
  for (const c of complete.clauses) {
    c.grades.reverse();
    c.originalDates?.reverse();
  }
  assert.equal((await call(submit, complete)).status, 201);
  assert.equal((await call(publish, command(complete, 1, 2), opts)).status, 200);
  assert.deepEqual((await call(resolve, request)).body, load('responses/after'));
});

test('only an exact fact review can publish and retries preserve the original attestation', async () => {
  const { call, install, store, logs } = await setup();
  await install('S18', 0);
  await call(submit, s20);
  const opts = { noticeId: 'S20', key: 'review-s20' };
  const body = load('requests/publish-s20');
  const ids = body.reviewedClauses;
  assert.deepEqual(body, command(s20, 1));
  const send = reviewedClauses => call(publish, { ...body, reviewedClauses }, opts);
  for (const list of [undefined, null, 'S20-exam', [1], ['bad id'], Array(51).fill('id')]) {
    const res = await send(list);
    assert.deepEqual([res.status, res.body.error], [422, 'INVALID_COMMAND']);
  }
  for (const list of [[], ids.slice(1), [...ids, 'extra'], [...ids, ids[0]], ids.with(0, ids[1])]) {
    const res = await send(list);
    assert.deepEqual([res.status, res.body.error], [422, 'REVIEW_INCOMPLETE']);
  }
  assert.equal((await store.readHead(schoolId)).revision, 1);
  assert.equal((await store.readDraft(schoolId, 'S20')).status, 'NEEDS_REVIEW');
  const first = await send(ids);
  assert.equal(first.status, 200);
  assert.deepEqual(first.body, load('responses/publish-s20'));
  const saved = await store.readRevision(schoolId, 2);
  assert.equal(saved.reviewer, reviewer);
  assert.deepEqual(saved.review, {
    draftVersion: 1, clauses: ids.toSorted(), at: new Date(saved.review.at).toISOString(),
  });
  assert.deepEqual(await send(ids.toReversed()), first);
  const changed = await send(ids.slice(1));
  assert.deepEqual([changed.status, changed.body.error], [409, 'KEY_REUSED']);
  assert.deepEqual(await store.readRevision(schoolId, 2), saved);
  assert.equal((await store.readHead(schoolId)).revision, 2);
  assert(!JSON.stringify(logs).includes(reviewer));
});

test('identical commands race, retry after a newer publication, and reject key reuse', async () => {
  const { call, install, store } = await setup();
  await call(submit, load('notices/S18'));
  const opts = { noticeId: 'S18', key: 'retry' };
  const send = () => call(publish, command(s18, 0), opts);
  const [first, other] = await Promise.all([send(), send()]);
  assert.equal(first.status, 200);
  assert.deepEqual(other, first);
  await install('S20', 1);
  assert.deepEqual(await send(), first);
  const different = await call(publish, command(s18, 1), opts);
  assert.equal(different.status, 409);
  assert.equal(different.body.error, 'KEY_REUSED');
  assert.equal((await store.readHead(schoolId)).revision, 2);
});

test('distinct writers race, loser previews again, then publishes without losing the winner', { timeout: 15000 }, async () => {
  const { call, store } = await setup();
  // Hold the first writer at the commit boundary until both saw revision 0.
  const commit = store.commitRevision;
  const gate = Promise.withResolvers();
  let waiting = 0;
  store.commitRevision = async command => {
    if (++waiting === 2) gate.resolve();
    await gate.promise;
    return commit(command);
  };
  const ids = ['S18', 'S20'];
  for (const id of ids) await call(submit, load('notices/' + id));
  const results = await Promise.all(ids.map(noticeId => call(publish, command(load('notices/' + noticeId), 0), { noticeId, key: noticeId })));
  store.commitRevision = commit;
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const winner = results.find(r => r.status === 200).body;
  assert.equal(winner.revision, 1);
  assert.equal((await store.readRevision(schoolId, 1)).noticeId, winner.noticeId);
  assert.equal(await store.readRevision(schoolId, 2), null);
  const i = results.findIndex(r => r.status === 409);
  assert.deepEqual(results[i].body, { error: 'STALE_REVISION', currentRevision: 1 });
  const noticeId = ids[i];
  const { body } = await call(inspect, null, { noticeId });
  assert.equal(body.status, 'NEEDS_REVIEW');
  assert.equal((await call(publish, command(body.notice, body.currentRevision), { noticeId, key: 'reviewed' })).status, 200);
  assert.equal((await store.readHead(schoolId)).clauses.length, 7);
  assert.deepEqual((await call(resolve, request)).body, load('responses/after'));
});

test('stale, missing and future draft versions cannot publish', async () => {
  const { call } = await setup();
  const opts = { noticeId: 'S20', key: 'test' };
  assert.equal((await call(publish, command(s20, 0), opts)).status, 404);
  await call(submit, load('notices/S20'));
  await call(submit, load('notices/S20'));
  for (const version of [1, 3]) {
    assert.equal((await call(publish, command(s20, 0, version), opts)).body.error, 'STALE_DRAFT');
  }
  assert.equal((await call(publish, command(s20, 0, 2), { noticeId: 'S20' })).status, 422);
  assert.equal((await call(publish, command(s20, 1, 2), opts)).body.error, 'STALE_REVISION');
  assert.equal((await call(publish, command(s20, 0, 2), opts)).status, 200);
});

for (const code of ['STALE_REVISION', 'STALE_DRAFT', 'STORE_UNAVAILABLE']) {
  test('recover an existing receipt after ' + code, async () => {
    const store = createTestStore();
    const commit = store.commitRevision;
    let attempts = 0;
    store.commitRevision = async cmd => {
      const receipt = await commit(cmd);
      if (++attempts === 1) throw Object.assign(new Error('lost reply'), { code });
      return receipt;
    };
    const { install } = await setup(store);
    await install('S18', 0);
    assert.equal(attempts, 1);
    assert.equal((await store.readHead(schoolId)).revision, 1);
    assert.equal(await store.readRevision(schoolId, 2), null);
  });
}

test('transport correction and independent conflicting exam dates through the service', async () => {
  const sources = structuredClone(replaySources);
  const { call, install } = await setup(createTestStore(), sources);
  await install('S20', 0);
  const original = (await call(resolve, request)).body;
  // Synthetic sources registered only in this isolated test.
  for (const [revision, document, topic, value, move] of [
    [1, 'Bus', 'transport', 'SUSPENDED'], [2, 'Exam', 'exam', 'MOVED', '2026-01-21'],
  ]) {
    const draft = load('notices/S20');
    const c = draft.clauses.find(c => c.topic === topic);
    const fact = [...sources.S20.facts[c.id]];
    fact[1] = value;
    fact[4] = 'Test only';
    if (move) {
      fact[5] = c.originalDates = ['2026-01-19'];
      fact[6] = c.newDate = move;
    } else {
      draft.issued = c.issued = '2026-01-21';
    }
    c.id = document + '-' + topic;
    c.value = value;
    draft.sourceUrl = 'https://example.org/' + document;
    draft.document = document;
    draft.clauses = [c];
    sources[document] = { ...sources.S20, issued: draft.issued, url: draft.sourceUrl, facts: { [c.id]: fact } };
    await install(document, revision, draft);
  }
  const result = (await call(resolve, request)).body;
  assert.equal(result.children[0].transport.value, 'SUSPENDED');
  assert.deepEqual(result.children[0].lessons, original.children[0].lessons);
  assert.deepEqual(result.children[0].exam, original.children[0].exam);
  const affected = structuredClone(request);
  affected.children[0].exam.originalDate = '2026-01-19';
  const { exam } = (await call(resolve, affected)).body.children[0];
  assert.equal(exam.state, 'CONFLICT');
  assert.equal(exam.newDate, null);
  assert.deepEqual(exam.evidence, ['Exam-exam', 'S20-exam']);
});

test('deny by default, ignore forged identity headers, never log request data or errors', async () => {
  const logs = [];
  const store = createTestStore();
  const handle = createHandler(store, { reviewers: [], audit: entry => logs.push(entry) });
  const event = {
    routeKey: 'POST /v1/schools/{schoolId}/notices',
    pathParameters: { schoolId }, headers: { authorization: 'private', userArn: reviewer },
    requestContext: { authorizer: { iam: { userArn: reviewer } } }, body: JSON.stringify(load('notices/S20')),
  };
  const denied = await handle(event, { awsRequestId: 'id' });
  assert.equal(denied.statusCode, 403);
  assert.equal(denied.body, JSON.stringify({ error: 'REVIEWER_REQUIRED' }));
  assert.deepEqual(logs, []);
  const { install } = await setup(store);
  await install('S18', 0);
  const base64 = Buffer.from(JSON.stringify(request)).toString('base64');
  const read = await handle({ ...event, routeKey: 'POST /v1/schools/{schoolId}/plans/resolve',
    body: base64, isBase64Encoded: true }, { awsRequestId: 'read-id' });
  assert.equal(read.statusCode, 200);
  assert.deepEqual(logs, [{ requestId: 'read-id', schoolId, revision: 1 }]);
});

test('check authorized retries against the saved command before reading mutable state', async () => {
  const store = createTestStore();
  const { call, install } = await setup(store);
  await install('S18', 0);
  const expected = { schoolId, noticeId: 'S18', revision: 1 };
  const opts = { noticeId: 'S18', key: 'S180' };
  let reads = 0;
  store.readReceipt = async identity => {
    reads++;
    assert.equal(identity.noticeId, 'S18');
    assert.equal(identity.idempotencyKey, opts.key);
    assert.equal(identity.schoolId, schoolId);
    assert.equal(identity.digest.length, 64);
    if (identity.expectedRevision !== 0) throw Object.assign(new Error(), { code: 'KEY_REUSED' });
    return expected;
  };
  store.readDraft = store.readHead = async () => { throw new Error('unavailable'); };
  assert.equal((await call(publish, command(s18, 0), { ...opts, user: null })).status, 403);
  assert.equal(reads, 0);
  assert.deepEqual((await call(publish, command(s18, 0), opts)).body, expected);
  assert.equal((await call(publish, command(s18, 1), opts)).body.error, 'KEY_REUSED');
  assert.equal(reads, 2);
});
