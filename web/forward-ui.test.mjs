// Check a forwarded notice (#72), the panel itself: declining sends nothing, and a checked file
// leaves no trace in requests, logs or the page. Runs the real panel on a small stand-in DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

class El extends EventTarget {
  constructor(tag) { super(); Object.assign(this, { tag, kids: [], attrs: {}, value: '', files: null, className: '' }); }
  setAttribute(k, v) { this.attrs[k] = v; }
  append(...kids) { this.kids.push(...kids); }
  replaceChildren(...kids) { this.kids = kids; }
  set textContent(t) { this.kids = [String(t)]; }
  get textContent() { return this.kids.map(k => (typeof k === 'string' ? k : k.textContent)).join(''); }
  all() { return this.kids.flatMap(k => (typeof k === 'string' ? [] : [k, ...k.all()])); }
  querySelector(sel) { return this.all().find(e => e.tag === sel) ?? null; }
  focus() {}
}
globalThis.document = { createElement: tag => new El(tag), createElementNS: (ns, tag) => new El(tag) };

const requests = [];
const logs = [];
globalThis.fetch = async (...args) => { requests.push(['fetch', ...args]); throw new Error('no network in this test'); };
globalThis.XMLHttpRequest = class { open(...args) { requests.push(['xhr', ...args]); } send() {} };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { sendBeacon: (...args) => { requests.push(['beacon', ...args]); return true; } } });
for (const level of ['log', 'info', 'warn', 'error', 'debug']) console[level] = (...args) => { logs.push([level, ...args]); };

const { renderForward } = await import('./forward.js');
const { pupils, school } = await import('./family.js');
const { sampleNoticeIndex } = await import('./sample.js');
const plan = JSON.parse(readFileSync(new URL('../contracts/responses/after.json', import.meta.url), 'utf8'));
const fp = id => createHash('sha256').update(id).digest('hex');
const index = { ...sampleNoticeIndex, notices: sampleNoticeIndex.notices.map(n => ({ ...n, digest: fp(n.document) })) };

const panel = () => {
  const root = renderForward({ plan, pupils, schoolId: school.id, stale: false, index, site: 'https://school.example.in' });
  const input = root.all().find(e => e.tag === 'input');
  const result = root.all().find(e => e.className === 'forward-result');
  const choose = async files => { input.files = files; input.dispatchEvent(new Event('change')); await new Promise(done => { setTimeout(done, 20); }); };
  return { root, input, result, choose };
};
const SECRET = 'Private letter about Mira Sharma, flat 12B';
const file = text => ({ name: 'Mira medical note 12B.pdf', size: text.length, arrayBuffer: async () => new TextEncoder().encode(text).buffer });

test('declining to pick a file sends zero requests and logs nothing', async () => {
  requests.length = 0; logs.length = 0;
  const page = panel();
  await page.choose([]); // the picker was closed without a file
  await page.choose(null);
  assert.deepEqual(requests, []);
  assert.deepEqual(logs, []);
  assert.equal(page.result.kids.length, 0, 'no answer is shown');
});

test('a checked file is read on the device only: no request, no log, and its name and words never shown', async () => {
  requests.length = 0; logs.length = 0;
  const page = panel();
  await page.choose([file(SECRET)]);
  assert.ok(page.result.kids.length > 0, 'an answer is shown');
  assert.deepEqual(requests, [], 'nothing leaves the device');
  assert.deepEqual(logs, [], 'nothing is logged');
  const shown = page.root.textContent;
  for (const secret of ['Mira medical note', '12B', 'Private letter', 'Sharma']) assert.ok(!shown.includes(secret), secret);
  assert.equal(page.input.value, '', 'the file is let go');
});
