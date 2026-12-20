// The last two family instructions, RJ1-07 (buses follow the new hours) and LDK1-02 (the break leaves
// out X and XII), and what they must never turn into. Needs the contract from #117, like replay.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { documentOf, entry, linesOf, loadApi, loadRegister, openCampus } from './adapter.mjs';

const checkout = resolve(process.env.KSH_V2_CHECKOUT ?? fileURLToPath(new URL('../..', import.meta.url)));
const api = await loadApi(checkout);
const skip = !api && !process.env.KSH_REQUIRE_REPLAY && 'this checkout has no contract from #117';
const it = (name, fn) => test(name, { skip }, () => { assert.ok(api, 'no checkout with the winter contract'); return fn(); });
const register = loadRegister();
const source = id => register.sources.find(s => s.source_id === id);
const URL_MADE_UP = 'https://synthetic.example.org/notice', DIGEST = 'a'.repeat(64);

const JAIPUR = 'ryan-edunation-jaipur', THURSDAY = '2023-11-30', SATURDAY = '2023-12-02';
const circular = documentOf(register, 'RJ1', JAIPUR);
async function jaipur(day, grade = 5, later, first = circular) {
  const documents = later ? [first, later] : [first];
  const campus = await openCampus(api, register, JAIPUR, day, { documents });
  for (const doc of documents) assert.equal((await campus.publish(doc)).http, 200);
  const answer = await campus.plan(grade, 'YES');
  return { campus, answer, child: answer.data.children?.[0], lines: linesOf(api, answer, 'UNKNOWN') };
}
const busLines = child => api.nightBefore(child, { direction: 'TO_SCHOOL' }).filter(l => /bus|to school/i.test(l.label));
// A made-up later notice that says whether there are lessons.
const lessons = (day, value) => entry('LATER', URL_MADE_UP, DIGEST, day, [{
  id: 'LATER-1', schoolId: JAIPUR, issuer: JAIPUR, series: 'winter', issued: day, grades: [5], page: 1, anchor: 'Line 1', from: day, through: day, topic: 'lessons', value }]);

const BUS = 'Buses follow the revised school hours. Stop times are unknown.';
const PRINTED = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

it('RJ1-07 says the buses follow the new hours, and invents no trip, time, delay or lesson', async () => {
  for (const [day, grade, id] of [[THURSDAY, 5, 'RJ1-07_1'], [SATURDAY, 5, 'RJ1-07_1'], [THURSDAY, 'PrePrimary', 'RJ1-07_2']]) {
    const { campus, answer, child } = await jaipur(day, grade);
    assert.deepEqual([child.transport.state, child.transport.value, child.transport.evidence], ['KNOWN', 'FOLLOWS_NEW_HOURS', [id]]);
    assert.deepEqual([child.action, child.lessons.state, child.pickupTime, child.journey, child.advice.showTravel], ['CHECK_SCHOOL', 'UNKNOWN', null, [], false]);
    const [line, ...more] = busLines(child);
    assert.deepEqual([line.text, line.evidence, more], [BUS, [id], []]);
    assert.doesNotMatch(line.text, /\d/);
    const { data } = await campus.evidence(answer.data.revision, id);
    assert.deepEqual([data.page, data.anchor, data.sourceDigest], [1, 'Paragraph 4', source('RJ1').sha256]);
  }
});

