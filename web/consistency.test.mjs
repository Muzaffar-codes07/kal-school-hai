// One conflict, one explanation (#111 review): the plan's own advice (contracts/v2) reaches the
// answer, the final line, "How we decided", the card line, the widget note and the reminders the
// same way. A conflicting order holds back travel everywhere; failed checks are named for the
// child they failed for; no sample fills a gap. Run with `node --test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describeChild } from './view.js';
import { adviceFromPlan, carriesAdvice } from './advice.js';
import { describeFinal } from './final.js';
import { describeContext, headsUps, widgetNote } from './context.js';
import { pupils } from './family.js';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const replay = read('../contracts/responses/after.json'); // v1: no advice of its own
const conflict = read('../contracts/v2/response-conflict.json').children[0].advice;
const unavailable = read('../contracts/v2/response-unavailable.json').children[0].advice;
const calm = { status: 'AVAILABLE', showTravel: true, items: [], unavailable: [] };

// The replay at 07:35, with advice given to each child separately.
const planWith = (byRef, revision = replay.revision) => ({
  ...replay, revision, children: replay.children.map(c => ({ ...c, advice: byRef[c.ref] ?? calm })),
});
const screens = plan => {
  const views = pupils.map(p => describeChild(plan.children.find(c => c.ref === p.ref), p));
  const advice = adviceFromPlan(plan, views, { now: new Date('2027-01-07T14:05:00Z') });
  const finals = describeFinal(views, advice, { planAdvice: Object.fromEntries(plan.children.map(c => [c.ref, c.advice])) });
  const contexts = views.map(view => describeContext({ view, advice, final: finals[view.ref], asOf: plan.asOf, demo: true }));
  const held = new Set(Object.entries(finals).filter(([, f]) => f.tone === 'conflict').map(([ref]) => ref));
  return { views, advice, finals, contexts, heads: headsUps(advice, views, { demo: true, held }) };
};
const area = (ctx, name) => ctx.signals.find(s => s.area === name);
const travelWords = /another way|extra time|route|road/i;

test('a plan with its own advice is read as it is: nothing from the sample feeds', () => {
  assert.equal(carriesAdvice(replay), false);
  const { advice, contexts } = screens(planWith({}));
  assert.equal(advice.sample, false);
  assert.deepEqual(advice.items, []);
  for (const ctx of contexts) {
    for (const s of ctx.signals) assert.notEqual(s.sample, true, `${ctx.name} ${s.area} is not a sample`);
    assert.ok(!ctx.signals.some(s => /Dense fog|Cold wave|Road closed/.test(s.finding ?? '')), 'no sample finding');
  }
});

test('a conflicting order for Kabir only: every screen says so for him, and Mira is untouched', () => {
  const { finals, contexts, heads } = screens(planWith({ K: conflict }));
  const [kabir, mira] = contexts;
  assert.equal(finals.K.tone, 'conflict');
  assert.match(finals.K.line, /District order closes campuses/);
  assert.equal(finals.K.sample, false, 'the plan’s own order is not a sample');
  // How we decided agrees with the answer: the order sets it, and no road or trip advice is given.
  assert.equal(area(kabir, 'directive').effect, 'decides');
  assert.match(area(kabir, 'directive').finding, /District order/);
  const travel = ['weather', 'air', 'roads', 'transport'];
  assert.ok(!kabir.signals.some(s => travel.includes(s.area) && s.effect === 'act'), 'no travel prompt for Kabir');
  assert.equal(kabir.action, null, 'the widget note has no trip advice');
  assert.deepEqual(kabir.line, ['Official order differs']);
  assert.ok(kabir.uncertain.some(u => /official order differs/i.test(u)));
  // Mira's day is her own.
  assert.notEqual(finals.M.tone, 'conflict');
  assert.equal(area(mira, 'directive').status, 'unavailable');
  assert.ok(!heads.some(h => h.ref === 'K' && travelWords.test(h.text)), 'no trip reminder for Kabir');
});

test('the same order for Mira only: the mirror image', () => {
  const { finals, contexts } = screens(planWith({ M: conflict }));
  assert.equal(finals.M.tone, 'conflict');
  assert.notEqual(finals.K.tone, 'conflict');
  assert.equal(area(contexts[1], 'directive').effect, 'decides');
  assert.equal(area(contexts[0], 'directive').status, 'unavailable');
});

