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
import { checkRaces, regionOf } from './check-races.mjs';

const REVIEWER = 'arn:aws:sts::000000000000:assumed-role/Reviewer/session';
process.env.KSH_REVIEWER_ARNS = REVIEWER;

// The real API on a store in memory. `change` replaces some of the store's operations.
const service = async ({ change = () => ({}), reviewer = REVIEWER } = {}) => {
  const store = createMemoryStore();
  await store.seedSchool('sanskriti');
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
    }, { awsRequestId: `req-${sent.length}` });
    return { status: reply.statusCode, body: JSON.parse(reply.body), requestId: reply.headers['x-request-id'] };
  };
  return { store, send, sent };
};
const problems = (results) => results.filter((r) => r.problem).map((r) => r.name);

test('a safe service passes, and each publish makes exactly one revision', async () => {
  const { store, send } = await service();
  const results = await checkRaces(send, { rounds: 3 });
  assert.deepEqual(problems(results), []);
  assert.equal(results.length, 10);
  assert.equal((await store.readHead('sanskriti')).revision, 6);
  assert.equal(await store.readRevision('sanskriti', 7), null);
  const { noticeId, review } = await store.readRevision('sanskriti', 1);
  assert.deepEqual(review.clauses, load(`notices/${noticeId}`).clauses.map(({ id }) => id).sort());
});

test('the results name the requests, so they can be found in the Lambda log', async () => {
  const { send } = await service();
  const [, race] = await checkRaces(send, { rounds: 1 });
  assert.match(race.note, /^S\d\d won revision 1 \(req-\d+\), S\d\d was refused \(req-\d+\)$/);
});

test('a service that lets both writers win is caught', async () => {
  let revision = 0; // ignores what the writer expected
  const { send } = await service({
    change: (store) => ({ commitRevision: (command) => store.commitRevision({ ...command, expectedRevision: revision++ }) }),
  });
  assert.deepEqual(problems(await checkRaces(send)), ['round 1: one of two competing publishes wins']);
});

test('a retry that publishes again is caught', async () => {
  const { send } = await service({
    change: (store) => {
      const seen = new Set();
      return {
        readReceipt: async () => null,
        commitRevision: async (command) => {
          if (!seen.has(command.idempotencyKey)) {
            seen.add(command.idempotencyKey);
            return store.commitRevision(command);
          }
          const { draftVersion } = await store.saveDraft('sanskriti', load(`notices/${command.noticeId}`), command.noticeId);
          const { revision } = await store.readHead('sanskriti');
          return store.commitRevision({ ...command, draftVersion, expectedRevision: revision, idempotencyKey: randomUUID() });
        },
      };
    },
  });
  assert.deepEqual(problems(await checkRaces(send)), ['round 1: repeating a publish changes nothing']);
});

test('an extra revision is caught even when every reply looks right', async () => {
  const { send } = await service();
  let publishes = 0;
  const lying = async (method, path, ...rest) => {
    const reply = await send(method, path, ...rest);
    if (path.endsWith('/publish')) publishes += 1;
    if (path === '/status' && publishes > 2) reply.body.revision += 1;
    return reply;
  };
  assert.deepEqual(problems(await checkRaces(lying)), ['round 1: repeating a publish changes nothing']);
});

test('a school that already has notices is refused before anything is sent', async () => {
  const { store, send, sent } = await service();
  await seed(store, ['S18']);
  const results = await checkRaces(send);
  assert.deepEqual(problems(results), ['the school is empty']);
  assert.match(results[0].problem, /revision 1.*infra\/reset\.mjs/);
  assert.deepEqual(sent, ['GET /status']);
});

test('a caller who is not a listed reviewer is told so, and nothing is published', async () => {
  const { store, send } = await service({ reviewer: REVIEWER + '-other' });
  const results = await checkRaces(send);
  assert.match(results.at(-1).problem, /403 REVIEWER_REQUIRED/);
  assert.equal((await store.readHead('sanskriti')).revision, 0);
});

test('a service that is down fails the check instead of crashing it', async () => {
  const results = await checkRaces(async () => { throw Object.assign(Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); });
  assert.deepEqual(results, [{ name: 'the school is empty', problem: 'ECONNREFUSED' }]);
});

test('signed requests go only to an AWS API address', () => {
  assert.equal(regionOf('https://abc1.execute-api.ap-southeast-2.amazonaws.com'), 'ap-southeast-2');
  for (const url of [
    'http://abc1.execute-api.ap-southeast-2.amazonaws.com',
    'https://abc1.execute-api.ap-southeast-2.amazonaws.com.evil.example',
    'https://evil.example/abc1.execute-api.ap-southeast-2.amazonaws.com',
    'https://main.example.amplifyapp.com',
  ]) assert.throws(() => regionOf(url), /API_URL/);
});

test('the command publishes nothing unless it is told to', async () => {
  const script = fileURLToPath(new URL('./check-races.mjs', import.meta.url));
  const env = { ...process.env, API_URL: 'https://abc1.execute-api.ap-southeast-2.amazonaws.com' };
  await assert.rejects(promisify(execFile)(process.execPath, [script], { env }), /Usage: .*--publish/);
});
