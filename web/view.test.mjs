// Checks the parent screen's wording against every shared sample reply. No browser needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as copy from './copy.js';
import { pupils, request, school } from './family.js';
import {
  ApiError, describeCalendar, describeChild, describeError, describeEvidence, describeHeader, describeNotifications, describeProfile,
  ageOf, changeId, describeGenericWidget, describeTasks, describeWidget, deviceAlert, diffPlans, formatDate, hueOf,
  isSafeUrl, isSettled, mainLine, mergeMarks, validateEvidence, validatePlan,
} from './view.js';

const load = path => JSON.parse(readFileSync(new URL(`../contracts/${path}`, import.meta.url), 'utf8'));
const samples = readdirSync(new URL('../contracts/responses/', import.meta.url))
  .map(file => ({ file, body: load(`responses/${file}`) }))
  .filter(sample => Array.isArray(sample.body.children));
const after = load('responses/after.json');
const before = load('responses/before.json');
// A raw API code, a template slot left unfilled, or a missing value.
const RAW = /\b[A-Z]{2,}(?:_[A-Z]+)+\b|\{\w+\}|\bnull\b|\bundefined\b|\bNaN\b/;
const unlistedPrefix = copy.unlisted.split('{')[0];

// The pupil as the parent entered it for that sample's request.
function pupilFor(file, ref) {
  const sent = file.startsWith('test-') ? load(`requests/${file}`) : request;
  const base = pupils.find(p => p.ref === ref);
  return { ...base, ...sent.children.find(c => c.ref === ref), name: base.name };
}

const viewOf = (plan, ref, file = 'after.json') => describeChild(plan.children.find(c => c.ref === ref), pupilFor(file, ref));
const factOf = (view, key) => view.facts.find(f => f.key === key);

test('the family request is the shared example request', () => {
  assert.deepEqual(request, load('requests/family.json'));
});

test('every sample reply reads as plain words', () => {
  for (const { file, body } of samples) {
    for (const child of body.children) {
      const view = describeChild(child, pupilFor(file, child.ref));
      const words = [view.stamp, view.reason, view.next, view.grade,
        ...view.facts.flatMap(f => [f.label, f.text, f.note, f.caution])].filter(Boolean);
      for (const line of words) {
        assert.doesNotMatch(line, RAW, `${file} ${child.ref}: "${line}"`);
        assert(!line.startsWith(unlistedPrefix), `${file} ${child.ref} has no wording: "${line}"`);
      }
      assert.notEqual(view.stamp, copy.actions.fallback.stamp, `${file} ${child.ref}: unknown action`);
      assert.notEqual(view.reason, copy.reasons.fallback, `${file} ${child.ref}: unknown reason`);
      // Lessons lead; the school's request may follow it; the test and bus lines always show.
      const keys = view.facts.map(f => f.key);
      assert.equal(keys[0], 'lessons');
      assert.deepEqual(keys.filter(k => ['lessons', 'exam', 'transport'].includes(k)), ['lessons', 'exam', 'transport']);
    }
  }
});

test('after S20: Kabir goes in, the test moved to 22 January, no pickup time is invented', () => {
  const kabir = viewOf(after, 'K');
  assert.equal(kabir.stamp, copy.actions.GO_FOR_CLASS.stamp);
  const exam = factOf(kabir, 'exam');
  assert.match(exam.text, /22\sJan/);
  // Date first; S20 names no class, so the caution sits in a note (B and D, #5).
  assert.equal(exam.text, 'Unit test moved to Thu,\u00a022\u00a0Jan');
  assert.equal(exam.caution, 'The notice says Middle and Senior classes. Check that this includes Kabir’s class.');
  assert.match(exam.note, /21\sJan/);
  assert(exam.changed && exam.strike);
  assert.deepEqual(exam.evidence, ['S20-exam']);
  assert.equal(factOf(kabir, 'transport').note, copy.noPickupTime);
});

test('after S20: Mira stays hybrid and the school request never reads as a rule', () => {
  const mira = viewOf(after, 'M');
  assert.equal(mira.stamp, copy.actions.HYBRID.stamp);
  const ask = factOf(mira, 'request');
  assert.match(ask.text, /request, not a rule/);
  assert.doesNotMatch(ask.text, /\b(must|required|compulsory|have to)\b/i);
  assert.equal(ask.stress, copy.valueStress.request.PREFER_CAMPUS, 'the not-a-rule sentence gets its own line');
  assert(ask.text.endsWith(ask.stress), 'the stressed line is display only: the words stay the same');
  const exam = factOf(mira, 'exam');
  assert(exam.muted);
  assert.deepEqual(exam.evidence, [], 'no notice is offered as proof of the parent’s own answer');
});

test('every stressed sentence is the exact end of its value', () => {
  for (const [key, byValue] of Object.entries(copy.valueStress)) {
    for (const [value, stress] of Object.entries(byValue)) {
      assert(copy.values[key][value].endsWith(stress), `${key}.${value}`);
    }
  }
});

test('before S20: the test is postponed without a date and the bus is unknown', () => {
  const kabir = viewOf(before, 'K', 'before.json');
  assert.equal(kabir.stamp, copy.actions.HYBRID.stamp);
  assert.match(factOf(kabir, 'exam').text, /No date given yet/); // S18 gives no date (B, #5)
  const bus = factOf(kabir, 'transport');
  assert(bus.unknown);
  assert.equal(bus.text, copy.unknown);
});

