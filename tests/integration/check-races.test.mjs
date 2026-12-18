import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { load } from '../../contracts/mock.mjs';
import { createHandler } from '../../infra/app.mjs';
import { seed } from '../../infra/seed.mjs';
import { createMemoryStore } from '../../src/store/memory.mjs';
import { race, regionOf, submitDrafts, targetOf } from './check-races.mjs';

const REVIEWER = 'arn:aws:sts::000000000000:assumed-role/Reviewer/session';
process.env.KSH_REVIEWER_ARNS = REVIEWER;
const target = 'test.example';
const PRIVATE = 'private-marker';

// The real API on a store in memory. `change` replaces some of the store's operations.
const service = async ({ change = () => ({}), reviewer = REVIEWER, school = true } = {}) => {
  const store = createMemoryStore();
  if (school) await store.seedSchool('sanskriti');
  const handle = createHandler({ ...store, ...change(store) }, () => {});
  const sent = [];
  const send = async (method, path, body, key) => {
    sent.push(`${method} ${path}`);
    const noticeId = /^\/notices\/(\w+)/.exec(path)?.[1];
    const reply = await handle({
      routeKey: `${method} /v1/schools/{schoolId}${noticeId ? path.replace(noticeId, '{noticeId}') : path}`,
      pathParameters: { schoolId: 'sanskriti', noticeId },
      headers: { 'idempotency-key': key },
      requestContext: { authorizer: { iam: { userArn: reviewer } } },
      body: body && JSON.stringify(body),
    }, { awsRequestId: randomUUID() });
    return { status: reply.statusCode, body: JSON.parse(reply.body), requestId: reply.headers['x-request-id'] };
  };
  return { store, send, sent };
};
// Passes each reply through `edit` on its way back.
const altered = (send, edit) => async (...request) => {
  const reply = await send(...request);
  return (await edit(reply, ...request)) ?? reply;
};
const isPublish = (path) => path.endsWith('/publish');
const problems = (results) => results.filter((r) => r.problem).map((r) => r.name);
const revisionOf = async (store) => (await store.readHead('sanskriti')).revision;
// Both steps, with a reviewer who accepts exactly the drafts that were submitted.
const reviewedRace = async ({ send }, sendRace = send) => {
  const { code } = await submitDrafts(send, { target });
  return race(sendRace, { target, code });
};

test('submitting shows every clause to review and publishes nothing', async () => {
  const { store, send } = await service();
  const { results, review, code } = await submitDrafts(send, { target });
  assert.deepEqual(problems(results), []);
  assert.match(code, /^[0-9a-f]{16}$/);
  for (const id of ['S18', 'S20']) {
    const notice = load('notices/' + id);
    assert.ok(review.includes(notice.sourceUrl));
    for (const clause of notice.clauses) assert.ok(review.includes(JSON.stringify(clause)), clause.id);
    const draft = await store.readDraft('sanskriti', id);
    assert.deepEqual([draft.draftVersion, draft.status, draft.notice], [1, 'NEEDS_REVIEW', notice]);
  }
  assert.equal(await revisionOf(store), 0);
});

test('a safe service passes: one publish wins, and retries add nothing', async () => {
  const it = await service();
  const results = await reviewedRace(it);
  assert.deepEqual(problems(results), []);
  assert.equal(results.length, 3);
  assert.equal(await revisionOf(it.store), 1);
  assert.equal(await it.store.readRevision('sanskriti', 2), null);
  const { noticeId, review } = await it.store.readRevision('sanskriti', 1);
  assert.equal(review.draftVersion, 1);
  assert.deepEqual(review.clauses, load(`notices/${noticeId}`).clauses.map(({ id }) => id).sort());
  const other = await it.store.readDraft('sanskriti', noticeId === 'S18' ? 'S20' : 'S18');
  assert.deepEqual([other.draftVersion, other.status], [1, 'NEEDS_REVIEW']);
});

