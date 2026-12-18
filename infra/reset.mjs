// Clears the demo school, so the notices can be published again from revision 0.
// Lists what it would delete unless you add --yes. The API has no permission to delete.
// Usage: TABLE_NAME=<table> node infra/reset.mjs [--yes]
import { pathToFileURL } from 'node:url';
import { DeleteCommand, DynamoDBDocumentClient, paginateScan } from '@aws-sdk/lib-dynamodb';
import { createDynamoStore } from '../src/store/dynamodb.mjs';

// Receipts go too. A leftover one would make the next publish look like a retry and do nothing.
export const belongsTo = (schoolId, { PK, receipt }) =>
  PK === `SCHOOL#${schoolId}` || (PK.startsWith('REQUEST#') && receipt?.schoolId === schoolId);

// How a record is listed. Publish keys stay hidden, so the list is safe to film.
export const label = ({ PK, SK }) => `${PK.startsWith('REQUEST#') ? 'REQUEST#(hidden)' : PK} ${SK}`;

export async function findSchool({ client, table, schoolId }) {
  const db = DynamoDBDocumentClient.from(client);
  const keys = [];
  for await (const { Items } of paginateScan({ client: db }, { TableName: table, ConsistentRead: true })) {
    keys.push(...Items.filter((item) => belongsTo(schoolId, item)).map(({ PK, SK }) => ({ PK, SK })));
  }
  return keys;
}

export async function resetSchool({ client, table, schoolId }) {
  const db = DynamoDBDocumentClient.from(client);
  const keys = await findSchool({ client, table, schoolId });
  for (const Key of keys) await db.send(new DeleteCommand({ TableName: table, Key }));
  await createDynamoStore({ client, table }).seedSchool(schoolId);
  return keys.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = process.argv.slice(2);
  const table = process.env.TABLE_NAME;
  if (!table || options.some((option) => option !== '--yes')) {
    throw Error('Usage: TABLE_NAME=<table> node infra/reset.mjs [--yes]');
  }
  const { DynamoDBClient } = await import('@aws-sdk/client-dynamodb');
  const target = { client: new DynamoDBClient({}), table, schoolId: 'sanskriti' };
  if (options.includes('--yes')) {
    console.log('Deleted', await resetSchool(target), 'records. The school is at revision 0.');
  } else {
    for (const key of await findSchool(target)) console.log(label(key));
    console.log('Nothing deleted. Add --yes to delete these records. This cannot be undone.');
  }
}