test('the late S18 reply shows the same thing as after', () => {
  const late = load('responses/late.json');
  for (const ref of ['K', 'M']) assert.deepEqual(viewOf(late, ref), viewOf(after, ref));
});

test('replies for another school, day or family are rejected', () => {
  assert.equal(validatePlan(after, request, school.id), after);
  const bad = [
    { ...after, schoolId: 'elsewhere' },
    { ...after, day: '2026-01-22' },
    { ...after, revision: '2' },
    { ...after, children: after.children.slice(0, 1) },
    null,
  ];
  for (const plan of bad) assert.throws(() => validatePlan(plan, request, school.id), ApiError);
});

test('evidence must match the clause and only https links are opened', () => {
  const evidence = load('evidence.json');
  assert.equal(validateEvidence(evidence['S20-exam'], 'S20-exam'), evidence['S20-exam']);
  assert.throws(() => validateEvidence(evidence['S20-exam'], 'S20-senior'), ApiError);
  assert(isSafeUrl(evidence['S20-exam'].url));
  for (const url of ['javascript:alert(1)', 'http://example.com/a.pdf', 'data:text/html,x', '', undefined]) {
    assert.equal(isSafeUrl(url), false, String(url));
  }
});

test('errors use the agreed messages', () => {
  const agreed = load('errors.json');
  const unavailable = describeError(new ApiError(503, { error: 'STORE_UNAVAILABLE' }));
  assert.equal(unavailable.detail, agreed.find(e => e.status === 503).ui);
  assert(unavailable.retry);
  assert.equal(describeError(new ApiError(422, { error: 'UNSUPPORTED_DAY' })).retry, false);
  assert(describeError(new ApiError(0)).retry);
  assert(describeError(new ApiError('BAD_RESPONSE')).retry);
  // An unexpected error tells the parent what to do, without the HTTP status.
  const other = describeError(new ApiError(500));
  assert(other.retry);
  assert.equal(other.detail, copy.errors.other.detail);
  assert.doesNotMatch(other.detail, /500|error \d/);
});

test('dates read as school calendar dates', () => {
  assert.equal(formatDate('2026-01-21'), 'Wednesday, 21 January 2026');
  // Short dates use no-break spaces, so "Thu, 22 Jan" never splits across two lines.
  assert.equal(formatDate('2026-01-22', 'short'), 'Thu,\u00a022\u00a0Jan');
  assert.equal(describeHeader(after).basis, 'Based on notices up to Tue,\u00a020\u00a0Jan · plan revision 2');
});

test('notices that disagree are never shown as "nothing said"', () => {
  const child = structuredClone(after.children[0]);
  child.action = 'CHECK_SCHOOL';
  child.exam = { ...child.exam, state: 'CONFLICT', value: null, newDate: null, evidence: ['S18-exam', 'S20-exam'] };
  child.transport = { state: 'CONFLICT', value: null, evidence: ['S20-transport', 'S18-lessons'] };
  child.request = { state: 'CONFLICT', value: null, evidence: ['S20-request'] };
  const view = describeChild(child, pupils[0]);
  assert.equal(view.stamp, copy.actions.CHECK_SCHOOL.stamp);
  // CHECK_SCHOOL also covers "no reliable evidence", so its next step stays neutral (D, #5).
  assert.equal(view.next, 'The notices don’t settle this for Kabir. Check with the school before deciding.');
  for (const key of ['exam', 'transport', 'request']) {
    const fact = factOf(view, key);
    assert(fact, `${key} is shown`);
    assert.equal(fact.text, copy.conflict, key);
    assert(fact.conflict && !fact.unknown, key);
    assert(fact.evidence.length > 0, `${key} keeps Why? so each notice can be opened`);
    assert.notEqual(fact.text, copy.unknown);
    assert.doesNotMatch(fact.text, /No update|Not stated/);
  }
  // The parent's own "no test" still wins: a disagreement about a test the child doesn't sit is not theirs.
  const mira = structuredClone(after.children[1]);
  mira.exam = { ...mira.exam, state: 'CONFLICT', evidence: ['S20-exam'] };
  assert(factOf(describeChild(mira, pupils[1]), 'exam').muted);
});

test('S18 to S20: what changed lists each child’s new lines in plain words', () => {
  const diff = diffPlans(before, after, pupils);
  assert.equal(diff.since, 'Since the last plan you saw');
  assert.equal(diff.nothing, null);
  assert.equal(diff.summary, 'Updates for Kabir and Mira since the last plan you saw');
  const kabir = diff.children.find(c => c.ref === 'K');
  assert.deepEqual(kabir.items.map(i => i.key), ['action', 'lessons', 'exam', 'transport']);
  const plan = kabir.items.find(i => i.key === 'action');
  assert.deepEqual([plan.from, plan.to], [copy.actions.HYBRID.stamp, copy.actions.GO_FOR_CLASS.stamp]);
  const exam = kabir.items.find(i => i.key === 'exam');
  assert.match(exam.from, /No date given yet/);
  // The class caution stays in the summary; the old date is not repeated (B, #7).
  assert.equal(exam.to, 'Unit test moved to Thu,\u00a022\u00a0Jan. The notice says Middle and Senior classes. Check that this includes Kabir’s class.');
  const mira = diff.children.find(c => c.ref === 'M');
  assert.deepEqual(mira.items.map(i => i.key), ['request', 'transport'], 'Mira’s lessons and test did not change');
  const requestItem = mira.items.find(i => i.key === 'request');
  assert.equal(requestItem.from, 'Not in the earlier plan');
  assert(requestItem.added, 'a placeholder, so the page does not strike it through');
  assert.equal(requestItem.to, 'The school requests parents of junior classes to send their children. This is a request, not a rule. The notice doesn’t list which classes. Check that this includes Mira’s class.');
  for (const item of diff.children.flatMap(c => c.items)) {
    for (const line of [item.label, item.from, item.to]) assert.doesNotMatch(line, RAW, line);
  }
});

