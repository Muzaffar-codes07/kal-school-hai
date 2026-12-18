// Checks the live service against the agreed examples. It never publishes, changes or deletes anything.
// Load the matching notices first: before = S18, after = S18 S20, late = S20 S18, test-* = S14.
// Usage: API_URL=<ApiUrl> SITE_URL=<SiteUrl> npm run test:live -- after
import { execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { base, load } from '../../contracts/mock.mjs';

const run = promisify(execFile);
const PROBE = fileURLToPath(new URL('../../contracts/probe.mjs', import.meta.url));
const SCENARIOS = ['before', 'after', 'late', 'test-yes', 'test-no', 'test-unknown'];
export const UNCOVERED_DAY = '2030-01-01';

const same = (what, actual, expected) => {
  if (actual !== expected) throw Error(`${what}: expected ${expected}, got ${actual}`);
};

// Each result is { name, note } when it passes, or { name, problem } when it doesn't.
export async function checkLive({ apiUrl, siteUrl, scenario }) {
  const api = apiUrl.replace(/\/+$/, '');
  const call = (path, { headers, ...options } = {}) => fetch(api + base + path, {
    ...options, headers: { 'content-type': 'application/json', ...headers }, signal: AbortSignal.timeout(9000),
  });

  const checks = {
    'status answers with a request ID': async () => {
      const reply = await call('/status');
      same('status', reply.status, 200);
      const id = reply.headers.get('x-request-id');
      if (!id) throw Error('no x-request-id header');
      return `revision ${(await reply.json()).revision}, request ID ${id}`;
    },
    'the website may call the API': async () => {
      const ask = await call('/plans/resolve', {
        method: 'OPTIONS',
        headers: { origin: siteUrl, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
      });
      same('allowed site', ask.headers.get('access-control-allow-origin'), siteUrl);
      const reply = await call('/status', { headers: { origin: siteUrl } });
      same('allowed site', reply.headers.get('access-control-allow-origin'), siteUrl);
      const readable = reply.headers.get('access-control-expose-headers') ?? '';
      if (!/\bx-request-id\b/i.test(readable)) throw Error('the page cannot read x-request-id');
    },
    'reviewer routes refuse a signed-out caller': async () => {
      same('send a notice', (await call('/notices', { method: 'POST', body: '{}' })).status, 403);
      same('read a notice', (await call('/notices/S20')).status, 403);
      same('publish a notice', (await call('/notices/S20/publish', { method: 'POST', body: '{}' })).status, 403);
    },
    'a day with no notices is refused': async () => {
      const body = JSON.stringify({ ...load('requests/family'), day: UNCOVERED_DAY });
      const reply = await call('/plans/resolve', { method: 'POST', body });
      same('status', reply.status, 422);
      same('error', (await reply.json()).error, 'UNSUPPORTED_DAY');
    },
    [`plan and sources match "${scenario}"`]: async () => {
      try {
        return (await run(process.execPath, [PROBE, scenario, api])).stdout.trim();
      } catch (error) {
        throw Error(/Error.*: (.+)/.exec(error.stderr)?.[1] ?? error.message);
      }
    },
  };

  return Promise.all(Object.entries(checks).map(async ([name, check]) => {
    try {
      return { name, note: await check() };
    } catch (error) {
      return { name, problem: error.cause?.code ?? error.message };
    }
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [scenario] = process.argv.slice(2);
  const { API_URL, SITE_URL } = process.env;
  if (!API_URL || !SITE_URL || !SCENARIOS.includes(scenario)) {
    throw Error(`Usage: API_URL=<ApiUrl> SITE_URL=<SiteUrl> npm run test:live -- <${SCENARIOS.join('|')}>`);
  }
  const results = await checkLive({ apiUrl: API_URL, siteUrl: SITE_URL, scenario });
  for (const { name, note, problem } of results) console.log(problem ? 'FAIL' : 'PASS', name, '|', problem ?? note ?? '');
  if (results.some((result) => result.problem)) process.exitCode = 1;
}
