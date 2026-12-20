// The replay itself, and proof that it notices mistakes. Needs the winter contract from #117:
// KSH_V2_CHECKOUT=<checkout> node --test review/winter/replay.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { documentOf, entry, linesOf, loadApi, loadRegister, openCampus } from './adapter.mjs';
import { checkClauses, checkFamilies, checkScenarios } from './check.mjs';
import { coverage, reviewed, secondReview } from './report.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const api = await loadApi(resolve(process.env.KSH_V2_CHECKOUT ?? join(here, '../..')));
// The CI job sets KSH_REQUIRE_REPLAY, so a missing checkout can't pass as a skip there.
const skip = !api && !process.env.KSH_REQUIRE_REPLAY && 'this checkout has no contract from #117';
const it = (name, fn) => test(name, { skip }, () => { assert.ok(api, 'no checkout with the winter contract'); return fn(); });

const failuresOf = async register => [
  ...(await checkScenarios(api, register)).flatMap(r => r.failures.map(f => `${r.case_id}: ${f}`)), ...await checkClauses(api, register)];
const row = (register, id) => register.clauses.find(c => c.clause_id === id);
// Changes the data, not the expected answers, and returns what the replay says about it.
async function mutate(change) {
  const register = loadRegister();
  change(register);
  const failures = await failuresOf(register);
  assert.ok(failures.length, 'the replay did not notice');
  return failures.join('\n');
}

it('every answer is exactly the expected one', async () => {
  const register = loadRegister();
  assert.deepEqual(await failuresOf(register), []);
  assert.equal(register.scenarios.filter(s => s.set === 'DEV').length, 26);
});

it('results.csv is what a fresh run gives', async () => {
  const saved = readFileSync(join(here, 'results.csv'), 'utf8').trim().split('\n').slice(1);
  const fresh = (await checkScenarios(api, loadRegister())).map(r =>
    [r.case_id, r.set, r.observed_action, r.authority, r.verdict, r.known_gap, r.failures.length ? 'FAIL' : 'PASS'].join(','));
  assert.deepEqual(saved, fresh);
});

it('siblings asked together each get their own answer', async () => {
  const { checked, failures } = await checkFamilies(api, loadRegister());
  assert.deepEqual(failures, []);
  assert.ok(checked >= 12, String(checked));
});

test('the coverage table and the review sheet are up to date', () => {
  const register = loadRegister(), file = name => readFileSync(join(here, name), 'utf8');
  assert.equal(file('coverage.csv'), coverage(register));
  if (!reviewed()) assert.equal(file('second-review.csv'), secondReview(register));
});

it('1. a changed value fails: morning bus delay 70 to 40', async () => {
  assert.match(await mutate(r => { row(r, 'B092-11').value = '40'; }), /NOI-1c: extra journey: TO_SCHOOL DELAY 40/);
});

it('2. an added time fails: 12:30 finish for Pre Primary on Saturday', async () => {
  assert.match(await mutate(r => { r.clauses.push({ ...row(r, 'RJ1-06'), clause_id: 'RJ1-99', weekdays: '6' }); }), /JAI-3: extra hours: END 12:30/);
});

it('3. a changed class list fails: Class VIII moved into the campus group', async () => {
  assert.match(await mutate(r => { row(r, 'B092-08').grade_or_group = 'VIII-XII'; }), /B092-08: CONFLICT <B092-05,B092-08> instead of IN_PERSON/);
  assert.match(await mutate(r => { row(r, 'LDK1-01').grade_or_group = 'ALL'; }), /KAR-1b: extra orders: LDK1-01/);
});

it('4. a changed institution type or district fails', async () => {
  const ldk = r => r.sources.find(s => s.source_id === 'LDK1');
  assert.match(await mutate(r => { ldk(r).institution_types = 'GOVERNMENT'; }), /KAR-1a: http: expected 200, got 422/);
  assert.match(await mutate(r => { ldk(r).institution_types += ',KENDRIYA_VIDYALAYA'; }), /PRB-KAR-KV: http: expected 422, got 200/);
  assert.match(await mutate(r => { ldk(r).area = 'leh'; }), /KAR-2: http: expected 422, got 200/);
});