test('what changed stays quiet unless the newer plan has a higher revision', () => {
  assert.equal(diffPlans(null, after, pupils), null);
  assert.equal(diffPlans(after, load('responses/late.json'), pupils), null, 'same revision');
  assert.equal(diffPlans(after, before, pupils), null, 'older revision');
  assert.equal(diffPlans({ revision: 1 }, after, pupils), null, 'unreadable stored plan');
  assert.equal(diffPlans({ revision: 1, children: [] }, after, pupils), null, 'empty stored plan');
  assert.equal(diffPlans({ revision: 1, children: before.children.slice(0, 1) }, after, pupils), null, 'stored plan missing a child');
  assert.equal(diffPlans({ ...before, revision: '1' }, after, pupils), null, 'revision is not a number');
  assert.equal(diffPlans({ ...before, revision: -1 }, after, pupils), null, 'negative revision');
  assert.equal(diffPlans({ ...before, children: [{ ref: 'K' }, { ref: 'M' }] }, after, pupils), null, 'children without actions');
});

test('a newer plan that changes nothing for the family says so', () => {
  const diff = diffPlans(after, { ...after, revision: 3 }, pupils);
  assert.deepEqual(diff.children, []);
  assert.equal(diff.nothing, 'A newer plan was checked. Nothing changes for Kabir or Mira.');
});

test('codes from the plan API contract all read as plain words (contracts/v1.md, #38)', () => {
  const base = structuredClone(after.children[0]);
  const cases = [
    { action: 'CHECK_SCHOOL', reason: 'CONFLICTING_INSTRUCTIONS', reasonText: 'The notices give different instructions for this day.' },
    { action: 'CHECK_SCHOOL', reason: 'NO_CONFIRMED_PLAN', reasonText: 'The notices don’t confirm a plan for Kabir on this day.' },
    { action: 'CHECK_TIMETABLE', reason: 'LESSON_MEMBERSHIP_UNKNOWN',
      reasonText: 'The details you entered don’t say whether Kabir has lessons that day.',
      next: 'Check the class timetable to see if Kabir has lessons that day.' },
  ];
  for (const { action, reason, reasonText, next } of cases) {
    const view = describeChild({ ...base, action, reason }, pupils[0]);
    assert.equal(view.reason, reasonText, reason);
    assert.notEqual(view.stamp, copy.actions.fallback.stamp, reason);
    if (next) assert.equal(view.next, next, `${reason} must not talk about a test`);
  }
  // CHECK_TIMETABLE for a test keeps its own next step.
  assert.match(describeChild({ ...base, action: 'CHECK_TIMETABLE', reason: 'TEST_MEMBERSHIP_UNKNOWN' }, pupils[0]).next, /sits this test/);

  const suspended = describeChild({ ...base, transport: { state: 'KNOWN', value: 'SUSPENDED', evidence: ['S20-transport'] } }, pupils[0]);
  assert.equal(factOf(suspended, 'transport').text, 'Buses are not running');
  assert.equal(factOf(suspended, 'transport').note, undefined, 'no pickup line when buses do not run');
  const closed = describeChild({ ...base, restriction: { state: 'KNOWN', value: 'CAMPUS_CLOSED', evidence: ['S20-lessons'] } }, pupils[0]);
  assert.equal(factOf(closed, 'restriction').text, 'The campus is closed');
  for (const view of [suspended, closed]) {
    for (const fact of view.facts) assert.doesNotMatch(fact.text, RAW);
  }
});

test('a plan with no dated notice drops the date from the header', () => {
  assert.equal(describeHeader({ ...after, asOf: null }).basis, 'Plan revision 2');
});

test('the school request carries the which-classes caution', () => {
  const request = factOf(viewOf(after, 'M'), 'request');
  assert.equal(request.caution, 'The notice doesn’t list which classes. Check that this includes Mira’s class.');
});

test('the upload script fills in the real DEPLOYED line, not a comment (#8)', () => {
  // infra/publish-web.mjs replaces the first match of this pattern in config.js.
  // Compare positions rather than slicing lines, so LF, CRLF and a last line without a newline all work.
  const config = readFileSync(new URL('./config.js', import.meta.url), 'utf8');
  const declaration = /^const DEPLOYED = '';\r?$/m.exec(config);
  assert(declaration, 'config.js keeps an empty DEPLOYED declaration on its own line');
  assert.equal(/const DEPLOYED = '[^']*';/.exec(config).index, declaration.index,
    'the first match is the declaration itself, not a comment above it');
});

