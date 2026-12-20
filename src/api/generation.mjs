// The marker that says a table belongs to v2. Nothing in v2 reads or writes school data without it,
// so a wrong KSH_V2_TABLE stops with STORE_UNAVAILABLE instead of moving the replay forward.
import { GetCommand, PutCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';

export const generationKey = { PK: 'TABLE#GENERATION', SK: 'V2' };
const marker = { generation: 'ksh-v2', schema: 1 };
const isMarked = item => item?.generation === marker.generation && item.schema === marker.schema;
const unavailable = cause => Object.assign(new Error('STORE_UNAVAILABLE'), { code: 'STORE_UNAVAILABLE', cause });

// Belongs in every v2 transaction, so the check and the write happen together.
export const generationCheck = table => ({ ConditionCheck: {
  TableName: table, Key: generationKey,
  ConditionExpression: '#generation = :generation AND #schema = :schema',
  ExpressionAttributeNames: { '#generation': 'generation', '#schema': 'schema' },
  ExpressionAttributeValues: { ':generation': marker.generation, ':schema': marker.schema },
} });

const readMarker = async (db, table) =>
  (await db.send(new GetCommand({ TableName: table, Key: generationKey, ConsistentRead: true }))).Item;

// Remembers a good answer only. No v2 code removes the marker, and publishing checks it again.
export function generationGuard(db, table) {
  let marked = false;
  return async () => {
    if (marked) return;
    let item;
    try {
      item = table && await readMarker(db, table);
    } catch (cause) {
      throw unavailable(cause);
    }
    if (!isMarked(item)) throw unavailable(new Error('No v2 marker in this table'));
    marked = true;
  };
}

// Provisioning only, run by a person: see infra/init-v2.mjs. Refuses any table that already holds something.
export async function markTable(db, table) {
  if (isMarked(await readMarker(db, table))) return;
  const { Items } = await db.send(new ScanCommand({ TableName: table, Limit: 1, ConsistentRead: true }));
  if (Items.length) throw Object.assign(new Error('This table holds other data. Give v2 its own table.'), { code: 'TABLE_NOT_EMPTY' });
  await db.send(new PutCommand({ TableName: table, Item: { ...generationKey, ...marker }, ConditionExpression: 'attribute_not_exists(PK)' }));
}
