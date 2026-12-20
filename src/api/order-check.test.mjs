// "Nobody has ordered anything for this day" and "we couldn't check" must never look the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nightBefore, tonight } from '../../contracts/v2/read.mjs';
import { createMemoryStore } from '../store/memory.mjs';
import { createCampusHandler } from './v2.mjs';

const load = name => JSON.parse(readFileSync(new URL('../../contracts/v2/' + name + '.json', import.meta.url)));
const now = '2027-01-07T14:05:00Z', recent = '2027-01-07T14:01:00Z', old = '2027-01-07T13:05:00Z'; // one hour is the registered limit
const family = load('request');
family.children[1].grade = 8;

// `school` publishes the sample notice first. Otherwise no school notice covers the day.
async function ask(orders, { school = false, change = () => {} } = {}) {
  const policy = load('policy'), notice = load('notice');
  policy.version = notice.policyVersion = 'winter-b';
  policy.institutionType = 'PRIVATE';
  policy.providers[0].effects = ['VACATION', 'REMEDIAL_CONTINUES', 'STOP_IN_PERSON', 'REQUIRE_ONLINE', 'IN_PERSON', 'REQUIRE_HYBRID', 'CAMPUS_CLOSED'];
  change(policy);
  const store = createMemoryStore();
  await store.seedSchool(policy.schoolId);
  const handler = createCampusHandler({ ...store, commitCampus: command => store.commitRevision(command) }, {
    readPolicy: async () => policy, clock: () => new Date(now), audit() {}, readTraffic: async () => null, readSignals: async () => null,
    readOrders: async () => { if (orders instanceof Error) throw orders; return orders; } });
  const call = async (path, body) => {
    const r = await handler({ routeKey: 'POST /v2/schools/{schoolId}/' + path, pathParameters: { schoolId: policy.schoolId, noticeId: 'event-day' },
      body: JSON.stringify(body), headers: { 'idempotency-key': 'k' }, requestContext: { authorizer: { iam: { userArn: 'fixture-reviewer' } } } }, {});
    return { code: r.statusCode, data: JSON.parse(r.body) };
  };
  if (school) {
    await call('notices', notice);
    const done = await call('notices/{noticeId}/publish', { draftVersion: 1, expectedRevision: 0, reviewedClauses: notice.clauses.map(c => c.id) });
    assert.equal(done.code, 200);
  }
  return call('plans/resolve', family);
}
const base = load('district').records[0];
const order = { ...base, excludedGrades: [], effects: ['REQUIRE_ONLINE'] };
const feed = (records = [], change = {}) => ({ ...load('district'), checkedAt: { district: recent }, records, ...change });
const uncovered = { code: 422, data: { error: 'UNSUPPORTED_DAY' } };
const unchecked = { code: 422, data: { error: 'UNSUPPORTED_DAY', orderCheck: 'UNAVAILABLE' } };

const good = {
  'empty': feed(),
  'only a withdrawn order': feed([{ ...order, status: 'WITHDRAWN' }]),
  'only a retracted order': feed([{ ...order, status: 'RETRACTED' }]),
  'only an order for another district': feed([{ ...order, area: 'elsewhere' }]),
  'only an order for other schools': feed([{ ...order, institutionTypes: ['GOVERNMENT'] }]),
  'only an order for other classes': feed([{ ...order, grades: ['KG'] }]),
  'only an order that left these classes out': feed([{ ...order, excludedGrades: [7, 8] }]),
  'only an order that ended before this day': feed([{ ...order, through: '2027-01-07', expiresAt: recent }]),
  'only an order that starts later': feed([{ ...order, from: '2027-01-09' }]),
};
const bad = {
  'failed': new Error('offline'),
  'missing': null,
  'empty with no record of a check': feed([], { checkedAt: undefined }),
  'empty and last checked too long ago': feed([], { checkedAt: { district: old } }),
  'empty and checked in the future': feed([], { checkedAt: { district: '2027-01-07T14:06:00Z' } }),
  'empty with an unreadable check time': feed([], { checkedAt: { district: '7 January' } }),
  'empty, and only another office was checked': feed([], { checkedAt: { state: recent } }),
  'for another day': feed([], { day: '2027-01-09' }),
  'for another area': feed([], { area: 'elsewhere' }),
  'under an older policy': feed([], { policyVersion: 'winter-a' }),
  'holding an order not fetched again in time': feed([{ ...order, fetchedAt: old }]),
  'holding an order past its expiry': feed([{ ...order, expiresAt: now }]),
  'holding an order from an unregistered web address': feed([{ ...order, url: 'https://www.district.example.org/break' }]),
  'holding an order with an unknown source type': feed([{ ...order, sourceType: 'NEWS' }]),
  'holding an order that names no school type': feed([{ ...order, institutionTypes: undefined }]),
  'holding an order with class names we do not know': feed([{ ...order, grades: ['VII', 'VIII'] }]),
  'holding an order with an unknown effect': feed([{ ...order, effects: ['HALF_DAY'] }]),
  'holding an order with neither an end nor "till further orders"': feed([{ ...order, through: undefined }]),
  'holding an order with a status nobody defined': feed([{ ...order, status: 'FAILED' }]),
  'holding two versions of one order': feed([order, { ...order, effects: ['VACATION'] }]),
  'holding only an old-style closure flag': { ...feed(), records: [{ ...load('order').records[0], grades: [7, 8] }] },
};

