const statuses = new Map();
for (const [status, codes] of [
  [400, ['BAD_JSON']],
  [403, ['REVIEWER_REQUIRED']],
  [404, ['NOT_FOUND', 'SCHOOL_NOT_FOUND', 'DRAFT_NOT_FOUND', 'EVIDENCE_NOT_FOUND']],
  [409, ['STALE_REVISION', 'STALE_DRAFT', 'STALE_POLICY', 'KEY_REUSED']],
  [413, ['TOO_LARGE']],
  [422, ['INVALID_REQUEST', 'UNSUPPORTED_DAY', 'INVALID_NOTICE', 'INVALID_COMMAND', 'REVIEW_INCOMPLETE']],
  [500, ['INTERNAL_ERROR']],
  [503, ['STORE_UNAVAILABLE']],
]) {
  for (const code of codes) statuses.set(code, status);
}

export function requireThat(condition, code) {
  if (!condition) throw Object.assign(new Error(code), { code });
}

// Exception names can also be supplied by a remote service. Keep the log
// vocabulary bounded and never pass through arbitrary names or messages.
const safeNames = new Set([
  'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TimeoutError',
  'AccessDeniedException', 'ResourceNotFoundException', 'ThrottlingException',
  'ProvisionedThroughputExceededException', 'TransactionCanceledException',
  'ValidationException', 'InternalServerError', 'CredentialsProviderError',
]);

export function errorResponse(error) {
  const code = statuses.has(error?.code) ? error.code : 'INTERNAL_ERROR';
  const body = { error: code };
  if (code === 'UNSUPPORTED_DAY' && error.orderCheck === 'UNAVAILABLE') body.orderCheck = 'UNAVAILABLE';
  if (code === 'STALE_REVISION') body.currentRevision = error.currentRevision;
  const status = statuses.get(code);
  if (status < 500) return [status, body];
  const name = error?.cause?.name ?? error?.name;
  return [status, body, safeNames.has(name) ? name : 'Error'];
}
