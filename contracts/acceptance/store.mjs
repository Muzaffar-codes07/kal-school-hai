// Test adapter only. A plain npm test needs neither Java nor AWS credentials.
import { randomUUID } from 'node:crypto';
import { after } from 'node:test';
import { createMemoryStore } from '../../src/store/memory.mjs';

const port = process.env.KSH_LOCAL_PORT;
export let createTestStore = createMemoryStore;
export let faultStores;
if (port !== undefined) {
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) throw Error('Invalid local port');
  const { CreateTableCommand, DynamoDBClient } = await import('@aws-sdk/client-dynamodb');
  const { createDynamoStore } = await import('../../src/store/dynamodb.mjs');
  const table = 'Acceptance-' + randomUUID();
  const makeClient = () => new DynamoDBClient({
    endpoint: 'http://127.0.0.1:' + port, region: 'ap-southeast-2',
    credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
  });
  const client = makeClient();
  after(() => client.destroy());
  await client.send(new CreateTableCommand({
    TableName: table, BillingMode: 'PAY_PER_REQUEST',
    KeySchema: [{ AttributeName: 'PK', KeyType: 'HASH' }, { AttributeName: 'SK', KeyType: 'RANGE' }],
    AttributeDefinitions: ['PK', 'SK'].map(AttributeName => ({ AttributeName, AttributeType: 'S' })),
  }));
  createTestStore = () => createDynamoStore({ client, table, run: randomUUID() });
  // D's transaction fault tests need two clients to the same isolated run.
  faultStores = () => {
    const run = randomUUID();
    const withHook = hook => {
      const hooked = makeClient();
      after(() => hooked.destroy());
      hooked.middlewareStack.add((next, { commandName }) => args => hook(commandName, () => next(args)),
        { step: 'initialize' });
      return createDynamoStore({ client: hooked, table, run });
    };
    return { store: createDynamoStore({ client, table, run }), withHook };
  };
}
