// One final answer per child, alert choices and widget add-ons (#98): run with `node --test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as copy from './copy.js';
import { pupils } from './family.js';
import { describeChild } from './view.js';
import { sampleAdvice, sampleSources } from './sample.js';
import { describeAdvice } from './advice.js';
import { DEFAULT_PREFS, describeFinal, inQuiet, mayAlert, readPrefs } from './final.js';

const after = JSON.parse(readFileSync(new URL('../contracts/responses/after.json', import.meta.url), 'utf8'));
const views = pupils.map(p => describeChild(after.children.find(c => c.ref === p.ref), p)); // Kabir goes in, Mira hybrid
const day = after.day;
const now = new Date('2026-12-20T07:00:00+05:30'); // long after the replay day
const order = (id, extra = {}) => ({ id, reason: 'schoolsClosed', issuer: 'districtAdmin', at: '07:00', until: '11:00', grades: 'all', ...extra });
const grades = Object.fromEntries(pupils.map(p => [p.ref, p.grade]));
const news = (items, extra = {}) => ({ source: 'cityNews', fetchedAt: '07:40', items, ...extra });
const story = (id, headline, extra = {}) => ({ id, headline, at: '07:20', scope: 'city', ...extra });
const final = (alerts, { feeds = [], list = views, stale = false, at = now } = {}) =>
  describeFinal(list, describeAdvice(alerts, list, { day, now: at, feeds, sources: sampleSources, stale, grades }), { stale });

test('no news: the school’s answer stands, and the line claims no more than the sample feeds show', () => {
  assert.deepEqual(final([]), { K: { tone: 'calm', sample: true, line: copy.final.calm }, M: { tone: 'calm', sample: true, line: copy.final.calm } });
});

test('heads-ups that don’t touch the school’s answer are counted, never read as a change', () => {
  const out = final(sampleAdvice);
  assert.equal(out.K.tone, 'headsUp');
  assert.match(out.K.line, /^No disagreeing official order in these sample feeds\. \d area heads-ups? for the whole family to read\.$/);
});

test('one official order that disagrees: shown with its source, and the school’s answer is quoted unchanged', () => {
  const out = final([order('o1')]);
  for (const view of views) {
    assert.equal(out[view.ref].tone, 'conflict');
    assert.match(out[view.ref].line, /^Order: schools in the area closed \(district administration, 7:00\u00a0am\)\. /);
    assert.ok(out[view.ref].line.includes(`The school still says “${view.stamp}”. Check both sources.`));
  }
});

test('orders that disagree, among heads-ups: the order still wins the line, even past the item limit', () => {
  const many = [...sampleAdvice, order('o1'), order('o2', { at: '07:05' })];
  const out = final(many);
  assert.equal(out.K.tone, 'conflict');
  assert.match(out.K.line, /^Order: schools in the area closed/);
});

test('an order for one class reaches only the child in that class', () => {
  const out = final([order('o1', { grades: [4] })]);
  assert.equal(out.M.tone, 'conflict');
  assert.notEqual(out.K.tone, 'conflict');
  assert.equal(final([order('o1', { grades: [1] })]).K.tone, 'calm', 'an order for other classes changes nothing here');
});

test('two children in different classes: only the child going in gets the disagreeing order', () => {
  const list = views.map(v => (v.ref === 'M' ? { ...v, tone: 'off', stamp: 'No school' } : v));
  const out = final([order('o1')], { list });
  assert.equal(out.K.tone, 'conflict');
  assert.notEqual(out.M.tone, 'conflict');
});

test('a retracted story leaves nothing behind', () => {
  const out = final([], { feeds: [news([story('n1', 'Schools shut tomorrow'), { id: 'n2', retracts: 'n1', at: '08:00' }])] });
  assert.equal(out.K.tone, 'calm');
});

