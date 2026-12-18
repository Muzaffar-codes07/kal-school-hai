import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../../contracts/mock.mjs';
import { plan } from './plan.mjs';
import { candidate, preview } from './snapshot.mjs';

const schoolId = 'sanskriti';
const family = { schoolId, ...load('requests/family') };
const empty = { schoolId, revision: 0, clauses: [], evidence: {} };
const append = (head, id) => candidate(head, load('notices/' + id), load('evidence'));
const first = append(empty, 'S18');
const after = append(first, 'S20');

for (const [key, snapshot] of [
  ['before', first], ['after', after], ['late', append(append(empty, 'S20'), 'S18')],
  ...['test-yes', 'test-no', 'test-unknown'].map(key => [key, append(empty, 'S14')]),
]) {
  test('real plan matches ' + key, () => {
    const request = key.startsWith('test-') ? { schoolId, ...load('requests/' + key) } : family;
    const original = structuredClone(snapshot);
    assert.deepEqual(plan(snapshot, request), load('responses/' + key));
    assert.deepEqual(snapshot, original);
  });
}

function extra(topic, changes) {
  const base = load('notices/S20');
  const original = base.clauses.find(c => c.topic === topic);
  const c = { ...original, id: 'Extra-' + topic, ...changes };
  const notice = { ...base, document: 'Extra', clauses: [c] };
  const sources = { [c.id]: { ...after.evidence[original.id], clauseId: c.id, document: notice.document } };
  return { notice, head: candidate(after, notice, sources) };
}

test('same-day exam disagreement retains both citations, other advice and a preview', () => {
  const { notice, head } = extra('exam', { newDate: '2026-01-21', originalDates: ['2026-01-19'] });
  const request = structuredClone(family);
  request.children[0].exam.originalDate = '2026-01-19';
  const [k] = plan(head, request).children;
  assert.deepEqual(k.exam, { state: 'CONFLICT', applies: 'YES', value: null, newDate: null,
    originalDate: '2026-01-19', evidence: ['Extra-exam', 'S20-exam'] });
  assert.equal(k.action, 'GO_FOR_CLASS');
  assert.equal(preview(head, notice).conflicts.length, 2);
  assert.equal(plan(head, family).children[0].exam.state, 'KNOWN');
});

test('transport-only changes preserve both children’s lesson and exam facts', () => {
  const { head } = extra('transport', { value: 'SUSPENDED', issued: '2026-01-21' });
  const original = plan(after, family).children;
  for (const [i, child] of plan(head, family).children.entries()) {
    assert.equal(child.transport.value, 'SUSPENDED');
    assert.deepEqual(child.lessons, original[i].lessons);
    assert.deepEqual(child.exam, original[i].exam);
  }
});

test('only comparable issue dates override each other, with stable evidence ordering', () => {
  const same = extra('exam', {}).head;
  const disagree = extra('transport', { value: 'SUSPENDED', issuer: 'independent', issued: '2026-01-21' }).head;
  assert.deepEqual(plan(same, family).children[0].exam.evidence, ['Extra-exam', 'S20-exam']);
  assert.equal(plan(disagree, family).children[0].transport.state, 'CONFLICT');
  assert.equal(plan(disagree, family).children[0].action, 'GO_FOR_CLASS');
});

test('unsupported winners never fall back to older evidence. Ignore unpublished and foreign clauses', () => {
  const head = structuredClone(after);
  delete head.evidence['S20-exam'];
  head.clauses.find(c => c.id === 'S20-senior').approved = false;
  head.clauses.find(c => c.id === 'S20-junior').schoolId = 'another';
  const [k, m] = plan(head, family).children;
  assert.equal(k.exam.state, 'UNKNOWN');
  assert.equal(k.lessons.value, 'HYBRID');
  assert.deepEqual(m.lessons.evidence, ['S18-lessons']);
  assert.equal(plan(empty, family), null);
});

test('effective day boundaries and timetable context', () => {
  assert.equal(plan(after, { ...family, day: '2026-01-20' }).children[0].action, 'HYBRID');
  assert.equal(plan(after, { ...family, day: '2026-01-22' }).children[0].action, 'GO_FOR_CLASS');
  const changed = structuredClone(family);
  changed.children[0].lessonScheduled = 'UNKNOWN';
  assert.equal(plan(after, changed).children[0].action, 'CHECK_TIMETABLE');
  const closed = extra('transport', { topic: 'restriction', value: 'CAMPUS_CLOSED' }).head;
  assert.equal(plan(closed, family).children[0].action, 'CHECK_SCHOOL');
});

test('a moved exam on the requested day never implies an in-person test', () => {
  const query = { schoolId, ...load('requests/moved-today') };
  assert.deepEqual(plan(after, query), load('responses/moved-today'));
  const child = query.children[0];
  for (const scheduled of ['NO', 'UNKNOWN']) {
    child.lessonScheduled = scheduled;
    const [result] = plan(after, query).children;
    assert.equal(result.action, 'CHECK_TIMETABLE');
    assert.equal(result.reason, 'MOVED_TEST_TODAY');
    assert.equal(result.exam.newDate, query.day);
    assert.deepEqual(result.exam.evidence, ['S20-exam']);
  }
  child.exam.scheduled = 'UNKNOWN';
  assert.equal(plan(after, query).children[0].reason, 'TEST_MEMBERSHIP_UNKNOWN');
  child.exam.scheduled = 'NO';
  assert.equal(plan(after, query).children[0].reason, 'LESSON_MEMBERSHIP_UNKNOWN');
});