it('5. a removed citation fails', async () => {
  assert.match(await mutate(r => { row(r, 'B092-08').printed_anchor = ''; }), /NOI-1c: imports: .*INVALID_NOTICE/);
  assert.match(await mutate(r => { r.sources.find(s => s.source_id === 'RJ1').sha256 = ''; }), /JAI-1: imports: .*INVALID_NOTICE/);
});

it('6. an unknown source fails without a crash or an answer', async () => {
  assert.match(await mutate(r => { r.scenarios.find(s => s.case_id === 'NOI-1c').source_ids = 'FORWARD9'; }), /NOI-1c: stopped: FORWARD9 is not in sources\.csv/);
});

it('7. a refused publication leaves the approved notice alone, and a head that moves is noticed', async () => {
  const guarded = (await checkScenarios(api, loadRegister())).filter(r => r.seen.guard === 'HEAD_UNCHANGED').map(r => r.case_id);
  assert.deepEqual(guarded, ['GRD-5', 'GRD-6', 'PRB-GRD-ANCHOR', 'PRB-GRD-SOURCE', 'PRB-GRD-BLOCK']);
  // A refusal that still moves the approved head.
  let moved;
  const leaky = { ...api,
    createMemoryStore: () => {
      moved = false;
      const store = api.createMemoryStore(), read = store.readHead;
      return Object.assign(store, { readHead: async id => { const head = await read(id); return moved ? { ...head, revision: head.revision + 1 } : head; } });
    },
    createCampusHandler: (store, inputs) => {
      const handler = api.createCampusHandler(store, inputs);
      return async (event, context) => {
        const r = await handler(event, context);
        if (r.statusCode === 422 && event.routeKey.endsWith('/notices')) moved = true;
        return r;
      };
    } };
  const seen = (await checkScenarios(leaky, loadRegister())).find(r => r.case_id === 'PRB-GRD-ANCHOR');
  assert.ok(seen.failures.includes('guard: expected HEAD_UNCHANGED, got HEAD_CHANGED'), seen.failures.join());
});

it('a widened weekday or academic year fails', async () => {
  assert.match(await mutate(r => { row(r, 'RJ1-01').weekdays += ',7'; }), /PRB-JAI-SUN: /);
  assert.match(await mutate(r => { Object.assign(r.sources.find(s => s.source_id === 'RJ1'), { academic_from: '2026-01-01', academic_through: '2026-12-31' }); }), /RJ1|JAI/);
  assert.match(await mutate(r => { row(r, 'HP3-02').effective_through = '2025-02-16'; }), /SHI-2a|HP3/);
});

it('a request turned into a rule, or a boarder line shown to a day pupil, fails', async () => {
  assert.match(await mutate(r => { row(r, 'RJ1-09').force = 'RULE'; }), /JAI-2: extra hours: REPORT 08:25 FAMILY_DROP_OFF RULE/);
  assert.match(await mutate(r => { r.scenarios.find(s => s.case_id === 'SHI-1b').boarding = 'BOARDER'; }), /SHI-1b: must never show: Hostel/);
});

it('a known gap that closes must be taken off the list', async () => {
  // Made up, so this doesn't lean on a real gap: the last line of the Noida notice ends a day early.
  const early = gap => r => {
    row(r, 'B092-16').effective_through = '2024-01-17';
    r.gaps.cases['PRB-TBA-18'] = { now: { http: 422, imports: ['B092 200'], ...gap } };
  };
  const register = loadRegister();
  early({ error: 'UNSUPPORTED_DAY' })(register);
  assert.deepEqual(await failuresOf(register), []);
  assert.match(await mutate(early({ error: 'INVALID_REQUEST' })), /PRB-TBA-18: error/);
  assert.match(await mutate(r => { r.gaps.cases['NOI-1c'] = { now: r.expected.cases['NOI-1c'] }; }), /NOI-1c: known gap is gone/);
  assert.match(await mutate(r => { r.gaps.cases['NOI-1a'] = { extra: { hours: ['END 15:00 <B092-10>'] } }; }), /NOI-1a: known gap is gone/);
});

