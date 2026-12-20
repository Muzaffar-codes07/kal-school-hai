// Decision context (context.js): which sources were considered, and what each may change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describeChild } from './view.js';
import { describeAdvice } from './advice.js';
import { describeContext, headsUps, sharedContext, widgetNote } from './context.js';
import { pupils } from './family.js';
import { sampleAdvice, sampleFeeds, sampleSources } from './sample.js';

const after = JSON.parse(readFileSync(new URL('../contracts/responses/after.json', import.meta.url), 'utf8'));
const views = pupils.map(p => describeChild(after.children.find(c => c.ref === p.ref), p));
const [kabir, mira] = views;
const day = after.day;
const at = time => new Date(`${day}T${time}:00+05:30`);
const grades = Object.fromEntries(pupils.map(p => [p.ref, p.grade]));
const adviceAt = (time, extra = {}) => describeAdvice(sampleAdvice, views, { day, grades, now: at(time), feeds: sampleFeeds, sources: sampleSources, ...extra });
const area = (ctx, name) => ctx.signals.find(s => s.area === name);
const plain = text => text.replace(/\s/g, ' '); // dates use no-break spaces

test('only the school notice sets the answer; weather and roads change what to do', () => {
  const ctx = describeContext({ view: kabir, advice: adviceAt('07:35'), asOf: after.asOf, demo: true });
  assert.deepEqual(ctx.signals.filter(s => s.effect === 'decides').map(s => s.area), ['school']);
  assert.equal(area(ctx, 'school').status, 'official');
  assert.equal(area(ctx, 'school').finding, kabir.reason);
  assert.equal(area(ctx, 'weather').effect, 'act');
  assert.equal(area(ctx, 'roads').effect, 'act');
  assert.equal(area(ctx, 'news').effect, 'none', 'news never changes the answer');
  assert.deepEqual(ctx.line, ['Road closed near school', 'Dense fog']);
  assert.equal(ctx.lineSample, true, 'every replay source but the notice says Sample');
  for (const s of ctx.signals.filter(s => !['school', 'class', 'transport'].includes(s.area) && s.status !== 'unavailable')) {
    assert.equal(s.sample, true, `${s.area} is marked as a sample`);
  }
});

test('a source that is not connected says so, and is never counted as checked', () => {
  const ctx = describeContext({ view: kabir, advice: adviceAt('07:35'), asOf: after.asOf, demo: true });
  assert.equal(area(ctx, 'air').status, 'unavailable');
  assert.equal(area(ctx, 'calendar').status, 'unavailable');
  assert.ok(!ctx.considered.includes('air quality'));
  // Outside the replay nothing but the notice is connected: no area is claimed as checked.
  const live = describeContext({ view: kabir, advice: describeAdvice([], views, { day, grades, now: at('07:35') }), asOf: after.asOf });
  for (const name of ['directive', 'weather', 'roads', 'news', 'air', 'calendar']) assert.equal(area(live, name).status, 'unavailable', name);
  assert.deepEqual(live.line, []);
});

test('a failed or old feed is "couldn’t check", and it goes to what is still uncertain', () => {
  const advice = adviceAt('07:35', { feeds: [{ source: 'cityNews', fetchedAt: '07:35', failed: true, items: [] }, sampleFeeds[0]] });
  const ctx = describeContext({ view: kabir, advice, asOf: after.asOf, demo: true });
  assert.equal(area(ctx, 'news').status, 'outdated');
  assert.ok(ctx.uncertain.some(line => line.startsWith('Local news')));
});

test('weather for a child who stays home changes nothing; a stale plan shows no outside sources', () => {
  const home = { ...mira, tone: 'check' };
  const ctx = describeContext({ view: home, advice: adviceAt('07:35'), asOf: after.asOf, demo: true });
  assert.equal(area(ctx, 'weather').effect, 'none');
  assert.deepEqual(ctx.line, []);
  const stale = describeContext({ view: kabir, advice: null, asOf: after.asOf, stale: true, demo: true });
  assert.equal(area(stale, 'school').status, 'outdated');
  assert.equal(area(stale, 'weather'), undefined);
});