// ---- v2: family page, child pages, your details ----
const viewsOf = plan => pupils.map(p => describeChild(plan.children.find(c => c.ref === p.ref), p));
const nb = text => text.replace(/ /g, '\u00a0');

test('the widget gives each child an answer in words, with the date and the notices it rests on', () => {
  const widget = describeWidget(after, viewsOf(after));
  assert.equal(widget.date, nb('Wed, 21 Jan'));
  assert.equal(widget.basis, `From notices up to ${nb('Tue, 20 Jan')}`);
  assert.deepEqual(widget.children.map(c => [c.name, c.stamp, c.settled]), [['Kabir', 'Goes in', true], ['Mira', 'Hybrid day', true]]);
  for (const kid of widget.children) assert.doesNotMatch(`${kid.stamp} ${kid.line} ${kid.open}`, RAW);
});

test('a child the notices leave open is never shown as settled on the widget', () => {
  const views = viewsOf(after).map(v => ({ ...v, tone: 'check', stamp: copy.actions.CHECK_SCHOOL.stamp }));
  assert.ok(describeWidget(after, views).children.every(c => !c.settled));
});

test('colour follows the child, not the answer (#76)', () => {
  const widget = describeWidget(after, viewsOf(after));
  assert.deepEqual(widget.children.map(c => c.hue), [hueOf(0), hueOf(1)]);
  assert.notEqual(hueOf(0), hueOf(1));
});

test('to do and alerts: the moved test is an alert and every caution stays with its line', () => {
  const tasks = describeTasks(viewsOf(after));
  assert.deepEqual(tasks.map(t => [t.kind, t.name, t.label]), [['alert', 'Kabir', 'Test'], ['todo', 'Mira', 'School asks']]);
  assert.match(tasks[0].text, /moved to Thu,\u00a022\u00a0Jan/);
  assert.match(tasks[0].text, /Check that this includes Kabir’s class/);
  assert.match(tasks[1].text, /This is a request, not a rule\./);
  assert.match(tasks[1].text, /Check that this includes Mira’s class/);
  for (const task of tasks) assert.doesNotMatch(task.text, RAW);
});

test('to do and alerts: a check-with-school day and disagreeing notices are listed', () => {
  const views = viewsOf(after);
  const open = { ...views[0], next: 'Check with the school.', facts: [{ key: 'lessons', label: 'Lessons', text: copy.conflict, conflict: true, evidence: ['S20-senior'] }] };
  const tasks = describeTasks([open, views[1]]);
  assert.deepEqual(tasks.map(t => [t.kind, t.label]), [['alert', 'Lessons'], ['todo', copy.tasks.check], ['todo', 'School asks']]);
});

test('the bell lists what changed since the last plan, then the alerts', () => {
  const diff = diffPlans(before, after, pupils);
  const notes = describeNotifications(diff, describeTasks(viewsOf(after)));
  assert.ok(notes.items.some(n => n.kind === 'change' && n.name === 'Kabir'));
  assert.equal(notes.items.filter(n => n.kind === 'alert').length, 1);
  assert.equal(notes.summary, diff.summary);
  for (const note of notes.items) assert.doesNotMatch(`${note.text} ${note.was ?? ''}`, RAW);
  assert.deepEqual(describeNotifications(null, []).items, []);
});

test('a device alert names the replay and only fires for a change', () => {
  const alert = deviceAlert(diffPlans(before, after, pupils), after.day);
  assert.match(alert.title, /replay/);
  assert.match(alert.body, /^The replay plan for Wed,\s21\sJan changed for /);
  // With names hidden (#76) no child is named.
  const quiet = deviceAlert(diffPlans(before, after, pupils), after.day, false);
  assert.match(quiet.body, /^The replay plan for Wed,\s21\sJan changed\./);
  for (const p of pupils) assert.ok(!quiet.body.includes(p.name));
  assert.match(alert.body, /Kabir and Mira|Kabir|Mira/);
  assert.equal(deviceAlert(null), null);
  assert.equal(deviceAlert({ children: [] }), null);
});

test('your details show what the plan is worked out from, in words', () => {
  const profile = describeProfile(pupils, school);
  assert.equal(profile.school, school.name);
  assert.deepEqual(profile.children.map(c => [c.name, c.grade]), [['Kabir', 'Class VIII'], ['Mira', 'Class IV']]);
  assert.deepEqual(profile.children[1].rows.map(r => r.value), ['Yes', 'No']);
  for (const child of profile.children) for (const row of child.rows) assert.doesNotMatch(`${row.label} ${row.value}`, RAW);
});

