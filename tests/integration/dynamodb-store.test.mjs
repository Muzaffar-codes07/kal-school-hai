// Runs the store tests on real DynamoDB, in a temporary table that is deleted afterwards.
// Needs AWS sign-in: npm run test:aws
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { storeContract } from './store-contract.mjs';
import { seed } from '../../infra/seed.mjs';
import { findSchool, resetSchool } from '../../infra/reset.mjs';

if (process.env.AWS_TESTS === '1') {
  const { DynamoDBClient, CreateTableCommand, DeleteTableCommand, waitUntilTableExists } =
    await import('@aws-sdk/client-dynamodb');
  const { createDynamoStore } = await import('../../src/store/dynamodb.mjs');
  const { lostReplyTests } = await import('./lost-replies.mjs');

  const client = new DynamoDBClient({});
  const table = `kal-school-hai-test-${randomUUID().slice(0, 8)}`;

  before(async () => {
    await client.send(new CreateTableCommand({
      TableName: table,
      BillingMode: 'PAY_PER_REQUEST',
      KeySchema: [{ AttributeName: 'PK', KeyType: 'HASH' }, { AttributeName: 'SK', KeyType: 'RANGE' }],
      AttributeDefinitions: [
        { AttributeName: 'PK', AttributeType: 'S' },
        { AttributeName: 'SK', AttributeType: 'S' },
      ],
    }));
    await waitUntilTableExists({ client, maxWaitTime: 90, minDelay: 1, maxDelay: 3 }, { TableName: table });
  });
  after(() => client.send(new DeleteTableCommand({ TableName: table })));

  lostReplyTests('dynamodb', () => {
    const run = randomUUID();
    const withHook = (hook) => {
      const hooked = new DynamoDBClient({});
      hooked.middlewareStack.add((next, { commandName }) => (args) => hook(commandName, () => next(args)), { step: 'initialize' });
      return createDynamoStore({ client: hooked, table, run });
    };
    return { store: createDynamoStore({ client, table, run }), withHook };
  });

  // A new run name per test keeps the tests apart inside one table.
  storeContract('dynamodb', () => createDynamoStore({ client, table, run: randomUUID() }));

  test('dynamodb: a reset gives a clean run, so the notices can arrive in the other order', async () => {
    const store = createDynamoStore({ client, table });
    const otherRun = createDynamoStore({ client, table, run: 'keep' });
    await seed(store, ['S18', 'S20']);
    await seed(otherRun, ['S18']);
    await store.seedSchool('another-school');
    const target = { client, table, schoolId: 'sanskriti' };
    assert.equal((await findSchool(target)).length, 7); // head, 2 revisions, 2 drafts, 2 receipts

    assert.equal(await resetSchool(target), 7);
    assert.deepEqual(await store.readHead('sanskriti'), { schoolId: 'sanskriti', revision: 0, clauses: [], evidence: {} });
    assert.equal(await store.readRevision('sanskriti', 1), null);
    assert.equal(await store.readDraft('sanskriti', 'S18'), null);
    assert.equal((await otherRun.readHead('sanskriti')).revision, 1);
    assert.equal((await store.readHead('another-school')).revision, 0);

    await seed(store, ['S20', 'S18']);
    assert.equal((await store.readRevision('sanskriti', 1)).noticeId, 'S20');
    assert.equal((await store.readRevision('sanskriti', 2)).noticeId, 'S18');
  });
} else {
  test('dynamodb: needs AWS, use npm run test:aws', { skip: true }, () => {});
}
