// The gaps found in the D re-review of #100 at cd2a2af, kept as regression tests.
// Setting up a v2 table is safe against other writers and a second initializer; a warm Lambda stops when
// the marker goes; and an order the feed can't fully read fails the check instead of advising a family.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CreateTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';
import { initV2 } from '../../infra/init-v2.mjs';
import { generationKey } from '../../src/api/generation.mjs';
import { activatePolicy, inspectPolicy } from '../../src/api/registry.mjs';
import { createAwsHandler, createCampusHandler } from '../../src/api/v2.mjs';
import { createDynamoStore } from '../../src/store/dynamodb.mjs';
import { createMemoryStore } from '../../src/store/memory.mjs';

const port = process.env.KSH_LOCAL_DDB_PORT;
const local = { skip: !port && 'set KSH_LOCAL_DDB_PORT to run on DynamoDB Local' };

async function localTable(t) {
  assert.match(port ?? '', /^\d{4,5}$/);
  const client = new DynamoDBClient({
    endpoint: `http://127.0.0.1:${port}`, region: 'us-east-1',
    credentials: { accessKeyId: 'local', secretAccessKey: 'local' }, maxAttempts: 1,
  });
  t.after(() => client.destroy());
  const table = `review-${randomUUID()}`;
  await client.send(new CreateTableCommand({
    TableName: table, BillingMode: 'PAY_PER_REQUEST',
    KeySchema: [{ AttributeName: 'PK', KeyType: 'HASH' }, { AttributeName: 'SK', KeyType: 'RANGE' }],
    AttributeDefinitions: ['PK', 'SK'].map(AttributeName => ({ AttributeName, AttributeType: 'S' })),
  }));
  return { client, table, store: createDynamoStore({ client, table }) };
}

test('a sequential initializer rerun preserves an existing draft', local, async t => {
  const { client, table, store } = await localTable(t);
  const args = { client, table, schoolIds: ['sample-campus'] };
  await initV2(args);
  const notice = { document: 'test-notice' };
  await store.saveDraft('sample-campus', notice, notice.document);
  await initV2(args);
  assert.equal((await store.readHead('sample-campus')).revision, 0);
  assert.deepEqual((await store.readDraft('sample-campus', notice.document)).notice, notice);
});

test('initialization must refuse a replay write between the empty scan and marker put', local, async t => {
  const { client, table, store } = await localTable(t);
  client.middlewareStack.add(next => async args => {
    const scanned = await next(args);
    if (args.input.Limit === 2) await store.seedSchool('sanskriti');
    return scanned;
  }, { step: 'initialize', name: 'writeV1AfterScan' });
  let outcome = 'resolved';
  try {
    await initV2({ client, table, schoolIds: ['sample-campus'] });
  } catch (error) {
    outcome = error.code ?? error.name;
  }
  assert.ok(await store.readHead('sanskriti'));
  const marker = (await DynamoDBDocumentClient.from(client).send(new GetCommand({
    TableName: table, Key: generationKey, ConsistentRead: true,
  }))).Item;
  assert.deepEqual({ outcome, marked: Boolean(marker) }, { outcome: 'TABLE_NOT_EMPTY', marked: false });
});

test('two concurrent initializers can complete after seeing the same empty table', local, async t => {
  const { client, table } = await localTable(t);
  let scans = 0;
  let release;
  const bothScanned = new Promise(resolve => { release = resolve; });
  client.middlewareStack.add(next => async args => {
    const scanned = await next(args);
    if (args.input.Limit === 2) {
      scans++;
      if (scans === 2) release();
      await bothScanned;
    }
    return scanned;
  }, { step: 'initialize', name: 'completeBothScansBeforeMarking' });
  const states = await Promise.allSettled(['first-campus', 'second-campus'].map(schoolId =>
    initV2({ client, table, schoolIds: [schoolId] })));
  assert.deepEqual(states.map(state => state.status === 'fulfilled' ? state.status : state.reason.name).sort(),
    ['fulfilled', 'fulfilled']);
});

const load = name => JSON.parse(readFileSync(new URL(`../../contracts/v2/${name}.json`, import.meta.url)));
const recent = '2027-01-07T14:01:00Z';

