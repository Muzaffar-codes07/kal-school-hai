// "Before school" (#71, #74): what counts, what is kept, and what is marked as sample.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as copy from './copy.js';
import { pupils } from './family.js';
import { sample } from './sample.js';
import { clock12, describeDayPhase, describePrepare, describeWidgetTodo, relativeDay, schoolClock } from './prepare.js';
import { describeChild, describeWidget } from './view.js';

const after = JSON.parse(readFileSync(new URL('../contracts/responses/after.json', import.meta.url), 'utf8'));
const views = pupils.map(p => describeChild(after.children.find(c => c.ref === p.ref), p));
const [kabir, mira] = views;
const day = after.day;

test('clock12 reads 24-hour times as am/pm and refuses anything else', () => {
  assert.equal(clock12('07:45'), '7:45\u00a0am');
  assert.equal(clock12('13:30'), '1:30\u00a0pm');
  assert.equal(clock12('00:05'), '12:05\u00a0am');
  assert.equal(clock12('12:00'), '12:00\u00a0pm');
  for (const bad of ['7:45', '24:00', '12:60', '', null, undefined, 'noon']) assert.equal(clock12(bad), null);
});

test('a child going in gets the list to bring, and every item counts until ticked', () => {
  const prep = describePrepare(kabir, sample.K, { day });
  assert.equal(prep.lead, null);
  assert.deepEqual(prep.bring.map(i => i.text), sample.K.bring);
  assert.equal(prep.left, sample.K.bring.length);
  const ticks = { [prep.bring[0].id]: true, [prep.bring[1].id]: true };
  assert.equal(describePrepare(kabir, sample.K, { day, ticks }).left, sample.K.bring.length - 2);
});

test('a tick belongs to the child, the day and the words: changed words or another child start unticked', () => {
  const ticks = { [describePrepare(kabir, sample.K, { day }).bring[0].id]: true };
  const reworded = { ...sample.K, bring: [`${sample.K.bring[0]} (new)`, ...sample.K.bring.slice(1)] };
  assert.equal(describePrepare(kabir, reworded, { day, ticks }).bring[0].done, false);
  assert.equal(describePrepare(kabir, sample.K, { day: '2026-01-22', ticks }).bring[0].done, false);
  assert.equal(describePrepare(mira, sample.M, { day, ticks }).bring[0].done, false);
});

test('a hybrid day lists what to bring only "if she goes in", and never counts it as to do', () => {
  const prep = describePrepare(mira, sample.M, { day });
  assert.equal(prep.lead, 'Only if Mira goes in.');
  assert.equal(prep.bring.length, sample.M.bring.length);
  assert.equal(prep.left, 0);
});

test('a day to check with the school has nothing to bring yet', () => {
  const prep = describePrepare({ ...kabir, tone: 'check' }, sample.K, { day });
  assert.deepEqual(prep.bring, []);
  assert.equal(prep.lead, copy.prepare.bringCheck);
  assert.equal(prep.left, 0);
});

test('the parent’s reminders count until ticked, and anything malformed in storage is dropped', () => {
  const mine = [{ id: 'r1', text: 'Sign the diary', done: false }, { id: 'r2', text: 'Return library book', done: true }, null, { id: 3, text: 'x' }, { id: 'r4' }];
  const prep = describePrepare(mira, sample.M, { day, mine });
  assert.deepEqual(prep.reminders.map(r => r.text), ['Sign the diary', 'Return library book']);
  assert.equal(prep.left, 1);
  assert.deepEqual(describePrepare(mira, sample.M, { day, mine: 'junk' }).reminders, []);
});

test('getting there shows the sample times in words, and drops a time that does not read', () => {
  assert.deepEqual(describePrepare(kabir, sample.K, { day }).travel.map(r => `${r.label}: ${r.value}`),
    ['Gate closes: 7:45\u00a0am', 'School day: 7:50\u00a0am to 2:40\u00a0pm']);
  assert.deepEqual(describePrepare(kabir, { ...sample.K, times: { gate: 'soon', start: '07:50' } }, { day }).travel, []);
  assert.deepEqual(describePrepare(kabir, undefined, { day }).bring, []);
});

test('the widget lists up to 3 items, then an accurate "+N more" (#74)', () => {
  const list = (bring, mine = [], ticks = {}) => describeWidgetTodo(describePrepare(kabir, { ...sample.K, bring }, { day, ticks, mine }));
  const items = n => Array.from({ length: n }, (_, i) => `Item ${i + 1}`);
  assert.equal(list([]), null);
  assert.deepEqual(list(items(1)), { count: 1, heading: '1 to do before school', school: ['Item 1'], yours: null, more: null });
  assert.deepEqual(list(items(3)).school, items(3));
  assert.equal(list(items(3)).more, null);
  const four = list(items(4));
  assert.deepEqual(four.school, items(3));
  assert.equal(four.more, '+1 more');
  assert.equal(list(items(7)).more, '+4 more');
  // A ticked item leaves the list, and the count with it.
  const ticked = list(items(4), [], { [`K|${day}|Item 1`]: true });
  assert.deepEqual(ticked.school, ['Item 2', 'Item 3', 'Item 4']);
  assert.equal(ticked.count, 3);
  assert.equal(ticked.more, null);
});

