// In-memory store for local work and tests. Data is lost when the process stops.
import { StoreError, checkCommand, checkRequest, receiptFor, requestOf, reviewFor } from './errors.mjs';

const copy = structuredClone;

export function createMemoryStore() {
  const schools = new Map(); // schoolId -> { head, revisions, drafts }
  const receipts = new Map(); // idempotencyKey -> { request, receipt }

  const mustFind = (schoolId) => {
    const school = schools.get(schoolId);
    if (!school) throw new StoreError('SCHOOL_NOT_FOUND');
    return school;
  };

  return {
    async seedSchool(schoolId) {
      if (schools.has(schoolId)) return;
      schools.set(schoolId, {
        head: { schoolId, revision: 0, clauses: [], evidence: {} },
        revisions: new Map(),
        drafts: new Map(),
      });
    },

    async readHead(schoolId) {
      return copy(schools.get(schoolId)?.head ?? null);
    },

    async readRevision(schoolId, revision) {
      return copy(schools.get(schoolId)?.revisions.get(revision) ?? null);
    },

    async saveDraft(schoolId, notice, noticeId) {
      const { drafts } = mustFind(schoolId);
      const draftVersion = (drafts.get(noticeId)?.draftVersion ?? 0) + 1;
      drafts.set(noticeId, { noticeId, draftVersion, status: 'NEEDS_REVIEW', notice: copy(notice) });
      return { noticeId, draftVersion };
    },

    async readDraft(schoolId, noticeId) {
      return copy(schools.get(schoolId)?.drafts.get(noticeId) ?? null);
    },

    async readReceipt(request) {
      checkRequest(request);
      return copy(receiptFor(receipts.get(request.idempotencyKey), request));
    },

    // No await in here, so two commits can never interleave.
    async commitRevision(command) {
      checkCommand(command);
      const { schoolId, noticeId, draftVersion, expectedRevision, idempotencyKey, reviewer } = command;

      const earlier = receiptFor(receipts.get(idempotencyKey), command);
      if (earlier) return copy(earlier);

      const school = mustFind(schoolId);
      const currentRevision = school.head.revision;
      if (currentRevision !== expectedRevision) throw new StoreError('STALE_REVISION', { currentRevision });

      const draft = school.drafts.get(noticeId);
      if (!draft) throw new StoreError('DRAFT_NOT_FOUND');
      if (draft.draftVersion !== draftVersion || draft.status !== 'NEEDS_REVIEW') throw new StoreError('STALE_DRAFT');
      const review = copy(reviewFor(command, draft.notice));

      const revision = expectedRevision + 1;
      const head = copy({ schoolId, revision, clauses: command.clauses, evidence: command.evidence ?? {} });
      const receipt = { schoolId, noticeId, revision };
      school.head = head;
      school.revisions.set(revision, { ...head, noticeId, reviewer, ...review });
      draft.status = 'PUBLISHED';
      receipts.set(idempotencyKey, { request: requestOf(command), receipt });
      return copy(receipt);
    },
  };
}
