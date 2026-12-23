// Getting there, each way on its own (#66, #68), on the v2 contract's shape (#100).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describeTravel, parseRoute } from './travel.js';

const day = '2027-01-08';
const evening = new Date('2027-01-07T19:35:00+05:30'); // the contract's sample clock
const road = {
  issuer: 'roads', kind: 'TRAFFIC', direction: 'TO_SCHOOL', road: 'Market Bridge', reference: 'TRA-208',
  headline: 'Market Bridge will close for repairs. Follow the signed diversion via Library Road.',
  url: 'https://roads.example.org/bridge',
  issuedAt: '2027-01-07T14:00:00Z', fetchedAt: '2027-01-07T14:01:00Z', verifiedAt: '2027-01-07T14:02:00Z',
  refreshBy: '2027-01-07T14:16:00.000Z', startsAt: '2027-01-08T01:30:00Z', expiresAt: '2027-01-08T04:00:00Z',
};
const legs = [
  { direction: 'FROM_SCHOOL', service: 'DETOUR', state: 'KNOWN', value: 'Return bus leaves from the east gate', evidence: ['event-day-out'] },
  { direction: 'TO_SCHOOL', service: 'CANCELLED', state: 'KNOWN', value: 'No morning bus', evidence: ['event-day-in'] },
];
const child = (extra = {}, advice = {}) => ({
  action: 'GO_FOR_CLASS', journey: legs,
  advice: { status: 'PARTIAL', showTravel: true, items: [road], unavailable: ['district'], ...advice }, ...extra,
});
const travel = (c, opts = {}) => describeTravel(c, { day, now: evening, way: 'bus', ...opts });
const words = t => (typeof t === 'string' ? t : JSON.stringify(t)).replace(/\u00a0/g, ' ');

test('the two school legs stand apart: a cancelled morning bus leaves the return as the school says', () => {
  const t = travel(child());
  assert.deepEqual(t.legs.map(l => [l.label, l.bus.value]), [['To school', 'No morning bus'], ['Going home', 'Return bus leaves from the east gate']]);
  for (const leg of t.legs) assert.equal(leg.bus.from, 'As the school’s notice states');
  // A leg the school doesn't settle says so, and the other leg is unchanged.
  const open = travel(child({ journey: [{ ...legs[0] }, { ...legs[1], state: 'UNKNOWN', value: null, evidence: [] }] }));
  assert.equal(open.legs[0].bus.value, 'The notices don’t say. Ask the transport desk.');
  assert.equal(open.legs[1].bus.value, 'Return bus leaves from the east gate');
});

test('bus lines only for a family whose usual way is the school bus; road advisories for everyone', () => {
  for (const way of [null, 'drop', 'walk', 'public']) {
    const t = travel(child(), { way });
    assert.deepEqual(t.legs.map(l => [l.direction, l.bus, l.roads.length]), [['TO_SCHOOL', null, 1]]);
  }
});

test('every road advisory shows its source and time, and the window it applies to', () => {
  const [advice] = travel(child()).legs[0].roads;
  assert.equal(advice.headline, road.headline);
  assert.equal(words(advice.source), 'road updates, TRA-208, 7:30 pm, Thu, 7 Jan');
  assert.equal(words(advice.when), 'From 7:00 am until 9:30 am');
  // It is for the morning only: nothing is said about the way home.
  assert.equal(travel(child()).legs.find(l => l.direction === 'FROM_SCHOOL').roads.length, 0);
});

test('no advisory without an issuer, a time or an expiry', () => {
  for (const change of [{ issuer: 'someone' }, { issuer: undefined }, { issuedAt: undefined }, { issuedAt: '7:30' },
    { expiresAt: undefined }, { fetchedAt: undefined }, { fetchedAt: road.expiresAt }, { verifiedAt: undefined }, { headline: ' ' }, { expiresAt: road.issuedAt }, { kind: 'NEWS' }, { direction: 'BOTH' }]) {
    const t = travel(child({}, { items: [{ ...road, ...change }] }), { way: 'drop' });
    assert.equal(t.legs.length, 0, JSON.stringify(change));
  }
});

test('old data is never shown as current: past its refresh time it asks for a fresh check, after expiry it is gone', () => {
  const at = iso => travel(child(), { way: 'drop', now: new Date(iso) }).legs[0]?.roads[0];
  assert.ok(at('2027-01-07T14:10:00Z').headline);
  assert.deepEqual(at('2027-01-07T14:16:00Z'), { recheck: 'A road advisory from road updates needs a fresh check before you leave.' });
  assert.ok(at('2027-01-07T14:01:00Z').recheck); // fetched but not yet verified
  assert.equal(at('2027-01-08T04:00:00Z'), undefined);
  assert.equal(at('2027-01-07T13:59:00Z'), undefined); // not issued yet
  // A later day cannot bring an expired advisory back.
  assert.equal(at('2027-01-20T10:00:00Z'), undefined);
});

