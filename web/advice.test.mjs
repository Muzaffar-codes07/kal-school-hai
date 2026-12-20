// Area heads-ups (#67, #70, #66): run with `node --test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as copy from './copy.js';
import { pupils } from './family.js';
import { describeChild, describeWidget, diffPlans } from './view.js';
import { sampleAdvice, sampleFeeds, sampleSources } from './sample.js';
import { MAX_ITEMS, collectFeeds, describeAdvice, hiddenToday } from './advice.js';

const after = JSON.parse(readFileSync(new URL('../contracts/responses/after.json', import.meta.url), 'utf8'));
const before = JSON.parse(readFileSync(new URL('../contracts/responses/before.json', import.meta.url), 'utf8'));
const views = pupils.map(p => describeChild(after.children.find(c => c.ref === p.ref), p));
const day = after.day; // 2026-01-21
const at = time => new Date(`${day}T${time}:00+05:30`);
const replayNow = new Date('2026-12-20T07:00:00+05:30'); // the real clock, long after the replay day
const alert = (id, reason, extra = {}) => ({ id, reason, issuer: 'weatherService', at: '07:00', until: '11:00', ...extra });
const order = alert('order', 'schoolsClosed', { issuer: 'districtAdmin', grades: 'all' });
const grades = Object.fromEntries(pupils.map(p => [p.ref, p.grade])); // Kabir VIII, Mira IV
const nobodyGoes = views.map(v => ({ ...v, tone: 'check' }));

test('every heads-up names its source, its time and until when it holds', () => {
  const advice = describeAdvice(sampleAdvice, views, { day, grades, now: replayNow });
  assert.deepEqual(advice.items.map(i => i.id), ['fog', 'cold', 'road']);
  for (const item of advice.items) {
    assert.match(item.source, /^(weather service|traffic police), \d{1,2}:\d{2}\u00a0(am|pm)$/);
    assert.match(item.until, /^until \d{1,2}:\d{2}\u00a0(am|pm)$/);
    assert.ok(item.lines.length > 0);
  }
  assert.equal(advice.items[0].source, 'weather service, 7:10\u00a0am');
  // No source, no time, no expiry, an expiry before its time, or an unknown code: not shown.
  const bad = [
    alert('a', 'fog', { issuer: 'someone' }), alert('b', 'fog', { at: '7am' }), alert('c', 'fog', { until: undefined }),
    alert('d', 'fog', { until: '06:00' }), alert('e', 'hailstorm'), null, 'fog',
  ];
  assert.deepEqual(describeAdvice(bad, views, { day, grades, now: replayNow }).items, []);
});

test('what to carry or wear follows only an issuer’s own warning, never a number of ours', () => {
  // A raw reading with no warning code suggests nothing.
  assert.deepEqual(describeAdvice([{ id: 't', temperature: 4, issuer: 'weatherService', at: '07:00', until: '11:00' }], views, { day, grades, now: replayNow }).items, []);
  const air = describeAdvice([alert('air', 'air', { issuer: 'airBoard' })], views, { day, grades, now: replayNow }).items[0];
  assert.doesNotMatch(air.lines.join(' '), /mask/i, 'a mask only when the advisory itself asks for one');
  const mask = describeAdvice([alert('air', 'air', { issuer: 'airBoard', advises: 'mask' })], views, { day, grades, now: replayNow }).items[0];
  assert.deepEqual(mask.lines, ['The advisory asks for a mask outdoors.']);
  for (const topic of Object.values(copy.advice.topics)) {
    assert.doesNotMatch(`${topic.title} ${topic.action ?? ''} ${topic.mask ?? ''}`, /\d+\s*(°|deg|AQI|µg|ug|mm)/i);
  }
});

test('a delay figure appears only from a source that gives one', () => {
  const road = alert('road', 'roadClosed', { issuer: 'trafficPolice' });
  assert.deepEqual(describeAdvice([road], views, { day, grades, now: replayNow }).items[0].lines, ['Check another way before you leave.']);
  const slow = describeAdvice([{ ...road, delay: 20 }], views, { day, grades, now: replayNow }).items[0];
  assert.equal(slow.lines[0], 'Delays of about 20 min reported.');
  assert.equal(slow.source, 'traffic police, 7:00\u00a0am');
  assert.equal(describeAdvice([{ ...road, delay: 20, issuer: undefined }], views, { day, grades, now: replayNow }).items.length, 0);
  assert.equal(describeAdvice([{ ...road, delay: '20' }], views, { day, grades, now: replayNow }).items[0].lines.length, 1);
});

