import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plan as resolveDay } from '../src/domain/plan.mjs';
import { describeChild } from './view.js';
import { pupils, request } from './family.js';
import { sampleNoticeIndex } from './sample.js';
import { checkedDate, dateRequest, emptyOutlook, replayOutlook, weekdayOutlook } from './outlook.js';

const read = path => JSON.parse(readFileSync(new URL('../contracts/' + path, import.meta.url)));
const plan = read('responses/after.json');
const views = pupils.map(p => describeChild(plan.children.find(c => c.ref === p.ref), p));
const snapshot = {
  schoolId: plan.schoolId, revision: plan.revision, evidence: read('evidence.json'),
  clauses: ['S18', 'S20'].flatMap(id => read('notices/' + id + '.json').clauses.map(c => ({ ...c, approved: true }))),
};
const tomorrow = '2026-01-22';
const resolve = day => resolveDay(snapshot, { schoolId: plan.schoolId, ...dateRequest(request, day) });
const forecast = (day, result) => replayOutlook(plan, views, pupils, day, sampleNoticeIndex, result);

test('selecting a date keeps the original test date but never assumes daily lessons', () => {
  const query = dateRequest(request, tomorrow);
  assert.equal(query.children[0].exam.originalDate, plan.day);
  assert.ok(query.children.every(c => c.lessonScheduled === 'UNKNOWN' && !('name' in c)));
  assert.equal(request.children[0].lessonScheduled, 'YES');
  assert.throws(() => checkedDate(plan, query, plan));
  assert.throws(() => checkedDate({ ...resolve(tomorrow), revision: 1 }, query, plan));
  assert.equal(checkedDate(resolve(tomorrow), query, plan).day, tomorrow);
});

test('the older hybrid notice applies on the 19th, the newer grade scopes apply on the 22nd', () => {
  const earlier = '2026-01-19';
  assert.deepEqual(forecast(earlier, resolve(earlier)).map(e => e.label), ['Hybrid lessons','Hybrid lessons']);
  const items = forecast(tomorrow, resolve(tomorrow));
  assert.deepEqual(items.filter(e => e.fact.key === 'lessons').map(e => e.title),
    ['Kabir · On campus lessons', 'Mira · Hybrid lessons']);
  assert.deepEqual(items.filter(e => e.fact.key === 'exam').map(e => e.ref), ['K']);
  assert.ok(items.every(e => e.fact.evidence.length));
  const blocked = resolve(tomorrow);
  blocked.children[0].advice = { status: 'CHECK_BOTH_SOURCES', showTravel: false };
  assert.deepEqual(forecast(tomorrow, blocked).filter(e => e.ref === 'K').map(e => e.label), ['Check with school']);
});

test('a missing date fixture keeps matching citations in scope and labels short projections', () => {
  assert.ok(forecast(tomorrow).every(e => e.basis.startsWith('Lesson mode by notice')));
  const friday = forecast('2026-01-23');
  assert.equal(friday.length, 2);
  assert.ok(friday.every(e => e.basis === 'Forecast · unconfirmed' && e.fact.key === 'lessons'));
  for (const date of ['2026-01-24', '2026-01-25', '2026-01-26', '2026-02-01']) assert.deepEqual(forecast(date), []);
  assert.match(emptyOutlook({ iso: '2026-01-24' }), /Weekend/);
  const closed = views.map(view => ({ ...view, closed: true }));
  assert.deepEqual(replayOutlook(plan, closed, pupils, tomorrow, sampleNoticeIndex), []);
});

test('a local forecast needs matching previous weekdays, no counterexample and a short horizon', () => {
  const rows = { '2026-01-15':'open', '2026-01-08':'delayed' };
  const read = date => rows[date];
  assert.match(weekdayOutlook(plan.day, tomorrow, read), /Thursday/);
  assert.equal(weekdayOutlook(plan.day, '2026-01-29', read), null);
  assert.equal(weekdayOutlook(plan.day, '2026-01-23', read), null);
  rows['2026-01-01'] = 'closed';
  assert.equal(weekdayOutlook(plan.day, tomorrow, read), null);
});