test('the results name the two requests, so they can be found in the Lambda log', async () => {
  const uuid = '[0-9a-f]{8}-[0-9a-f-]{27}';
  const [, result] = await reviewedRace(await service());
  const [, winner, loser] = new RegExp(`^S\\d\\d won revision 1 \\((${uuid})\\), S\\d\\d was refused \\((${uuid})\\)$`).exec(result.note);
  assert.notEqual(winner, loser);
});

for (const id of ['S18', 'S20']) {
  test(`an unpublished ${id} draft at revision 0 is left alone, and nothing is sent`, async () => {
    const { store, send, sent } = await service();
    const theirs = load('notices/' + id);
    theirs.clauses[0].grades = theirs.clauses[0].grades.slice(0, 1);
    await store.saveDraft('sanskriti', theirs, id);
    const { results, code } = await submitDrafts(send, { target });
    assert.equal(code, undefined);
    assert.match(results.at(-1).problem, new RegExp(`${id} .*draft`));
    assert.ok(sent.every((line) => line.startsWith('GET ')), sent.join());
    const draft = await store.readDraft('sanskriti', id);
    assert.deepEqual([draft.draftVersion, draft.notice], [1, theirs]);
  });
}

test('a school that already has a revision is refused before anything is sent', async () => {
  const { store, send, sent } = await service();
  await seed(store, ['S18']);
  const { results } = await submitDrafts(send, { target });
  assert.match(results.at(-1).problem, /revision 1/);
  assert.deepEqual(sent, ['GET /status']);
});

test('a new stack gets its school first, and an existing one is never created again', async () => {
  const empty = await service({ school: false });
  let created = 0;
  const createSchool = async () => { created += 1; await empty.store.seedSchool('sanskriti'); };
  assert.deepEqual(problems((await submitDrafts(empty.send, { target, createSchool })).results), []);
  assert.equal(created, 1);
  await submitDrafts((await service()).send, { target, createSchool });
  assert.equal(created, 1);
});

test('someone else submitting at the same time is noticed before any review', async () => {
  const { store, send } = await service();
  const crowded = altered(send, async (_, method, path) => {
    if (method === 'GET' && path === '/notices/S20') await store.saveDraft('sanskriti', load('notices/S18'), 'S18');
  });
  const { results, code } = await submitDrafts(crowded, { target });
  assert.match(results.at(-1).problem, /someone else/);
  assert.equal(code, undefined);
});

test('a code that is missing, wrong or from another stack publishes nothing', async () => {
  const { store, send, sent } = await service();
  const { code } = await submitDrafts(send, { target });
  for (const options of [{ target }, { target, code: '0'.repeat(16) }, { target: 'other.example', code }]) {
    assert.deepEqual(problems(await race(send, options)), ['both drafts are exactly the reviewed ones']);
  }
  assert.ok(!sent.some(isPublish));
  assert.equal(await revisionOf(store), 0);
});

test('a draft that was replaced after the review is never published', async () => {
  for (const change of [(n) => n, (n) => { n.clauses[0].grades = [8]; return n; }]) {
    const { store, send, sent } = await service();
    const { code } = await submitDrafts(send, { target });
    await store.saveDraft('sanskriti', change(load('notices/S18')), 'S18');
    assert.deepEqual(problems(await race(send, { target, code })), ['both drafts are exactly the reviewed ones']);
    assert.ok(!sent.some(isPublish));
  }
});

test('a draft that reads back differently is never published, even with the right version', async () => {
  const change = (reply, method, path) => {
    if (method === 'GET' && path === '/notices/S18' && reply.status === 200) reply.body.notice.clauses[0].grades = [8];
  };
  const first = await service();
  const { results, code } = await submitDrafts(altered(first.send, change), { target });
  assert.deepEqual(problems(results), ['both drafts are saved as sent']);
  assert.equal(code, undefined);
  const { send, sent } = await service();
  assert.deepEqual(problems(await reviewedRace({ send }, altered(send, change))), ['both drafts are exactly the reviewed ones']);
  assert.ok(!sent.some(isPublish));
});

