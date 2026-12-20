// The last two family instructions, RJ1-07 (buses follow the new hours) and LDK1-02 (the break leaves
// out X and XII), and what they must never turn into. Needs the contract from #117, like replay.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { documentOf, entry, linesOf, loadApi, loadRegister, openCampus } from './adapter.mjs';

const api = await loadApi(resolve(process.env.KSH_V2_CHECKOUT ?? fileURLToPath(new URL('../..', import.meta.url))));
const skip = !api && !process.env.KSH_REQUIRE_REPLAY && 'this checkout has no contract from #117';
const it = (name, fn) => test(name, { skip }, () => { assert.ok(api, 'no checkout with the winter contract'); return fn(); });
const register = loadRegister();
const source = id => register.sources.find(s => s.source_id === id);
const URL_MADE_UP = 'https://synthetic.example.org/notice', DIGEST = 'a'.repeat(64);

const JAIPUR = 'ryan-edunation-jaipur', THURSDAY = '2023-11-30', SATURDAY = '2023-12-02';
const circular = documentOf(register, 'RJ1', JAIPUR);
async function jaipur(day, grade = 5, later) {
  const documents = later ? [circular, later] : [circular];
  const campus = await openCampus(api, register, JAIPUR, day, { documents });
  for (const doc of documents) assert.equal((await campus.publish(doc)).http, 200);
  const answer = await campus.plan(grade, 'YES');
  return { campus, answer, child: answer.data.children?.[0], lines: linesOf(api, answer, 'UNKNOWN') };
}
const busLines = child => api.nightBefore(child, { direction: 'TO_SCHOOL' }).filter(l => /bus|to school/i.test(l.label));
// A made-up later notice that says whether there are lessons.
const lessons = (day, value) => entry('LATER', URL_MADE_UP, DIGEST, day, [{
  id: 'LATER-1', schoolId: JAIPUR, issuer: JAIPUR, series: 'winter', issued: day, grades: [5], page: 1, anchor: 'Line 1', from: day, through: day, topic: 'lessons', value }]);

it('RJ1-07 says the buses follow the new hours, and invents no trip, time, delay or lesson', async () => {
  for (const day of [THURSDAY, SATURDAY]) {
    const { campus, answer, child } = await jaipur(day);
    assert.deepEqual([child.transport.state, child.transport.value, child.transport.evidence], ['KNOWN', 'FOLLOWS_NEW_HOURS', ['RJ1-07']]);
    assert.deepEqual([child.action, child.lessons.state, child.pickupTime, child.journey, child.advice.showTravel], ['CHECK_SCHOOL', 'UNKNOWN', null, [], false]);
    const [line, ...more] = busLines(child);
    assert.deepEqual([line.text, line.evidence, more], ['Buses follow the revised school hours. Stop times are unknown.', ['RJ1-07'], []]);
    const { data } = await campus.evidence(answer.data.revision, 'RJ1-07');
    assert.deepEqual([data.page, data.anchor, data.sourceDigest], [1, 'Paragraph 4', source('RJ1').sha256]);
  }
});

it('RJ1-07 stops where the circular stops: no Sunday, nothing before it starts, no later year', async () => {
  for (const day of ['2023-12-03', '2023-11-27', '2024-12-05']) {
    const { answer } = await jaipur(day);
    assert.deepEqual([day, answer.http, answer.data.error], [day, 422, 'UNSUPPORTED_DAY']);
  }
});

it('RJ1-07 sends nobody to a bus when a later notice says there is no school', async () => {
  for (const value of ['HOLIDAY', 'ONLINE']) {
    const { child } = await jaipur(THURSDAY, 5, lessons(THURSDAY, value));
    assert.deepEqual([child.advice.showTravel, busLines(child)], [false, []], value);
  }
  // With lessons on campus the line stays, and is still not a trip.
  const { child } = await jaipur(THURSDAY, 5, lessons(THURSDAY, 'IN_PERSON'));
  assert.deepEqual([child.action, child.journey, child.pickupTime, busLines(child).map(l => l.label)], ['GO_FOR_CLASS', [], null, ['Bus schedule']]);
});

const KARGIL = 'fictional-kargil-campus', DAY = '2026-01-05';
async function kargil(children, { feed, documents = [], campusId = KARGIL } = {}) {
  const campus = await openCampus(api, register, campusId, DAY, { orderSource: 'LDK1', documents, feed });
  for (const doc of documents) assert.equal((await campus.publish(doc)).http, 200);
  return campus.family(children.map(grade => [grade, 'YES']));
}
const only = (...ids) => feed => ({ ...feed, records: feed.records.filter(r => ids.includes(r.id)) });
const advice = child => [child.action, child.advice.authorityAction, child.advice.showTravel, child.advice.items.map(i => i.id).sort()];