test('the parent\'s own reminders show on the widget as a count, never their text (#74)', () => {
  const mine = [{ id: 'r1', text: 'Call Mrs Rao about the bus' }, { id: 'r2', text: 'Inhaler in the side pocket' }];
  const list = describeWidgetTodo(describePrepare(kabir, sample.K, { day, mine }));
  assert.equal(list.count, sample.K.bring.length + 2);
  assert.equal(list.yours, '2 of your reminders');
  assert.equal(list.school.length, 2); // 2 school lines + the reminders line = 3 lines
  assert.equal(list.more, `+${sample.K.bring.length - 2} more`);
  assert.ok(!JSON.stringify(list).includes('Mrs Rao') && !JSON.stringify(list).includes('Inhaler'));
  assert.equal(describeWidgetTodo(describePrepare(kabir, { bring: [] }, { day, mine: mine.slice(0, 1) })).yours, 'Your reminder');
});

test('a hybrid or unsettled day lists nothing to bring on the widget, and the widget carries each child\'s own list', () => {
  assert.equal(describeWidgetTodo(describePrepare(mira, sample.M, { day })), null);
  const lists = { K: describeWidgetTodo(describePrepare(kabir, sample.K, { day })), M: null };
  const widget = describeWidget(after, views, {}, lists);
  assert.equal(widget.day, day);
  assert.equal(widget.children[0].todo.count, sample.K.bring.length);
  assert.equal(widget.children[1].todo, null);
  // Ticking Kabir's item never touches Mira's: tick ids carry the child.
  const id = describePrepare(kabir, sample.K, { day }).bring[0].id;
  assert.ok(id.startsWith('K|'));
  assert.ok(describePrepare(mira, { ...sample.M, bring: sample.K.bring }, { day, ticks: { [id]: true } }).bring.every(i => !i.done));
});

test('the sample file says it is sample data', () => {
  const text = readFileSync(new URL('./sample.js', import.meta.url), 'utf8');
  assert.match(text, /SAMPLE DATA\. Not from the school/);
  assert.match(copy.prepare.sampleNote, /not from the school’s notices/);
});

test('day phase follows the school clock on the plan day only, and never claims more than the schedule (#73)', () => {
  const at = t => new Date(`${day}T${t}:00+05:30`);
  const phase = (view, t, d = day) => describeDayPhase(view, sample[view.ref], d, at(t))?.phase ?? null;
  assert.equal(phase(kabir, '07:49'), 'before');
  assert.equal(phase(kabir, '07:50'), 'during');
  assert.equal(phase(kabir, '14:39'), 'during');
  assert.equal(phase(kabir, '14:40'), 'after');
  // Two children, different end times.
  assert.equal(phase(mira, '14:00'), 'after');
  assert.equal(phase(kabir, '14:00'), 'during');
  // Any other day, an open day, or no times: nothing.
  assert.equal(phase(kabir, '09:00', '2026-01-22'), null);
  assert.equal(describeDayPhase({ ...kabir, tone: 'check' }, sample.K, day, at('09:00')), null);
  assert.equal(describeDayPhase(kabir, { times: {} }, day, at('09:00')), null);
  assert.equal(describeDayPhase(kabir, sample.K, day, new Date('nope')), null);
  // The school's date, not UTC's: 01:30 on 21 Jan in Delhi is still 20 Jan in UTC.
  assert.deepEqual(schoolClock(new Date('2026-01-20T20:00:00Z')), { date: '2026-01-21', time: '01:30' });
  for (const t of ['07:00', '10:00', '16:00']) {
    assert.doesNotMatch(describeDayPhase(kabir, sample.K, day, at(t)).text, /dismiss|arriv|home|safe|is at/i);
  }
  assert.equal(describeDayPhase(kabir, sample.K, day, at('16:00')).text, 'Scheduled end 2:40\u00a0pm · time passed');
});

test('the replay day is in the past, so the real clock never shows a phase', () => {
  assert.equal(describeDayPhase(kabir, sample.K, day, new Date()), null);
});

test('a changed requirement loses its tick; an unchanged one keeps it (#74)', () => {
  const first = describePrepare(kabir, { ...sample.K, bring: ['Winter uniform', 'RFID card'] }, { day });
  const ticks = Object.fromEntries(first.bring.map(i => [i.id, true]));
  const next = describePrepare(kabir, { ...sample.K, bring: ['Summer uniform', 'RFID card'] }, { day, ticks });
  assert.deepEqual(next.bring.map(i => i.done), [false, true]);
  // A tick belongs to the school date it was made for.
  assert.ok(describePrepare(kabir, { ...sample.K, bring: ['RFID card'] }, { day: '2026-01-22', ticks }).bring.every(i => !i.done));
});

