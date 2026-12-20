import { review } from './notices.mjs';
import { replaySources } from './sources.mjs';
import { plan } from '../domain/plan.mjs';
import { errorResponse, requireThat } from './errors.mjs';
import { matches, validateFamily } from './validation.mjs';

const replayRoot = '/v1/schools/{schoolId}';
function parseBody(event) {
  requireThat(typeof event.body === 'string', 'BAD_JSON');
  const bytes = Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8');
  requireThat(bytes.length <= 32768, 'TOO_LARGE');
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw Object.assign(new Error('BAD_JSON'), { code: 'BAD_JSON' });
  }
}

async function readHead(store, schoolId) {
  const head = await store.readHead(schoolId);
  requireThat(head, 'SCHOOL_NOT_FOUND');
  requireThat(head.schoolId === schoolId, 'STORE_UNAVAILABLE');
  return head;
}

async function evidence(store, { schoolId, revision, clauseId }) {
  requireThat(matches(revision, /^[1-9]\d*$/) && Number.isSafeInteger(Number(revision))
    && matches(clauseId, /^[A-Za-z0-9_-]{1,64}$/), 'EVIDENCE_NOT_FOUND');
  const record = await store.readRevision(schoolId, Number(revision));
  const citation = record?.evidence?.[clauseId];
  requireThat(record?.schoolId === schoolId && record.revision === Number(revision)
    && citation?.clauseId === clauseId && record.clauses.some(c =>
      c.id === clauseId && c.approved === true && c.schoolId === schoolId), 'EVIDENCE_NOT_FOUND');
  const { document, url, issued, page, anchor, summary } = citation;
  return { clauseId, document, url, issued, page, anchor, summary,
    ...(citation.policyVersion ? { policyVersion: citation.policyVersion, sourceDigest: citation.sourceDigest } : {}) };
}

async function route(store, event, config) {
  const params = event.pathParameters ?? {};
  const { schoolId } = params;
  const root = config.root;
  if (config.campus) {
    requireThat(matches(schoolId, /^[A-Za-z0-9_-]{1,32}$/), 'SCHOOL_NOT_FOUND');
    config = await config.campus(schoolId);
    requireThat(config, 'SCHOOL_NOT_FOUND');
  } else {
    requireThat(schoolId === 'sanskriti', 'SCHOOL_NOT_FOUND');
  }
  switch (event.routeKey) {
    case 'GET ' + root + '/status': {
      const { revision } = await readHead(store, schoolId);
      return [200, { schoolId, revision }];
    }
    case 'POST ' + root + '/plans/resolve': {
      const body = parseBody(event);
      validateFamily(body, config.policy);
      const head = await readHead(store, schoolId);
      const school = plan(head, { ...body, schoolId }, { allowEmpty: Boolean(config.enrich) });
      const result = config.enrich ? await config.enrich(school, head, body) : school;
      requireThat(result, 'UNSUPPORTED_DAY');
      return [200, result];
    }
    case 'GET ' + root + '/revisions/{revision}/evidence/{clauseId}':
      return [200, await evidence(store, params)];
    case 'POST ' + root + '/notices':
    case 'GET ' + root + '/notices/{noticeId}':
    case 'POST ' + root + '/notices/{noticeId}/publish':
      return review(store, event, () => parseBody(event), config);
    default:
      return [404, { error: 'NOT_FOUND' }];
  }
}

function configFor({
  reviewers = (process.env.KSH_REVIEWER_ARNS ?? '').split(',').map(s => s.trim()).filter(Boolean),
  sources = replaySources,
} = {}) {
  return { root: replayRoot, reviewers: new Set(reviewers), sources };
}

// Hook for the infrastructure wrapper in #36. It owns formatting and logging.
export async function answer(store, event) {
  const [status, body, cause] = await route(store, event, configFor()).catch(errorResponse);
  return { status, body, ...(cause && { cause }) };
}

// Standalone Gateway v2 entry point for the replay and handler tests.
export function createHandler(store, options = {}) {
  const config = options.campus ? { root: '/v2/schools/{schoolId}', campus: options.campus } : configFor(options);
  const audit = options.audit ?? (entry => console.info(JSON.stringify(entry)));
  return async (event, context) => {
    const [statusCode, body, cause] = await route(store, event, config).catch(errorResponse);
    const headers = { 'content-type': 'application/json', 'cache-control': 'private, no-store' };
    const id = context?.awsRequestId;
    const requestId = matches(id, /^[a-zA-Z0-9_.:-]{1,128}$/) ? id : undefined;
    if (requestId) headers['x-request-id'] = requestId;
    if (statusCode >= 500) {
      audit({ requestId, status: statusCode, error: body.error, cause });
    } else if (requestId && statusCode === 200 && event.routeKey === 'POST ' + config.root + '/plans/resolve') {
      audit({ requestId, schoolId: body.schoolId, revision: body.revision });
    }
    return { statusCode, headers, body: JSON.stringify(body) };
  };
}
