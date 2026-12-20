import test from 'node:test';
import assert from 'node:assert/strict';
import { describeDayStatus } from './status.js';
const day = '2026-01-21';
const child = { ref: 'K', times: { end: '14:40', source: 'School timetable' } };
const plan = { day, children: [child, { ref: 'M', times: { end: '13:30', source: 'School timetable' } }] };
const at = time => `${day}T${time}:00+05:30`;
const result = (time, events = [], extra = {}, pupil = child) => describeDayStatus(pupil, plan, { now: new Date(at(time)), events, ...extra });
const event = (kind, time, status, extra = {}) => ({ ref: 'K', kind, status, at: at(time), source: 'School office', ...extra });

test('before school, start and midday never infer attendance from the timetable', () => {
  for (const time of ['06:00', '07:50', '12:00']) assert.equal(result(time).key, 'unknown');
});
test('explicit dated attendance observations identify only that child and source', () => {
  const travel = event('attendance', '07:10', 'onTheWay');
  const arrival = event('attendance', '07:50', 'inSchool');
  assert.equal(result('07:20', [travel, arrival]).key, 'onTheWay');
  assert.equal(result('12:00', [travel, arrival]).key, 'inSchool');
  assert.equal(result('12:00', [arrival], {}, { ref: 'M' }).key, 'unknown');
  assert.equal(result('12:00', [arrival]).at, at('07:50'));
});
test('bus delay needs its own positive figure and source', () => {
  const bus = event('bus', '08:00', undefined, { delay: 15 });
  assert.equal(result('08:01', [bus]).label, 'Bus reported delayed by 15 minutes');
  for (const delay of [undefined, 0, -1, '15']) assert.equal(result('08:01', [{ ...bus, delay }]).key, 'unknown');
  assert.equal(result('08:01', [{ ...bus, source: '' }]).key, 'unknown');
});
test('parent absence is an attributed report, not an inference', () => {
  const absent = event('absent', '06:30', undefined, { ref: 'M', source: 'Parent' });
  assert.equal(result('12:00', [absent], {}, { ref: 'M' }).key, 'absent');
  assert.equal(result('12:00', [absent]).key, 'unknown');
});
test('early dismissal and school over require explicit confirmation and hand off', () => {
  for (const key of ['sentHomeEarly', 'schoolOver']) {
    const r = result('13:00', [event('dismissal', '12:30', key)]);
    assert.equal(r.key, key); assert.equal(r.next, true);
  }
  assert.equal(result('13:00', [event('dismissal', '12:30')]).key, 'unknown');
});
test('scheduled end boundaries and siblings keep their different hours', () => {
  assert.equal(result('14:39').key, 'unknown');
  assert.equal(result('14:40').key, 'scheduledEnd');
  assert.equal(result('15:00').next, false);
  assert.equal(result('13:30', [], {}, { ref: 'M' }).key, 'scheduledEnd');
  assert.equal(result('13:30').key, 'unknown');
});
test('stale, missing source, undated, future and other-day reports stay unknown', () => {
  const e = event('attendance', '09:00', 'inSchool');
  assert.equal(result('12:00', [e], { stale: true }).key, 'unknown');
  for (const change of [{ source: null }, { at: '09:00' }, { at: at('13:00') }, { at: '2026-01-20T09:00:00+05:30' }]) assert.equal(result('12:00', [{ ...e, ...change }]).key, 'unknown');
  assert.equal(describeDayStatus({ ref: 'K' }, { day, children: [{ ref: 'K', times: { end: '14:40' } }] }, { now: new Date(at('15:00')) }).key, 'unknown');
  assert.equal(result('15:00', [], { now: new Date('2026-01-22T09:00:00+05:30') }).key, 'unknown');
});
test('equally timed reports that disagree stay disputed independently of input order', () => {
  const events = [event('attendance', '09:00', 'inSchool'), event('absent', '09:00')];
  assert.equal(result('12:00', events).key, 'unknown');
  assert.deepEqual(result('12:00', events), result('12:00', events.reverse()));
});

test('the replay follows IST across midnight and ignores invalid or off-day overrides', async () => {
  const { replayClock } = await import('./status.js');
  const now = new Date('2026-12-19T19:03:00Z');
  assert.equal(+replayClock(day, now), Date.parse(at('00:33')));
  assert.equal(+replayClock(day, now, '2026-01-21T09:00'), Date.parse(at('09:00')));
  for (const invalid of ['2026-01-21T25:61', '2026-01-22T10:00', false]) {
    assert.equal(+replayClock(day, now, invalid), Date.parse(at('00:33')));
  }
});
