// Test double: a real SDK client whose calls end in a Map instead of the network. Knows only the
// expressions the v2 code sends and throws on any other. v2-local.test.mjs runs on DynamoDB Local.
import { isDeepStrictEqual } from 'node:util';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';

const named = (name, extra) => Object.assign(new Error(name), { name, ...extra });
const keyOf = ({ PK, SK }) => PK + ' / ' + SK;

function holds(item, { ConditionExpression: text, ExpressionAttributeNames: names, ExpressionAttributeValues: values }) {
  if (!text) return true;
  return text.split(' AND ').every(part => {
    if (part === 'attribute_not_exists(PK)') return !item;
    const [, name, value] = /^(#\w+) = (:\w+)$/.exec(part) ?? [];
    if (!name) throw new Error('Unknown condition: ' + part);
    return item !== undefined && isDeepStrictEqual(item[names[name]], values[value]);
  });
}

function updated(item, { Key, UpdateExpression, ExpressionAttributeNames: names, ExpressionAttributeValues: values }) {
  const next = { ...item, ...Key };
  for (const part of UpdateExpression.replace(/^SET /, '').split(/, (?=#)/)) {
    const [, name, value] = /^(#\w+) = (:\w+)$/.exec(part) ?? [];
    const [, count, zero, one] = /^(#\w+) = if_not_exists\(\1, (:\w+)\) \+ (:\w+)$/.exec(part) ?? [];
    if (name) next[names[name]] = values[value];
    else if (count) next[names[count]] = (next[names[count]] ?? values[zero]) + values[one];
    else throw new Error('Unknown update: ' + part);
  }
  return next;
}

// `hook(command, send)` can delay a call, let another one in first, or lose its reply.
export function fakeTable(initial = [], hook = (_, send) => send()) {
  const items = new Map(initial.map(item => [keyOf(item), structuredClone(item)]));
  const calls = [];
  const write = op => {
    const [kind, input] = Object.entries(op)[0];
    if (kind === 'Put') items.set(keyOf(input.Item), structuredClone(input.Item));
    if (kind === 'Update') items.set(keyOf(input.Key), structuredClone(updated(items.get(keyOf(input.Key)), input)));
  };
  const passes = op => {
    const [input] = Object.values(op);
    return holds(items.get(keyOf(input.Key ?? input.Item)), input);
  };
  const single = op => {
    if (!passes(op)) throw named('ConditionalCheckFailedException');
    write(op);
  };
  const run = {
    GetItemCommand: ({ Key }) => ({ Item: structuredClone(items.get(keyOf(Key))) }),
    TransactGetItemsCommand: ({ TransactItems }) => ({
      Responses: TransactItems.map(({ Get }) => ({ Item: structuredClone(items.get(keyOf(Get.Key))) })),
    }),
    ScanCommand: ({ Limit }) => ({ Items: structuredClone([...items.values()].slice(0, Limit)) }),
    PutItemCommand: input => { single({ Put: input }); return {}; },
    DeleteItemCommand: ({ Key }) => { items.delete(keyOf(Key)); return {}; },
    UpdateItemCommand: input => { single({ Update: input }); return { Attributes: structuredClone(items.get(keyOf(input.Key))) }; },
    TransactWriteItemsCommand: ({ TransactItems }) => {
      const reasons = TransactItems.map(op => ({ Code: passes(op) ? 'None' : 'ConditionalCheckFailed' }));
      if (reasons.some(r => r.Code !== 'None')) throw named('TransactionCanceledException', { CancellationReasons: reasons });
      TransactItems.forEach(write);
      return {};
    },
  };
  const client = new DynamoDBClient({ region: 'us-east-1', maxAttempts: 1, credentials: { accessKeyId: 'fake', secretAccessKey: 'fake' } });
  client.middlewareStack.add((_, { commandName }) => async ({ input }) => {
    if (!run[commandName]) throw new Error('Unknown call: ' + commandName);
    calls.push({ name: commandName, input });
    return { output: await hook({ name: commandName, input }, async () => run[commandName](input)), response: {} };
  }, { step: 'initialize', priority: 'low', name: 'fakeTable' });
  return {
    client, calls,
    items: () => structuredClone([...items.values()].sort((a, b) => keyOf(a).localeCompare(keyOf(b)))),
  };
}

// Every key a recorded call touches, with the IAM action DynamoDB checks for it.
const actions = { Get: 'GetItem', Put: 'PutItem', Update: 'UpdateItem', ConditionCheck: 'ConditionCheckItem' };
export const accesses = calls => calls.flatMap(({ name, input }) => (input.TransactItems
  ? input.TransactItems.map(op => { const [[kind, x]] = Object.entries(op); return [actions[kind], (x.Key ?? x.Item).PK]; })
  : [[name.replace('Command', ''), (input.Key ?? input.Item)?.PK]]));