// The whole answer, on the API and on the phone. Nothing about a bus may be left anywhere in it.
it('a class with no printed hours that day gets no bus line and no clock time: XI, XII, and Pre Primary on Saturday', async () => {
  for (const [day, grade] of [[THURSDAY, 11], [THURSDAY, 12], [SATURDAY, 11], [SATURDAY, 12], [SATURDAY, 'PrePrimary']]) {
    const { answer, child, lines } = await jaipur(day, grade), who = `${grade} on ${day}`;
    assert.deepEqual(child.transport, { state: 'UNKNOWN', value: null, evidence: [] }, who);
    assert.deepEqual([child.action, child.lessons.state, child.pickupTime, child.journey, child.advice.showTravel], ['CHECK_SCHOOL', 'UNKNOWN', null, [], false], who);
    assert.doesNotMatch(JSON.stringify(answer.data), /RJ1-07|RJ1-09|RJ1-10|FOLLOWS_NEW_HOURS|\d\d:\d\d"/, who);
    assert.deepEqual(lines, {
      http: 200, revision: 1, asOf: '2023-11-24', action: 'CHECK_SCHOOL', lessons: 'UNKNOWN', transport: 'UNKNOWN', journey: [], pack: [], events: [], orders: [],
      hours: [], packIfAttending: ['uniform Winter uniform REQUIRED <RJ1-08>'], authority: null, advice: 'UNKNOWN', travel: false,
      device: ['If attending campus: Required • Winter uniform <RJ1-08>'],
    }, who);
    for (const direction of ['TO_SCHOOL', 'FROM_SCHOOL']) assert.doesNotMatch(JSON.stringify(api.nightBefore(child, { direction, attending: true })), /bus|stop time/i, who);
  }
});

it('every class and every day: bus, drop-off and gate exactly where the circular prints hours, and the uniform for every student', async () => {
  const grades = [...PRINTED, 11, 12, 'Nursery', 'Prep', 'PS', 'PP', 'PrePrimary', 'LKG', 'UKG'];
  // Monday 4 to Saturday 9 December 2023. Read off the circular, not off the register.
  for (const [day, printed] of [['2023-12-04', [...PRINTED, 'PrePrimary']], ['2023-12-05', [...PRINTED, 'PrePrimary']], ['2023-12-06', [...PRINTED, 'PrePrimary']],
    ['2023-12-07', [...PRINTED, 'PrePrimary']], ['2023-12-08', [...PRINTED, 'PrePrimary']], ['2023-12-09', PRINTED]]) {
    const seen = [];
    for (const grade of grades) {
      const { child } = await jaipur(day, grade), bus = busLines(child), who = `${grade} on ${day}`;
      const times = child.hours.filter(h => ['REPORT', 'GATE'].includes(h.slot)).map(h => [h.slot, h.value, h.force, h.audience]).sort();
      assert.deepEqual(times, printed.includes(grade) ? [['GATE', '08:30', 'STATED', 'CAMPUS'], ['REPORT', '08:25', 'REQUEST', 'FAMILY_DROP_OFF']] : [], who);
      assert.deepEqual(child.conditionalPreparation.map(p => [p.value, p.obligation, p.condition, p.evidence]), [['Winter uniform', 'REQUIRED', 'IF_ATTENDING_CAMPUS', ['RJ1-08']]], who);
      assert.deepEqual([child.action, child.lessons.state, child.preparation, child.pickupTime], ['CHECK_SCHOOL', 'UNKNOWN', [], null], who);
      assert.equal(bus.length, child.transport.state === 'KNOWN' ? 1 : 0);
      if (bus.length) {
        seen.push(grade);
        assert.deepEqual(child.hours.filter(h => ['START', 'END'].includes(h.slot)).length, 2);
      }
    }
    assert.deepEqual(seen, printed, day);
  }
});

it('the bus line follows the printed hours in the register, and nothing is borrowed from a neighbour', async () => {
  const changed = async (change, day, grade) => {
    const copy = structuredClone(register);
    change(copy);
    return busLines((await jaipur(day, grade, undefined, documentOf(copy, 'RJ1', JAIPUR))).child).length;
  };
  const without = (...ids) => r => { r.clauses = r.clauses.filter(c => !ids.includes(c.clause_id)); };
  assert.equal(await changed(without(), SATURDAY, 5), 1);
  assert.equal(await changed(without('RJ1-03', 'RJ1-04'), SATURDAY, 5), 0, 'weekday hours say nothing about Saturday');
  assert.equal(await changed(without('RJ1-03', 'RJ1-04'), THURSDAY, 5), 1);
  for (const half of ['RJ1-05', 'RJ1-06']) assert.equal(await changed(without(half), THURSDAY, 'PrePrimary'), 0, `half a day is not enough: ${half}`);
  const upTo = value => r => { for (const c of r.clauses) if (['RJ1-01', 'RJ1-02'].includes(c.clause_id)) c.grade_or_group = value; };
  assert.deepEqual([await changed(upTo('I-IX'), THURSDAY, 10), await changed(upTo('I-XI'), THURSDAY, 11), await changed(upTo('I-XI'), THURSDAY, 12)], [0, 1, 0]);
  const later = r => { for (const c of r.clauses) if (['RJ1-01', 'RJ1-02'].includes(c.clause_id)) c.effective_from = '2023-12-11'; };
  assert.equal(await changed(later, THURSDAY, 5), 0, 'hours that start after the bus line do not cover it');
});

it('the drop-off request and the gate time stay apart, stay cited, and prove neither a bus nor a school day', async () => {
  for (const [day, grade, part] of [[THURSDAY, 5, 1], [SATURDAY, 5, 1], [THURSDAY, 'PrePrimary', 2]]) {
    const { campus, answer, child, lines } = await jaipur(day, grade);
    const [gate, drop] = ['GATE', 'REPORT'].map(slot => child.hours.filter(h => h.slot === slot));
    assert.deepEqual(gate.map(h => [h.value, h.force, h.audience, h.evidence]), [['08:30', 'STATED', 'CAMPUS', [`RJ1-10_${part}`]]]);
    assert.deepEqual(drop.map(h => [h.value, h.force, h.audience, h.evidence]), [['08:25', 'REQUEST', 'FAMILY_DROP_OFF', [`RJ1-09_${part}`]]]);
    assert.deepEqual([child.action, child.lessons.state, child.journey, child.pickupTime, child.advice.showTravel], ['CHECK_SCHOOL', 'UNKNOWN', [], null, false]);
    // On the phone neither time turns into a bus time.
    assert.doesNotMatch(lines.device.join(), /8:25|8:30/);
    for (const [id, anchor] of [[`RJ1-09_${part}`, 'Closing lines'], [`RJ1-10_${part}`, 'Closing lines'], ['RJ1-08', 'Paragraph 5']]) {
      const { http, data } = await campus.evidence(answer.data.revision, id);
      assert.deepEqual([http, data.page, data.anchor, data.url, data.sourceDigest], [200, 1, anchor, source('RJ1').official_url, source('RJ1').sha256], id);
    }
  }
});

// The page reads v1 today. This is its own wording code, given the v2 answer. No browser is involved.
it('the page says "Check with school" for every class, and adds no time, bus or school day where none is printed', async () => {
  const { describeChild } = await import(pathToFileURL(resolve(checkout, 'web/view.js')));
  for (const [day, grade] of [[THURSDAY, 5], [THURSDAY, 11], [THURSDAY, 12], [THURSDAY, 'Nursery'], [SATURDAY, 'PrePrimary'], [SATURDAY, 11]]) {
    const { child, lines } = await jaipur(day, grade), who = `${grade} on ${day}`;
    const view = describeChild(child, { ref: child.ref, name: 'Asha', grade, lessonScheduled: 'YES', exam: { kind: 'UNIT', originalDate: day, scheduled: 'NO' } });
    assert.equal(view.stamp, 'Check with school', who);
    assert.match(view.next, /Check with the school before deciding/, who);
    assert.doesNotMatch(JSON.stringify(view), /8:25|8:30/, who);
    if (grade !== 5) assert.equal(view.facts.find(f => f.key === 'transport').text, 'Not stated in the notices', who);
    // Not a gap we hide: the phone helper has no such line here.
    assert.doesNotMatch(lines.device.join(), /check with school/i, who);
  }
});

it('drop-off and gate need a printed start, and are not borrowed from another class or day', async () => {
  const times = async (change, day, grade) => {
    const copy = structuredClone(register);
    change(copy);
    const { child } = await jaipur(day, grade, undefined, documentOf(copy, 'RJ1', JAIPUR));
    assert.equal(child.conditionalPreparation.length, 1, 'the uniform never depends on printed hours');
    return child.hours.filter(h => ['REPORT', 'GATE'].includes(h.slot)).length;
  };
  const without = (...ids) => r => { r.clauses = r.clauses.filter(c => !ids.includes(c.clause_id)); };
  assert.deepEqual([await times(without(), SATURDAY, 5), await times(without('RJ1-03'), SATURDAY, 5), await times(without('RJ1-03'), THURSDAY, 5)], [2, 0, 2]);
  assert.deepEqual([await times(without('RJ1-05'), THURSDAY, 'PrePrimary'), await times(without('RJ1-06'), THURSDAY, 'PrePrimary')], [0, 2]);
  const upTo = value => r => { r.clauses.find(c => c.clause_id === 'RJ1-01').grade_or_group = value; };
  assert.deepEqual([await times(upTo('I-XI'), THURSDAY, 11), await times(upTo('I-XI'), THURSDAY, 12), await times(upTo('I-IX'), THURSDAY, 10)], [2, 0, 0]);
});

it('siblings asked together each get the answer for their own class', async () => {
  const bus = `Bus schedule: ${BUS}`, uniform = 'If attending campus: Required • Winter uniform <RJ1-08>';
  for (const [day, want] of [
    [THURSDAY, [[5, `${bus} <RJ1-07_1>`], [11], [12], ['PrePrimary', `${bus} <RJ1-07_2>`]]],
    [SATURDAY, [[5, `${bus} <RJ1-07_1>`], [11], [12], ['PrePrimary']]]]) {
    const { campus } = await jaipur(day);
    const { http, data } = await campus.family(want.map(([grade]) => [grade, 'YES']));
    assert.equal(http, 200);
    for (const [i, [grade, ...line]] of want.entries()) {
      const lines = linesOf(api, { http, data: { ...data, children: [data.children[i]] } }, 'UNKNOWN');
      assert.deepEqual(lines.device, [...line, uniform], `${grade} on ${day}`);
      assert.equal(lines.hours.filter(l => /^(GATE|REPORT)/.test(l)).length, line.length ? 2 : 0, `${grade} on ${day}`);
      assert.deepEqual(lines, (await jaipur(day, grade)).lines, `${grade} on ${day}, asked alone`);
    }
  }
});

it('RJ1-07 stops where the circular stops: no Sunday, nothing before it starts, no later year', async () => {
  for (const day of ['2023-12-03', '2023-11-27', '2024-12-05']) for (const grade of [5, 11, 'PrePrimary']) {
    const { answer } = await jaipur(day, grade);
    assert.deepEqual([day, answer.http, answer.data.error], [day, 422, 'UNSUPPORTED_DAY']);
  }
});

it('RJ1-07 sends nobody to a bus when a later notice says there is no school', async () => {
  for (const value of ['HOLIDAY', 'ONLINE']) {
    const { child } = await jaipur(THURSDAY, 5, lessons(THURSDAY, value));
    assert.deepEqual([child.advice.showTravel, busLines(child)], [false, []], value);
  }
  for (const value of ['HOLIDAY', 'ONLINE']) {
    const { child } = await jaipur(THURSDAY, 5, lessons(THURSDAY, value));
    assert.deepEqual([child.hours, child.conditionalPreparation ?? [], child.preparation], [[], [], []], `${value}: no time to be there, nothing to wear`);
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