test('a finished race cannot be run again', async () => {
  const { store, send } = await service();
  const { code } = await submitDrafts(send, { target });
  await race(send, { target, code });
  assert.deepEqual(problems(await race(send, { target, code })), ['both drafts are exactly the reviewed ones']);
  assert.equal(await revisionOf(store), 1);
});

test('a service that lets both writers win is caught', async () => {
  const keys = []; // gives each writer the next revision, whatever it expected
  const results = await reviewedRace(await service({
    change: (store) => ({
      commitRevision: (command) => {
        if (!keys.includes(command.idempotencyKey)) keys.push(command.idempotencyKey);
        return store.commitRevision({ ...command, expectedRevision: keys.indexOf(command.idempotencyKey) });
      },
    }),
  }));
  assert.match(results.at(-1).problem, /^the other writer: got 200 at revision 2$/);
});

test('an extra revision is caught even when every reply looks right', async () => {
  const it = await service();
  let publishes = 0;
  const results = await reviewedRace(it, altered(it.send, (reply, method, path) => {
    if (isPublish(path)) publishes += 1;
    if (path === '/status' && publishes > 4) reply.body.revision += 1;
  }));
  assert.deepEqual(problems(results), ['repeating both publishes changes nothing']);
});

test('a retry that gets a new receipt is caught', async () => {
  const it = await service();
  let publishes = 0;
  const results = await reviewedRace(it, altered(it.send, (reply, method, path) => {
    if (isPublish(path) && (publishes += 1) > 4 && reply.status === 200) reply.body.revision += 1;
  }));
  assert.deepEqual(problems(results), ['repeating both publishes changes nothing']);
});

test('missing, malformed or repeated request IDs fail the check', async () => {
  const fixed = randomUUID();
  for (const id of [null, undefined, '', 'req-1', `${fixed} ${PRIVATE}`, fixed]) {
    const { store, send } = await service();
    const results = await reviewedRace({ send }, altered(send, (reply) => { reply.requestId = id; }));
    assert.match(results.at(-1).problem, /request ID/, String(id));
    assert.ok(!JSON.stringify(results).includes(PRIVATE));
    assert.equal(await revisionOf(store), 0);
    // The same, only on the publishes.
    const it = await service();
    const late = await reviewedRace(it, altered(it.send, (reply, method, path) => { if (isPublish(path)) reply.requestId = id; }));
    assert.deepEqual(problems(late), ['one of two competing publishes wins'], String(id));
  }
});

test('request IDs that are all different but not from AWS fail too', async () => {
  const { send, sent } = await service();
  let count = 0;
  const { results } = await submitDrafts(altered(send, (reply) => { reply.requestId = `req-${count += 1}`; }), { target });
  assert.match(results[0].problem, /request ID/);
  assert.deepEqual(sent, ['GET /status']);
});

test('unexpected replies and errors fail without showing what they said', async () => {
  const replies = [
    { status: 403, body: { message: PRIVATE } },
    { status: 403, body: { error: PRIVATE } },
    { status: 409, body: { error: 'STALE_REVISION', currentRevision: PRIVATE } },
    { status: 200, body: { schoolId: PRIVATE, noticeId: PRIVATE, revision: PRIVATE } },
    { status: 200, body: { schoolId: 'sanskriti', noticeId: 'S18', revision: 1, extra: PRIVATE } },
    { status: 502, body: null },
  ];
  for (const bad of replies) {
    for (const where of [isPublish, (path) => path === '/status', (path) => path === '/notices/S18', (path) => path === '/notices']) {
      const it = await service();
      const broken = altered(it.send, (reply, method, path) => (where(path) ? { ...reply, ...bad } : reply));
      const { results, code, review } = await submitDrafts(broken, { target });
      const all = code ? await race(broken, { target, code }) : results;
      assert.equal(problems(all).length, 1, JSON.stringify(bad));
      assert.ok(!JSON.stringify([all, review]).includes(PRIVATE), JSON.stringify(all));
    }
  }
  for (const error of [Error(PRIVATE), Object.assign(Error(PRIVATE), { code: PRIVATE, name: PRIVATE, cause: { code: PRIVATE } }), PRIVATE, null]) {
    const { results } = await submitDrafts(async () => { throw error; }, { target });
    assert.deepEqual(results.map(({ problem }) => problem), ['the request failed']);
  }
});