test('calendar: the plan week shows the latest notice, the plan day and the moved test, in order', () => {
  const cal = describeCalendar(after, viewsOf(after));
  assert.equal(cal.label, 'January 2026');
  assert.deepEqual(cal.days.map(d => d.iso), ['2026-01-19', '2026-01-20', '2026-01-21', '2026-01-22', '2026-01-23', '2026-01-24', '2026-01-25']);
  assert.deepEqual(cal.agenda.map(d => [d.iso, d.tag, d.items.map(e => e.kind).join(',')]), [
    ['2026-01-20', 'Earlier', 'notice'],
    ['2026-01-21', 'Plan day', 'plan,plan,was'],
    ['2026-01-22', 'Coming up', 'moved'],
  ]);
  const moved = cal.agenda[2].items[0];
  assert.match(moved.text, /moved to Thu,\u00a022\u00a0Jan/);
  assert.match(moved.text, /Check that this includes Kabir’s class/);
  assert.deepEqual(moved.fact.evidence, ['S20-exam']);
  assert.match(cal.agenda[1].items[2].text, /Was due this day\. Moved to Thu,\u00a022\u00a0Jan\./);
  for (const day of cal.agenda) for (const item of day.items) assert.doesNotMatch(`${item.title} ${item.text ?? ''}`, RAW);
});

test('calendar: other weeks are empty rather than guessed, and say so', () => {
  for (const offset of [-2, -1, 1, 3]) {
    const cal = describeCalendar(after, viewsOf(after), { offset });
    assert.equal(cal.agenda.length, 0, `offset ${offset}`);
    assert.equal(cal.empty, copy.calendar.empty);
  }
  assert.equal(describeCalendar(after, viewsOf(after), { offset: 2 }).label, 'February 2026');
  assert.match(describeCalendar(after, viewsOf(after), { offset: 1 }).label, /Jan – Feb 2026/);
});

test('calendar: a child page shows only that child and the notice', () => {
  const mira = describeCalendar(after, viewsOf(after), { ref: 'M' });
  assert.deepEqual(mira.agenda.map(d => d.items.map(e => e.ref ?? '-').join('')), ['-', 'M']);
  const kabir = describeCalendar(after, viewsOf(after), { ref: 'K' });
  assert.deepEqual(kabir.agenda.map(d => d.iso), ['2026-01-20', '2026-01-21', '2026-01-22']);
});

test('calendar: before S20 the test has no new date, so nothing is placed after the plan day', () => {
  const cal = describeCalendar(before, viewsOf(before));
  assert.ok(cal.days.filter(d => d.when === 'later').every(d => d.items.length === 0));
  assert.deepEqual(cal.agenda.map(d => d.iso), ['2026-01-21']); // S18 was a Sunday, the week before
  assert.equal(describeCalendar(before, viewsOf(before), { offset: -1 }).agenda[0].iso, '2026-01-18');
});

test('widget: a published change marks only that child, keeps its caution, and clears once shown at that revision (#75)', () => {
  const views = viewsOf(after);
  const widget = describeWidget(after, views);
  const kabir = widget.children.find(c => c.ref === 'K');
  const mira = widget.children.find(c => c.ref === 'M');
  assert.equal(kabir.changes.length, 1);
  assert.equal(kabir.changes[0].label, 'Test');
  assert.match(kabir.changes[0].text, /moved to Thu,\u00a022\u00a0Jan/);
  assert.match(kabir.changes[0].text, /Check that this includes Kabir’s class/);
  assert.deepEqual(mira.changes, []);
  // Shown at this revision: cleared. Shown at an older revision, or another child shown: still marked.
  assert.deepEqual(describeWidget(after, views, { K: after.revision }).children.find(c => c.ref === 'K').changes, []);
  assert.equal(describeWidget(after, views, { K: after.revision - 1 }).children.find(c => c.ref === 'K').changes.length, 1);
  assert.equal(describeWidget(after, views, { M: after.revision }).children.find(c => c.ref === 'K').changes.length, 1);
});

test('widget: before S20 the postponed test is marked without inventing a date (#75)', () => {
  const kabir = describeWidget(before, viewsOf(before)).children.find(c => c.ref === 'K');
  assert.equal(kabir.changes.length, 1);
  assert.doesNotMatch(kabir.changes[0].text, /22/);
  assert.doesNotMatch(kabir.changes[0].text, RAW);
});

test('source lines: every evidence record reads as one short school-notice line, with the original only over https (#60)', () => {
  const evidence = load('evidence.json');
  for (const record of Object.values(evidence)) {
    const source = describeEvidence(record);
    assert.equal(source.kind, 'School notice');
    assert.match(source.line, /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat),\s\d{1,2}\s(Dec|Jan) · page \d+, \S/);
    assert.ok(source.line.length <= 80, source.line);
    assert.ok(source.url?.startsWith('https://'));
  }
  assert.equal(describeEvidence({ ...evidence['S20-exam'], url: 'javascript:alert(1)' }).url, null);
  assert.equal(describeEvidence(evidence['S20-exam']).line, `${formatDate('2026-01-20', 'short')} · page ${evidence['S20-exam'].page}, ${evidence['S20-exam'].anchor}`);
});

test('source lines: notices that disagree keep a line for each side (#60)', () => {
  const evidence = load('evidence.json');
  const conflict = describeChild({ ...after.children[0], exam: { state: 'CONFLICT', value: null, evidence: ['S18-exam', 'S20-exam'] } }, pupils[0]);
  const exam = conflict.facts.find(f => f.key === 'exam');
  assert.deepEqual(exam.evidence, ['S18-exam', 'S20-exam']);
  assert.deepEqual(exam.evidence.map(id => describeEvidence(evidence[id]).date), [formatDate('2026-01-18', 'short'), formatDate('2026-01-20', 'short')]);
});