test('at most three, and a conflicting official order always shows, first', () => {
  const many = ['fog', 'cold', 'rain', 'air'].map(r => alert(r, r));
  const four = describeAdvice(many, views, { day, grades, now: replayNow });
  assert.equal(four.items.length, MAX_ITEMS);
  assert.deepEqual(four.more.map(i => i.id), ['air']);
  const withOrder = describeAdvice([...many, order], views, { day, grades, now: replayNow });
  assert.equal(withOrder.items[0].id, 'order');
  assert.equal(withOrder.items[0].conflict, true);
  assert.equal(withOrder.items[0].lines[0], 'The school’s answer for Kabir and Mira says otherwise. Check both sources before you go.');
  // Even after the parent hid everything else, and even if the order's id is in the hidden list.
  const hiddenAll = describeAdvice([...many, order], views, { day, grades, now: replayNow, hidden: ['fog', 'cold', 'rain', 'air', 'order'] });
  assert.deepEqual(hiddenAll.items.map(i => i.id), ['order']);
  assert.equal(hiddenAll.hidden, 5);
});

test('advice that doesn’t fit the plan is hidden; the school’s own answer is never changed', () => {
  // Nobody goes in: nothing about the trip or the campus.
  assert.deepEqual(describeAdvice(sampleAdvice, nobodyGoes, { day, grades, now: replayNow }).items, []);
  // An order that agrees with the school is not a conflict.
  const agrees = describeAdvice([order], nobodyGoes, { day, grades, now: replayNow }).items[0];
  assert.equal(agrees.conflict, false);
  // Another day's alert, or a plan that couldn't be checked again: nothing.
  assert.deepEqual(describeAdvice([alert('x', 'fog', { date: '2026-01-22' })], views, { day, grades, now: replayNow }).items, []);
  assert.equal(describeAdvice(sampleAdvice, views, { day, grades, now: replayNow, stale: true }), null);
  // The views are read, never written.
  const before = JSON.stringify(views);
  describeAdvice([...sampleAdvice, order], views, { day, grades, now: replayNow });
  assert.equal(JSON.stringify(views), before);
});

test('an expired heads-up goes on the day itself; a replay day keeps them as they stood', () => {
  const ids = now => describeAdvice(sampleAdvice, views, { day, grades, now }).items.map(i => i.id);
  assert.deepEqual(ids(at('08:00')), ['fog', 'cold', 'road']);
  assert.deepEqual(ids(at('10:00')), ['cold', 'road'], 'fog holds until 10:00 am');
  assert.deepEqual(ids(at('18:30')), []);
  // Before an alert is issued it isn't shown: not at 06:30 for the 07:10 fog, nor the evening before.
  assert.deepEqual(ids(at('06:30')), ['cold']);
  assert.deepEqual(ids(new Date('2026-01-20T20:00:00+05:30')), [], 'the evening before: none issued yet');
  assert.deepEqual(describeAdvice([{ ...sampleAdvice[0], date: day }], views, { day, grades, now: new Date('2026-01-20T20:00:00+05:30') }).items.length, 1, 'unless dated for the day');
  assert.deepEqual(ids(replayNow), ['fog', 'cold', 'road']);
});