test('a caller who is not a listed reviewer is told so before anything is written', async () => {
  const { send, sent } = await service({ reviewer: REVIEWER + '-other' });
  const { results } = await submitDrafts(send, { target });
  assert.match(results.at(-1).problem, /403 REVIEWER_REQUIRED/);
  assert.ok(sent.every((line) => line.startsWith('GET ')));
});

test('a service that is down fails the check instead of crashing it', async () => {
  const down = async () => { throw Object.assign(Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); };
  assert.match((await submitDrafts(down, { target })).results[0].problem, /ECONNREFUSED/);
  const { code } = await submitDrafts((await service()).send, { target });
  assert.match((await race(down, { target, code }))[0].problem, /ECONNREFUSED/);
});

const stack = ({ StackStatus = 'CREATE_COMPLETE', ...outputs } = {}) => ({
  StackStatus,
  Outputs: Object.entries({ ApiUrl: 'https://abc1.execute-api.ap-southeast-2.amazonaws.com', TableName: 'races-Table-1', ...outputs })
    .filter(([, value]) => value).map(([OutputKey, OutputValue]) => ({ OutputKey, OutputValue })),
});

test('the API and the table come from the same stack', () => {
  assert.deepEqual(targetOf(stack()), {
    apiUrl: 'https://abc1.execute-api.ap-southeast-2.amazonaws.com', region: 'ap-southeast-2', table: 'races-Table-1',
  });
});

test('a stack with a website, or one that is not ready, is refused', () => {
  assert.throws(() => targetOf(stack({ SiteUrl: 'https://main.example.amplifyapp.com' })), /website/);
  assert.throws(() => targetOf(stack({ SiteId: 'd123' })), /website/);
  assert.throws(() => targetOf(stack({ StackStatus: 'UPDATE_IN_PROGRESS' })), /not ready/);
  assert.throws(() => targetOf(stack({ StackStatus: 'ROLLBACK_COMPLETE' })), /not ready/);
  assert.throws(() => targetOf(stack({ TableName: null })), /ApiUrl and TableName/);
  assert.throws(() => targetOf(stack({ ApiUrl: null })), /ApiUrl and TableName/);
  assert.throws(() => targetOf(undefined), /not ready/);
});

test('signed requests go only to an AWS API address', () => {
  assert.equal(regionOf('https://abc1.execute-api.ap-southeast-2.amazonaws.com'), 'ap-southeast-2');
  for (const url of [
    'http://abc1.execute-api.ap-southeast-2.amazonaws.com',
    'https://abc1.execute-api.ap-southeast-2.amazonaws.com.evil.example',
    'https://evil.example/abc1.execute-api.ap-southeast-2.amazonaws.com',
    'https://main.example.amplifyapp.com',
  ]) assert.throws(() => regionOf(url), /AWS API/);
});

test('the command explains itself instead of guessing', async () => {
  const script = fileURLToPath(new URL('./check-races.mjs', import.meta.url));
  for (const args of [[], ['draft'], ['race', 'some-stack'], ['publish', 'some-stack'], ['draft', 'some-stack', 'extra'], ['draft', '--help']]) {
    await assert.rejects(promisify(execFile)(process.execPath, [script, ...args]), (error) => {
      assert.match(error.stderr, /^Usage: /);
      return true;
    }, args.join(' '));
  }
});
