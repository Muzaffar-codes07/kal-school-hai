const statuses = new Map();
for (const [status, codes] of [
  [400, ['BAD_JSON']],
  [403, ['REVIEWER_REQUIRED']],
  [404, ['NOT_FOUND', 'SCHOOL_NOT_FOUND', 'DRAFT_NOT_FOUND', 'EVIDENCE_NOT_FOUND']],
  [409, ['STALE_REVISION', 'STALE_DRAFT', 'KEY_REUSED']],
  [413, ['TOO_LARGE']],
  [422, ['INVALID_REQUEST', 'UNSUPPORTED_DAY', 'INVALID_NOTICE', 'INVALID_COMMAND']],
  [503, ['STORE_UNAVAILABLE']],
]) {
  for (const code of codes) statuses.set(code, status);
}

export function requireThat(condition, code) {
  if (!condition) throw Object.assign(new Error(code), { code });
}

export function errorResponse(error) {
  const code = statuses.has(error?.code) ? error.code : 'STORE_UNAVAILABLE';
  const body = { error: code };
  if (code === 'STALE_REVISION') body.currentRevision = error.currentRevision;
  return [statuses.get(code), body];
}