test('widget privacy: with details hidden there are no names, classes, counts or answers, only whether a change waits (#76)', () => {
  const views = viewsOf(after);
  const generic = describeGenericWidget(describeWidget(after, views, {}, { K: 4 }));
  assert.deepEqual(Object.keys(generic).sort(), ['date', 'line']);
  assert.equal(generic.line, 'Update for your family · tap to view');
  const text = JSON.stringify(generic);
  for (const view of views) for (const word of [view.name, view.grade, view.stamp, view.reason]) assert.ok(!text.includes(word), word);
  assert.doesNotMatch(text, /\d+ to do/);
  // Once the change has been shown, it only offers the plan.
  assert.equal(describeGenericWidget(describeWidget(after, views, { K: after.revision })).line, 'Your family’s plan · tap to view');
});

test('widget: two children with the same nickname are told apart by their class (#76)', () => {
  const [k, m] = viewsOf(after);
  const twins = describeWidget(after, [k, { ...m, name: k.name }]);
  assert.deepEqual(twins.children.map(c => c.name), [`${k.name} · ${k.grade}`, `${k.name} · ${m.grade}`]);
  assert.deepEqual(describeWidget(after, [k, m]).children.map(c => c.name), [k.name, m.name]);
});

test('calendar certainty comes from the evidence, in words, never from distance (#58)', () => {
  const items = describeCalendar(after, viewsOf(after)).agenda.flatMap(d => d.items);
  const basisOf = (kind, ref) => items.find(i => i.kind === kind && i.ref === ref)?.basis;
  assert.equal(basisOf('plan', 'K'), 'Confirmed by notice');
  assert.equal(basisOf('plan', 'M'), 'Confirmed by notice');
  assert.equal(basisOf('moved', 'K'), 'Confirmed by notice'); // two days out, still full strength
  assert.equal(basisOf('notice', null), undefined);
  for (const sample of samples) {
    const views = sample.body.children.map(c => describeChild(c, pupilFor(sample.file, c.ref)));
    for (const item of describeCalendar(sample.body, views).agenda.flatMap(d => d.items).filter(i => i.kind === 'plan')) {
      const view = views.find(v => v.ref === item.ref);
      const expected = view.facts.some(f => f.conflict) ? 'Notices disagree' : isSettled(view) ? 'Confirmed by notice' : 'Not settled by the notices';
      assert.equal(item.basis, expected, `${sample.file} ${item.ref}`);
    }
  }
});

test('family setup: a family saved on the device is checked field by field, and names are never sent (#61)', async () => {
  const { parseFamily, requestFor, replayPupils } = await import('./family.js');
  assert.deepEqual(parseFamily({ children: replayPupils }), replayPupils);
  const sent = JSON.stringify(requestFor(replayPupils));
  for (const p of replayPupils) assert.ok(!sent.includes(p.name));
  const bad = [
    null, {}, { children: [] }, { children: Array(6).fill(replayPupils[0]) },
    { children: [replayPupils[0], replayPupils[0]] }, // duplicate ref
    { children: [{ ...replayPupils[0], grade: 13 }] },
    { children: [{ ...replayPupils[0], name: ' ' }] },
    { children: [{ ...replayPupils[0], lessonScheduled: 'MAYBE' }] },
    { children: [{ ...replayPupils[0], exam: { scheduled: 'YES' } }] }, // no original date: never invented
  ];
  for (const saved of bad) assert.equal(parseFamily(saved), null, JSON.stringify(saved));
});

test('every day of the week is in the calendar timeline; days the plan does not cover say Unknown in words (#58)', () => {
  const cal = describeCalendar(after, viewsOf(after));
  const kinds = cal.timeline.map(e => e.unknown ? `?${e.heading}` : e.iso);
  assert.deepEqual(kinds, [`?${formatDate('2026-01-19', 'short')}`, '2026-01-20', '2026-01-21', '2026-01-22',
    `?${['2026-01-23', '2026-01-24', '2026-01-25'].map(d => formatDate(d, 'short')).join(' · ')}`]);
  const unknown = cal.timeline.filter(e => e.unknown);
  assert.ok(unknown.every(e => e.tag === 'Unknown'));
  assert.equal(unknown[0].text, copy.calendar.unknownOne);
  assert.equal(unknown[1].text, copy.calendar.unknownMany);
  // Never a closure, a usual day or "no notice" without evidence.
  for (const e of unknown) assert.doesNotMatch(`${e.heading} ${e.text}`, /closed|holiday|usual|no notice|school day/i);
  // A week with nothing dated is one Unknown line for all seven days.
  const later = describeCalendar(after, viewsOf(after), { offset: 2 });
  assert.equal(later.timeline.length, 1);
  assert.equal(later.timeline[0].heading.split(' · ').length, 7);
  // Each weekday and date is in the words.
  assert.match(later.timeline[0].heading, /Mon.*Tue.*Wed.*Thu.*Fri.*Sat.*Sun/);
});

test('a calendar day with only a notice still says its plan is Unknown (#58)', () => {
  const tue = describeCalendar(after, viewsOf(after)).timeline.find(e => e.iso === '2026-01-20');
  assert.equal(tue.open, copy.calendar.unknownOne);
  const wed = describeCalendar(after, viewsOf(after)).timeline.find(e => e.iso === '2026-01-21');
  assert.equal(wed.open, null);
});

