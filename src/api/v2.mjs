// Separate Lambda entry point. Never fall back to the live replay table.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { createDynamoStore } from '../store/dynamodb.mjs';
import { StoreError } from '../store/errors.mjs';
import { readApproved } from './registry.mjs';
import { campusWriter } from './campus-commit.mjs';
import { generationCheck, generationGuard } from './generation.mjs';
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
  const store = Object.fromEntries(['readHead', 'readDraft', 'readRevision', 'readReceipt']
    .map(name => [name, async (...args) => { await checkTable(); return plain[name](...args); }]));
  // A draft is saved in one transaction with the marker check, so a table that loses its marker
  // takes no new drafts. The next version is read first and written only if nobody got there before.
  store.saveDraft = async (schoolId, notice, noticeId) => {
    await checkTable();
    if (!(await plain.readHead(schoolId))) throw new StoreError('SCHOOL_NOT_FOUND');
    const Key = { PK: `SCHOOL#${schoolId}`, SK: `NOTICE#${noticeId}` };
    for (let attempt = 0; attempt < 4; attempt++) {
      let version;
      try {
        version = (await db.send(new GetCommand({ TableName: table, Key, ConsistentRead: true }))).Item?.draftVersion;
        await db.send(new TransactWriteCommand({ TransactItems: [generationCheck(table), { Update: {
          TableName: table, Key,
          UpdateExpression: 'SET #id = :id, #notice = :notice, #status = :waiting, #version = :next',
          ConditionExpression: version === undefined ? 'attribute_not_exists(PK)' : '#version = :version',
          ExpressionAttributeNames: { '#id': 'noticeId', '#notice': 'notice', '#status': 'status', '#version': 'draftVersion' },
          ExpressionAttributeValues: { ':id': noticeId, ':notice': notice, ':waiting': 'NEEDS_REVIEW', ':next': (version ?? 0) + 1,
            ...(version === undefined ? {} : { ':version': version }) },
        } }] }));
        return { noticeId, draftVersion: (version ?? 0) + 1 };
      } catch (cause) {
        const [markerCheck, draft] = cause.CancellationReasons ?? [];
        // Only a draft saved by someone else in between is worth another try.
        if (markerCheck?.Code === 'None' && draft?.Code === 'ConditionalCheckFailed') continue;
        throw Object.assign(new Error('STORE_UNAVAILABLE'), { code: 'STORE_UNAVAILABLE', cause });
      }
    }
    throw new StoreError('STORE_UNAVAILABLE');
  };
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