test('failed checks are named for the child they failed for, never filled with examples', () => {
  const { finals, contexts } = screens(planWith({ M: unavailable }));
  const [kabir, mira] = contexts;
  assert.equal(finals.M.tone, 'unchecked');
  assert.match(finals.M.line, /district administration and traffic police/);
  assert.equal(area(mira, 'directive').status, 'outdated');
  assert.equal(area(mira, 'roads').status, 'outdated');
  assert.ok(mira.uncertain.some(u => /Couldn’t check/.test(u)));
  // An empty list is not evidence that any particular source was checked.
  assert.equal(finals.K.tone, 'unchecked');
  assert.equal(finals.K.sample, false);
  assert.equal(area(kabir, 'directive').status, 'unavailable');
  assert.equal(area(kabir, 'roads').status, 'unavailable');
});

test('a stale refresh drops all advice: nothing reads as checked', () => {
  const plan = planWith({ K: conflict });
  const views = pupils.map(p => describeChild(plan.children.find(c => c.ref === p.ref), p));
  assert.equal(adviceFromPlan(plan, views, { stale: true }), null);
  const finals = describeFinal(views, null, { stale: true });
  assert.deepEqual(Object.values(finals).map(f => f.tone), ['unchecked', 'unchecked']);
  const ctx = describeContext({ view: views[0], advice: null, final: finals.K, stale: true, demo: true });
  assert.equal(area(ctx, 'school').status, 'outdated');
  assert.ok(!ctx.signals.some(s => s.area === 'directive'), 'an old plan claims no checks');
});

test('a correction that clears the conflict clears it everywhere', () => {
  const before = screens(planWith({ K: conflict }, 3));
  const after = screens(planWith({ K: calm }, 4));
  assert.equal(before.finals.K.tone, 'conflict');
  assert.equal(after.finals.K.tone, 'unchecked');
  assert.notEqual(area(after.contexts[0], 'directive').effect, 'decides');
  assert.ok(!after.contexts[0].line.includes('Official order differs'));
});

test('widget note: no trip advice under a conflicting order', () => {
  const { views, contexts } = screens(planWith({ K: conflict }));
  const kid = { state: { phase: 'before', latest: {}, urgent: false }, changes: [] };
  const note = widgetNote(kid, views[0], contexts[0]);
  assert.ok(!note || !travelWords.test(note.text), JSON.stringify(note));
});

test('missing coverage and UNKNOWN never imply a successful provider check', () => {
  const road = read('../contracts/v2/response.json').children[0].advice;
  const { advice, finals, contexts } = screens(planWith({ K: { ...road, status: 'UNKNOWN', unavailable: [] }, M: null }));
  assert.deepEqual(advice.items, []);
  for (const ctx of contexts) {
    assert.equal(area(ctx, 'roads').status, 'unavailable');
    assert.equal(finals[ctx.ref].tone, 'unchecked');
  }
});

test('a failed refresh drops the headline on every surface while preserving a conflict hold', () => {
  const road = read('../contracts/v2/response.json').children[0].advice;
  const plan = planWith({ K: road, M: conflict });
  const { views } = screens(plan);
  const at = time => adviceFromPlan(plan, views, { now: new Date(time) });
  assert.ok(at('2027-01-07T14:05Z').items.some(i => i.title.includes('Market Bridge')));
  for (const time of ['2027-01-07T13:59Z', '2027-01-07T14:16Z', '2027-01-08T04:00Z']) {
    const advice = at(time);
    const finals = describeFinal(views, advice, { planAdvice: { K: road, M: conflict } });
    assert.equal(finals.K.tone, 'unchecked');
    assert.equal(finals.M.tone, 'conflict');
    assert.ok(advice.failedFor.K.includes('traffic police'));
    assert.ok(!advice.failedFor.M.includes('traffic police'));
    const ctx = describeContext({ view: views[0], advice, final: finals.K, asOf: plan.asOf, demo: true });
    assert.doesNotMatch(JSON.stringify([ctx, advice, finals]), /Market Bridge/);
  }
});
