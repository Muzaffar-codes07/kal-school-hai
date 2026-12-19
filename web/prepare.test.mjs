// "Before school" (#71, #74): what counts, what is kept, and what is marked as sample.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as copy from './copy.js';
import { pupils } from './family.js';
import { sample } from './sample.js';
import { clock12, describePrepare } from './prepare.js';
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

test('the widget shows only a count of what is left, never the items (#74)', () => {
  const widget = describeWidget(after, views, {}, { K: 4, M: 0 });
  assert.equal(widget.children[0].todo, '4 to do before school');
  assert.equal(widget.children[1].todo, null);
  assert.ok(!JSON.stringify(widget).includes(sample.K.bring[0]));
});

test('the sample file says it is sample data', () => {
  const text = readFileSync(new URL('./sample.js', import.meta.url), 'utf8');
  assert.match(text, /SAMPLE DATA\. Not from the school/);
  assert.match(copy.prepare.sampleNote, /not from the school’s notices/);
});
