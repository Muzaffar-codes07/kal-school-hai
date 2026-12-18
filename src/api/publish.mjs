import { createHash } from 'node:crypto';
import { candidate } from '../domain/snapshot.mjs';
import { requireThat } from './errors.mjs';

// Reuse the identical command. D's conditional transaction checks the receipt
// before the versions. This handles an overlapping read of the receipt and
// head on #4 as well as a lost acknowledgement, without rebasing a stale edit.
export async function commit(store, command) {
  try {
    return await store.commitRevision(command);
  } catch (error) {
    if (!['STALE_DRAFT', 'STALE_REVISION', 'STORE_UNAVAILABLE'].includes(error.code)) throw error;
    return store.commitRevision(command);
  }
}

export async function publish(store, head, draft, body, idempotencyKey, reviewer, evidence) {
  const { schoolId } = head;
  const { noticeId, notice } = draft;
  const { draftVersion, expectedRevision } = body;
  // Versions only increase. A past version must reach the store's receipt
  // check. A future version could commit an unreviewed snapshot during a race.
  if (expectedRevision > head.revision) {
    throw Object.assign(new Error('STALE_REVISION'), { code: 'STALE_REVISION', currentRevision: head.revision });
  }
  requireThat(draftVersion <= draft.draftVersion, 'STALE_DRAFT');
  // The reviewed version uniquely identifies the immutable command input.
  // Never hash the current HEAD, which will differ after a successful commit.
  const digest = createHash('sha256').update(JSON.stringify({ schoolId, noticeId, draftVersion, expectedRevision })).digest('hex');
  const next = candidate(head, notice, evidence);
  return commit(store, {
    schoolId, noticeId, draftVersion, expectedRevision, idempotencyKey, digest, reviewer,
    clauses: next.clauses, evidence: next.evidence,
  });
}