it('LDK1-02 and LDK1-03 stand side by side, for X and XII only', async () => {
  const { data } = await kargil([8, 10, 11, 12]);
  const both = ['CHECK_SCHOOL', 'CHECK_TIMETABLE', false, ['LDK1-02', 'LDK1-03']], onBreak = ['CHECK_SCHOOL', 'NO_CLASS', false, ['LDK1-01']];
  assert.deepEqual(data.children.map(advice), [onBreak, both, onBreak, both]);
  const items = data.children[1].advice.items;
  assert.deepEqual(items.map(i => [i.id, i.effects, i.sourceType, i.from, i.through]).sort(), [
    ['LDK1-02', ['BREAK_EXEMPT'], 'PRESS_RELEASE', '2025-12-15', '2026-03-10'],
    ['LDK1-03', ['REMEDIAL_CONTINUES'], 'PRESS_RELEASE', '2025-12-15', '2026-03-10']]);
  const [line, ...more] = api.nightBefore(data.children[1]);
  assert.deepEqual([line.text, line.orderId, line.sourceType, line.source, more],
    ['This break excludes your class. Check the timetable.', 'LDK1-02', 'PRESS_RELEASE', source('LDK1').official_url, []]);
  assert.deepEqual(api.nightBefore(data.children[0]), []);
});

it('each of the two is an instruction of its own, and the exception alone opens no school', async () => {
  const exception = await kargil([10], { feed: only('LDK1-02') });
  assert.deepEqual(advice(exception.data.children[0]), ['CHECK_SCHOOL', 'CHECK_SCHOOL', false, ['LDK1-02']]);
  const remedial = await kargil([10], { feed: only('LDK1-03') });
  assert.deepEqual(advice(remedial.data.children[0]), ['CHECK_SCHOOL', 'CHECK_TIMETABLE', false, ['LDK1-03']]);
});

it('a vacation order that does cover Class X stops travel, whatever the school and the exception say', async () => {
  const fact = { schoolId: KARGIL, issuer: KARGIL, series: 'winter', issued: DAY, grades: [10], page: 1, anchor: 'Line 1', from: DAY, through: DAY };
  // Made up: the school itself opens for Class X, with a bus and something to bring.
  const open = entry('SYNOPEN', URL_MADE_UP, DIGEST, DAY, [
    { ...fact, id: 'SYNOPEN-1', topic: 'lessons', value: 'IN_PERSON' },
    { ...fact, id: 'SYNOPEN-2', topic: 'journey', direction: 'TO_SCHOOL', service: 'DELAY', value: '20 minutes later than the usual schedule' },
    { ...fact, id: 'SYNOPEN-3', topic: 'preparation', activity: 'School day', item: 'uniform', audience: 'CAMPUS', obligation: 'REQUIRED', value: 'Winter uniform' }]);
  const ask = async feed => (await kargil([10], { documents: [open], feed })).data.children[0];
  const shown = child => api.nightBefore(child, { direction: 'TO_SCHOOL' }).map(l => l.label);
  const before = await ask();
  assert.deepEqual([before.action, before.advice.showTravel, shown(before)], ['GO_FOR_CLASS', true, ['Break exception', 'Required', 'To school']]);
  const vacation = feed => ({ ...feed, records: [...feed.records, { ...feed.records.find(r => r.id === 'LDK1-01'), id: 'SYN-VACATION', excludedGrades: [] }] });
  const after = await ask(vacation);
  assert.deepEqual([after.advice.status, after.advice.authorityAction, after.advice.showTravel, shown(after)],
    ['CHECK_BOTH_SOURCES', 'CHECK_BOTH_SOURCES', false, ['Check both sources']]);
  // The exception against the vacation on its own, with no remedial line and no school notice to show the clash.
  const bare = (await kargil([10], { feed: feed => only('LDK1-02', 'SYN-VACATION')(vacation(feed)) })).data.children[0];
  assert.deepEqual([advice(bare), shown(bare)], [['CHECK_SCHOOL', 'CHECK_BOTH_SOURCES', false, ['LDK1-02', 'SYN-VACATION']], ['Check both sources']]);
  // Every order stays on view, so the family can open all of them.
  assert.deepEqual(after.advice.items.map(i => i.id).sort(), ['LDK1-02', 'LDK1-03', 'SYN-VACATION']);
});

it('a Kendriya Vidyalaya pupil in X or XII gets none of it: which calendar holds there is not settled', async () => {
  const { http, data } = await kargil([10, 12], { campusId: 'fictional-kargil-kv' });
  assert.deepEqual([http, data.error], [422, 'UNSUPPORTED_DAY']);
});
