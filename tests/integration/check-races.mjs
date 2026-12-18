// Checks on real AWS that when two publishes compete for one revision, one is refused, and that retries
// add nothing. It sends them together, but that can't prove they overlapped inside AWS. The local race in
// src/api/publication.test.mjs does that, by holding both writers at the commit.
// It publishes for real, so it only runs on a separate stack with no website, and only publishes the exact
// drafts that a person has checked:
//   npm run test:races -- draft <stack>               submits S18 and S20 and shows what to check
//   npm run test:races -- race <stack> <review code>  publishes them against each other
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual, promisify } from 'node:util';
import { base, load } from '../../contracts/mock.mjs';

const NOTICES = ['S18', 'S20'].map((id) => load('notices/' + id));
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

// Results may be filmed or pasted, so only these words from a reply or an error are ever shown.
const API_ERRORS = new Set([
  'BAD_JSON', 'REVIEWER_REQUIRED', 'NOT_FOUND', 'SCHOOL_NOT_FOUND', 'DRAFT_NOT_FOUND', 'STALE_REVISION', 'STALE_DRAFT',
  'KEY_REUSED', 'TOO_LARGE', 'INVALID_NOTICE', 'INVALID_COMMAND', 'REVIEW_INCOMPLETE', 'INTERNAL_ERROR', 'STORE_UNAVAILABLE',
]);
const REQUEST_ERRORS = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET',
  'TimeoutError', 'CredentialsProviderError',
]);

class Failed extends Error {}
const must = (condition, problem) => { if (!condition) throw new Failed(problem); };
const explain = (error) => {
  if (error instanceof Failed) return error.message;
  const known = [error?.code, error?.cause?.code, error?.name].find((code) => REQUEST_ERRORS.has(code));
  return known ? `the request failed (${known})` : 'the request failed';
};
const describe = ({ status, body }) => {
  const detail = [body?.currentRevision, body?.revision].find(Number.isSafeInteger);
  const known = API_ERRORS.has(body?.error) ? body.error : 'with an unexpected reply';
  return `${status} ${body?.error || detail === undefined ? known : 'at'}${detail === undefined ? '' : ` revision ${detail}`}`;
};
const same = (what, reply, status, body) =>
  must(reply.status === status && isDeepStrictEqual(reply.body, body), `${what}: got ${describe(reply)}`);

// Runs the steps in order and stops at the first problem.
// Each result is { name, note } when it passes, or { name, problem } when it doesn't.
async function runSteps(steps) {
  const results = [];
  for (const [name, step] of steps) {
    try {
      results.push({ name, note: await step() });
    } catch (error) {
      results.push({ name, problem: explain(error) });
      break;
    }
  }
  return results;
}

// `send` takes (method, path, body, key) and returns { status, body, requestId }.
// A reply only counts with its own AWS request ID, because that is what ties it to the Lambda log.
function traced(send) {
  const seen = new Set();
  return async (...request) => {
    const reply = await send(...request);
    const { requestId } = reply;
    must(UUID.test(requestId) && !seen.has(requestId),
      `${request[0]} ${request[1]}: ${reply.status} without its own valid request ID`);
    seen.add(requestId);
    return reply;
  };
}

const readers = (send) => ({
  async mustBeAt(revision) {
    const reply = await send('GET', '/status');
    must(reply.status === 200 && Number.isSafeInteger(reply.body?.revision), `status: got ${describe(reply)}`);
    must(reply.body.revision === revision, `the school should be at revision ${revision}, but it is at revision ${reply.body.revision}`);
  },
  // Our first draft, word for word. Anything else means someone else is using this stack.
  async mustHold(notice, status, currentRevision) {
    const reply = await send('GET', `/notices/${notice.document}`);
    must(reply.status === 200, `reading the ${notice.document} draft: got ${describe(reply)}`);
    const { body } = reply;
    must(body?.draftVersion === 1 && body.status === status && body.currentRevision === currentRevision
      && isDeepStrictEqual(body.notice, notice) && isDeepStrictEqual(body.preview?.conflicts, []),
    `the ${notice.document} draft is not the one this check submitted. Is someone else using this stack?`);
  },
});