test('the widget keeps whose is whose for 1, 2 and 5 children, and hides them all when names are off (#76)', () => {
  const base = after.children.find(c => c.ref === 'K');
  for (const n of [1, 2, 5]) {
    const refs = ['K', 'A', 'B', 'C', 'D'].slice(0, n);
    const names = ['Kabir', 'Asha', 'Bilal', 'Chitra', 'Dev'].slice(0, n);
    const plan = { ...after, children: refs.map(ref => ({ ...structuredClone(base), ref })) };
    const views = refs.map((ref, i) => describeChild(plan.children[i], { ref, name: names[i], grade: 3 + i }));
    const widget = describeWidget(plan, views);
    assert.equal(widget.children.length, n);
    assert.deepEqual(widget.children.map(c => c.name), names);
    assert.equal(new Set(widget.children.map(c => c.hue)).size, n);
    const generic = JSON.stringify(describeGenericWidget(widget));
    for (const name of names) assert.ok(!generic.includes(name));
    assert.doesNotMatch(generic, /Class|Goes in|Hybrid|to do/);
  }
});

test('a plan that could not be checked again says how old it is, in words (#59)', () => {
  const now = new Date('2026-01-21T09:00:00+05:30');
  const ago = min => new Date(now.getTime() - min * 60000);
  assert.equal(ageOf(ago(0), now), 'just now');
  assert.equal(ageOf(ago(-5), now), 'just now'); // a clock ahead never says "-5 min"
  assert.equal(ageOf(ago(12), now), '12 min ago');
  assert.equal(ageOf(ago(125), now), '2 h ago');
  assert.equal(ageOf(ago(60 * 50), now), '2 days ago');
});

test('every surface names its day: your details say which day the lessons answer is for (#59)', () => {
  const profile = describeProfile(pupils, school, '2026-01-21');
  assert.equal(profile.children[0].rows[0].label, `Lessons on ${formatDate('2026-01-21', 'short')}`);
  // "Today" and "Tomorrow" appear only as date labels that relativeDay checks, never inside a line.
  const words = JSON.stringify(copy);
  assert.doesNotMatch(words.replace(/"today":"Today"|"tomorrow":"Tomorrow"/g, ''), /\btomorrow\b|\btoday\b/i);
});

// ---- #75: sudden changes stand out until that child's page has shown them ----
const withChild = (plan, ref, patch, revision) => ({
  ...plan, revision, children: plan.children.map(c => (c.ref === ref ? { ...c, ...patch } : c)),
});

test('a change between published plans marks each changed child, with old and new words (#75)', () => {
  const marks = mergeMarks({}, diffPlans(before, after, pupils));
  assert.deepEqual(Object.keys(marks), ['K', 'M']);
  assert.equal(marks.K.revision, after.revision);
  // Several changes at once: the plan, lessons, the test and buses, each listed.
  assert.deepEqual(marks.K.items.map(i => i.key).sort(), ['action', 'exam', 'lessons', 'transport']);
  // A detail new in this revision says so without a made-up "was".
  assert.equal(marks.M.items.find(i => i.key === 'request').text, mainLine(viewsOf(after)[1].facts.find(f => f.key === 'request')));
  const lessons = marks.K.items.find(i => i.key === 'lessons');
  assert.match(lessons.text, /^On campus Was: Hybrid mode/);
  const widget = describeWidget(after, viewsOf(after), {}, {}, {}, marks);
  assert.deepEqual(widget.children[0].changes.map(c => c.label).sort(), [copy.labels.exam, copy.labels.lessons, copy.labels.transport, copy.changes.plan].sort());
  assert.equal(widget.children[1].changes.length, 2);
  // Nothing changed between two copies of the same plan: no marks.
  assert.deepEqual(describeWidget(after, viewsOf(after), {}, {}, {}, {}).children[1].changes, []);
  // A moved test keeps its caution in the mark.
  assert.match(widget.children[0].changes.find(c => c.label === copy.labels.exam).text, /Check that this includes Kabir/);
});

test('retries and older revisions never mark anything (#75)', () => {
  assert.equal(diffPlans(after, after, pupils), null); // the same revision again
  assert.equal(diffPlans(after, before, pupils), null); // an older revision arriving late
  const marks = mergeMarks({}, diffPlans(before, after, pupils));
  assert.deepEqual(mergeMarks(marks, null), marks);
});

test('a late correction marks the child it touches and keeps an unopened mark (#75)', () => {
  const marks = mergeMarks({}, diffPlans(before, after, pupils)); // Kabir's change, not opened yet
  const late = withChild(after, 'M', { transport: { state: 'KNOWN', value: 'SUSPENDED', evidence: [] } }, 3);
  const next = mergeMarks(marks, diffPlans(after, late, pupils));
  assert.equal(next.K.revision, 2); // Kabir's change is still waiting to be opened
  assert.equal(next.M.revision, 3);
  // Mira's unopened request stays; her bus line is replaced by the newer change.
  assert.deepEqual(next.M.items.map(i => i.key), ['request', 'transport']);
  assert.match(next.M.items[1].text, /^Buses are not running Was: Buses run at regular timings/);
  // A newer change to the same detail replaces the older line; it is never listed twice.
  const back = withChild(late, 'M', { transport: { state: 'KNOWN', value: 'REGULAR', evidence: [] } }, 4);
  const again = mergeMarks(next, diffPlans(late, back, pupils));
  assert.equal(again.M.items.filter(i => i.key === 'transport').length, 1);
});

