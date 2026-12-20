// v2 on its own table, and what happens when it is pointed at another one. Uses the fake table. Set
// KSH_LOCAL_DDB_PORT to run the same tests on an isolated DynamoDB Local as well.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CreateTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, DeleteCommand, GetCommand, PutCommand, paginateScan } from '@aws-sdk/lib-dynamodb';
import { seed } from '../../infra/seed.mjs';
import { createDynamoStore } from '../store/dynamodb.mjs';
import { fakeTable } from './fake-table.mjs';
import { generationKey, markTable } from './generation.mjs';
import { createPolicyAdmin } from './policy-admin.mjs';
import { inspectPolicy } from './registry.mjs';
import { createAwsHandler } from './v2.mjs';

const load = name => JSON.parse(readFileSync(new URL('../../contracts/v2/' + name + '.json', import.meta.url)));
const clock = () => new Date('2027-01-07T14:05:00Z');
const routes = { status: 'GET', 'plans/resolve': 'POST', notices: 'POST', 'notices/{noticeId}/publish': 'POST' };
const command = (n, draftVersion = 1, expectedRevision = 0) => ({ draftVersion, expectedRevision, reviewedClauses: n.clauses.map(c => c.id) });
const activation = (config, previousVersion = null) => ({ config, approvedDigest: inspectPolicy(config), previousVersion });

const port = process.env.KSH_LOCAL_DDB_PORT;
const backends = {
  'fake table': async hook => {
    const fake = fakeTable([], hook);
    return { client: fake.client, table: 'isolated', dump: async () => fake.items() };
  },
  ...(port && { 'DynamoDB Local': async (hook, t) => {
    assert.match(port, /^\d{4,5}$/);
    const client = new DynamoDBClient({ endpoint: 'http://127.0.0.1:' + port, region: 'us-east-1', maxAttempts: 1,
      credentials: { accessKeyId: 'local', secretAccessKey: 'local' } });
    t.after(() => client.destroy());
    const table = 'isolated-' + randomUUID();
    await client.send(new CreateTableCommand({ TableName: table, BillingMode: 'PAY_PER_REQUEST',
      KeySchema: [{ AttributeName: 'PK', KeyType: 'HASH' }, { AttributeName: 'SK', KeyType: 'RANGE' }],
      AttributeDefinitions: ['PK', 'SK'].map(AttributeName => ({ AttributeName, AttributeType: 'S' })) }));
    if (hook) client.middlewareStack.add((next, { commandName }) => args => hook({ name: commandName, input: args.input }, () => next(args)), { step: 'initialize' });
    const dump = async () => {
      const items = [];
      for await (const page of paginateScan({ client: DynamoDBDocumentClient.from(client) }, { TableName: table, ConsistentRead: true })) items.push(...page.Items);
      return items.sort((a, b) => (a.PK + a.SK).localeCompare(b.PK + b.SK));
    };
    return { client, table, dump };
  } }),
};

function apiOn({ client, table }, schoolId) {
  const handler = createAwsHandler({ client, table, clock, audit() {} });
  return async (path, body, { key = 'receipt', id = 'event-day' } = {}) => {
    const r = await handler({ routeKey: `${routes[path]} /v2/schools/{schoolId}/${path}`, pathParameters: { schoolId, noticeId: id },
      body: JSON.stringify(body), headers: { 'idempotency-key': key },
      requestContext: { authorizer: { iam: { userArn: 'fixture-reviewer' } } } }, { awsRequestId: 'sample-id' });
    return { code: r.statusCode, data: JSON.parse(r.body) };
  };
}

// A campus on a marked table, ready for a reviewer.
async function campus(backend) {
  const { client, table } = backend, db = DynamoDBDocumentClient.from(client);
  const policy = load('policy'), notice = load('notice');
  await markTable(db, table);
  await createDynamoStore({ client, table }).seedSchool(policy.schoolId);
  const admin = createPolicyAdmin(db, table);
  assert.deepEqual(await admin(activation(policy)), { schoolId: policy.schoolId, version: policy.version });
  return { db, table, admin, policy, notice, store: createDynamoStore({ client, table }), call: apiOn(backend, policy.schoolId) };
}

