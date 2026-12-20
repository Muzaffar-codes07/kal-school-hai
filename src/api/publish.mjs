import { createHash } from 'node:crypto';
import { candidate } from '../domain/snapshot.mjs';
import { requireThat } from './errors.mjs';

// The command identifies a versioned draft. Hash validated fields in a fixed
// order, independent of the request's JSON ordering and the mutable head.
export function publicationRequest(schoolId, noticeId, { draftVersion, expectedRevision, reviewedClauses }, idempotencyKey) {
  // The store checks exact membership against the versioned draft. Keep
  // duplicates for that check, but ignore order when recognizing retries.
  const identity = { schoolId, noticeId, draftVersion, expectedRevision, reviewedClauses: reviewedClauses.toSorted() };
  const digest = createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  return { ...identity, idempotencyKey, digest };
}

async function commit(store, command) {
  try {
    return await store.commitRevision(command);
  } catch (error) {
    if (!['STALE_DRAFT', 'STALE_REVISION', 'STALE_POLICY', 'STORE_UNAVAILABLE'].includes(error.code)) throw error;
    const saved = await store.readReceipt(command);
    if (saved) return saved;
    throw error;
  }
}

export async function publish(store, head, draft, request, reviewer, evidence) {
  const { draftVersion, expectedRevision } = request;
  // Versions only increase. A past version must reach the store's receipt
  // check. A future version could commit an unreviewed snapshot during a race.
  if (expectedRevision > head.revision) {
    throw Object.assign(new Error('STALE_REVISION'), { code: 'STALE_REVISION', currentRevision: head.revision });
  }
  requireThat(draftVersion <= draft.draftVersion, 'STALE_DRAFT');
  const next = candidate(head, draft.notice, evidence);
  return commit(store, { ...request, reviewer, clauses: next.clauses, evidence: next.evidence });
}