// Ties the review to this stack and to the first version of exactly these notices.
const codeFor = (target) => createHash('sha256')
  .update(JSON.stringify([target, ...NOTICES.map((notice) => [1, notice])])).digest('hex').slice(0, 16);

const reviewText = () => NOTICES.map((notice) => [
  `${notice.document}, draft version 1: ${notice.sourceUrl}`,
  ...notice.clauses.map((clause) => '  ' + JSON.stringify(clause)),
].join('\n')).join('\n');

// Submits both notices on an empty school and returns what a reviewer has to check. Publishes nothing.
export async function submitDrafts(rawSend, { target, createSchool }) {
  const send = traced(rawSend);
  const { mustBeAt, mustHold } = readers(send);
  const results = await runSteps([['the school has no revisions and no drafts', async () => {
    if (createSchool) {
      const { status, body } = await send('GET', '/status');
      if (status === 404 && body?.error === 'SCHOOL_NOT_FOUND') await createSchool();
    }
    await mustBeAt(0);
    for (const { document } of NOTICES) {
      const reply = await send('GET', `/notices/${document}`);
      must(reply.status !== 200, `${document} already has a draft, so nothing was sent. Use a new stack`);
      same(`reading the ${document} draft`, reply, 404, { error: 'DRAFT_NOT_FOUND' });
    }
  }], ['both drafts are saved as sent', async () => {
    for (const notice of NOTICES) {
      const reply = await send('POST', '/notices', notice);
      must(reply.status === 201, `sending ${notice.document}: got ${describe(reply)}`);
      must(reply.body?.draftVersion === 1, `${notice.document} already had a draft: someone else is using this stack`);
    }
    for (const notice of NOTICES) await mustHold(notice, 'NEEDS_REVIEW', 0);
    await mustBeAt(0);
  }]]);
  const done = !results.some(({ problem }) => problem);
  return { results, ...(done && { review: reviewText(), code: codeFor(target) }) };
}

// Publishes the two reviewed drafts against the same revision, each one twice, then repeats them all.
export async function race(rawSend, { target, code }) {
  const send = traced(rawSend);
  const { mustBeAt, mustHold } = readers(send);
  const run = randomUUID();
  const publish = ({ document, clauses }) => send('POST', `/notices/${document}/publish`,
    { draftVersion: 1, expectedRevision: 0, reviewedClauses: clauses.map(({ id }) => id) }, `race-${run}-${document}`);
  const publishAll = async () => {
    const replies = await Promise.all([...NOTICES, ...NOTICES].map(publish));
    return NOTICES.map((_, i) => [replies[i], replies[i + NOTICES.length]]);
  };
  let won;
  const check = async (pairs) => {
    for (const reply of pairs[won]) {
      same('the winner', reply, 200, { schoolId: 'sanskriti', noticeId: NOTICES[won].document, revision: 1 });
    }
    for (const reply of pairs[1 - won]) same('the other writer', reply, 409, { error: 'STALE_REVISION', currentRevision: 1 });
    await mustBeAt(1);
    await mustHold(NOTICES[won], 'PUBLISHED', 1);
    await mustHold(NOTICES[1 - won], 'NEEDS_REVIEW', 1);
  };

  return runSteps([['both drafts are exactly the reviewed ones', async () => {
    must(code === codeFor(target), 'this is not the review code for these drafts on this stack. Nothing was published');
    await mustBeAt(0);
    for (const notice of NOTICES) await mustHold(notice, 'NEEDS_REVIEW', 0);
  }], ['one of two competing publishes wins', async () => {
    const pairs = await publishAll();
    won = pairs.findIndex((pair) => pair.every(({ status }) => status === 200));
    must(won >= 0, `neither won: ${pairs.flat().map(describe).join(', ')}`);
    await check(pairs);
    return `${NOTICES[won].document} won revision 1 (${pairs[won][0].requestId}), `
      + `${NOTICES[1 - won].document} was refused (${pairs[1 - won][0].requestId})`;
  }], ['repeating both publishes changes nothing', async () => {
    await check(await publishAll());
    return 'the winner got the same receipt, the other was refused again, and the school is still at revision 1';
  }]]);
}