// Vedanshu's review of #93: an order issued at 09:00 isn't current at 07:40.
test('before issue, hidden; at issue, shown; at expiry, hidden', () => {
  const later = alert('o9', 'schoolsClosed', { issuer: 'districtAdmin', at: '09:00', until: '11:00', grades: 'all' });
  const shown = now => describeAdvice([later], views, { day, grades, now }).items.map(i => [i.id, i.conflict]);
  assert.deepEqual(shown(at('07:40')), [], 'not issued yet');
  assert.deepEqual(shown(at('08:59')), []);
  assert.deepEqual(shown(at('09:00')), [['o9', true]], 'at issue');
  assert.deepEqual(shown(at('10:59')), [['o9', true]]);
  assert.deepEqual(shown(at('11:00')), [], 'at expiry');
  // Undated alerts stay off a future plan; one dated for it shows.
  const tonight = new Date('2026-01-20T21:00:00+05:30');
  assert.deepEqual(shown(tonight), []);
  assert.deepEqual(describeAdvice([{ ...later, date: day }], views, { day, grades, now: tonight }).items.length, 1);
});

test('hiding lasts for the rest of that day only', () => {
  const stored = { date: day, ids: ['fog', 7, 'road'] };
  assert.deepEqual(hiddenToday(stored, at('09:00')), ['fog', 'road']);
  assert.deepEqual(hiddenToday(stored, at('23:59')), ['fog', 'road']);
  assert.deepEqual(hiddenToday(stored, new Date('2026-01-22T00:00:00+05:30')), []);
  assert.deepEqual(hiddenToday(null, at('09:00')), []);
  assert.deepEqual(hiddenToday({ date: day, ids: 'fog' }, at('09:00')), []);
  const shown = describeAdvice(sampleAdvice, views, { day, grades, now: at('08:00'), hidden: hiddenToday(stored, at('09:00')) });
  assert.deepEqual(shown.items.map(i => i.id), ['cold']);
  assert.equal(shown.hidden, 2);
});

// ---- #65: news and official alerts, from allow-listed feeds only ----
const sources = { ...sampleSources, districtAdmin: { ...sampleSources.districtAdmin, hosts: ['orders.example.gov.in'] }, cityNews: { ...sampleSources.cityNews, hosts: ['news.example.com'] } };
const news = (items, extra = {}) => ({ source: 'cityNews', fetchedAt: '07:40', items, ...extra });
const official = (items, extra = {}) => ({ source: 'districtAdmin', fetchedAt: '07:35', items, ...extra });
const story = (id, headline, extra = {}) => ({ id, headline, at: '07:20', scope: 'city', ...extra });
const fed = (feeds, opts = {}) => describeAdvice([], views, { day, grades, now: replayNow, feeds, sources, ...opts });

test('every news or official item names its issuer, time, scope, expiry and kind; others are ignored', () => {
  const advice = fed([news([story('n1', 'Fog slows morning traffic', { url: 'https://news.example.com/fog' })]), official([story('o1', 'Odd-even rule for cars', { scope: 'district', until: '20:00' })])]);
  assert.deepEqual(advice.items.map(i => [i.title, i.badge, i.source, i.until]), [
    ['Fog slows morning traffic', 'News, not from your school', 'city news desk, 7:20\u00a0am · Whole city', 'until 1:20\u00a0pm'], // the source's 6 h expiry
    ['Odd-even rule for cars', 'Official', 'district administration, 7:20\u00a0am · This district', 'until 8:00\u00a0pm'], // its own expiry
  ]);
  assert.deepEqual(advice.items.map(i => i.lines), [['Not from your school. Check with the school.'], ['Not from your school. Check with the school.']]);
  assert.equal(advice.items[0].url, 'https://news.example.com/fog');
  // Links only over https to the source's own site.
  for (const url of ['http://news.example.com/fog', 'https://elsewhere.example.net/x', 'javascript:alert(1)', 'not a url']) {
    assert.equal(fed([news([story('n1', 'Fog', { url })])]).items[0].url, null, url);
  }
  // A source not on the allow-list is ignored entirely; items without a scope, headline or time too.
  assert.deepEqual(fed([{ source: 'someBlog', fetchedAt: '07:40', items: [story('b1', 'Schools shut!')] }]).items, []);
  assert.deepEqual(fed([{ source: 'someBlog', fetchedAt: '07:40', items: [] }]).failed, []);
  assert.deepEqual(fed([news([story('a', 'No scope', { scope: 'planet' }), story('b', '  '), story('c', 'No time', { at: 'early' }), { id: 'd' }])]).items, []);
  // The sample feed shows its one news item, marked as news, beside the sample alerts.
  const sample = describeAdvice(sampleAdvice, views, { day, grades, now: replayNow, feeds: sampleFeeds, sources: sampleSources });
  assert.equal([...sample.items, ...sample.more].filter(i => i.badge === 'News, not from your school').length, 1);
});

