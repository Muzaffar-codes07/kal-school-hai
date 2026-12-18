// Proves on the live service that one of two competing publishes wins, and that a retry adds no revision.
// It publishes for real, and nobody reviewed what it publishes. So it only runs on an empty school,
// and you have to clear the school afterwards with infra/reset.mjs.
// Usage: API_URL=<ApiUrl> npm run test:races -- --publish
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { base, load } from '../../contracts/mock.mjs';

const NOTICES = ['S18', 'S20'].map((id) => load('notices/' + id));
const describe = ({ status, body }) => `${status} ${body.error ?? JSON.stringify(body)}`;

const same = (what, reply, status, body) => {
  if (reply.status !== status || !isDeepStrictEqual(reply.body, body)) {
    throw Error(`${what}: expected ${describe({ status, body })}, got ${describe(reply)}`);
  }
};

// `send` takes (method, path, body, key) and returns { status, body, requestId }.
// Each result is { name, note } when it passes, or { name, problem } when it doesn't. It stops at the first problem.
export async function checkRaces(send, { rounds = 3 } = {}) {
  const run = randomUUID();
  const receipt = ({ notice }, revision) => ({ schoolId: notice.schoolId, noticeId: notice.document, revision });
  const publish = ({ notice, draftVersion }, expectedRevision) => send(
    'POST', `/notices/${notice.document}/publish`,
    { draftVersion, expectedRevision, reviewedClauses: notice.clauses.map(({ id }) => id) },
    `race-${run}-${notice.document}-${expectedRevision}`,
  );
  const liveRevision = async () => {
    const reply = await send('GET', '/status');
    if (reply.status !== 200) throw Error(`status: ${describe(reply)}`);
    return reply.body.revision;
  };
  const mustBeAt = async (revision) => {
    const live = await liveRevision();
    if (live !== revision) throw Error(`the live revision should be ${revision}, not ${live}`);
  };

  const steps = [['the school is empty', async () => {
    const live = await liveRevision();
    if (live !== 0) throw Error(`it is at revision ${live}, so nothing was sent. Clear it first with infra/reset.mjs`);
  }]];

  for (let round = 1; round <= rounds; round += 1) {
    const start = 2 * (round - 1);
    let winner;
    let loser;

    steps.push([`round ${round}: one of two competing publishes wins`, async () => {
      const drafts = await Promise.all(NOTICES.map(async (notice) => {
        const reply = await send('POST', '/notices', notice);
        if (reply.status !== 201) throw Error(`sending ${notice.document}: ${describe(reply)}`);
        return { notice, draftVersion: reply.body.draftVersion };
      }));
      const replies = await Promise.all(drafts.map((draft) => publish(draft, start)));
      const won = replies.findIndex(({ status }) => status === 200);
      if (won < 0) throw Error(`neither won: ${replies.map(describe).join(' and ')}`);
      [winner, loser] = [drafts[won], drafts[1 - won]];
      same('the winner', replies[won], 200, receipt(winner, start + 1));
      same('the other writer', replies[1 - won], 409, { error: 'STALE_REVISION', currentRevision: start + 1 });
      await mustBeAt(start + 1);
      return `${winner.notice.document} won revision ${start + 1} (${replies[won].requestId}), `
        + `${loser.notice.document} was refused (${replies[1 - won].requestId})`;
    }], [`round ${round}: repeating a publish changes nothing`, async () => {
      for (const reply of await Promise.all([publish(winner, start), publish(winner, start)])) {
        same('a retry', reply, 200, receipt(winner, start + 1));
      }
      await mustBeAt(start + 1);
      return 'two retries got the same receipt';
    }], [`round ${round}: the refused writer publishes next, once`, async () => {
      for (const reply of await Promise.all([publish(loser, start + 1), publish(loser, start + 1)])) {
        same('the same publish sent twice at once', reply, 200, receipt(loser, start + 2));
      }
      same('a late retry of the first publish', await publish(winner, start), 200, receipt(winner, start + 1));
      await mustBeAt(start + 2);
      return `two identical publishes made one revision, ${start + 2}`;
    }]);
  }

  const results = [];
  for (const [name, step] of steps) {
    try {
      results.push({ name, note: await step() });
    } catch (error) {
      results.push({ name, problem: error.cause?.code ?? error.message });
      break;
    }
  }
  return results;
}

// A signed request carries the caller's AWS identity, so it may only go to an AWS API address.
export function regionOf(apiUrl) {
  const { protocol, hostname } = new URL(apiUrl);
  const region = /^[a-z0-9]+\.execute-api\.([a-z0-9-]+)\.amazonaws\.com$/.exec(hostname)?.[1];
  if (protocol !== 'https:' || !region) throw Error('API_URL must be the https address of the AWS API');
  return region;
}

// Signs with your own AWS sign-in, the same one the AWS CLI uses.
async function signedSender(apiUrl) {
  const region = regionOf(apiUrl);
  const { hostname } = new URL(apiUrl);
  const { DynamoDBClient } = await import('@aws-sdk/client-dynamodb');
  const { SignatureV4 } = await import('@smithy/signature-v4');
  const { credentials, sha256 } = new DynamoDBClient({ region }).config;
  const signer = new SignatureV4({ credentials, sha256, region, service: 'execute-api' });
  return async (method, path, body, key) => {
    const { headers: { host, ...headers }, ...request } = await signer.sign({
      method, protocol: 'https:', hostname, path: base + path, query: {},
      headers: { host: hostname, 'content-type': 'application/json', ...(key && { 'idempotency-key': key }) },
      body: body && JSON.stringify(body),
    });
    const reply = await fetch(`https://${hostname}${request.path}`, {
      method, headers, body: request.body, redirect: 'error', signal: AbortSignal.timeout(15000),
    });
    const text = await reply.text();
    const json = text.startsWith('{') ? JSON.parse(text) : { error: text.slice(0, 200) };
    return { status: reply.status, body: json, requestId: reply.headers.get('x-request-id') };
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { API_URL } = process.env;
  if (!API_URL || process.argv.slice(2).join() !== '--publish') {
    throw Error('Usage: API_URL=<ApiUrl> npm run test:races -- --publish (it publishes test notices for real)');
  }
  const results = await checkRaces(await signedSender(API_URL));
  for (const { name, note, problem } of results) console.log(problem ? 'FAIL' : 'PASS', name, '|', problem ?? note ?? '');
  if (results.length > 1) console.log('Clear these test notices now: node infra/reset.mjs --yes');
  if (results.some((result) => result.problem)) process.exitCode = 1;
}
