// Trusted provisioning only. The public API and the model have no registry write route.
import { createHash } from 'node:crypto';
import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { checkPolicy, validateCampusNotice } from './campus.mjs';
import { requireThat } from './errors.mjs';
import { generationCheck } from './generation.mjs';

export const activeKey = schoolId => ({ PK: 'POLICY#' + schoolId, SK: 'ACTIVE' });

function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, ordered(value[k])]));
  }
  return value;
}

// Reviewer records this fingerprint independently after checking the original.
// The fingerprint detects changes. IAM controls who may approve an installation.
export const policyDigest = policy => createHash('sha256').update(JSON.stringify(ordered(policy))).digest('hex');

export function readApproved(item, schoolId) {
  if (!item) return null;
  requireThat(item.config?.schoolId === schoolId && item.version === item.config.version
    && item.digest === policyDigest(item.config), 'STORE_UNAVAILABLE');
  return item.config;
}

export function reviewedNotice(config, document) {
  const d = config.documents.find(entry => entry.document === document);
  requireThat(d, 'INVALID_NOTICE');
  const notice = { schoolId: config.schoolId, policyVersion: config.version, document, issued: d.issued,
    sourceUrl: d.url, sourceDigest: d.digest, clauses: structuredClone(d.facts) };
  validateCampusNotice(notice, config.schoolId, config);
  requireThat(Buffer.byteLength(JSON.stringify(notice)) <= 32768, 'TOO_LARGE');
  return notice;
}

export function inspectPolicy(config) {
  checkPolicy(config);
  for (const d of config.documents) reviewedNotice(config, d.document);
  return policyDigest(config);
}

export async function activatePolicy(db, table, input, approvedDigest, previousVersion = null) {
  const config = structuredClone(input);
  const { schoolId, version } = config;
  requireThat(approvedDigest === inspectPolicy(config) && version !== previousVersion, 'INVALID_NOTICE');
  const Item = { ...activeKey(schoolId), version, digest: approvedDigest, config };
  const expected = previousVersion === null ? { ConditionExpression: 'attribute_not_exists(PK)' } : {
    ConditionExpression: '#version = :previous',
    ExpressionAttributeNames: { '#version': 'version' },
    ExpressionAttributeValues: { ':previous': previousVersion },
  };
  await db.send(new TransactWriteCommand({ TransactItems: [
    generationCheck(table),
    { Put: { TableName: table, Item: { ...Item, SK: 'VERSION#' + version },
      ConditionExpression: 'attribute_not_exists(PK)' } },
    { Put: { TableName: table, Item, ...expected } },
  ] }));
}