for (const [name, make] of Object.entries(backends)) {
  const it = (title, fn) => test(`${name}: ${title}`, fn);

  it('v2 pointed at the replay table reads nothing, publishes nothing and changes nothing', async t => {
    const backend = await make(undefined, t), db = DynamoDBDocumentClient.from(backend.client);
    await seed(createDynamoStore(backend), ['S18', 'S20']);
    const policy = { ...load('policy'), schoolId: 'sanskriti' };
    const n = { ...load('notice'), schoolId: 'sanskriti' };
    n.clauses = n.clauses.map(c => ({ ...c, schoolId: 'sanskriti', issuer: 'sanskriti' }));
    policy.documents[0].facts = structuredClone(n.clauses);
    const before = await backend.dump();
    assert.deepEqual(await createPolicyAdmin(db, backend.table)(activation(policy)), { error: 'STORE_UNAVAILABLE' });
    // Worse than a plain mix-up: the policy is already there, so only the missing marker can stop v2.
    const ACTIVE = { PK: 'POLICY#sanskriti', SK: 'ACTIVE', version: policy.version, digest: inspectPolicy(policy), config: policy };
    await db.send(new PutCommand({ TableName: backend.table, Item: ACTIVE }));
    const call = apiOn(backend, 'sanskriti');
    for (const [path, body] of [['status'], ['plans/resolve', load('request')], ['notices', n], ['notices/{noticeId}/publish', command(n, 1, 2)]]) {
      assert.deepEqual(await call(path, body), { code: 503, data: { error: 'STORE_UNAVAILABLE' } }, path);
    }
    await assert.rejects(markTable(db, backend.table), { code: 'TABLE_NOT_EMPTY' });
    assert.deepEqual((await backend.dump()).filter(i => i.PK !== ACTIVE.PK), before);
    assert.equal((await createDynamoStore(backend).readHead('sanskriti')).revision, 2);
  });

  it('a marker from another generation or schema is refused too', async t => {
    for (const marker of [{ generation: 'ksh-v1', schema: 1 }, { generation: 'ksh-v2', schema: 2 }, {}]) {
      const backend = await make(undefined, t);
      const { db, call, notice } = await campus(backend);
      await db.send(new PutCommand({ TableName: backend.table, Item: { ...generationKey, ...marker } }));
      const before = await backend.dump();
      const fresh = apiOn(backend, notice.schoolId);
      assert.equal((await fresh('status')).code, 503);
      assert.equal((await fresh('notices', notice)).code, 503);
      assert.equal((await createPolicyAdmin(db, backend.table)(activation({ ...load('policy'), version: 'winter-b' }, 'winter-a'))).error, 'STORE_UNAVAILABLE');
      await assert.rejects(markTable(db, backend.table), { code: 'TABLE_NOT_EMPTY' });
      assert.deepEqual(await backend.dump(), before);
      assert.ok(call);
    }
  });

  it('a marker that goes away during a publication stops it, with nothing written', async t => {
    const backend = await make(undefined, t);
    const { db, call, notice, store } = await campus(backend);
    assert.equal((await call('notices', notice)).code, 201); // this handler has already seen the marker
    await db.send(new DeleteCommand({ TableName: backend.table, Key: generationKey }));
    const before = await backend.dump();
    assert.deepEqual(await call('notices/{noticeId}/publish', command(notice)), { code: 503, data: { error: 'STORE_UNAVAILABLE' } });
    assert.deepEqual(await backend.dump(), before);
    assert.equal((await store.readHead(notice.schoolId)).revision, 0);
  });

  it('marking is safe to repeat, and a marked table works', async t => {
    const backend = await make(undefined, t);
    const { db, table, call, notice } = await campus(backend);
    const before = await backend.dump();
    await markTable(db, table);
    assert.deepEqual(await backend.dump(), before);
    assert.equal((await call('notices', notice)).code, 201);
    assert.deepEqual((await call('notices/{noticeId}/publish', command(notice))).data, { schoolId: notice.schoolId, noticeId: 'event-day', revision: 1 });
    assert.equal((await call('plans/resolve', load('request'))).data.children[0].action, 'GO_FOR_CLASS');
  });

  // The duplicate looks for a receipt, finds none, and then the first attempt finishes. By the time the
  // duplicate reads the draft, a new policy is active and a new draft waits under the same notice ID.
  async function overtaken(t, changed) {
    let between;
    const backend = await make(async (call, send) => {
      const reply = await send();
      if (between && call.name === 'TransactGetItemsCommand') { const run = between; between = null; await run(); }
      return reply;
    }, t);
    const { db, call, admin, policy, notice, store, table } = await campus(backend);
    assert.equal((await call('notices', notice)).code, 201);
    const next = { ...structuredClone(policy), version: 'winter-b' };
    let first, after;
    between = async () => {
      first = await call('notices/{noticeId}/publish', command(notice));
      assert.deepEqual(await admin(activation(next, policy.version)), { schoolId: policy.schoolId, version: 'winter-b' });
      assert.equal((await call('notices', { ...notice, policyVersion: 'winter-b' })).code, 201);
      after = await backend.dump();
    };
    const second = await call('notices/{noticeId}/publish', { ...command(notice), ...changed });
    assert.equal(first.code, 200);
    assert.deepEqual(await backend.dump(), after);
    const receipt = (await db.send(new GetCommand({ TableName: table, Key: { PK: `REQUEST#${policy.schoolId}:receipt`, SK: 'RECEIPT' } }))).Item;
    return { first, second, receipt, call, notice, head: await store.readHead(policy.schoolId) };
  }

  it('a duplicate overtaken by its original and a policy change gets the original receipt', async t => {
    const { first, second, receipt, call, notice, head } = await overtaken(t);
    assert.deepEqual(second, first);
    assert.deepEqual(second.data, receipt.receipt);
    assert.equal(head.revision, 1);
    assert.deepEqual(await call('notices/{noticeId}/publish', command(notice)), first);
  });

  it('a changed command with that key gets KEY_REUSED, not a policy conflict', async t => {
    const { second, head } = await overtaken(t, { draftVersion: 2 });
    assert.deepEqual(second, { code: 409, data: { error: 'KEY_REUSED' } });
    assert.equal(head.revision, 1);
  });

  it('a command that never succeeded still gets STALE_POLICY and writes nothing', async t => {
    const backend = await make(undefined, t);
    const { call, admin, policy, notice } = await campus(backend);
    assert.equal((await call('notices', notice)).code, 201);
    await admin(activation({ ...structuredClone(policy), version: 'winter-b' }, policy.version));
    const before = await backend.dump();
    assert.deepEqual(await call('notices/{noticeId}/publish', command(notice)), { code: 409, data: { error: 'STALE_POLICY' } });
    assert.deepEqual(await backend.dump(), before);
  });

  it('a policy activated during a publication stops it, with nothing written', async t => {
    let between;
    const backend = await make(async (call, send) => {
      if (between && call.name === 'TransactWriteItemsCommand') { const run = between; between = null; await run(); }
      return send();
    }, t);
    const { call, admin, policy, notice } = await campus(backend);
    assert.equal((await call('notices', notice)).code, 201);
    let after;
    between = async () => {
      await admin(activation({ ...structuredClone(policy), version: 'winter-b' }, policy.version));
      after = await backend.dump();
    };
    assert.deepEqual(await call('notices/{noticeId}/publish', command(notice)), { code: 409, data: { error: 'STALE_POLICY' } });
    assert.ok(after.some(i => i.SK === 'VERSION#winter-b'));
    assert.deepEqual(await backend.dump(), after);
  });

  it('two reviewers publish at once: one receipt, one conflict, one revision', async t => {
    const backend = await make(undefined, t);
    const { call, notice, store } = await campus(backend);
    assert.equal((await call('notices', notice)).code, 201);
    const both = await Promise.all(['alpha', 'beta'].map(key => call('notices/{noticeId}/publish', command(notice), { key })));
    assert.deepEqual(both.map(r => r.code).sort(), [200, 409]);
    assert.equal((await store.readHead(notice.schoolId)).revision, 1);
    assert.equal((await backend.dump()).filter(i => i.SK === 'RECEIPT').length, 1);
  });
}
