// Exercise the worker without network access or a browser registration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('offline fallback keeps the shell and excludes plans, evidence and query parameters', async () => {
  const root = 'https://school.example/app/';
  const read = path => readFileSync(new URL(path, import.meta.url));
  const callbacks = {};
  const cache = new Map();
  let offline = false;
  const fetch = async url => {
    if (offline) throw Error('Disconnected');
    return new Response(read(new URL(url).pathname.slice(5)));
  };
  const storage = {
    async addAll(paths) {
      for (const path of paths) cache.set(path, await fetch(path));
    },
    match: key => cache.get(key),
    put: (key, response) => Promise.resolve(cache.set(key, response)),
  };
  runInNewContext(read('worker.js').toString(), {
    self: { location: { href: root + 'worker.js' }, addEventListener: (key,f) => { callbacks[key] = f; } },
    URL, fetch, caches: { open: () => storage },
  });
  let ready;
  callbacks.install({ waitUntil: promise => { ready = promise; } });
  await ready;
  assert.ok(cache.has(root + 'day.js'));
  assert.ok(cache.has(root + 'household.js'));
  const handle = (url, method = 'GET') => {
    let reply;
    callbacks.fetch({ request: { url, method }, respondWith: promise => { reply = promise; } });
    return reply;
  };
  offline = true;
  assert.match(await (await handle(root + '?view=widget&now=private')).text(), /Kal School Hai/);
  assert.equal(handle(root + 'v1/schools/a/plans/resolve','POST'), undefined);
  assert.equal(handle(root + 'v1/schools/a/revisions/2/evidence/item'), undefined);
  assert.equal(handle('https://other.example/app/app.js'), undefined);
  assert.ok([...cache.keys()].every(key => !key.includes('?')));
});
