// Separate Lambda entry point. Never fall back to the live replay table.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';
import { createDynamoStore } from '../store/dynamodb.mjs';
import { readApproved } from './registry.mjs';
import { campusWriter } from './campus-commit.mjs';
import { generationGuard } from './generation.mjs';
import { createHandler } from './handler.mjs';
import { campusLoader } from './campus.mjs';

export function createCampusHandler(store, { audit, ...inputs }) {
  return createHandler(store, { audit, campus: campusLoader(inputs) });
}

export function createAwsHandler({ client, table, audit, clock }) {
  const db = DynamoDBDocumentClient.from(client);
  const checkTable = generationGuard(db, table);
  // Only what the campus routes use. Publishing goes through commitCampus, never the replay's own commit.
  const plain = createDynamoStore({ client, table });
  const store = Object.fromEntries(['readHead', 'readDraft', 'readRevision', 'readReceipt', 'saveDraft']
    .map(name => [name, async (...args) => { await checkTable(); return plain[name](...args); }]));
  async function read(schoolId, SK, prefix = 'SCHOOL#') {
    try {
      await checkTable();
      const key = { PK: prefix + schoolId, SK };
      const { Item } = await db.send(new GetCommand({ TableName: table, Key: key, ConsistentRead: true }));
      return Item;
    } catch (cause) {
      throw Object.assign(new Error('STORE_UNAVAILABLE'), { code: 'STORE_UNAVAILABLE', cause });
    }
  }
  return createCampusHandler({ ...store, commitCampus: campusWriter(db, table, store) }, {
    audit, clock,
    readPolicy: async id => readApproved(await read(id, 'ACTIVE', 'POLICY#'), id),
    readSignals: (id, day) => read(id, day, 'PUBLIC#'),
    // IAM must isolate these writers from each other and the school registry.
    readOrders: (id, day) => read(id, day, 'ORDER#'),
    readTraffic: (id, day) => read(id, day, 'TRAFFIC#'),
  });
}

export const handler = createAwsHandler({ client: new DynamoDBClient({}), table: process.env.KSH_V2_TABLE });