test('a source that couldn\'t be read is named, and never read as clear roads', () => {
  const none = travel(child({}, { status: 'UNKNOWN', items: [], unavailable: ['district', 'roads'] }));
  assert.equal(none.unavailable, 'Couldn’t check district orders or road updates. That doesn’t mean the roads are clear.');
  // The school's own bus instructions still apply.
  assert.equal(none.legs.length, 2);
  assert.doesNotMatch(words(none).replace('That doesn’t mean the roads are clear.', ''), /clear|no (road )?(closures|disruptions)|open roads/i);
  assert.equal(travel(child({}, { unavailable: [] })).unavailable, null);
});

test('a denial from the plan hides the trip; only CHECK_BOTH_SOURCES is called a disagreement', () => {
  const conflict = travel(child({}, { status: 'CHECK_BOTH_SOURCES', showTravel: false, items: [road] }));
  assert.deepEqual(conflict.legs, []);
  assert.equal(conflict.conflict, true);
  assert.equal(conflict.note, 'An official order disagrees with the school. Contact the school before you plan the trip.');
  // showTravel false on its own withholds the trip, without claiming an official disagreement.
  const withheld = travel(child({}, { showTravel: false, items: [road] }));
  assert.deepEqual(withheld.legs, []);
  assert.equal(withheld.denied, true);
  assert.notEqual(withheld.conflict, true);
  assert.doesNotMatch(withheld.note, /official order|disagree/i);
});

test('nothing about the trip for a child not going in, and no road news from a plan that couldn\'t be checked', () => {
  for (const action of ['ONLINE', 'NO_CLASS', 'CHECK_SCHOOL']) assert.deepEqual(travel(child({ action })), { note: null, legs: [], unavailable: null });
  const stale = travel(child(), { stale: true });
  assert.deepEqual(stale.legs, []);
  assert.equal(stale.note, 'The plan couldn’t be checked again, so no road updates are shown.');
});

test('the roads on your way: typed freely, kept short, never more than eight', () => {
  assert.deepEqual(parseRoute(' Outer Ring Road,  ITO ;Vikas Marg\nITO '), ['Outer Ring Road', 'ITO', 'Vikas Marg']);
  assert.equal(parseRoute(Array.from({ length: 12 }, (_, i) => `Road ${i}`).join(',')).length, 8);
  for (const nothing of [undefined, null, '', ' , ;', 42]) assert.deepEqual(parseRoute(nothing), []);
});

// A route-level check in Delhi (#66), on records in the road source's own shape (#100's
// traffic.json). Fictional advisories on real road names, matched on the device only.
test('Delhi route: only the same road, named exactly and cited, is on your route; a shared word is only possible', () => {
  const delhi = (id, roadName) => ({ ...road, reference: id, road: roadName, headline: `Sample: diversion on ${roadName}.` });
  const items = [delhi('D-1', 'Mathura Road'), delhi('D-2', 'ITO'), delhi('D-3', 'Ring Road')];
  const route = parseRoute('Outer Ring Road, ITO, Vikas Marg');
  const roads = travel(child({}, { items }), { way: 'drop', route }).legs[0].roads;
  assert.deepEqual(roads.map(r => [r.headline.match(/diversion on (.+)\./)[1], r.onRoute]),
    [['ITO', 'yes'], ['Ring Road', 'maybe'], ['Mathura Road', 'no']]);
  // "Marg" shares a word with "Vikas Marg": possible at most, never "on your route".
  const marg = travel(child({}, { items: [delhi('D-6', 'Marg')] }), { way: 'drop', route: ['Vikas Marg'] });
  assert.equal(marg.legs[0].roads[0].onRoute, 'maybe');
  // An exact name from an advisory with no reference and no link is only possible too.
  const uncited = travel(child({}, { items: [{ ...delhi('x', 'Vikas Marg'), reference: undefined, url: undefined }] }), { way: 'drop', route: ['Vikas Marg'] });
  assert.equal(uncited.legs[0].roads[0].onRoute, 'maybe');
  // Never a partial word.
  const partial = travel(child({}, { items: [delhi('D-4', 'Ri'), delhi('D-5', 'Rohtak Road')] }), { way: 'drop', route: ['Ring Road'] });
  assert.deepEqual(partial.legs[0].roads.map(r => r.onRoute), ['no', 'no']);
  // With no route given, nothing is marked either way.
  assert.deepEqual(travel(child({}, { items })).legs[0].roads.map(r => r.onRoute), [null, null, null]);
});

// Once #100 is merged, the same rules hold on the contract's own three example replies.
const v2 = new URL('../contracts/v2/', import.meta.url);
test('the v2 example replies: advisory, conflict and unavailable', { skip: !existsSync(new URL('response.json', v2)) && 'contracts/v2 not on this branch yet' }, () => {
  const read = name => JSON.parse(readFileSync(new URL(name, v2), 'utf8'));
  const [first, second] = read('response.json').children;
  const ok = travel(first);
  assert.equal(ok.legs[0].roads[0].headline, first.advice.items[0].headline);
  assert.deepEqual(travel(second), { note: null, legs: [], unavailable: null }); // online: no trip
  assert.ok(travel(read('response-conflict.json').children[0]).note);
  const gone = travel(read('response-unavailable.json').children[0]);
  assert.match(gone.unavailable, /doesn’t mean the roads are clear/);
});