test('a closure headline leaves the plan, its evidence and the school-change alerts identical', () => {
  const planBefore = JSON.stringify(after);
  const viewsBefore = JSON.stringify(views);
  const widgetBefore = JSON.stringify(describeWidget(after, views));
  const diffBefore = JSON.stringify(diffPlans(before, after, pupils));
  // From the news, even with an effect code: a plain heads-up, never a conflict.
  const headline = fed([news([story('n9', 'All schools to stay shut tomorrow', { effect: 'schoolsClosed', grades: 'all' })])]);
  assert.equal(headline.items[0].conflict, false);
  assert.equal(headline.items[0].badge, 'News, not from your school');
  // From an official source: shown first and prominently, "check both sources", never hidden.
  const order = fed([news([story('n1', 'Fog'), story('n2', 'Rain'), story('n3', 'Cold')]), official([story('o1', 'Order: schools closed on 21 Jan', { effect: 'schoolsClosed', grades: 'all' })])], { hidden: ['districtAdmin:o1'] });
  assert.equal(order.items[0].id, 'districtAdmin:o1');
  assert.equal(order.items[0].conflict, true);
  assert.equal(order.items[0].lines[0], 'The school’s answer for Kabir and Mira says otherwise. Check both sources before you go.');
  assert.equal(order.items.length, MAX_ITEMS);
  // Nothing about the school changed.
  assert.equal(JSON.stringify(after), planBefore);
  assert.equal(JSON.stringify(views), viewsBefore);
  assert.equal(JSON.stringify(describeWidget(after, views)), widgetBefore);
  assert.equal(JSON.stringify(diffPlans(before, after, pupils)), diffBefore);
  assert.deepEqual(after.children.map(c => c.lessons.evidence), JSON.parse(planBefore).children.map(c => c.lessons.evidence));
});

test('retracted, repeated, late and failed feeds', () => {
  // A retraction removes its item, but only its own source can retract it.
  const retracted = fed([news([story('n1', 'Bridge closed'), { id: 'n2', retracts: 'n1', at: '08:00' }]), official([story('o1', 'Bridge closed for repairs')])]);
  assert.deepEqual(retracted.items.map(i => i.id), ['districtAdmin:o1']);
  assert.deepEqual(fed([news([story('n1', 'Bridge closed')]), official([{ id: 'x', retracts: 'n1', at: '08:00' }])]).items.map(i => i.id), ['cityNews:n1']);
  // The same story from two sources shows once, the official one; the same item twice, the newest.
  const twice = fed([news([story('n1', 'Metro line shut!')]), official([story('o1', 'Metro line shut')])]);
  assert.deepEqual(twice.items.map(i => i.id), ['districtAdmin:o1']);
  assert.deepEqual(fed([news([story('n1', 'Metro line shut', { at: '07:00' }), story('n1b', 'Metro  line shut.', { at: '07:30' })])]).items.map(i => i.source), ['city news desk, 7:30\u00a0am · Whole city']);
  // A late feed, older than its source allows on the day itself, is named, not read as calm.
  const at = time => new Date(`${day}T${time}:00+05:30`);
  const late = fed([news([story('n1', 'Fog')], { fetchedAt: '07:00' })], { now: at('09:30') });
  assert.deepEqual(late.items, []);
  assert.deepEqual(late.failed, ['city news desk']);
  assert.deepEqual(fed([news([story('n1', 'Fog')], { fetchedAt: '07:00' })], { now: at('08:30') }).items.length, 1, 'still within 2 h');
  assert.equal(fed([news([story('n1', 'Fog')], { fetchedAt: '07:00' })]).items.length, 1, 'a replay day is not judged by today’s clock');
  // A failed or unreadable feed is named too; the other feeds still show.
  const failed = fed([news([], { failed: true }), official([story('o1', 'Odd-even rule')]), { source: 'cityNews', fetchedAt: '07:40', items: 'oops' }]);
  assert.deepEqual(failed.failed, ['city news desk']);
  assert.deepEqual(failed.items.map(i => i.id), ['districtAdmin:o1']);
  // An item that expired on the day itself is gone; one item with nothing else still shows the section.
  assert.deepEqual(fed([news([story('n1', 'Fog', { until: '08:00' })])], { now: at('08:00') }).items, []);
  assert.deepEqual(collectFeeds(null, { day }), { alerts: [], failed: [], checked: [] });
});

