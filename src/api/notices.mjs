import { candidate, preview } from '../domain/snapshot.mjs';
import { requireThat } from './errors.mjs';
import { publish, publicationRequest } from './publish.mjs';
import { matches, validateCommand, validateNotice } from './validation.mjs';

// Answers that depend on what is stored now, not on the command itself.
const conflicts = new Set(['STALE_POLICY', 'STALE_DRAFT', 'STALE_REVISION', 'INVALID_NOTICE']);

export async function review(store, event, readBody, { reviewers, sources, policy, validate = validateNotice, keyPrefix = '' }) {
  const { schoolId, noticeId } = event.pathParameters;
  const reviewer = event.requestContext?.authorizer?.iam?.userArn;
  requireThat(typeof reviewer === 'string' && reviewer.length > 0 && reviewers.has(reviewer), 'REVIEWER_REQUIRED');
  if (event.routeKey.endsWith('/notices')) {
    const notice = readBody();
    validate(notice, schoolId, sources);
    return [201, await store.saveDraft(schoolId, notice, notice.document)];
  }

  requireThat(matches(noticeId, /^[A-Za-z0-9_-]{1,32}$/), 'DRAFT_NOT_FOUND');
  const publishing = event.routeKey.endsWith('/publish');
  let request;
  if (publishing) {
    const body = readBody();
    const key = Object.entries(event.headers ?? {}).find(([k]) => k.toLowerCase() === 'idempotency-key')?.[1];
    validateCommand(body, key);
    request = publicationRequest(schoolId, noticeId, body, keyPrefix + key);
    // Only an authorized reviewer can retrieve a prior command's receipt.
    // The draft may have since been replaced, or the head may have advanced.
    const saved = await store.readReceipt(request);
    if (saved) return [200, saved];
  }
  try {
    return await fromDraft(store, schoolId, noticeId, request, reviewer, { sources, policy, validate });
  } catch (error) {
    // The first attempt may have finished after that lookup, and the policy or the draft may have
    // changed since. Its own receipt comes before a conflict with what is there now.
    if (!request || !conflicts.has(error.code)) throw error;
    const saved = await store.readReceipt(request);
    if (saved) return [200, saved];
    throw error;
  }
}

// A preview, or a publication when there is a request.
async function fromDraft(store, schoolId, noticeId, request, reviewer, { sources, policy, validate }) {
  const [head, draft] = await Promise.all([store.readHead(schoolId), store.readDraft(schoolId, noticeId)]);
  requireThat(head, 'SCHOOL_NOT_FOUND');
  requireThat(draft, 'DRAFT_NOT_FOUND');
  const { notice, draftVersion, status } = draft;
  requireThat(head.schoolId === schoolId && draft.noticeId === noticeId && notice.document === noticeId, 'INVALID_NOTICE');
  if (policy) requireThat(notice.policyVersion === policy.version, 'STALE_POLICY');
  const evidence = validate(notice, schoolId, sources);
  if (request && policy) {
    requireThat(typeof store.commitCampus === 'function', 'STORE_UNAVAILABLE');
    const guarded = {
      readReceipt: request => store.readReceipt(request),
      commitRevision: command => store.commitCampus(command, notice, policy),
    };
    return [200, await publish(guarded, head, draft, request, reviewer, evidence)];
  }
  if (request) return [200, await publish(store, head, draft, request, reviewer, evidence)];

  return [200, {
    noticeId, notice, draftVersion, status, currentRevision: head.revision,
    preview: preview(candidate(head, notice, evidence), notice),
  }];
}
