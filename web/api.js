// The plan API, for the school in family.js. Every reply is JSON; a failure is an ApiError.
import { API_BASE } from './config.js';
import { school } from './family.js';
import { ApiError } from './view.js';

const root = `${API_BASE}/v1/schools/${school.id}`;

// The API's request ID ties what the parent sees to the Lambda log. A browser can read it
// only if the API lists x-request-id in Access-Control-Expose-Headers.
const REQUEST_ID = /^[\w.:-]{1,128}$/;

export async function fetchJson(path, init = {}) {
  if (!API_BASE) throw new ApiError('NOT_CONFIGURED');
  let res;
  try {
    res = await fetch(root + path, { ...init, cache: 'no-store', signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new ApiError(0);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, body);
  const id = res.headers.get('x-request-id');
  return { body, requestId: id && REQUEST_ID.test(id) ? id : null };
}
