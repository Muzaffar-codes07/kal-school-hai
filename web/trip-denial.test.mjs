// A trip the plan denies (#66, #110 review): with the bus chosen, a regular bus in the notices
// and a v2 reply that says CHECK_BOTH_SOURCES, the parent sees one warning and nothing else
// about the trip: no bus, no gate, no school times, no road advisory. Controls: the same child
// with travel allowed shows both ways, and an expired advisory still never shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pupils } from './family.js';
import { sample } from './sample.js';
import { describePrepare } from './prepare.js';
import { describeChild } from './view.js';

const after = JSON.parse(readFileSync(new URL('../contracts/responses/after.json', import.meta.url), 'utf8'));
const pupil = pupils.find(p => p.ref === 'K');
// A v1 regular-bus fact, as the notices state it.
const kabir = describeChild({ ...after.children.find(c => c.ref === 'K'), transport: { state: 'KNOWN', value: 'Buses run at regular timings', evidence: [] } }, pupil);
const day = '2027-01-08';
const morning = new Date('2027-01-08T08:00:00+05:30');
const advisory = direction => ({
  issuer: 'roads', kind: 'TRAFFIC', direction, road: 'Market Bridge', reference: `TRA-${direction}`,
  headline: `Market Bridge diversion (${direction}).`, url: 'https://roads.example.org/bridge',
  issuedAt: '2027-01-08T07:00:00+05:30', fetchedAt: '2027-01-08T07:04:00+05:30', verifiedAt: '2027-01-08T07:05:00+05:30',
  refreshBy: '2027-01-08T10:00:00+05:30', expiresAt: '2027-01-08T18:00:00+05:30',
});
const journey = [
  { direction: 'TO_SCHOOL', service: 'REGULAR', state: 'KNOWN', value: 'Morning bus as usual', evidence: ['e1'] },
  { direction: 'FROM_SCHOOL', service: 'REGULAR', state: 'KNOWN', value: 'Return bus as usual', evidence: ['e2'] },
];
const trip = advice => ({ action: 'GO_FOR_CLASS', journey, advice });
const prep = (advice, opts = {}) => describePrepare({ ...kabir, tone: 'go' }, sample.K,
  { day, way: 'bus', trip: trip(advice), now: morning, route: 'Market Bridge', ...opts });
const text = p => JSON.stringify([p.travel, p.trip]);

test('a conflicting v2 reply: one warning, and no bus, gate, school times or road advisory', () => {
  const p = prep({ status: 'CHECK_BOTH_SOURCES', showTravel: false, items: [advisory('TO_SCHOOL'), advisory('FROM_SCHOOL')], unavailable: [] });
  assert.deepEqual(p.travel, []); // no gate, no school times, no "Buses run at regular timings"
  assert.deepEqual(p.trip.legs, []);
  assert.equal(p.trip.denied, true);
  assert.match(p.trip.note, /official order disagrees/);
  assert.doesNotMatch(text(p), /regular timings|Morning bus|Return bus|Market Bridge|7:45/);
});

test('a reply that only withholds the trip hides it the same way, without claiming a disagreement', () => {
  const p = prep({ status: 'PARTIAL', showTravel: false, items: [advisory('TO_SCHOOL')], unavailable: [] });
  assert.deepEqual(p.travel, []);
  assert.deepEqual(p.trip.legs, []);
  assert.doesNotMatch(p.trip.note, /official order|disagree/i);
});

test('control: travel allowed shows both ways, each with its bus leg and its advisory', () => {
  const p = prep({ status: 'PARTIAL', showTravel: true, items: [advisory('TO_SCHOOL'), advisory('FROM_SCHOOL')], unavailable: [] });
  assert.deepEqual(p.trip.legs.map(l => [l.direction, l.bus.value, l.roads.length, l.roads[0].onRoute]),
    [['TO_SCHOOL', 'Morning bus as usual', 1, 'yes'], ['FROM_SCHOOL', 'Return bus as usual', 1, 'yes']]);
  assert.ok(p.travel.some(r => r.sample === true), 'the sample gate and times show, marked as sample');
});

test('control: an expired advisory never shows, even with travel allowed', () => {
  const expired = { ...advisory('TO_SCHOOL'), expiresAt: '2027-01-08T07:30:00+05:30' };
  const p = prep({ status: 'PARTIAL', showTravel: true, items: [expired], unavailable: [] });
  assert.ok(p.trip.legs.every(l => l.roads.length === 0));
});

test('the replay keeps its sample label on the sample advisory', async () => {
  const { sampleTravel } = await import('./sample.js');
  const p = describePrepare({ ...kabir, tone: 'go' }, sample.K, { day: '2026-01-21', way: 'drop', trip: { journey: [], advice: sampleTravel }, now: new Date('2026-01-21T08:00:00+05:30') });
  assert.equal(p.trip.legs[0].roads[0].sample, true);
});
