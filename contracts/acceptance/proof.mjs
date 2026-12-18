// Read-only evidence for a clean, reviewed January replay. No log or item dumps.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual as same, promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { base, load } from '../mock.mjs';
import { plan } from '../../src/domain/plan.mjs';

const schoolId = 'sanskriti';
const family = load('requests/family');
const orders = { before: ['S18'], after: ['S18', 'S20'], late: ['S20', 'S18'] };
// Compare data independent of JSON property order.
const canonical = (_, value) => value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
class Mismatch extends Error {}
function check(ok, what) {
  if (!ok) throw new Mismatch(what);
}

// Lambda can add a text prefix or wrap the application's JSON in a message.
function record(line) {
  try {
    const parsed = JSON.parse(line.slice(line.indexOf('{')));
    return typeof parsed.message === 'string' ? JSON.parse(parsed.message) : parsed.message ?? parsed;
  } catch {
    return null; // START, END and REPORT lines
  }
}

export async function verify({ scenario, requestId, revision }, { logs, read, api }) {
  check(Object.hasOwn(orders, scenario) && uuid.test(requestId) && revision === orders[scenario].length,
    'Expected before, after or late, the page request UUID and the displayed revision');
  const expected = load('responses/' + scenario);
  const events = (await logs(requestId)).map(({ message, timestamp }) => ({ entry: record(message), timestamp }))
    .filter(e => e.entry?.requestId === requestId);
  check(same(events.map(e => e.entry), [{ requestId, route: 'POST /v1/schools/{schoolId}/plans/resolve', status: 200, revision }]),
    'Expected one matching plan log with only approved fields. Check log delivery and the displayed ID');
  const current = await api('/plans/resolve', family);
  check(same(current, expected), 'Current family plan differs from the contract or the displayed revision');
  const evidence = load('evidence');
  for (const [index, id] of orders[scenario].entries()) {
    const number = index + 1;
    const saved = await read(number);
    check(saved?.schoolId === schoolId && saved.revision === number && saved.noticeId === id,
      'Missing immutable revision or incorrect arrival order');
    const ids = load('notices/' + id).clauses.map(c => c.id).sort();
    const review = saved.review;
    check(saved.reviewer?.startsWith('arn:aws:') && review?.draftVersion > 0
      && Number.isFinite(Date.parse(review.at)) && same(review.clauses?.toSorted(), ids),
      'Missing signed reviewer record or incomplete clause list');
    // Revision numbers can repeat across clean replays. Reject a trace from a prior run.
    check(Date.parse(review.at) <= events[0].timestamp, 'Request predates the saved review');
    const wanted = number === 1 && id === 'S18' ? load('responses/before') : { ...expected, revision: number };
    check(same(plan(saved, { ...family, schoolId }), wanted), 'Stored revision produces a different plan');
    for (const clauseId of ids) {
      const source = await api('/revisions/' + number + '/evidence/' + clauseId);
      check(same(source, evidence[clauseId]) && same(saved.evidence[clauseId], source),
        'Published evidence differs from the immutable record or fixture');
    }
  }
  return { scenario, requestId, revision, order: orders[scenario],
    planSHA256: createHash('sha256').update(JSON.stringify(current, canonical)).digest('hex') };
}

async function live() {
  const [scenario, requestId, shown] = process.argv.slice(2);
  const { AWS_REGION, API_URL, TABLE_NAME, LOG_GROUP } = process.env;
  check(AWS_REGION && TABLE_NAME && LOG_GROUP && /^https:\/\/[a-z0-9]+\.execute-api\.[a-z0-9-]+\.amazonaws\.com$/.test(API_URL),
    'Set AWS_REGION, TABLE_NAME, LOG_GROUP and the API Gateway origin API_URL');
  const { DynamoDBClient } = await import('@aws-sdk/client-dynamodb');
  const { DynamoDBDocumentClient, GetCommand } = await import('@aws-sdk/lib-dynamodb');
  const db = DynamoDBDocumentClient.from(new DynamoDBClient({ region: AWS_REGION }));
  const result = await verify({ scenario, requestId, revision: Number(shown) }, {
    async logs(id) {
      const { stdout } = await promisify(execFile)('aws', ['logs', 'filter-log-events',
        '--region', AWS_REGION, '--log-group-name', LOG_GROUP, '--filter-pattern', '"' + id + '"',
        '--start-time', String(Date.now() - 900_000), '--output', 'json', '--no-cli-pager'], { timeout: 30000 });
      return JSON.parse(stdout).events;
    },
    async read(number) {
      const Key = { PK: 'SCHOOL#' + schoolId, SK: 'REV#' + String(number).padStart(6, '0') };
      return (await db.send(new GetCommand({ TableName: TABLE_NAME, Key, ConsistentRead: true }))).Item;
    },
    async api(path, body) {
      const reply = await fetch(API_URL + base + path, {
        redirect: 'error', signal: AbortSignal.timeout(9000),
        ...(body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      });
      check(reply.status === 200 && !reply.headers.has('x-demo-mode'), 'API refused the read or returned a fixture');
      return reply.json();
    },
  });
  console.log(JSON.stringify(result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  live().catch(error => {
    console.error(error instanceof Mismatch ? error.message : 'Read failed. Check AWS access, log group, table and API');
    process.exitCode = 1;
  });
}