test('a warm handler refuses reads and draft saves after its marker is removed', local, async t => {
  const { client, table, store } = await localTable(t);
  const policy = load('policy'), notice = load('notice');
  const { schoolId } = policy;
  await initV2({ client, table, schoolIds: [schoolId] });
  const db = DynamoDBDocumentClient.from(client);
  await activatePolicy(db, table, policy, inspectPolicy(policy));
  const handler = createAwsHandler({ client, table, audit() {} });
  const status = () => handler({ routeKey: 'GET /v2/schools/{schoolId}/status', pathParameters: { schoolId } });
  assert.equal((await status()).statusCode, 200);
  await db.send(new DeleteCommand({ TableName: table, Key: generationKey }));
  const read = await status();
  const save = await handler({
    routeKey: 'POST /v2/schools/{schoolId}/notices', pathParameters: { schoolId },
    body: JSON.stringify(notice), requestContext: { authorizer: { iam: { userArn: 'fixture-reviewer' } } },
  });
  assert.deepEqual({ read: read.statusCode, save: save.statusCode, draftExists: Boolean(await store.readDraft(schoolId, notice.document)) },
    { read: 503, save: 503, draftExists: false });
});

async function adviceFor(records) {
  const policy = load('policy'), notice = load('notice');
  policy.version = notice.policyVersion = 'winter-b';
  policy.institutionType = 'PRIVATE';
  policy.providers[0].effects = ['REQUIRE_ONLINE', 'REQUIRE_HYBRID', 'CAMPUS_CLOSED'];
  const { schoolId } = policy;
  const store = createMemoryStore();
  await store.seedSchool(schoolId);
  const handler = createCampusHandler({ ...store, commitCampus: command => store.commitRevision(command) }, {
    readPolicy: () => policy, clock: () => new Date('2027-01-07T14:05:00Z'), audit() {},
    readOrders: () => ({ ...load('district'), checkedAt: { district: recent }, records }),
  });
  const call = (path, body) => handler({
    routeKey: `POST /v2/schools/{schoolId}/${path}`, pathParameters: { schoolId, noticeId: notice.document },
    body: JSON.stringify(body), headers: { 'idempotency-key': 'review' },
    requestContext: { authorizer: { iam: { userArn: 'fixture-reviewer' } } },
  });
  assert.equal((await call('notices', notice)).statusCode, 201);
  assert.equal((await call('notices/{noticeId}/publish', {
    expectedRevision: 0, draftVersion: 1, reviewedClauses: notice.clauses.map(c => c.id),
  })).statusCode, 200);
  const result = await call('plans/resolve', load('request'));
  assert.equal(result.statusCode, 200);
  const child = JSON.parse(result.body).children[0];
  assert.equal(child.action, 'GO_FOR_CLASS');
  return child.advice;
}

test('a legacy closure without grades cannot apply to a child', async () => {
  const { grades, ...closure } = load('order').records[0];
  const advice = await adviceFor([closure]);
  assert.deepEqual({ items: advice.items.map(item => item.effect), districtUnavailable: advice.unavailable.includes('district') },
    { items: [], districtUnavailable: true });
});

const earlier = { ...load('district').records[0], excludedGrades: [], effects: ['REQUIRE_ONLINE'] };
const replacement = { ...earlier, id: 'replacement', supersedes: [earlier.id], issuedAt: '2027-01-05T12:00:00Z', effects: ['REQUIRE_HYBRID'] };

test('disagreeing copies of a replacement cannot restore the earlier order by reordering', async () => {
  const { supersedes, ...unlinked } = replacement;
  const rows = [earlier, replacement, unlinked];
  const listed = [];
  for (const records of [rows, rows.toReversed()]) {
    const advice = await adviceFor(records);
    assert.equal(advice.authorityAction, 'CHECK_SCHOOL');
    listed.push(advice.items.map(item => item.id));
  }
  assert.deepEqual(listed, [[], []]);
});

test('a replacement with a blank end date is reported as an unusable check', async () => {
  const advice = await adviceFor([earlier, { ...replacement, through: '' }]);
  assert.equal(advice.unavailable.includes('district'), true);
});
