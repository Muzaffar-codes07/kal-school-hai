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

test('the next weekday skips the weekend, and is only a date to look at', () => {
  assert.equal(nextSchoolDay('2026-01-21'), '2026-01-22'); // Wed -> Thu
  assert.equal(nextSchoolDay('2026-01-23'), '2026-01-26'); // Fri -> Mon, Republic Day: never called a school day
  assert.equal(nextSchoolDay('2026-01-24'), '2026-01-26'); // Sat -> Mon
  assert.equal(nextSchoolDay('nope'), null);
});

test('after school: the weekday, not confirmed as a school day, and what the notices say for that child only', () => {
  const [k, m] = views;
  const kabir = describeNextDay(plan, views, k);
  assert.equal(nb(kabir.heading), 'Next weekday · Thu, 22 Jan');
  assert.equal(kabir.answer, 'not confirmed as a school day, and the school’s plan for it isn’t out yet');
  assert.ok(kabir.notes.some(n => /Unit test moved to Thu,\s22\sJan/.test(n)));
  const mira = describeNextDay(plan, views, m);
  assert.deepEqual(mira.notes, []); // Kabir's test is never shown on Mira's row
  assert.doesNotMatch(JSON.stringify(mira), /Unit test/);
  for (const r of [kabir, mira]) {
    assert.doesNotMatch(JSON.stringify(r), /Goes in|Hybrid day|Stays home|school day ·/);
    assert.equal(r.todo, undefined); // nothing to bring is guessed for a day with no plan
  }
});

test('before a holiday weekend: the Monday is a weekday to check, never a school day', () => {
  const friday = { ...plan, day: '2026-01-23' };
  const r = describeNextDay(friday, views, views[0]);
  assert.equal(r.iso, '2026-01-26');
  assert.equal(nb(r.heading), 'Next weekday · Mon, 26 Jan');
  assert.match(r.answer, /not confirmed as a school day/);
});
