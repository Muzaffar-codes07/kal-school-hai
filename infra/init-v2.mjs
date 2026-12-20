// Prepares a new, empty table for v2: puts the v2 marker in it, then creates each campus at revision 0.
// Refuses a table that already holds anything else, such as the replay. Safe to repeat.
// Usage: KSH_V2_TABLE=<table> node infra/init-v2.mjs <schoolId> [<schoolId> ...]
import { pathToFileURL } from 'node:url';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { markTable } from '../src/api/generation.mjs';
import { createDynamoStore } from '../src/store/dynamodb.mjs';

export async function initV2({ client, table, schoolIds }) {
  await markTable(DynamoDBDocumentClient.from(client), table);
  const store = createDynamoStore({ client, table });
  for (const schoolId of schoolIds) await store.seedSchool(schoolId);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const schoolIds = process.argv.slice(2), table = process.env.KSH_V2_TABLE;
  if (!table || !schoolIds.length) throw Error('Usage: KSH_V2_TABLE=<table> node infra/init-v2.mjs <schoolId> [<schoolId> ...]');
  const { DynamoDBClient } = await import('@aws-sdk/client-dynamodb');
  await initV2({ client: new DynamoDBClient({}), table, schoolIds });
  console.log('Ready for v2:', schoolIds.join(', '));
}
