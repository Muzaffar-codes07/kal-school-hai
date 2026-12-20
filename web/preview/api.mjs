// Preview build only (web/preview/build.mjs; .mjs so infra/web-files.mjs never uploads it): answers the page's API calls inside the browser
// from the contract fixtures, so one HTML file opens offline from disk. The hosted page never
// loads this file; it uses web/api.js. Same replies as `npm run mock -- after` for the plan day,
// and the domain resolver on the S18 and S20 notices for any other date the calendar asks for.
import { ApiError } from '../view.js';
import { plan as resolvePlan } from '../../src/domain/plan.mjs';
import after from '../../contracts/responses/after.json' with { type: 'json' };
import family from '../../contracts/requests/family.json' with { type: 'json' };
import evidence from '../../contracts/evidence.json' with { type: 'json' };
import s18 from '../../contracts/notices/S18.json' with { type: 'json' };
import s20 from '../../contracts/notices/S20.json' with { type: 'json' };

const clauses = [...s18.clauses, ...s20.clauses].map(c => ({ ...c, approved: true }));
const snapshot = { schoolId: after.schoolId, revision: after.revision, clauses, evidence };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export async function fetchJson(path, init = {}) {
  if (path === '/plans/resolve') {
    const request = JSON.parse(init.body);
    if (request.day !== after.day) {
      const result = resolvePlan(snapshot, { ...request, schoolId: after.schoolId });
      if (!result) throw new ApiError(422);
      return { body: result, requestId: null };
    }
    if (!same(request, family)) throw new ApiError(422);
    return { body: after, requestId: null };
  }
  const body = evidence[path.split('/').pop()];
  if (!body) throw new ApiError(404);
  return { body, requestId: null };
}
