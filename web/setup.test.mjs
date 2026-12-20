// Family setup by keyboard and screen reader (#61): each gap is named, per child.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gapsMessage, missingFields } from './setup.js';

test('family setup names what each child still needs, in form order', () => {
  const full = { ref: 'A', name: 'Asha', grade: 4, lessonScheduled: 'YES', exam: { kind: 'UNIT', originalDate: '2026-01-21', scheduled: 'UNKNOWN' } };
  assert.deepEqual(missingFields(full), []);
  assert.deepEqual(missingFields({ ref: 'B', name: '', grade: 0, lessonScheduled: undefined, exam: { originalDate: '' } }), ['name', 'grade', 'lessons', 'test', 'date']);
  const { gaps, text } = gapsMessage([full, { ...full, ref: 'B', name: 'Dev', lessonScheduled: undefined }, { ...full, ref: 'C', grade: 0, exam: { ...full.exam, originalDate: '' } }]);
  assert.deepEqual(gaps.map(g => [g.n, g.ref, g.fields]), [[2, 'B', ['lessons']], [3, 'C', ['grade', 'date']]]);
  assert.equal(text, 'Child 2 needs the lessons answer. Child 3 needs a class and the original test date.');
  assert.equal(gapsMessage([full]).text, '');
});
