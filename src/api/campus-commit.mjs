// v2 adapter for the shared store layout. Keep v1 and its deployment unchanged.
import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { setTimeout as wait } from 'node:timers/promises';
import { StoreError, checkCommand, requestOf, reviewFor } from '../store/errors.mjs';
import { generationCheck } from './generation.mjs';
import { activeKey, policyDigest } from './registry.mjs';

export function campusWriter(db, table, store) {
  return async (command, notice, policy) => {
    checkCommand(command);
    const { schoolId, expectedRevision, noticeId, draftVersion, reviewer, idempotencyKey, clauses, evidence } = command;
    const revision = expectedRevision + 1;
    const snapshot = { schoolId, revision, clauses, evidence, policyVersion: policy.version };
    const receipt = { schoolId, noticeId, revision };
    const key = SK => ({ PK: 'SCHOOL#' + schoolId, SK });
    const create = Item => ({ Put: { TableName: table, Item, ConditionExpression: 'attribute_not_exists(PK)' } });
    const review = reviewFor(command, notice);
    const TransactItems = [
      { ConditionCheck: {
        TableName: table, Key: activeKey(schoolId),
        ConditionExpression: '#version = :version AND #digest = :digest AND #config = :config',
        ExpressionAttributeNames: { '#version': 'version', '#digest': 'digest', '#config': 'config' },
        ExpressionAttributeValues: { ':version': policy.version, ':digest': policyDigest(policy), ':config': policy },
      } },
      { Put: {
        TableName: table, Item: { ...key('HEAD'), ...snapshot },
        ConditionExpression: '#revision = :expected',
        ExpressionAttributeNames: { '#revision': 'revision' }, ExpressionAttributeValues: { ':expected': expectedRevision },
      } },
      { Update: {
        TableName: table, Key: key('NOTICE#' + noticeId),
        UpdateExpression: 'SET #status = :done',
        ConditionExpression: '#status = :pending AND #version = :version AND #notice = :notice',
        ExpressionAttributeNames: { '#status': 'status', '#version': 'draftVersion', '#notice': 'notice' },
        ExpressionAttributeValues: { ':pending': 'NEEDS_REVIEW', ':done': 'PUBLISHED', ':version': draftVersion, ':notice': notice },
      } },
      create({ ...key('REV#' + String(revision).padStart(6, '0')), ...snapshot, noticeId, reviewer, ...review }),
      create({ PK: 'REQUEST#' + idempotencyKey, SK: 'RECEIPT', request: requestOf(command), receipt }),
      generationCheck(table),
    ];
    for (let attempt = 0; ; attempt++) {
      try {
        await db.send(new TransactWriteCommand({ TransactItems }));
        return receipt;
      } catch (cause) {
        if (cause.name !== 'TransactionCanceledException') throw new StoreError('STORE_UNAVAILABLE', { cause });
        const failed = i => cause.CancellationReasons?.[i]?.Code === 'ConditionalCheckFailed';
        if (failed(TransactItems.length - 1)) throw new StoreError('STORE_UNAVAILABLE', { cause });
        const earlier = await store.readReceipt(command);
        if (earlier) return earlier;
        if (failed(0)) throw new StoreError('STALE_POLICY');
        if (failed(1)) {
          const head = await store.readHead(schoolId);
          if (!head) throw new StoreError('SCHOOL_NOT_FOUND');
          throw new StoreError('STALE_REVISION', { currentRevision: head.revision });
        }
        if (failed(2)) throw new StoreError('STALE_DRAFT');
        if (attempt === 3) throw new StoreError('STORE_UNAVAILABLE', { cause });
        await wait(30 * 2 ** attempt);
      }
    }
  };
}