test('"Today" and "Tomorrow" only for exactly that date in school time (#59)', () => {
  const at = iso => new Date(iso);
  assert.equal(relativeDay('2026-01-21', at('2026-01-21T08:00:00+05:30')), 'Today');
  assert.equal(relativeDay('2026-01-21', at('2026-01-20T21:00:00+05:30')), 'Tomorrow');
  // After school on Friday the next school day is Monday: never "Tomorrow".
  assert.equal(relativeDay('2026-01-19', at('2026-01-16T16:00:00+05:30')), null);
  // Midnight in Delhi, not UTC: 00:30 on the 21st there is still the 20th in UTC.
  assert.equal(relativeDay('2026-01-21', at('2026-01-20T19:00:00Z')), 'Today');
  assert.equal(relativeDay('2026-01-21', at('2026-01-20T18:29:00Z')), 'Tomorrow');
  assert.equal(relativeDay('2026-01-21', at('2026-01-22T00:00:00+05:30')), null);
  assert.equal(relativeDay('2026-01-21', new Date()), null); // the replay day is in the past
  assert.equal(relativeDay('nope', new Date()), null);
});

// ---- #73: the widget follows each child's school day, and never more than the schedule ----
test('corrections, weekends, closures and disputes: the phase follows the latest facts or stays silent (#73)', () => {
  const at = (t, d = day) => new Date(`${d}T${t}:00+05:30`);
  const withTimes = (start, end) => ({ ...sample.K, times: { start, end } });
  // An early correction (later start, published before school): the new start time counts.
  assert.equal(describeDayPhase(kabir, withTimes('08:30', '14:40'), day, at('08:00')).text, 'Before school · starts 8:30\u00a0am');
  // A late correction (dismissal extended after the scheduled end): back to the school day.
  assert.equal(describeDayPhase(kabir, sample.K, day, at('14:50')).phase, 'after');
  assert.equal(describeDayPhase(kabir, withTimes('07:50', '15:30'), day, at('14:50')).text, 'School day · scheduled to end 3:30\u00a0pm');
  // A weekend: the plan is for Wednesday, so Saturday shows no phase.
  assert.equal(describeDayPhase(kabir, sample.K, day, at('10:00', '2026-01-24')), null);
  // No known next school day: after the end the line names no next day.
  assert.doesNotMatch(describeDayPhase(kabir, sample.K, day, at('18:00')).text, /next|tomorrow|monday|thursday/i);
  // A published closure, or notices that disagree: no phase at all.
  assert.equal(describeDayPhase({ ...kabir, closed: true }, sample.K, day, at('09:00')), null);
  const disputed = { ...kabir, facts: kabir.facts.map(f => (f.key === 'lessons' ? { ...f, state: 'disputed' } : f)) };
  assert.equal(describeDayPhase(disputed, sample.K, day, at('09:00')), null);
  // An unknown start time: nothing inferred.
  assert.equal(describeDayPhase(kabir, { times: { end: '14:40' } }, day, at('09:00')), null);
});

// ---- Getting there, phase 1 (#66): the parent's usual way, and the bus only as the notice states ----
const withTransport = (view, value) => {
  const child = { ...after.children.find(c => c.ref === view.ref), transport: value ? { state: 'KNOWN', value, evidence: [] } : { state: 'UNKNOWN', value: null, evidence: [] } };
  return describeChild(child, pupils.find(p => p.ref === view.ref));
};

test('no bus is assumed: bus news shows only for a child who takes the school bus', () => {
  for (const way of [null, 'walk', 'drop', 'public', 'junk', undefined]) {
    const prep = describePrepare(kabir, sample.K, { day, way });
    assert.equal(prep.travel.some(r => r.label === 'School bus'), false, String(way));
    assert.ok(prep.travel.every(r => r.sample === true), 'the times are sample, and say so');
  }
  assert.equal(describePrepare(kabir, sample.K, { day, way: 'junk' }).way, null);
  const bus = describePrepare(kabir, sample.K, { day, way: 'bus' }).travel.at(-1);
  assert.deepEqual(bus, { label: 'School bus', value: 'Buses run at regular timings', note: 'No exact pickup time in the notice', from: 'As the notice states' });
});

test('the bus says only what the notices state, never a pickup time of ours', () => {
  const off = describePrepare(withTransport(kabir, 'SUSPENDED'), sample.K, { day, way: 'bus' }).travel.at(-1);
  assert.equal(off.value, 'Buses are not running');
  assert.equal(off.note, null);
  const unknown = describePrepare(withTransport(kabir, null), sample.K, { day, way: 'bus' }).travel.at(-1);
  assert.deepEqual(unknown, { label: 'School bus', value: 'The notices don’t say. Ask the school office.' });
  for (const row of [off, unknown]) assert.doesNotMatch(JSON.stringify(row), /\d{1,2}:\d{2}/);
});

test('nothing about getting there on a day no child goes in; a hybrid day keeps it', () => {
  const home = describePrepare({ ...kabir, tone: 'check' }, sample.K, { day, way: 'bus' });
  assert.equal(home.getting, false);
  assert.deepEqual(home.travel, []);
  assert.equal(describePrepare(mira, sample.M, { day, way: 'bus' }).getting, true);
  assert.equal(describePrepare(mira, sample.M, { day, way: 'bus' }).travel.at(-1).value, 'Buses run at regular timings');
});
