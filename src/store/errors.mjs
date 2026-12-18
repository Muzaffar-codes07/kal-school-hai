// The API turns these codes into HTTP replies. See README.md in this folder.
export class StoreError extends Error {
  constructor(code, details = {}) {
    super(code);
    this.name = 'StoreError';
    this.code = code;
    Object.assign(this, details);
  }
}

const REQUIRED = ['schoolId', 'noticeId', 'idempotencyKey', 'digest', 'reviewer'];

export function checkCommand(command) {
  const missing = REQUIRED.filter((field) => typeof command[field] !== 'string' || command[field] === '');
  for (const field of ['draftVersion', 'expectedRevision']) {
    if (!Number.isInteger(command[field])) missing.push(field);
  }
  if (!Array.isArray(command.clauses)) missing.push('clauses');
  if (missing.length) throw new StoreError('INVALID_COMMAND', { fields: missing });
}

// Everything that must match for a repeated key to count as the same request.
export const requestOf = ({ schoolId, noticeId, draftVersion, expectedRevision, digest }) =>
  JSON.stringify([schoolId, noticeId, draftVersion, expectedRevision, digest]);
