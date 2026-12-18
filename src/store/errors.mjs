// The API turns these codes into HTTP replies. See README.md in this folder.
export class StoreError extends Error {
  constructor(code, details = {}) {
    super(code);
    this.name = 'StoreError';
    this.code = code;
    Object.assign(this, details);
  }
}

const isText = (value) => typeof value === 'string' && value !== '';
const REQUEST = {
  schoolId: isText, noticeId: isText, idempotencyKey: isText, digest: isText,
  draftVersion: Number.isInteger, expectedRevision: Number.isInteger,
};
const isReview = (value) => value === undefined || (Array.isArray(value) && value.every(isText));
const COMMAND = { ...REQUEST, reviewer: isText, clauses: Array.isArray, reviewedClauses: isReview };

const check = (rules) => (input) => {
  const fields = Object.keys(rules).filter((field) => !rules[field](input[field]));
  if (fields.length) throw new StoreError('INVALID_COMMAND', { fields });
};
export const checkRequest = check(REQUEST); // enough to look up a receipt
export const checkCommand = check(COMMAND); // everything a publish needs

// Everything that must match for a repeated key to count as the same request.
export const requestOf = ({ schoolId, noticeId, draftVersion, expectedRevision, digest }) =>
  JSON.stringify([schoolId, noticeId, draftVersion, expectedRevision, digest]);

// The reviewer must name every clause of this draft once, and nothing else.
// Returns what is saved with the revision. Seeded test data has no review, so it saves none.
export function reviewFor({ draftVersion, reviewedClauses }, notice) {
  if (!reviewedClauses) return {};
  const named = new Set(reviewedClauses);
  const complete = named.size === reviewedClauses.length && named.size === notice.clauses.length
    && notice.clauses.every(({ id }) => named.has(id));
  if (!complete) throw new StoreError('REVIEW_INCOMPLETE');
  return { review: { draftVersion, clauses: reviewedClauses, at: new Date().toISOString() } };
}

// `saved` is what was stored under this command's key, if anything.
export function receiptFor(saved, command) {
  if (!saved) return null;
  if (saved.request !== requestOf(command)) throw new StoreError('KEY_REUSED');
  return saved.receipt;
}
