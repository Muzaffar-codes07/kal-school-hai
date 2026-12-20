// The marker that says a table belongs to v2. Nothing in v2 reads or writes school data without it,
// so a wrong KSH_V2_TABLE stops with STORE_UNAVAILABLE instead of moving the replay forward.
import { randomUUID } from 'node:crypto';
import { DeleteCommand, GetCommand, PutCommand, ScanCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';

export const generationKey = { PK: 'TABLE#GENERATION', SK: 'V2' };
const marker = { generation: 'ksh-v2', schema: 1 };
const READY = 'READY', PENDING = 'PENDING';
const ours = item => item?.generation === marker.generation && item.schema === marker.schema;
const isMarked = item => ours(item) && item.state === READY;
const unavailable = cause => Object.assign(new Error('STORE_UNAVAILABLE'), { code: 'STORE_UNAVAILABLE', cause });
const notEmpty = () => Object.assign(new Error('This table holds other data. Give v2 its own table.'), { code: 'TABLE_NOT_EMPTY' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Belongs in every v2 transaction, so the check and the write happen together.
export const generationCheck = table => ({ ConditionCheck: {
  TableName: table, Key: generationKey,
  ConditionExpression: '#generation = :generation AND #schema = :schema AND #state = :ready',
  ExpressionAttributeNames: { '#generation': 'generation', '#schema': 'schema', '#state': 'state' },
  ExpressionAttributeValues: { ':generation': marker.generation, ':schema': marker.schema, ':ready': READY },
} });

const readMarker = async (db, table) =>
  (await db.send(new GetCommand({ TableName: table, Key: generationKey, ConsistentRead: true }))).Item;

// Checked on every call, never remembered: a marker removed while a Lambda is warm stops it at once.
// Writes also carry generationCheck, so the check and the write can't be split.
export function generationGuard(db, table) {
  return async () => {
    let item;
    try {
      item = table && await readMarker(db, table);
    } catch (cause) {
      throw unavailable(cause);
    }
    if (!isMarked(item)) throw unavailable(new Error('No v2 marker in this table'));
  };
}

// Anything in the table besides the marker itself.
async function holdsOtherData(db, table) {
  let ExclusiveStartKey;
  do {
    const page = await db.send(new ScanCommand({ TableName: table, Limit: 2, ConsistentRead: true, ExclusiveStartKey }));
    if (page.Items.some(item => item.PK !== generationKey.PK || item.SK !== generationKey.SK)) return true;
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return false;
}

// Provisioning only, run by a person: see infra/init-v2.mjs. Refuses any table that holds something else.
// A claim goes in first as PENDING. The table is scanned again after the claim: anything that got in
// between the two scans means another writer has access, so the claim is withdrawn and the table refused.
// Only then does the marker become READY, which is what every v2 read and write checks for.
// A second initializer that loses the claim waits for the first to finish, then carries on.
export async function markTable(db, table, { waitMs = 200, tries = 50 } = {}) {
  const found = await readMarker(db, table);
  if (isMarked(found)) return;
  if (found && !ours(found)) throw notEmpty();
  if (!found) {
    if (await holdsOtherData(db, table)) throw notEmpty();
    const claim = randomUUID();
    let claimed = false;
    try {
      await db.send(new PutCommand({ TableName: table, Item: { ...generationKey, ...marker, state: PENDING, claim },
        ConditionExpression: 'attribute_not_exists(PK)' }));
      claimed = true;
    } catch (error) {
      if (error.name !== 'ConditionalCheckFailedException') throw error;
    }
    if (claimed) {
      if (await holdsOtherData(db, table)) {
        await db.send(new DeleteCommand({ TableName: table, Key: generationKey,
          ConditionExpression: '#claim = :claim', ExpressionAttributeNames: { '#claim': 'claim' }, ExpressionAttributeValues: { ':claim': claim } }));
        throw notEmpty();
      }
      await db.send(new UpdateCommand({ TableName: table, Key: generationKey, UpdateExpression: 'SET #state = :ready',
        ConditionExpression: '#claim = :claim', ExpressionAttributeNames: { '#state': 'state', '#claim': 'claim' },
        ExpressionAttributeValues: { ':ready': READY, ':claim': claim } }));
      return;
    }
  }
  for (let i = 0; i < tries; i++) {
    const item = await readMarker(db, table);
    if (isMarked(item)) return;
    // The other initializer found other data and withdrew its claim.
    if (!item || !ours(item)) throw notEmpty();
    await sleep(waitMs);
  }
  throw Object.assign(new Error('Another initializer has not finished marking this table'), { code: 'TABLE_BUSY' });
}
