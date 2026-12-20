// #75's test list: each kind of sudden change, run through the same steps the page uses.
// diffPlans compares the plan shown before with the new one, mergeMarks keeps the widget's
// marks until that child's page has shown them, and describeWidget reads them back.
// The plan carries no class hours yet (A), so #75's "hours extended" and "early dismissal"
// stay open. The first two tests cover the one published time it has, the bus pickup time;
// add class-hour tests beside them when A publishes school times.
// Offline tap and push denied run in a browser; see #75 for that check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pupils } from './family.js';
import { changeId, describeChild, describeWidget, deviceAlert, diffPlans, mergeMarks } from './view.js';

const load = name => JSON.parse(readFileSync(new URL(`../contracts/responses/${name}.json`, import.meta.url), 'utf8'));
const before = load('before'); // revision 1
const after = load('after'); // revision 2
const viewsOf = plan => pupils.map(p => describeChild(plan.children.find(c => c.ref === p.ref), p));
// A later revision with one child's facts changed.
const revise = (plan, revision, ref, patch) => ({ ...plan, revision, children: plan.children.map(c => (c.ref === ref ? { ...c, ...patch } : c)) });
// What the widget shows for each child after `seen` was on screen and `plan` arrived.
function step(seen, plan, marks = {}, shown = {}) {
  const diff = diffPlans(seen, plan, pupils);
  const next = mergeMarks(marks, diff);
  const widget = describeWidget(plan, viewsOf(plan), shown, {}, {}, next);
  return { diff, marks: next, rows: Object.fromEntries(widget.children.map((c, i) => [pupils[i].ref, c.changes.map(x => x.text)])) };
}
const pickup = (plan, revision, ref, time) => revise(plan, revision, ref, { pickupTime: time });
// Kabir's moved test is flagged by the plan itself; once his page showed it, it stays quiet.
const testShown = { K: viewsOf(after)[0].facts.filter(f => f.changed).map(f => changeId('K', f)) };

test('bus pickup later: marks only that child, with the new and old time', () => {
  const was = pickup(after, 3, 'K', '14:40');
  const { rows, diff } = step(was, pickup(after, 4, 'K', '15:30'), {}, testShown);
  assert.deepEqual(rows.K, ['Buses run at regular timings. Pickup at 3:30\u00a0pm. Was: Buses run at regular timings. Pickup at 2:40\u00a0pm.']);
  assert.deepEqual(rows.M, []);
  assert.deepEqual(diff.children.map(c => c.ref), ['K']);
});

test('bus pickup earlier, or first published: says so without a made-up time', () => {
  const was = pickup(after, 3, 'M', '13:30');
  assert.deepEqual(step(was, pickup(after, 4, 'M', '11:30')).rows.M, ['Buses run at regular timings. Pickup at 11:30\u00a0am. Was: Buses run at regular timings. Pickup at 1:30\u00a0pm.']);
  // From no time in the notice to a time: the old line says there was none.
  assert.deepEqual(step(after, pickup(after, 3, 'M', '11:30')).rows.M, ['Buses run at regular timings. Pickup at 11:30\u00a0am. Was: Buses run at regular timings. No exact pickup time in the notice.']);
  // A time in any other wording is shown as the plan gives it, never reworked into a guess.
  assert.match(step(after, pickup(after, 3, 'M', 'after the last period')).rows.M[0], /^Buses run at regular timings\. Pickup at after the last period\./);
});

test('test moved: the new date and the old one, and a second move replaces the first', () => {
  const first = step(before, after).rows.K.find(t => t.startsWith('Unit test'));
  assert.match(first, /^Unit test moved to Thu,\s22\sJan\. .*Check that this includes Kabir’s class\. Was: Unit test will be held right after in-person classes resume\. No date given yet\.$/);
  const again = revise(after, 3, 'K', { exam: { ...after.children[0].exam, newDate: '2026-01-23' } });
  const { rows } = step(after, again, step(before, after).marks);
  const tests = rows.K.filter(t => t.startsWith('Unit test'));
  assert.equal(tests.length, 1, 'one line per detail, the newest');
  assert.match(tests[0], /^Unit test moved to Fri,\s23\sJan\. .* Was: Unit test moved to Thu,\s22\sJan$/);
});

test('several changes at once: each detail is listed for each child it touches', () => {
  const { rows, diff } = step(before, after);
  assert.equal(rows.K.length, 4); // the plan, lessons, the test and the bus
  assert.ok(rows.K.every(t => / Was: |^[^W]/.test(t)));
  assert.equal(rows.M.length, 2);
  assert.match(deviceAlert(diff, after.day).body, /^The replay plan for Wed,\s21\sJan changed for Kabir and Mira\. Open to see what changed\.$/);
});

test('a late correction: the corrected line replaces the wrong one, and marks again after it was shown', () => {
  const wrong = revise(after, 3, 'M', { transport: { state: 'KNOWN', value: 'SUSPENDED', evidence: [] } });
  const fixed = revise(after, 4, 'M', { transport: { state: 'KNOWN', value: 'REGULAR', evidence: [] } });
  const one = step(after, wrong);
  const two = step(wrong, fixed, one.marks);
  assert.deepEqual(two.rows.M, ['Buses run at regular timings Was: Buses are not running']);
  // The parent had already opened Mira at revision 3, which cleared her mark: the correction marks her again.
  const { M, ...opened } = one.marks;
  assert.ok(M);
  assert.deepEqual(step(wrong, fixed, opened).rows.M, two.rows.M);
});

test('revisions out of order: an older plan arriving late changes nothing, and a newer mark waits', () => {
  const r3 = revise(after, 3, 'K', { pickupTime: '15:30' });
  const r4 = revise(r3, 4, 'M', { pickupTime: '12:00' });
  const seen = step(r3, r4);
  assert.equal(diffPlans(r4, r3, pupils), null, 'revision 3 after 4 is not a change');
  assert.deepEqual(mergeMarks(seen.marks, diffPlans(r4, r3, pupils)), seen.marks);
  // A mark from revision 4 is never shown beside revision 3.
  assert.deepEqual(describeWidget(r3, viewsOf(r3), {}, {}, {}, seen.marks).children[1].changes, []);
  // Skipping a revision (2 then 4) still lists everything that differs.
  assert.deepEqual(Object.keys(step(after, r4).marks).sort(), ['K', 'M']);
});

test('retries: the same revision again marks nothing and sends no second alert', () => {
  const first = step(before, after);
  const retry = step(after, after, first.marks);
  assert.equal(retry.diff, null);
  assert.deepEqual(retry.marks, first.marks);
  assert.equal(deviceAlert(retry.diff, after.day), null);
  // Once Kabir's page showed his flagged test move, a retry doesn't bring it back.
  const shown = { K: viewsOf(after)[0].facts.filter(f => f.changed).map(f => changeId('K', f)) };
  assert.deepEqual(describeWidget(after, viewsOf(after), shown, {}, {}, {}).children[0].changes, []);
});