test('a failed feed and an old feed are named, never read as all clear', () => {
  const failed = final([], { feeds: [news([], { failed: true })] });
  assert.equal(failed.K.tone, 'unchecked');
  assert.equal(failed.K.line, 'Couldn’t check city news desk. That isn’t an all clear.');
  // Age counts on the day's own clock: fetched 07:00, read at 09:30, older than the 2 h allowed.
  const old = final([], { feeds: [news([story('n1', 'Fog', { at: '06:50' })], { fetchedAt: '07:00' })], at: new Date(`${day}T09:30:00+05:30`) });
  assert.equal(old.K.line, 'Couldn’t check city news desk. That isn’t an all clear.');
  assert.equal(old.K.tone, 'unchecked');
});

test('a plan that couldn’t be checked again gets no news line beside it', () => {
  assert.deepEqual(final([order('o1')], { stale: true }).K, { tone: 'unchecked', line: copy.final.stale });
  assert.equal(describeFinal(views, null).M.tone, 'unchecked');
});

test('stored choices: read one by one, anything unreadable falls back to the default', () => {
  assert.deepEqual(readPrefs(null), DEFAULT_PREFS);
  assert.deepEqual(readPrefs('junk'), DEFAULT_PREFS);
  const mixed = readPrefs({ alerts: { plan: false, headsUp: 'yes' }, quiet: { on: true, from: '22:30', to: '25:00' }, addons: { todo: false, extra: true } });
  assert.equal(mixed.alerts.plan, false);
  assert.equal(mixed.alerts.headsUp, true);
  assert.deepEqual(mixed.quiet, { on: true, from: '22:30', to: '07:00' });
  assert.deepEqual(mixed.addons, { todo: false, phase: true, news: true, status: true });
});

test('quiet hours, including past midnight', () => {
  const quiet = { on: true, from: '21:00', to: '07:00' };
  assert.equal(inQuiet(quiet, '23:00'), true);
  assert.equal(inQuiet(quiet, '06:59'), true);
  assert.equal(inQuiet(quiet, '07:00'), false);
  assert.equal(inQuiet({ ...quiet, on: false }, '23:00'), false);
  assert.equal(inQuiet({ on: true, from: '13:00', to: '15:00' }, '14:00'), true);
  assert.equal(inQuiet({ on: true, from: '13:00', to: '13:00' }, '13:00'), false);
});

test('quiet hours hold heads-ups, never a change to the school’s answer or a disagreeing order', () => {
  const prefs = { ...DEFAULT_PREFS, alerts: { plan: true, headsUp: true, morning: true }, quiet: { on: true, from: '21:00', to: '07:00' } };
  assert.equal(mayAlert('headsUp', prefs, '22:00'), false);
  assert.equal(mayAlert('morning', prefs, '06:30'), false);
  assert.equal(mayAlert('plan', prefs, '22:00'), false);
  assert.equal(mayAlert('answer', prefs, '22:00'), true);
  assert.equal(mayAlert('conflict', prefs, '22:00'), true);
  assert.equal(mayAlert('headsUp', prefs, '08:00'), true);
  // Switched off: off, except the disagreeing order, which is always on.
  const off = { ...prefs, alerts: { plan: false, headsUp: false, morning: false } };
  assert.equal(mayAlert('answer', off, '08:00'), false);
  assert.equal(mayAlert('headsUp', off, '08:00'), false);
  assert.equal(mayAlert('conflict', off, '08:00'), true);
});

test('the plan’s own CHECK_BOTH_SOURCES (#100) is a conflict on the answer card too, only for that child', () => {
  const advice = describeAdvice([], views, { day, now, feeds: [], sources: sampleSources, grades });
  const r = describeFinal(views, advice, { planAdvice: { K: { status: 'CHECK_BOTH_SOURCES', showTravel: false } } });
  assert.equal(r.K.tone, 'conflict');
  assert.match(r.K.line, /official order may disagree/);
  assert.doesNotMatch(r.K.line, /No disagreeing/);
  assert.equal(r.M.tone, 'calm'); // Mira's plan said nothing of the kind
  // showTravel false alone is not a disagreement.
  assert.equal(describeFinal(views, advice, { planAdvice: { K: { showTravel: false } } }).K.tone, 'calm');
});