test('a change carried into a later revision does not mark the child twice once shown (#75)', () => {
  const views = viewsOf(after);
  const shownIds = { K: views[0].facts.filter(f => f.changed).map(f => changeId('K', f)) };
  const later = withChild(after, 'M', { transport: { state: 'KNOWN', value: 'SUSPENDED', evidence: [] } }, 3);
  const widget = describeWidget(later, viewsOf(later), shownIds, {}, {}, mergeMarks({}, diffPlans(after, later, pupils)));
  assert.deepEqual(widget.children[0].changes, []); // Kabir's moved test was already shown
  assert.equal(widget.children[1].changes.length, 1);
  // Devices that kept a revision number still clear the mark for that revision.
  assert.deepEqual(describeWidget(after, views, { K: after.revision }).children[0].changes, []);
  assert.equal(describeWidget(after, views, { K: 1 }).children[0].changes.length, 1);
});

test('news and weather never mark anything (#75)', () => {
  const noisy = {
    ...after, revision: 3, news: [{ title: 'Cold wave' }], weather: { aqi: 412 },
    children: after.children.map(c => ({ ...c, news: 'School buses late', weather: 'Fog' })),
  };
  const diff = diffPlans(after, noisy, pupils);
  assert.deepEqual(diff.children, []);
  assert.deepEqual(mergeMarks({}, diff), {});
});

test('private mode still says plainly when it could not check, or that a campus is closed (#73)', () => {
  const widget = describeWidget(after, viewsOf(after));
  const words = w => JSON.stringify(w);
  const stale = describeGenericWidget(widget, { stale: '3 h ago' });
  assert.equal(stale.line, 'Couldn’t check · last checked 3 h ago · tap to open');
  assert.equal(describeGenericWidget(widget, { closed: true }).line, copy.privacy.closed);
  for (const w of [stale, describeGenericWidget(widget, { closed: true })]) assert.doesNotMatch(words(w), /Kabir|Mira|Goes in|Hybrid/);
});

// ---- #71: every detail shows a value or names its state ----
test('every detail in every published plan shows a value or one of the named states (#71)', () => {
  const states = new Set(['value', 'notStated', 'notApplicable', 'disputed']);
  for (const { file, body } of samples) {
    for (const pupil of pupils) {
      const child = body.children.find(c => c.ref === pupil.ref);
      if (!child) continue;
      const view = describeChild(child, pupil);
      assert.ok(view.stamp && view.reason, `${file}: the card starts with its action`);
      for (const fact of view.facts) {
        assert.ok(states.has(fact.state), `${file} ${fact.key}: ${fact.state}`);
        assert.ok(fact.text.trim().length > 0, `${file} ${fact.key}: never blank`);
      }
    }
  }
  const disputed = describeChild({ ...after.children[0], lessons: { state: 'CONFLICT', value: null, evidence: [] } }, pupils[0]);
  assert.equal(disputed.facts.find(f => f.key === 'lessons').state, 'disputed');
  const none = describeChild({ ...after.children[0], exam: { ...after.children[0].exam, applies: 'NO' } }, pupils[0]);
  assert.equal(none.facts.find(f => f.key === 'exam').state, 'notApplicable');
  const silent = describeChild({ ...after.children[0], transport: { state: 'UNKNOWN', value: null, evidence: [] } }, pupils[0]);
  assert.equal(silent.facts.find(f => f.key === 'transport').state, 'notStated');
  assert.equal(silent.facts.find(f => f.key === 'transport').text, copy.unknown);
  const closed = describeChild({ ...after.children[0], restriction: { state: 'KNOWN', value: 'CAMPUS_CLOSED', evidence: [] } }, pupils[0]);
  assert.equal(closed.closed, true);
  assert.equal(describeChild(after.children[0], pupils[0]).closed, false);
});

// ---- Family setup by keyboard and screen reader (#61): each gap is named, per child ----
test('family setup names what each child still needs, in form order', async () => {
  const { gapsMessage, missingFields } = await import('./setup.js');
  const full = { ref: 'A', name: 'Asha', grade: 4, lessonScheduled: 'YES', exam: { kind: 'UNIT', originalDate: '2026-01-21', scheduled: 'UNKNOWN' } };
  assert.deepEqual(missingFields(full), []);
  assert.deepEqual(missingFields({ ref: 'B', name: '', grade: 0, lessonScheduled: undefined, exam: { originalDate: '' } }), ['name', 'grade', 'lessons', 'test', 'date']);
  const { gaps, text } = gapsMessage([full, { ...full, ref: 'B', name: 'Dev', lessonScheduled: undefined }, { ...full, ref: 'C', grade: 0, exam: { ...full.exam, originalDate: '' } }]);
  assert.deepEqual(gaps.map(g => [g.n, g.ref, g.fields]), [[2, 'B', ['lessons']], [3, 'C', ['grade', 'date']]]);
  assert.equal(text, 'Child 2 needs the lessons answer. Child 3 needs a class and the original test date.');
  assert.equal(gapsMessage([full]).text, '');
});