it('an extended break asks the family to confirm the old return date and session start', async () => {
  const register = loadRegister(), school = 'dav-new-shimla', calendar = documentOf(register, 'HP3', school);
  const lesson = calendar.facts.find(f => f.topic === 'lessons');
  const issued = '2025-02-10', longer = { ...lesson, id: 'LONGER-1', issued, value: 'HOLIDAY', from: issued, through: '2025-02-28' };
  const notice = entry('LONGER', 'https://synthetic.example.org/notice', 'a'.repeat(64), issued, [longer]);
  const hostel = 'Check with school: Confirm the hostel return date before travelling. <HP3-01,LONGER-1>';
  const session = 'Check with school: Confirm the new session date. <HP3-04,LONGER-1>';
  for (const [day, boarder, dayPupil] of [['2025-02-13', [hostel], []], ['2025-02-17', [session], [session]]]) {
    const campus = await openCampus(api, register, school, day, { documents: [calendar, notice] });
    for (const doc of [calendar, notice]) assert.equal((await campus.publish(doc)).http, 200);
    const answer = await campus.plan(10, 'YES'), got = linesOf(api, answer, 'BOARDER');
    // Both notices are cited, and no old date is given as the day to travel.
    assert.deepEqual([got.action, got.device, linesOf(api, answer, 'DAY').device], ['NO_CLASS', boarder, dayPupil]);
    assert.ok(got.events.length && got.events.every(e => e.startsWith('CHECK_SCHOOL') && !e.includes(day)), got.events.join());
  }
});

// Vedanshu's test. The two ways must not be swapped, and a child at home has no bus.
it('each way shows its own bus delay, only to a child who travels, and a later notice changes one way', async () => {
  const register = loadRegister();
  const { campus_id: school, target_day: day } = register.scenarios.find(s => s.case_id === 'NOI-1c');
  const original = documentOf(register, 'B092', school), trip = original.facts.find(f => f.id === 'B092-11');
  const change = entry('SYNBUS', 'https://synthetic.example.org/notice', 'a'.repeat(64), day, [
    { ...trip, id: 'SYNBUS-1', issued: day, from: day, through: day, value: '20 minutes later than the usual schedule' }]);
  const campus = await openCampus(api, register, school, day, { documents: [original, change] });
  for (const [doc, offset, cite] of [[original, 70, 'B092-11'], [change, 20, 'SYNBUS-1']]) {
    assert.equal((await campus.publish(doc)).http, 200);
    const answer = await campus.family([[9, 'YES'], [4, 'YES']]);
    assert.equal(answer.http, 200);
    const [commuter, online] = answer.data.children;
    assert.deepEqual([commuter.action, online.action], ['GO_FOR_CLASS', 'ONLINE']);
    for (const [direction, label, minutes, id] of [['TO_SCHOOL', 'To school', offset, cite], ['FROM_SCHOOL', 'Going home', 40, 'B092-12']]) {
      const options = { direction, now: new Date(`${day}T01:00:00Z`) };
      assert.deepEqual(api.nightBefore(commuter, options), [{ label, text: `${minutes} minutes later than the usual schedule`, evidence: [id] }]);
      assert.deepEqual(api.nightBefore(online, options), []);
      // Also when bus lines are still in the plan of a child who stays at home.
      assert.deepEqual(api.nightBefore({ ...commuter, action: 'ONLINE' }, options), []);
      assert.ok(!api.nightBefore(commuter, { ...options, stale: true }).some(line => line.text.includes('minutes')));
    }
  }
});

it('dropping any one instruction that reaches a parent is noticed', async () => {
  const ids = Object.entries(loadRegister().expected.clauses).filter(([, v]) => v).map(([id]) => id);
  assert.equal(ids.length, 42);
  for (const id of ids) {
    const register = loadRegister();
    register.clauses = register.clauses.filter(c => c.clause_id !== id);
    assert.ok((await failuresOf(register)).some(f => f.startsWith(id)), id);
  }
});
