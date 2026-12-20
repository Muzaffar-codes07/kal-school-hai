// Private, IAM-restricted Lambda. No API Gateway route, model calls or school publication rights.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { activatePolicy } from './registry.mjs';
import { exact, matches } from './validation.mjs';

export function createPolicyAdmin(db, table) {
  return async input => {
    if (!table) return { error: 'STORE_UNAVAILABLE' };
    if (!exact(input, ['config', 'approvedDigest', 'previousVersion']) || !input.config
      || !matches(input.approvedDigest, /^[0-9a-f]{64}$/)
      || !(input.previousVersion === null || matches(input.previousVersion, /^[A-Za-z0-9_-]{1,32}$/))) {
      return { error: 'INVALID_POLICY' };
    }
    try {
      await activatePolicy(db, table, input.config, input.approvedDigest, input.previousVersion);
      return { schoolId: input.config.schoolId, version: input.config.version };
    } catch (error) {
      if (error.name === 'TransactionCanceledException') {
        // The first check is the v2 marker. A table without it is the wrong table, not an old policy.
        const [marker, ...versions] = (error.CancellationReasons ?? []).map(r => r.Code === 'ConditionalCheckFailed');
        if (!marker && versions.includes(true)) return { error: 'STALE_POLICY' };
      }
      return { error: error.code ? 'INVALID_POLICY' : 'STORE_UNAVAILABLE' };
    }
  };
}

export const handler = createPolicyAdmin(DynamoDBDocumentClient.from(new DynamoDBClient({})), process.env.KSH_V2_TABLE);