test('feeds and items from the future are never current (Codex, #96)', () => {
  const at = time => new Date(`${day}T${time}:00+05:30`);
  // At 06:30, a feed claiming to be fetched at 20:00 is named as not checked, not shown.
  const future = fed([news([story('n1', 'Evening traffic jam', { at: '20:00' })], { fetchedAt: '20:00' })], { now: at('06:30') });
  assert.deepEqual([future.items, future.failed], [[], ['city news desk']]);
  // A good feed's item published at 08:00 shows only from 08:00.
  const later = [news([story('n1', 'Fog', { at: '08:00' })], { fetchedAt: '06:00' })];
  assert.deepEqual(fed(later, { now: at('06:30') }).items, []);
  assert.equal(fed(later, { now: at('08:00') }).items.length, 1);
  // The evening before, today's news isn't about the plan day; an item dated for it is.
  const eve = new Date('2026-01-20T20:00:00+05:30');
  const tonight = [news([story('n1', 'Fog tonight', { at: '19:30' }), story('n2', 'Roadworks on the 21st', { at: '19:00', date: day })], { fetchedAt: '19:45' })];
  assert.deepEqual(fed(tonight, { now: eve }).items.map(i => i.id), ['cityNews:n2']);
  // The replay day, long past, keeps its feeds as they stood.
  assert.equal(fed(later).items.length, 1);
});

// Vedanshu's review of #96: another day's copy of a story, or an expired one, never hides today's.
test('the same story from another day or already expired never hides the current item', () => {
  const now = at('07:40');
  const today = story('c21', 'Schools in the district closed', { at: '07:15', date: day, scope: 'district', effect: 'schoolsClosed', grades: 'all' });
  const yesterday = story('c20', 'Schools in the district closed', { at: '07:20', date: '2026-01-20', scope: 'district', effect: 'schoolsClosed', grades: 'all' });
  for (const items of [[today, yesterday], [yesterday, today]]) { // both arrival orders
    const advice = fed([official(items)], { now });
    assert.deepEqual(advice.items.map(i => i.id), ['districtAdmin:c21']);
    assert.equal(advice.items[0].conflict, true);
  }
  // Across midnight: last night's 23:50 copy (dated the day before) and this morning's 00:10 one.
  const night = story('n1', 'Schools in the district closed', { at: '23:50', date: '2026-01-20', scope: 'district', effect: 'schoolsClosed', grades: 'all' });
  const morning = story('n2', 'Schools in the district closed', { at: '00:10', date: day, scope: 'district', effect: 'schoolsClosed', grades: 'all' });
  for (const items of [[night, morning], [morning, night]]) {
    assert.deepEqual(fed([official(items, { fetchedAt: '07:35' })], { now }).items.map(i => i.id), ['districtAdmin:n2']);
  }
  // An expired copy with a later time doesn't beat a current one either.
  const expired = story('e1', 'Schools in the district closed', { at: '07:30', until: '07:35', date: day, scope: 'district', effect: 'schoolsClosed', grades: 'all' });
  assert.deepEqual(fed([official([today, expired])], { now }).items.map(i => i.id), ['districtAdmin:c21']);
  // A retraction still removes only its own source's item.
  const pulled = fed([official([today, { id: 'r1', retracts: 'c21', at: '07:30' }])], { now });
  assert.deepEqual(pulled.items, []);
});

