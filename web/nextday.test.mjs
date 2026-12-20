// After school, the next school day (#99).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pupils } from './family.js';
import { sample } from './sample.js';
import { describeChild } from './view.js';
import { describeNextDay, nextSchoolDay } from './nextday.js';

const plan = JSON.parse(readFileSync(new URL('../contracts/responses/after.json', import.meta.url), 'utf8'));
const views = pupils.map(p => describeChild(plan.children.find(c => c.ref === p.ref), p));
const nb = s => s.replace(/\u00a0/g, ' ');

test('the next school day skips the weekend', () => {
  assert.equal(nextSchoolDay('2026-01-21'), '2026-01-22'); // Wed -> Thu
  assert.equal(nextSchoolDay('2026-01-23'), '2026-01-26'); // Fri -> Mon
  assert.equal(nextSchoolDay('2026-01-24'), '2026-01-26'); // Sat -> Mon
  assert.equal(nextSchoolDay('nope'), null);
});

test('after school: the date, that the answer isn\'t out yet, and what the notices say for that child only', () => {
  const [k, m] = views;
  const kabir = describeNextDay(plan, views, k, sample.K);
  assert.equal(nb(kabir.heading), 'Next school day · Thu, 22 Jan');
  assert.equal(kabir.answer, 'the school’s plan for that day isn’t out yet');
  assert.ok(kabir.notes.some(n => /Unit test moved to Thu,\s22\sJan/.test(n)));
  const mira = describeNextDay(plan, views, m, sample.M);
  assert.deepEqual(mira.notes, []); // Kabir's test is never shown on Mira's row
  // Never an answer for a day the school hasn't published.
  for (const r of [kabir, mira]) assert.doesNotMatch(JSON.stringify(r), /Goes in|Hybrid day|Stays home/);
});

test('its to-do list is what to bring if the child goes in, with the parent\'s own reminders, ticked for that day', () => {
  const [k] = views;
  const fresh = describeNextDay(plan, views, k, sample.K);
  assert.equal(fresh.todo.heading, `${sample.K.bring.length} to bring if Kabir goes in`);
  // A tick made for today doesn't carry over to the next day.
  const today = Object.fromEntries(sample.K.bring.map(text => [`K|${plan.day}|${text}`, true]));
  assert.equal(describeNextDay(plan, views, k, sample.K, { ticks: today }).todo.count, sample.K.bring.length);
  const next = Object.fromEntries(sample.K.bring.map(text => [`K|2026-01-22|${text}`, true]));
  assert.equal(describeNextDay(plan, views, k, sample.K, { ticks: next }).todo, null);
});
