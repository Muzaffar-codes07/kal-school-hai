// Area heads-ups (#67, #70, #66): run with `node --test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as copy from './copy.js';
import { pupils } from './family.js';
import { describeChild } from './view.js';
import { sampleAdvice } from './sample.js';
import { MAX_ITEMS, describeAdvice, hiddenToday } from './advice.js';

const after = JSON.parse(readFileSync(new URL('../contracts/responses/after.json', import.meta.url), 'utf8'));
const views = pupils.map(p => describeChild(after.children.find(c => c.ref === p.ref), p));
const day = after.day; // 2026-01-21
const at = time => new Date(`${day}T${time}:00+05:30`);
const replayNow = new Date('2026-12-20T07:00:00+05:30'); // the real clock, long after the replay day
const alert = (id, reason, extra = {}) => ({ id, reason, issuer: 'weatherService', at: '07:00', until: '11:00', ...extra });
const order = alert('order', 'schoolsClosed', { issuer: 'districtAdmin' });
const nobodyGoes = views.map(v => ({ ...v, tone: 'check' }));

test('every heads-up names its source, its time and until when it holds', () => {
  const advice = describeAdvice(sampleAdvice, views, { day, now: replayNow });
  assert.deepEqual(advice.items.map(i => i.id), ['fog', 'cold', 'road']);
  for (const item of advice.items) {
    assert.match(item.source, /^(weather service|traffic police), \d{1,2}:\d{2}\u00a0(am|pm)$/);
    assert.match(item.until, /^until \d{1,2}:\d{2}\u00a0(am|pm)$/);
    assert.ok(item.lines.length > 0);
  }
  assert.equal(advice.items[0].source, 'weather service, 7:10\u00a0am');
  // No source, no time, no expiry, an expiry before its time, or an unknown code: not shown.
  const bad = [
    alert('a', 'fog', { issuer: 'someone' }), alert('b', 'fog', { at: '7am' }), alert('c', 'fog', { until: undefined }),
    alert('d', 'fog', { until: '06:00' }), alert('e', 'hailstorm'), null, 'fog',
  ];
  assert.deepEqual(describeAdvice(bad, views, { day, now: replayNow }).items, []);
});

test('what to carry or wear follows only an issuer’s own warning, never a number of ours', () => {
  // A raw reading with no warning code suggests nothing.
  assert.deepEqual(describeAdvice([{ id: 't', temperature: 4, issuer: 'weatherService', at: '07:00', until: '11:00' }], views, { day, now: replayNow }).items, []);
  const air = describeAdvice([alert('air', 'air', { issuer: 'airBoard' })], views, { day, now: replayNow }).items[0];
  assert.doesNotMatch(air.lines.join(' '), /mask/i, 'a mask only when the advisory itself asks for one');
  const mask = describeAdvice([alert('air', 'air', { issuer: 'airBoard', advises: 'mask' })], views, { day, now: replayNow }).items[0];
  assert.deepEqual(mask.lines, ['The advisory asks for a mask outdoors.']);
  for (const topic of Object.values(copy.advice.topics)) {
    assert.doesNotMatch(`${topic.title} ${topic.action ?? ''} ${topic.mask ?? ''}`, /\d+\s*(°|deg|AQI|µg|ug|mm)/i);
  }
});

test('a delay figure appears only from a source that gives one', () => {
  const road = alert('road', 'roadClosed', { issuer: 'trafficPolice' });
  assert.deepEqual(describeAdvice([road], views, { day, now: replayNow }).items[0].lines, ['Check another way before you leave.']);
  const slow = describeAdvice([{ ...road, delay: 20 }], views, { day, now: replayNow }).items[0];
  assert.equal(slow.lines[0], 'Delays of about 20 min reported.');
  assert.equal(slow.source, 'traffic police, 7:00\u00a0am');
  assert.equal(describeAdvice([{ ...road, delay: 20, issuer: undefined }], views, { day, now: replayNow }).items.length, 0);
  assert.equal(describeAdvice([{ ...road, delay: '20' }], views, { day, now: replayNow }).items[0].lines.length, 1);
});

test('at most three, and a conflicting official order always shows, first', () => {
  const many = ['fog', 'cold', 'rain', 'air'].map(r => alert(r, r));
  const four = describeAdvice(many, views, { day, now: replayNow });
  assert.equal(four.items.length, MAX_ITEMS);
  assert.deepEqual(four.more.map(i => i.id), ['air']);
  const withOrder = describeAdvice([...many, order], views, { day, now: replayNow });
  assert.equal(withOrder.items[0].id, 'order');
  assert.equal(withOrder.items[0].conflict, true);
  assert.equal(withOrder.items[0].lines[0], 'The school’s answer for Kabir and Mira says otherwise. Ask the school before you go.');
  // Even after the parent hid everything else, and even if the order's id is in the hidden list.
  const hiddenAll = describeAdvice([...many, order], views, { day, now: replayNow, hidden: ['fog', 'cold', 'rain', 'air', 'order'] });
  assert.deepEqual(hiddenAll.items.map(i => i.id), ['order']);
  assert.equal(hiddenAll.hidden, 5);
});

test('advice that doesn’t fit the plan is hidden; the school’s own answer is never changed', () => {
  // Nobody goes in: nothing about the trip or the campus.
  assert.deepEqual(describeAdvice(sampleAdvice, nobodyGoes, { day, now: replayNow }).items, []);
  // An order that agrees with the school is not a conflict.
  const agrees = describeAdvice([order], nobodyGoes, { day, now: replayNow }).items[0];
  assert.equal(agrees.conflict, false);
  // Another day's alert, or a plan that couldn't be checked again: nothing.
  assert.deepEqual(describeAdvice([alert('x', 'fog', { date: '2026-01-22' })], views, { day, now: replayNow }).items, []);
  assert.equal(describeAdvice(sampleAdvice, views, { day, now: replayNow, stale: true }), null);
  // The views are read, never written.
  const before = JSON.stringify(views);
  describeAdvice([...sampleAdvice, order], views, { day, now: replayNow });
  assert.equal(JSON.stringify(views), before);
});

test('an expired heads-up goes on the day itself; a replay day keeps them as they stood', () => {
  const ids = now => describeAdvice(sampleAdvice, views, { day, now }).items.map(i => i.id);
  assert.deepEqual(ids(at('08:00')), ['fog', 'cold', 'road']);
  assert.deepEqual(ids(at('10:00')), ['cold', 'road'], 'fog holds until 10:00 am');
  assert.deepEqual(ids(at('18:30')), []);
  assert.deepEqual(ids(new Date('2026-01-20T20:00:00+05:30')), ['fog', 'cold', 'road'], 'the evening before');
  assert.deepEqual(ids(replayNow), ['fog', 'cold', 'road']);
});

test('hiding lasts for the rest of that day only', () => {
  const stored = { date: day, ids: ['fog', 7, 'road'] };
  assert.deepEqual(hiddenToday(stored, at('09:00')), ['fog', 'road']);
  assert.deepEqual(hiddenToday(stored, at('23:59')), ['fog', 'road']);
  assert.deepEqual(hiddenToday(stored, new Date('2026-01-22T00:00:00+05:30')), []);
  assert.deepEqual(hiddenToday(null, at('09:00')), []);
  assert.deepEqual(hiddenToday({ date: day, ids: 'fog' }, at('09:00')), []);
  const shown = describeAdvice(sampleAdvice, views, { day, now: at('08:00'), hidden: hiddenToday(stored, at('09:00')) });
  assert.deepEqual(shown.items.map(i => i.id), ['cold']);
  assert.equal(shown.hidden, 2);
});
