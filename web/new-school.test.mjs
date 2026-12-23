// First-screen wording for a new, fictional school (#71), end to end: fictional notices go through
// the real resolver (src/domain), and the parent's card must say exactly the expected answer.
// The expected answers below were written before running anything. Includes adjacent-grade and
// other-campus negative controls. Reports wrong confident answers and unsupported cases.
import test from 'node:test';
import assert from 'node:assert/strict';
import { plan } from '../src/domain/plan.mjs';
import { describeChild } from './view.js';
import { schoolAnswer } from './home.js';
import { dayState } from './day.js';

const schoolId = 'sample-valley'; // fictional
const clause = (id, topic, value, grades, extra = {}) => ({
  id, schoolId, issuer: schoolId, series: 'winter', issued: '2027-01-05', from: '2027-01-06', through: '2027-01-07',
  topic, value, grades, page: 1, anchor: 'Sample paragraph', approved: true, ...extra,
});
const clauses = [
  clause('V1-junior', 'lessons', 'HYBRID', [1, 2, 3, 4, 5]),
  clause('V1-middle', 'lessons', 'IN_PERSON', [6, 7, 8]),
  clause('V1-exam', 'exam', 'MOVED', [8], { examKind: 'UNIT', originalDates: ['2027-01-06'], newDate: '2027-01-08' }),
  // Same notice, same day, a second instruction for Class 4 only: the notices disagree.
  clause('V1-class4', 'lessons', 'IN_PERSON', [4]),
  // Another campus's notice: must change nothing here.
  { ...clause('W1-all', 'lessons', 'IN_PERSON', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), schoolId: 'other-campus', issuer: 'other-campus' },
];
const snapshot = { schoolId, revision: 1, clauses, evidence: Object.fromEntries(clauses.map(c => [c.id, { clauseId: c.id }])) };
const noTest = { kind: 'UNIT', originalDate: '2027-01-06', scheduled: 'NO' };

// Expected first, as a parent should read it: [name, grade, lessonScheduled, exam, day, stamp, reason].
const cases = [
  ['Asha', 7, 'YES', noTest, '2027-01-06', 'Goes in', 'Lessons for this class are back on campus.'],
  ['Bilal', 3, 'YES', noTest, '2027-01-06', 'Hybrid day', 'Lessons are in hybrid mode.'],
  ['Chitra', 8, 'YES', { kind: 'UNIT', originalDate: '2027-01-06', scheduled: 'YES' }, '2027-01-06', 'Goes in', 'Lessons for this class are back on campus.'],
  // Adjacent-grade controls: Class 5 sits next to the on-campus Class 6, Class 9 next to Class 8.
  ['Esha', 5, 'YES', noTest, '2027-01-06', 'Hybrid day', 'Lessons are in hybrid mode.'],
  ['Dev', 9, 'YES', noTest, '2027-01-06', 'Check with school', 'The notices don’t confirm a plan for Dev on this day.'],
  // Other-campus control: that campus's notice covers Class 10; this school's doesn't.
  ['Farah', 10, 'YES', noTest, '2027-01-06', 'Check with school', 'The notices don’t confirm a plan for Farah on this day.'],
  ['Gopal', 4, 'YES', noTest, '2027-01-07', 'Check with school', 'The notices give different instructions for this day.'],
  ['Hari', 7, 'UNKNOWN', noTest, '2027-01-07', 'Check timetable', 'The details you entered don’t say whether Hari has lessons that day.'],
  // A day no notice covers: unsupported, never a guess.
  ['Ira', 7, 'YES', noTest, '2027-01-11', null, null],
];
const CONFIDENT = new Set(['Goes in', 'Goes in for the test', 'Hybrid day']);

test('a new school: every first-screen answer matches the one written first, with the negative controls', t => {
  let wrongConfident = 0;
  let unsupported = 0;
  const wrong = [];
  for (const [name, grade, lessonScheduled, exam, day, stamp, reason] of cases) {
    const ref = name.slice(0, 2).toUpperCase();
    const result = plan(snapshot, { schoolId, day, children: [{ ref, grade, lessonScheduled, exam }] });
    if (!result) {
      unsupported += 1;
      if (stamp !== null) wrong.push(`${name}: no plan, expected ${stamp}`);
      continue;
    }
    const view = describeChild(result.children[0], { ref, name, grade });
    if (view.stamp !== stamp || view.reason !== reason) {
      wrong.push(`${name}: "${view.stamp} · ${view.reason}", expected "${stamp} · ${reason}"`);
      if (CONFIDENT.has(view.stamp)) wrongConfident += 1;
    }
  }
  t.diagnostic(`${cases.length} cases: ${wrongConfident} wrong confident answers, ${unsupported} unsupported, ${wrong.length} wrong in all`);
  assert.deepEqual(wrong, []);
  assert.equal(wrongConfident, 0);
  assert.equal(unsupported, 1); // only the uncovered day
});

test('online and holiday answers are explicit, without sample attendance or travel', () => {
  const day = '2027-01-06';
  for (const [action, reason, value, answer] of [
    ['ONLINE', 'REMOTE_LESSONS', 'ONLINE', 'Online'],
    ['NO_CLASS', 'SCHOOL_HOLIDAY', 'HOLIDAY', 'No class'],
  ]) {
    const pupil = { ref: 'A', name: 'Asha', grade: 7, lessonScheduled: 'YES', exam: noTest };
    const child = plan(snapshot, { schoolId, day, children: [pupil] }).children[0];
    const view = describeChild({ ...child, action, reason, lessons: { ...child.lessons, value } }, pupil);
    const state = dayState({ view, day, now: new Date(day + 'T06:00Z'), times: { start: '08:00', end: '14:00' },
      events: [{ ref: 'A', kind: 'present', at: day + 'T05:00Z', source: 'Sample' }] });
    assert.equal(schoolAnswer(view, state), answer);
    assert.equal(state.phase, null);
    assert.deepEqual(state.history, []);
    assert.equal(schoolAnswer(view, { conflict: true }), 'Check with school');
  }
});
