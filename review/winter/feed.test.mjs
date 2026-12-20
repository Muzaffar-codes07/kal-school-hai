// What a parent sees when the order feed is late, down, withdrawn or replaced. Real Delhi orders 1056
// and 56, a school with its own notice (Sanskriti, 14 December 2025), and one without any.
// The made-up part is only the state of the feed, and the link between two orders where a test says so. Needs the winter contract from #100.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { documentOf, linesOf, loadApi, loadRegister, openCampus } from './adapter.mjs';

const api = await loadApi(resolve(process.env.KSH_V2_CHECKOUT ?? fileURLToPath(new URL('../..', import.meta.url))));
const skip = !api && !process.env.KSH_REQUIRE_REPLAY && 'the winter contract is in #100';
const it = (name, fn) => test(name, { skip }, () => { assert.ok(api, 'no checkout with the winter contract'); return fn(); });
const register = loadRegister();
const each = change => feed => ({ ...feed, records: feed.records.map(r => ({ ...r, ...change(r) })) });

async function ask(campusId, day, grade, { orders = ['D1056'], feed, notice } = {}) {
  const documents = notice ? [documentOf(register, notice, campusId)] : [];
  const campus = await openCampus(api, register, campusId, day, { documents, orderSources: orders, feed });
  for (const doc of documents) assert.equal((await campus.publish(doc)).http, 200);
  const answer = await campus.plan(grade, 'YES');
  return { ...linesOf(api, answer, 'UNKNOWN'), unavailable: answer.data.children?.[0].advice.unavailable };
}
const alone = (change, grade = 4) => ask('fictional-delhi-campus', '2025-12-16', grade, { feed: change });
const withNotice = change => ask('sanskriti', '2025-12-16', 4, { notice: 'S14', feed: change });

const broken = {
  'fetched more than a day ago': each(() => ({ fetchedAt: '2025-12-14T12:00:00Z', issuedAt: '2025-12-14T12:00:00Z' })),
  'past its own expiry': each(() => ({ expiresAt: '2025-12-16T00:45:00Z' })),
  'for another day': feed => ({ ...feed, day: '2025-12-15' }),
  'under an older policy': feed => ({ ...feed, policyVersion: 'winter-old' }),
  'down': () => { throw new Error('feed is down'); },
};
// Read properly, and it holds no order for that day.
const nothing = {
  'withdrawn': each(() => ({ status: 'WITHDRAWN' })),
  'empty': feed => ({ ...feed, records: [] }),
};
for (const [state, change] of Object.entries({ ...broken, ...nothing })) {
  it(`orders ${state}: no order is shown, and the school's own answer stays`, async () => {
    // "We couldn't check" must not look like "nobody covers this day".
    const failed = state in broken ? { orderCheck: 'UNAVAILABLE' } : {};
    assert.deepEqual({ ...await alone(change), unavailable: 0 }, { http: 422, error: 'UNSUPPORTED_DAY', ...failed, unavailable: 0 });
    const got = await withNotice(change);
    assert.equal(got.action, 'HYBRID');
    assert.deepEqual(got.orders, []);
    assert.equal(got.authority, null);
    // The answer says the order source couldn't be used, so a screen must not say "no orders".
    assert.deepEqual(got.unavailable, ['delhi-doe']);
    assert.equal(got.advice, 'UNKNOWN');
  });
}

it('the same feed in good order does show the orders', async () => {
  assert.equal((await alone()).authority, 'ONLINE');
  assert.equal((await withNotice()).advice, 'CHECK_BOTH_SOURCES');
});

it('one order withdrawn and one kept: only the kept one is used, and the gap is named', async () => {
  const got = await alone(each(r => (r.id === 'D1056-02' ? { status: 'WITHDRAWN' } : {})));
  assert.deepEqual(got.orders, ['D1056-01 STOP_IN_PERSON delhi 2025-12-15..']);
  assert.equal(got.authority, 'CHECK_SCHOOL');
  assert.equal(got.advice, 'PARTIAL');
});

// 20 January 2026: circular 56 says hybrid for classes up to V. 1056 said online "till further orders". Neither names the other.
const january = (grade, change = () => ({})) => ask('fictional-delhi-campus', '2026-01-21', grade, { orders: ['D1056', 'D56'],
  feed: each(change) });

