// The same store as memory.mjs, kept in one DynamoDB table.
//   SCHOOL#<id>  / HEAD           current revision
//   SCHOOL#<id>  / REV#000001     history, never changed
//   SCHOOL#<id>  / NOTICE#<id>    draft and its status
//   REQUEST#<key> / RECEIPT       makes retries safe
import {
  DynamoDBDocumentClient, GetCommand, PutCommand, TransactGetCommand, TransactWriteCommand, UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { setTimeout as wait } from 'node:timers/promises';
import { StoreError, checkCommand, checkRequest, receiptFor, requestOf, reviewFor } from './errors.mjs';

const ATTEMPTS = 4;
const CANCELLED = 'TransactionCanceledException';
const revisionKey = (revision) => 'REV#' + String(revision).padStart(6, '0');

// Runs again when DynamoDB cancels a transaction, because another one got in the way.
const retryCancelled = async (run) => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (error.name !== CANCELLED) throw error;
      if (attempt === ATTEMPTS) throw new StoreError('STORE_UNAVAILABLE', { cause: error });
      await wait(50 * 2 ** attempt * Math.random());
    }
  }
};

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

  const dataOf = (Item) => {
    if (!Item) return null;
    const { PK, SK, ...data } = Item;
    return data;
  };
  const read = async (Key) =>
    dataOf((await send(new GetCommand({ TableName: table, Key, ConsistentRead: true }))).Item);

  // Reads everything at one moment, so a publish is either fully visible or not at all.
  const readTogether = async (...keys) => {
    const TransactItems = keys.map((Key) => ({ Get: { TableName: table, Key } }));
    const { Responses } = await send(new TransactGetCommand({ TransactItems }), CANCELLED);
    return Responses.map(({ Item }) => dataOf(Item));
  };

  const readHead = (schoolId) => read(schoolKey(schoolId, 'HEAD'));
  const readDraft = (schoolId, noticeId) => read(schoolKey(schoolId, `NOTICE#${noticeId}`));

  // Returns the saved receipt for a retry, or the review to save with a new revision.
  // Throws the reason if this command can't go ahead.
  const inspect = async (command) => {
    const { schoolId, noticeId, draftVersion, expectedRevision, idempotencyKey } = command;
    const [saved, head, draft] = await readTogether(
      receiptKey(idempotencyKey), schoolKey(schoolId, 'HEAD'), schoolKey(schoolId, `NOTICE#${noticeId}`),
    );
    const earlier = receiptFor(saved, command);
    if (earlier) return { earlier };
    if (!head) throw new StoreError('SCHOOL_NOT_FOUND');
    if (head.revision !== expectedRevision) {
      throw new StoreError('STALE_REVISION', { currentRevision: head.revision });
    }
    if (!draft) throw new StoreError('DRAFT_NOT_FOUND');
    if (draft.draftVersion !== draftVersion || draft.status !== 'NEEDS_REVIEW') throw new StoreError('STALE_DRAFT');
    return { review: reviewFor(command, draft.notice) };
  };

  // All four writes succeed together or none do.
  const write = async (command, review) => {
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
        { Put: { ...isNew, Item: { ...schoolKey(schoolId, revisionKey(revision)), ...snapshot, noticeId, reviewer, ...review } } },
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
    }), CANCELLED);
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

    async readReceipt(request) {
      checkRequest(request);
      const [saved] = await retryCancelled(() => readTogether(receiptKey(request.idempotencyKey)));
      return receiptFor(saved, request);
    },

    async commitRevision(command) {
      checkCommand(command);
      try {
        return await retryCancelled(async () => {
          const { earlier, review } = await inspect(command);
          return earlier ?? write(command, review);
        });
      } catch (error) {
        if (error.code !== 'STORE_UNAVAILABLE') throw error;
        // The publish may have been saved without us hearing back, so look before reporting a failure.
        const { earlier } = await retryCancelled(() => inspect(command));
        if (earlier) return earlier;
        throw error;
      }
    },
  };
}
