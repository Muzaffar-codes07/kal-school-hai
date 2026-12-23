import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plan as resolve } from '../src/domain/plan.mjs';
import { request } from './family.js';
import { nextPreparation } from './nextday.js';
import { dateRequest, checkedDate } from './outlook.js';

const read = file => JSON.parse(readFileSync(new URL('../contracts/' + file + '.json', import.meta.url)));
const plan = read('responses/after');
const snapshot = {
  schoolId: plan.schoolId, revision: plan.revision, evidence: read('evidence'),
  clauses: ['S18', 'S20'].flatMap(id => read('notices/' + id).clauses.map(c => ({ ...c, approved: true }))),
};
const forDate = day => {
  const query = dateRequest(request, day);
  return checkedDate(resolve(snapshot, { schoolId: plan.schoolId, ...query }), query, plan);
};
const tomorrow = '2026-01-22';

test('next preparation uses dated lessons and the right sibling’s moved test', async () => {
  const k = await nextPreparation(plan, 'K', forDate);
  const m = await nextPreparation(plan, 'M', forDate);
  assert.match(k, /22\sJan · On campus lessons · Test moved here, confirm time and venue · Check the class timetable/);
  assert.match(m, /22\sJan · Hybrid lessons · Check the class timetable/);
  assert.doesNotMatch(m, /test|uniform|tiffin/i);
});

test('unsupported weekend stops the search, with no assumption about Monday', async () => {
  const dates = [];
  const result = await nextPreparation({ ...plan, day: '2026-01-23' }, 'K', day => { dates.push(day); });
  assert.deepEqual(dates, ['2026-01-24']);
  assert.match(result, /Sat,\s24\sJan · School day unknown/);
});

test('a revision mismatch or missing response retains only the existing test evidence', async () => {
  for (const read of [() => null, day => checkedDate({ ...forDate(day), revision: 3 }, dateRequest(request, day), plan)]) {
    const k = await nextPreparation(plan, 'K', read);
    assert.match(k, /unknown · Test moved/);
    assert.doesNotMatch(k, /lessons|Prepare/);
    assert.doesNotMatch(await nextPreparation(plan, 'M', read), /Test moved/);
  }
});

test('skip a cited holiday only for that child, include only required campus items', async () => {
  const tomorrowPlan = forDate(tomorrow);
  const m = tomorrowPlan.children.find(c => c.ref === 'M');
  m.action = 'NO_CLASS';
  m.lessons.value = 'HOLIDAY';
  const campus = { ...read('v2/response').children[0], ref: 'M' };
  const run = () => nextPreparation(plan, 'M', day => day === tomorrow ? tomorrowPlan : { day, children: [campus] });
  const result = await run();
  assert.match(result, /22\sJan · No class \/ Fri,\s23\sJan · On campus lessons .*Prepare Winter uniform/);
  assert.doesNotMatch(result, /Extra snack|Science model|Display cards/);
  campus.action = 'HYBRID';
  campus.lessons.value = 'HYBRID';
  assert.match(await run(), /If attending campus, prepare Winter uniform/);
  campus.advice.status = 'CHECK_BOTH_SOURCES';
  assert.match(await run(), /Conflicting notices · Check with school$/);
  m.lessons.evidence = [];
  assert.doesNotMatch(await run(), /23\sJan|No class/);
});
