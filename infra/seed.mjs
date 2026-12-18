// Loads the sample notices, so the API has something to read before the review tool exists.
// Usage: TABLE_NAME=<table> node infra/seed.mjs S18 S20
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { load } from '../contracts/mock.mjs';

export async function seed(store, noticeIds) {
  const sources = load('evidence');
  for (const noticeId of noticeIds) {
    const notice = load('notices/' + noticeId);
    const { schoolId } = notice;
    await store.seedSchool(schoolId);
    if (await store.readDraft(schoolId, noticeId)) continue;

    const head = await store.readHead(schoolId);
    const { draftVersion } = await store.saveDraft(schoolId, notice, noticeId);
    await store.commitRevision({
      schoolId,
      noticeId,
      draftVersion,
      expectedRevision: head.revision,
      idempotencyKey: `seed-${noticeId}`,
      digest: createHash('sha256').update(JSON.stringify(notice)).digest('hex'),
      reviewer: 'seed-script',
      clauses: [...head.clauses, ...notice.clauses.map((clause) => ({ ...clause, approved: true }))],
      evidence: { ...head.evidence, ...Object.fromEntries(notice.clauses.map(({ id }) => [id, sources[id]])) },
    });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const noticeIds = process.argv.slice(2);
  if (!process.env.TABLE_NAME || !noticeIds.length) throw Error('Usage: TABLE_NAME=<table> node infra/seed.mjs S18 S20');
  const { DynamoDBClient } = await import('@aws-sdk/client-dynamodb');
  const { createDynamoStore } = await import('../src/store/dynamodb.mjs');
  const store = createDynamoStore({ client: new DynamoDBClient({}), table: process.env.TABLE_NAME });
  await seed(store, noticeIds);
  console.log('Revision', (await store.readHead('sanskriti')).revision);
}
