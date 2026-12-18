// Loopback only. This exercises the service on memory storage with fictional
// inputs. Reviewer calls are internal and are never exposed over HTTP.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createMemoryStore } from '../src/store/memory.mjs';
import { createHandler } from '../src/api/handler.mjs';
import { load, base } from './mock.mjs';

const schoolId = 'sanskriti';
const scenarios = { before: ['S18'], after: ['S18', 'S20'], late: ['S20', 'S18'], test: ['S14'] };
const scenario = process.argv[2] ?? 'after';
if (!Object.hasOwn(scenarios, scenario)) throw new Error('Use before, after, late or test');
const store = createMemoryStore();
await store.seedSchool(schoolId);
const actor = 'local-replay';
const seed = createHandler(store, { reviewers: [actor] });
const publicRead = createHandler(store, { reviewers: [] });
const root = '/v1/schools/{schoolId}';

for (const [revision, noticeId] of scenarios[scenario].entries()) {
  const send = async (suffix, body) => {
    const result = await seed({
      routeKey: 'POST ' + root + '/notices' + suffix,
      pathParameters: { schoolId, noticeId }, headers: { 'idempotency-key': noticeId },
      body: JSON.stringify(body), requestContext: { authorizer: { iam: { userArn: actor } } },
    });
    if (result.statusCode >= 400) throw new Error(result.body);
    return JSON.parse(result.body);
  };
  const notice = load('notices/' + noticeId);
  const { draftVersion } = await send('', notice);
  const reviewedClauses = notice.clauses.map(c => c.id);
  await send('/{noticeId}/publish', { draftVersion, expectedRevision: revision, reviewedClauses });
}

const port = Number(process.env.PORT || 4176);
createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (['http://127.0.0.1:4175', 'http://localhost:4175'].includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    res.setHeader('Access-Control-Expose-Headers', 'x-request-id');
  }
  res.setHeader('X-Demo-Mode', 'local-memory-' + scenario);
  if (req.method === 'OPTIONS') return res.writeHead(204).end();
  const pathParameters = { schoolId };
  const path = req.url.startsWith(base + '/') ? req.url.slice(base.length) : '';
  const source = path.match(/^\/revisions\/(\d+)\/evidence\/([a-zA-Z0-9_-]+)$/);
  let routeKey;
  if (req.method === 'POST' && path === '/plans/resolve') {
    routeKey = 'POST ' + root + path;
  } else if (req.method === 'GET' && source) {
    routeKey = 'GET ' + root + '/revisions/{revision}/evidence/{clauseId}';
    pathParameters.revision = source[1];
    pathParameters.clauseId = source[2];
  } else {
    return res.writeHead(404).end();
  }
  try {
    let body = '';
    req.setEncoding('utf8');
    for await (const part of req) {
      body += part;
      if (body.length > 32768) return res.writeHead(413).end();
    }
    const ctx = { awsRequestId: 'local-' + randomUUID() };
    const reply = await publicRead({ routeKey, pathParameters, body }, ctx);
    res.writeHead(reply.statusCode, reply.headers).end(reply.body);
  } catch {
    res.writeHead(400).end();
  }
}).listen(port, '127.0.0.1', () => console.log('Seeded local replay', scenario, 'port', port));