// Vedanshu's second review of #96: an order names only the classes it covers.
test('a closure order is a conflict only for the children in its class scope', () => {
  const now = at('07:40');
  const closure = (id, g, headline = 'Schools in the district closed') => story(id, headline, { at: '07:15', date: day, scope: 'district', effect: 'schoolsClosed', ...(g === undefined ? {} : { grades: g }) });
  const conflictFor = g => fed([official([closure('c', g)])], { now }).items.filter(i => i.conflict).map(i => i.refs);
  assert.deepEqual(conflictFor([1]), [], 'class I only: neither child');
  assert.deepEqual(fed([official([closure('c', [1])])], { now }).items, [], 'not about these children, so not shown');
  assert.deepEqual(conflictFor([4]), [['M']]);
  assert.deepEqual(conflictFor([8]), [['K']]);
  assert.deepEqual(conflictFor('all'), [['K', 'M']]);
  const mira = fed([official([closure('c', [4])])], { now }).items[0];
  assert.equal(mira.lines.at(-1), 'The school’s answer for Mira says otherwise. Check both sources before you go.');
  // No scope, or a malformed one: an unverified heads-up, never a conflict.
  for (const g of [undefined, [], [0], [13], ['8'], 'some']) {
    const items = fed([official([closure('c', g)])], { now }).items;
    assert.equal(items.length, 1);
    assert.equal(items[0].conflict, false);
    assert.deepEqual(items[0].lines, ['Not from your school. Check with the school.']);
  }
  // Two similar headlines for different classes stay two stories.
  const both = fed([official([closure('a', [1], 'Schools closed for junior classes'), closure('b', [8], 'Schools closed for junior classes.')])], { now }).items;
  assert.deepEqual(both.map(i => [i.id, i.refs]), [['districtAdmin:b', ['K']]]);
  // Without class numbers for the children, a scoped order names nobody.
  assert.deepEqual(describeAdvice([], views, { day, now, feeds: [official([closure('c', [8])])], sources }).items, []);
  // Code alerts follow the same rule.
  assert.equal(describeAdvice([alert('o', 'schoolsClosed', { issuer: 'districtAdmin' })], views, { day, grades, now: replayNow }).items[0].conflict, false);
});

test('a paid source stays off until a budget alert is set for it (#68)', () => {
  const feeds = [{ source: 'cityNews', fetchedAt: '07:40', items: [{ id: 'p1', headline: 'Paid feed headline', at: '07:20', scope: 'city' }] }];
  const now = new Date(`${day}T08:00:00+05:30`);
  const with_ = extra => collectFeeds(feeds, { day, now, sources: { cityNews: { ...sampleSources.cityNews, ...extra } } }).alerts.length;
  assert.equal(with_({}), 1); // a free source, as today
  assert.equal(with_({ cost: 'paid' }), 0);
  assert.equal(with_({ cost: 'paid', budgetAlert: 'yes' }), 0); // only an explicit true
  assert.equal(with_({ cost: 'paid', budgetAlert: true }), 1);
});

test('the heads-up section lists its allowed sources in words (#68)', async () => {
  const { describeSources } = await import('./advice.js');
  const rows = describeSources(sampleSources);
  assert.deepEqual(rows.map(r => r.name), Object.keys(sampleSources).map(id => copy.advice.issuers[id]));
  assert.ok(rows.every(r => r.name && r.details), 'every source has a name and a kind');
  const news = rows.find(r => r.name === copy.advice.issuers.cityNews);
  assert.match(news.details, /^news · used if checked in the last 120 min$/);
  // A paid source says it stays off until a budget alert is set; a free one does not.
  const paid = describeSources({ cityNews: { kind: 'news', cost: 'paid' } });
  assert.match(paid[0].details, /paid: off until a budget alert is set/);
  const budgeted = describeSources({ cityNews: { kind: 'news', cost: 'paid', budgetAlert: true } });
  assert.doesNotMatch(budgeted[0].details, /paid/);
  assert.deepEqual(describeSources({}), []);
  assert.deepEqual(describeSources(undefined), []);
  const src = readFileSync(new URL('./advice.js', import.meta.url), 'utf8');
  assert.match(src, /sourceList\(sources, t\)/, 'the list is rendered under the heads-ups');
  const app = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
  assert.match(app, /demo && !carriesAdvice\(plan\) && renderSources\(sampleSources\)/, 'only the sample replay shows the list');
});
