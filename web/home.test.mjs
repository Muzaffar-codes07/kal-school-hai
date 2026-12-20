import test from 'node:test';
import assert from 'node:assert/strict';
import { dayBrief, schoolAnswer } from './home.js';
import { dayState } from './day.js';
import { sampleStatus } from './sample.js';

const day = '2026-01-21';
const when = time => day + 'T' + time + ':00+05:30';
const campus = { ref: 'K', tone: 'go', stamp: 'Goes in', codes: { action: 'GO_FOR_CLASS' }, facts: [] };
const hybrid = { ...campus, ref: 'M', tone: 'hybrid', stamp: 'Hybrid day', codes: { action: 'HYBRID' } };
function brief(view, time, options = {}) {
  const state = dayState({ day, view, events: sampleStatus, now: new Date(when(time)),
    times: { start: '07:50', end: '14:40' }, next: 'Check school calendar', ...options });
  return dayBrief(view, { state });
}

test('school answers remain visible through pending, attendance and dismissal', () => {
  for (const [time, badge] of [['07:51', 'Attendance pending'], ['09:00', 'Present'],
    ['14:41', 'End unconfirmed'], ['14:50', 'School ended'], ['19:00', 'School ended']]) {
    const row = brief(campus, time);
    assert.equal(row.answer, 'Yes, on campus');
    assert.equal(row.badge, badge);
  }
});

test('a delay belongs only to the affected child and does not change lesson mode', () => {
  const delayed = brief(hybrid, '07:35');
  assert.equal(delayed.answer, 'Yes, hybrid classes');
  assert.match(delayed.badge, /Bus delayed · 15 min/);
  assert.equal(delayed.urgent, true);
  assert.equal(brief(campus, '07:35').badge, null);
  assert.equal(brief(hybrid, '09:00').badge, 'Present');
});

test('unverified, conflicting and stale decisions do not direct a parent to campus', () => {
  assert.equal(schoolAnswer({ ...campus, closed: true }, {}), 'Campus closed');
  assert.equal(schoolAnswer({ ...campus, facts: [{ conflict: true }] }, {}), 'Check with school');
  assert.equal(brief(campus, '09:00', { conflict: true }).answer, 'Check with school');
  const stale = brief(campus, '09:00', { stale: true });
  assert.equal(stale.badge, 'Out of date');
  assert.match(stale.hint, /Last saved plan/);
  assert.doesNotMatch(stale.answer, /Yes/);
  assert.equal(schoolAnswer({ facts: [], stamp: 'Decision pending' }, {}), 'Decision pending');
});

test('a parent report of absence leaves a school opening intact', () => {
  const events = ['open', 'absent'].map((kind, i) => ({ kind, source: 'Parent entry', ref: 'K', at: when(i ? '08:15' : '06:30') }));
  const row = brief({ ref: 'K', facts: [], tone: 'go', stamp: 'School open' }, '09:00', { local: true, events });
  assert.equal(row.answer, 'School open');
  assert.equal(row.badge, 'Absent');
  assert.equal(row.hint, 'Verify absence with school');
  assert.equal(schoolAnswer({ facts: [], closed: true }, {}), 'No school');
});