// A signed request carries the caller's AWS identity, so it may only go to an AWS API address.
export function regionOf(apiUrl) {
  const { protocol, hostname } = new URL(apiUrl);
  const region = /^[a-z0-9]+\.execute-api\.([a-z0-9-]+)\.amazonaws\.com$/.exec(hostname)?.[1];
  must(protocol === 'https:' && region, 'The stack has no https address of an AWS API');
  return region;
}

// Takes the API and the table from one stack, so they can't belong to different ones.
export function targetOf(stack) {
  must(['CREATE_COMPLETE', 'UPDATE_COMPLETE'].includes(stack?.StackStatus), 'That stack is not ready');
  const outputs = Object.fromEntries((stack.Outputs ?? []).map(({ OutputKey, OutputValue }) => [OutputKey, OutputValue]));
  must(!outputs.SiteUrl && !outputs.SiteId, 'That stack has a website, so families may be using it. Use a separate stack without one');
  must(outputs.ApiUrl && outputs.TableName, 'That stack has no ApiUrl and TableName');
  return { apiUrl: outputs.ApiUrl, region: regionOf(outputs.ApiUrl), table: outputs.TableName };
}

async function findStack(name) {
  try {
    const { stdout } = await promisify(execFile)('aws',
      ['cloudformation', 'describe-stacks', '--stack-name', name, '--output', 'json', '--no-cli-pager'], { timeout: 30000 });
    return JSON.parse(stdout).Stacks[0];
  } catch { // what the CLI says can contain the account number
    throw new Failed('Could not read that stack. Check its name, AWS_REGION and your AWS sign-in');
  }
}

// Signs with your own AWS sign-in, the same one the AWS CLI uses.
async function signedSender({ apiUrl, region }) {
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
    const json = await reply.json().catch(() => null);
    return { status: reply.status, body: json, requestId: reply.headers.get('x-request-id') };
  };
}

async function main([command, name = '', code, ...rest]) {
  must(/^[A-Za-z][A-Za-z0-9-]{0,127}$/.test(name) && !rest.length
    && (command === 'draft' ? code === undefined : command === 'race' && code),
  'Usage: npm run test:races -- draft <stack>, then npm run test:races -- race <stack> <review code>');
  const { apiUrl, region, table } = targetOf(await findStack(name));
  const send = await signedSender({ apiUrl, region });
  const show = (results) => {
    for (const { name: step, note, problem } of results) console.log(problem ? 'FAIL' : 'PASS', step, '|', problem ?? note ?? '');
    if (results.some(({ problem }) => problem)) process.exitCode = 1;
  };
  if (command === 'race') {
    show(await race(send, { target: apiUrl, code }));
    return;
  }
  const createSchool = async () => {
    const { DynamoDBClient } = await import('@aws-sdk/client-dynamodb');
    const { createDynamoStore } = await import('../../src/store/dynamodb.mjs');
    await createDynamoStore({ client: new DynamoDBClient({ region }), table }).seedSchool('sanskriti');
  };
  const { results, review, code: reviewCode } = await submitDrafts(send, { target: apiUrl, createSchool });
  show(results);
  if (!review) return;
  console.log(`\n${review}\n\nNothing is published yet. A reviewer now checks every line above against the two PDFs.`);
  console.log(`Publishing records that you, the signed-in reviewer, checked them all. Only if they are right, run:`);
  console.log(`npm run test:races -- race ${name} ${reviewCode}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(explain(error));
    process.exitCode = 1;
  });
}