it('the replaced order is withdrawn: only the new one counts', async () => {
  const got = await january(3, r => (r.id.startsWith('D1056') ? { status: 'WITHDRAWN' } : {}));
  assert.equal(got.authority, 'HYBRID');
  // A withdrawn record still reads as a source that could not be used, so the feed should drop it.
  assert.deepEqual([got.advice, got.unavailable], ['PARTIAL', ['delhi-doe']]);
  assert.deepEqual(got.orders, ['D56-02 REQUIRE_HYBRID ONLINE_WHERE_FEASIBLE delhi 2026-01-20..']);
});

it('the replaced order is left in: the parent is told to check, never given one of the two', async () => {
  const got = await january(3);
  assert.equal(got.authority, 'CHECK_BOTH_SOURCES');
  assert.equal(got.advice, 'CHECK_BOTH_SOURCES');
  assert.equal(got.orders.length, 3);
});

it('a newer date alone replaces nothing', async () => {
  const got = await ask('fictional-delhi-campus', '2025-12-16', 4, { feed: feed => ({ ...feed,
    records: [...feed.records, { ...feed.records[0], id: 'D1056-new', effects: ['REQUIRE_HYBRID'] }] }) });
  assert.equal(got.authority, 'CHECK_BOTH_SOURCES');
});

it('a replacement for some classes does not touch the others', async () => {
  const seven = await january(7), ten = await january(10);
  assert.deepEqual([seven.authority, seven.orders], ['IN_PERSON', ['D56-01 IN_PERSON delhi 2026-01-20..']]);
  assert.deepEqual([ten.authority, ten.orders], ['IN_PERSON', ['D56-03 IN_PERSON delhi 2026-01-20..']]);
});

// Made up: a link that 56 does not print. replacements.csv says what a person would have to confirm first.
const linked = (grade, change = () => ({}), more = () => []) => ask('fictional-delhi-campus', '2026-01-21', grade, { orders: ['D1056', 'D56'], feed: feed => {
  const records = feed.records.map(r => (r.id === 'D56-02' ? { ...r, supersedes: ['D1056-01', 'D1056-02'] } : r));
  return { ...feed, records: [...records.map(r => ({ ...r, ...change(r) })), ...more(records)] };
} });

it('a named replacement ends the older order, for its own classes only', async () => {
  const three = await linked(3), seven = await linked(7);
  assert.deepEqual([three.authority, three.advice, three.orders], ['HYBRID', 'AVAILABLE',
    ['D56-02 REQUIRE_HYBRID ONLINE_WHERE_FEASIBLE delhi 2026-01-20.. replaces D1056-01,D1056-02']]);
  assert.deepEqual([seven.authority, seven.orders], ['IN_PERSON', ['D56-01 IN_PERSON delhi 2026-01-20..']]);
  const nursery = await linked('Nursery', r => (r.id === 'D56-02' ? { grades: [1, 2, 3, 4, 5] } : {}));
  assert.equal(nursery.authority, 'ONLINE');
});

it('a press release does not replace a signed order', async () => {
  const got = await linked(3, r => ({ sourceType: r.id === 'D56-02' ? 'PRESS_RELEASE' : 'SIGNED_ORDER' }));
  assert.equal(got.authority, 'CHECK_BOTH_SOURCES');
});

it('a replacement that is withdrawn or expired does not bring the older order back', async () => {
  for (const change of [{ status: 'WITHDRAWN' }, { expiresAt: '2026-01-21T00:45:00Z' }]) {
    const ended = r => (r.id === 'D56-02' ? change : {});
    const three = await linked(3, ended), seven = await linked(7, ended);
    assert.deepEqual([three.authority, three.advice, three.orders, three.travel], ['CHECK_SCHOOL', 'UNKNOWN', [], false]);
    assert.deepEqual([seven.authority, seven.orders], ['IN_PERSON', ['D56-01 IN_PERSON delhi 2026-01-20..']]);
    // A third order that names the ended one settles it again.
    const third = records => [{ ...records.find(r => r.id === 'D56-02'), id: 'THIRD', supersedes: ['D56-02'], issuedAt: '2026-01-20T18:00:00Z', effects: ['IN_PERSON'], qualifier: undefined }];
    assert.equal((await linked(3, ended, third)).authority, 'IN_PERSON');
  }
});

it('two different versions under one id: neither is used', async () => {
  const got = await withNotice(feed => ({ ...feed, records: [...feed.records, ...feed.records.map(r => ({ ...r, effects: ['VACATION'] }))] }));
  assert.deepEqual(got.orders, []);
  assert.deepEqual(got.unavailable, ['delhi-doe']);
});