for (const [state, orders] of Object.entries(good)) {
  test(`a checked order feed, ${state}: no orders, and nothing is unavailable`, async () => {
    assert.deepEqual(await ask(orders), uncovered);
    const { data } = await ask(orders, { school: true });
    assert.equal(data.children[0].action, 'GO_FOR_CLASS');
    for (const { advice } of data.children) {
      assert.deepEqual(advice.items, []);
      assert.ok(!advice.unavailable.includes('district'), JSON.stringify(advice));
    }
  });
}
for (const [state, orders] of Object.entries(bad)) {
  test(`an order feed ${state}: the answer says the check failed`, async () => {
    assert.deepEqual(await ask(orders), unchecked);
    const flag = state.includes('old-style'); // it can warn about a published plan, but can't cover a day
    const { data } = await ask(orders, { school: true });
    for (const { advice } of data.children) assert.equal(advice.unavailable.includes('district'), !flag, JSON.stringify(advice));
  });
}

test('an order that can be used is shown even if the last full check is old, and the check is named', async () => {
  const { data } = await ask(feed([order], { checkedAt: { district: old } }));
  assert.equal(data.children[0].advice.authorityAction, 'ONLINE');
  assert.deepEqual([data.children[0].advice.status, data.children[0].advice.unavailable], ['PARTIAL', ['district', 'roads']]);
});

test('each office needs its own check', async () => {
  const change = policy => policy.providers.push({ ...policy.providers[0], issuer: 'state', origin: 'https://state.example.org' });
  assert.deepEqual(await ask(feed(), { change }), unchecked);
  assert.deepEqual(await ask(feed([], { checkedAt: { district: recent, state: old } }), { change }), unchecked);
  assert.deepEqual(await ask(feed([], { checkedAt: { district: recent, state: recent } }), { change }), uncovered);
});

// The sample school notice says Class 7 comes in on 8 January.
const next = { ...order, id: 'new', supersedes: [order.id], issuedAt: '2027-01-05T12:00:00Z', effects: ['REQUIRE_HYBRID'] };
const unsettled = {
  'withdrawn': [order, { ...next, status: 'WITHDRAWN' }],
  'withdrawn as a second record': [order, next, { ...next, status: 'WITHDRAWN' }],
  'that has run to its own last day': [{ ...order, through: undefined, openEnded: true }, { ...next, through: '2027-01-07' }],
  'expired': [order, { ...next, expiresAt: now }],
  'from an unregistered web address': [order, { ...next, url: 'https://www.district.example.org/new' }],
  'in a form we do not know': [order, { ...next, effects: ['HALF_DAY'] }],
};
for (const [state, records] of Object.entries(unsettled)) {
  test(`a replacement ${state}: the old order isn't given as current, and the school's plan isn't given as settled`, async () => {
    for (const list of [records, records.toReversed()]) {
      const alone = (await ask(feed(list))).data.children[0].advice;
      assert.deepEqual([alone.authorityAction, alone.showTravel], ['CHECK_SCHOOL', false]);
      const [child] = (await ask(feed(list), { school: true })).data.children;
      assert.equal(child.action, 'GO_FOR_CLASS'); // the school's own words stay as published
      assert.equal(child.lessons.value, 'IN_PERSON');
      assert.deepEqual([child.advice.status, child.advice.authorityAction, child.advice.showTravel], ['CHECK_BOTH_SOURCES', 'CHECK_SCHOOL', false]);
      assert.equal(tonight(child).status, 'CHECK_ATTENDANCE');
      const lines = nightBefore(child, { direction: 'TO_SCHOOL', now: new Date(now) });
      assert.deepEqual(lines, [{ label: 'Check both sources', text: 'Contact the school before planning travel.', evidence: [] }]);
    }
  });
}

test('an unusable replacement for other classes leaves the order in force for these', async () => {
  const other = { ...next, grades: ['KG'], effects: ['HALF_DAY'] };
  const { advice } = (await ask(feed([order, other]))).data.children[0];
  assert.deepEqual([advice.authorityAction, advice.unavailable], ['ONLINE', ['roads']]);
});
