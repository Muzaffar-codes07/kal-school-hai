import { candidate, preview } from '../domain/snapshot.mjs';
import { requireThat } from './errors.mjs';
import { publish } from './publish.mjs';
import { matches, validateCommand, validateNotice } from './validation.mjs';

export async function review(store, event, readBody, { reviewers, sources }) {
  const { schoolId, noticeId } = event.pathParameters;
  const reviewer = event.requestContext?.authorizer?.iam?.userArn;
  requireThat(typeof reviewer === 'string' && reviewer.length > 0 && reviewers.has(reviewer), 'REVIEWER_REQUIRED');
  if (event.routeKey === 'POST /v1/schools/{schoolId}/notices') {
    const notice = readBody();
    validateNotice(notice, schoolId, sources);
    return [201, await store.saveDraft(schoolId, notice, notice.document)];
  }

  requireThat(matches(noticeId, /^[A-Za-z0-9_-]{1,32}$/), 'DRAFT_NOT_FOUND');
  const publishing = event.routeKey.endsWith('/publish');
  let body, key;
  if (publishing) {
    body = readBody();
    key = Object.entries(event.headers ?? {}).find(([k]) => k.toLowerCase() === 'idempotency-key')?.[1];
    validateCommand(body, key);
  }
  const [head, draft] = await Promise.all([store.readHead(schoolId), store.readDraft(schoolId, noticeId)]);
  requireThat(head, 'SCHOOL_NOT_FOUND');
  requireThat(draft, 'DRAFT_NOT_FOUND');
  const { notice, draftVersion, status } = draft;
  requireThat(head.schoolId === schoolId && draft.noticeId === noticeId && notice.document === noticeId, 'INVALID_NOTICE');
  const evidence = validateNotice(notice, schoolId, sources);
  if (publishing) return [200, await publish(store, head, draft, body, key, reviewer, evidence)];

  return [200, {
    noticeId, notice, draftVersion, status, currentRevision: head.revision,
    preview: preview(candidate(head, notice, evidence), notice),
  }];
}
