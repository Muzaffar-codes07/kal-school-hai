// The same store as memory.mjs, kept in one DynamoDB table.
//   SCHOOL#<id>  / HEAD           current revision
//   SCHOOL#<id>  / REV#000001     history, never changed
//   SCHOOL#<id>  / NOTICE#<id>    draft and its status
//   REQUEST#<key> / RECEIPT       makes retries safe
import {
  DynamoDBDocumentClient, GetCommand, PutCommand, TransactWriteCommand, UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { setTimeout as wait } from 'node:timers/promises';
import { StoreError, checkCommand, requestOf } from './errors.mjs';

const ATTEMPTS = 4;
const revisionKey = (revision) => 'REV#' + String(revision).padStart(6, '0');

// `run` keeps separate replays apart in one table. Leave it out for the live data.
export function createDynamoStore({ client, table, run = '' }) {
  const db = DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });
  const prefix = run && `RUN#${run}#`;
  const schoolKey = (schoolId, SK) => ({ PK: `${prefix}SCHOOL#${schoolId}`, SK });
  const receiptKey = (key) => ({ PK: `${prefix}REQUEST#${key}`, SK: 'RECEIPT' });

  const send = async (command, expected) => {
    try {
      return await db.send(command);
    } catch (cause) {
      if (cause.name === expected) throw cause;
      throw new StoreError('STORE_UNAVAILABLE', { cause });
    }
  };

  const read = async (Key) => {
    const { Item } = await send(new GetCommand({ TableName: table, Key, ConsistentRead: true }));
    if (!Item) return null;
    const { PK, SK, ...data } = Item;
    return data;
  };

  const readHead = (schoolId) => read(schoolKey(schoolId, 'HEAD'));
  const readDraft = (schoolId, noticeId) => read(schoolKey(schoolId, `NOTICE#${noticeId}`));

  // Returns the saved receipt for a retry, or throws the reason this command can't go ahead.
  const review = async (command) => {
    const { schoolId, noticeId, draftVersion, expectedRevision, idempotencyKey } = command;
    const [earlier, head, draft] = await Promise.all([
      read(receiptKey(idempotencyKey)), readHead(schoolId), readDraft(schoolId, noticeId),
    ]);
    if (earlier) {
      if (earlier.request !== requestOf(command)) throw new StoreError('KEY_REUSED');
      return earlier.receipt;
    }
    if (!head) throw new StoreError('SCHOOL_NOT_FOUND');
    if (head.revision !== expectedRevision) {
      throw new StoreError('STALE_REVISION', { currentRevision: head.revision });
    }
    if (!draft) throw new StoreError('DRAFT_NOT_FOUND');
    if (draft.draftVersion !== draftVersion || draft.status !== 'NEEDS_REVIEW') throw new StoreError('STALE_DRAFT');
    return null;
  };

  // All four writes succeed together or none do.
  const write = async (command) => {
    const { schoolId, noticeId, draftVersion, expectedRevision, idempotencyKey, reviewer, clauses } = command;
    const revision = expectedRevision + 1;
    const snapshot = { schoolId, revision, clauses, evidence: command.evidence ?? {} };
    const receipt = { schoolId, noticeId, revision };
    const isNew = { TableName: table, ConditionExpression: 'attribute_not_exists(PK)' };
    await send(new TransactWriteCommand({
      TransactItems: [
        { Put: {
          TableName: table,
          Item: { ...schoolKey(schoolId, 'HEAD'), ...snapshot },
          ConditionExpression: '#revision = :expected',
          ExpressionAttributeNames: { '#revision': 'revision' },
          ExpressionAttributeValues: { ':expected': expectedRevision },
        } },
        { Put: { ...isNew, Item: { ...schoolKey(schoolId, revisionKey(revision)), ...snapshot, noticeId, reviewer } } },
        { Update: {
          TableName: table,
          Key: schoolKey(schoolId, `NOTICE#${noticeId}`),
          UpdateExpression: 'SET #status = :published',
          ConditionExpression: '#version = :version AND #status = :waiting',
          ExpressionAttributeNames: { '#status': 'status', '#version': 'draftVersion' },
          ExpressionAttributeValues: { ':published': 'PUBLISHED', ':waiting': 'NEEDS_REVIEW', ':version': draftVersion },
        } },
        { Put: { ...isNew, Item: { ...receiptKey(idempotencyKey), request: requestOf(command), receipt } } },
      ],
    }), 'TransactionCanceledException');
    return receipt;
  };

  return {
    readHead,
    readDraft,
    readRevision: (schoolId, revision) => read(schoolKey(schoolId, revisionKey(revision))),

    async seedSchool(schoolId) {
      try {
        await send(new PutCommand({
          TableName: table,
          Item: { ...schoolKey(schoolId, 'HEAD'), schoolId, revision: 0, clauses: [], evidence: {} },
          ConditionExpression: 'attribute_not_exists(PK)',
        }), 'ConditionalCheckFailedException');
      } catch (error) {
        if (error.name !== 'ConditionalCheckFailedException') throw error;
      }
    },

    async saveDraft(schoolId, notice, noticeId) {
      if (!(await readHead(schoolId))) throw new StoreError('SCHOOL_NOT_FOUND');
      const { Attributes } = await send(new UpdateCommand({
        TableName: table,
        Key: schoolKey(schoolId, `NOTICE#${noticeId}`),
        UpdateExpression: 'SET #id = :id, #notice = :notice, #status = :waiting, #version = if_not_exists(#version, :zero) + :one',
        ExpressionAttributeNames: { '#id': 'noticeId', '#notice': 'notice', '#status': 'status', '#version': 'draftVersion' },
        ExpressionAttributeValues: { ':id': noticeId, ':notice': notice, ':waiting': 'NEEDS_REVIEW', ':zero': 0, ':one': 1 },
        ReturnValues: 'UPDATED_NEW',
      }));
      return { noticeId, draftVersion: Attributes.draftVersion };
    },

    async commitRevision(command) {
      checkCommand(command);
      for (let attempt = 1; ; attempt++) {
        const receipt = await review(command);
        if (receipt) return receipt;
        try {
          return await write(command);
        } catch (error) {
          // Cancelled: someone else wrote first, or a brief clash. Look again to find out which.
          if (error.name !== 'TransactionCanceledException') throw error;
          if (attempt === ATTEMPTS) throw new StoreError('STORE_UNAVAILABLE', { cause: error });
          await wait(50 * 2 ** attempt * Math.random());
        }
      }
    },
  };
}