test('changes and cautions are listed per child, never mixed between children', () => {
  const k = describeContext({ view: kabir, advice: adviceAt('07:35'), asOf: after.asOf, demo: true });
  const m = describeContext({ view: mira, advice: adviceAt('07:35'), asOf: after.asOf, demo: true });
  assert.ok(k.changed.some(line => plain(line).includes('Unit test moved to Thu, 22 Jan')));
  assert.ok(!m.changed.some(line => line.includes('Unit test')));
  assert.ok(m.uncertain.some(line => line.includes('Mira’s class')));
  assert.ok(!k.uncertain.some(line => line.includes('Mira')));
});

test('a report about the bus is a report, and arrival is never assumed', () => {
  const state = { phase: 'during', latest: { transport: { key: 'bus', label: 'Bus delayed · 15 min', time: Date.parse('2026-01-21T07:30:00+05:30'), source: 'school bus app (sample)' } } };
  const ctx = describeContext({ view: mira, state, advice: adviceAt('07:35'), asOf: after.asOf, demo: true });
  assert.equal(area(ctx, 'transport').status, 'report');
  assert.equal(area(ctx, 'transport').effect, 'act');
  assert.equal(area(ctx, 'attendance').status, 'unavailable', 'no report from school, so no arrival');
  // Once school reports her arrival, the earlier delay no longer asks anything of the parent.
  const arrived = { ...state, latest: { ...state.latest, attendance: { key: 'present', label: 'Present', time: Date.parse('2026-01-21T08:10:00+05:30'), source: 'gate (sample)' } } };
  const later = describeContext({ view: mira, state: arrived, advice: adviceAt('09:00'), asOf: after.asOf, demo: true });
  assert.equal(area(later, 'transport').effect, 'none');
  assert.equal(area(later, 'attendance').status, 'report');
});

test('the family stream names everyone a heads-up affects, once, with its source', () => {
  const tasks = headsUps(adviceAt('07:35'), views, { demo: true });
  const fog = tasks.find(t => t.label === 'Dense fog warning');
  assert.equal(fog.name, 'Kabir and Mira');
  assert.equal(fog.ref, null);
  assert.match(fog.source, /weather service/);
  assert.equal(tasks.filter(t => t.label === 'Dense fog warning').length, 1);
  assert.ok(tasks.find(t => t.text.startsWith('News, not from your school')).priority < 50);
  assert.equal(tasks[0].label, 'Road closed near the school', 'a closure on the way outranks the weather');
  // Nobody going in: trip heads-ups drop out.
  assert.equal(headsUps(adviceAt('07:35'), views.map(v => ({ ...v, tone: 'check' }))).some(t => t.label === 'Dense fog warning'), false);
});

test('the shared strip shows what every child has once; the widget note comes from the same context', () => {
  const contexts = views.map(view => describeContext({ view, advice: adviceAt('07:35'), asOf: after.asOf, demo: true }));
  const { shared, considered } = sharedContext(contexts);
  assert.deepEqual(shared, ['Road closed near school', 'Dense fog']);
  assert.ok(considered.includes('school notices') && considered.includes('weather'));
  const kid = { state: { phase: 'before', latest: {}, urgent: false }, changes: [] };
  assert.equal(widgetNote(kid, kabir, contexts[0]).text, 'Road closed near school · Check another way before you leave');
  // After arrival, the trip note goes and the notice's change takes its place.
  const later = { state: { phase: 'during', latest: { attendance: { key: 'present' } } }, changes: [{ label: 'Test', text: '' }] };
  assert.equal(plain(widgetNote(later, kabir, contexts[0]).text), 'Unit test moved to Thu, 22 Jan');
  assert.equal(widgetNote({ state: { stale: true } }, kabir, contexts[0]), null);
});
