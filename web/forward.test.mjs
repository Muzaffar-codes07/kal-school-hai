// Check a forwarded notice (#72): the fixture cases from the issue, on the page's own check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pupils, school } from './family.js';
import { sampleNoticeIndex } from './sample.js';
import { checkForward, fingerprint } from './forward.js';

const load = path => JSON.parse(readFileSync(new URL(`../contracts/${path}`, import.meta.url), 'utf8'));
const plan = load('responses/after.json'); // revision 2, Wed 21 Jan
// The sample list with verified-looking SHA-256 fingerprints standing in for the school's PDFs.
const fp = id => createHash('sha256').update(id).digest('hex');
const index = { ...sampleNoticeIndex, notices: sampleNoticeIndex.notices.map(n => ({ ...n, digest: fp(n.document) })) };
const ctx = { index, plan, pupils, schoolId: school.id };
const check = (digest, name = 'forward.pdf', extra = {}) => checkForward({ digest, name }, { ...ctx, ...extra });
const scope = { campusId: 'sample-campus', period: { from: '2025-04-01', through: '2026-03-31' } };
const withNotice = notice => ({ ...index, notices: [...index.notices, { ...scope, ...notice }] });
const nbsp = s => s.replace(/\u00a0/g, ' ');

test('positive controls: the current notice is already in the plan, the older one is replaced', () => {
  const current = check(fp('S20'));
  assert.equal(current.answer, 'current');
  assert.equal(nbsp(current.detail), 'The school’s notice of Tue, 20 Jan. What it says for Wed, 21 Jan is in your plan.');
  assert.deepEqual(current.rows, ['Lessons for Kabir and Mira: in your plan', 'School asks for Mira: in your plan', 'Test for Kabir: in your plan', 'Bus for Kabir and Mira: in your plan']);
  const replaced = check(fp('S18'));
  assert.equal(replaced.answer, 'replaced');
  assert.deepEqual(replaced.rows.map(nbsp), ['Lessons for Kabir and Mira: replaced by the notice of Tue, 20 Jan', 'Test for Kabir: replaced by the notice of Tue, 20 Jan']);
});

test('partly replaced, nothing for your children, and a notice about another day', () => {
  const mixed = { document: 'X1', schoolId: 'sanskriti', issued: '2026-01-19', file: 'x1.pdf', digest: fp('X1'), clauses: [
    ['S20-transport', 'transport', '2026-01-21', '2026-01-22', [4, 8]], ['X1-lessons', 'lessons', '2026-01-21', '2026-01-21', [8]]] };
  const partly = check(fp('X1'), 'x1.pdf', { index: withNotice(mixed) });
  assert.equal(partly.answer, 'partly');
  assert.deepEqual(partly.rows.map(nbsp), ['Bus for Kabir and Mira: in your plan', 'Lessons for Kabir: replaced by the notice of Tue, 20 Jan']);
  const seniors = { ...mixed, document: 'X2', digest: fp('X2'), clauses: [['X2-lessons', 'lessons', '2026-01-21', '2026-01-21', [12]]] };
  assert.equal(check(fp('X2'), '', { index: withNotice(seniors) }).answer, 'none');
  const december = check(fp('S14'));
  assert.equal(december.answer, 'unable');
  assert.equal(nbsp(december.detail), 'The school’s notice of Sun, 14 Dec. It is about Mon, 15 Dec; this app has the plan for Wed, 21 Jan only.');
  // Only clauses the plan doesn't settle: no answer is made up.
  const unsettled = { ...mixed, document: 'X3', digest: fp('X3'), clauses: [['X3-restriction', 'restriction', '2026-01-21', '2026-01-21', [8]]] };
  const open = check(fp('X3'), '', { index: withNotice(unsettled) });
  assert.equal(open.answer, 'unable');
  assert.deepEqual(open.rows, ['Rule for Kabir: your plan doesn’t settle this. Check with the school.']);
});

test('wrong year, wrong campus, and the same name with an altered file', () => {
  const lastYear = { document: 'S18', schoolId: 'sanskriti', issued: '2025-01-18', period: { from: '2024-04-01', through: '2025-03-31' }, file: 'January18.pdf', digest: fp('old'), clauses: [['S18-lessons', 'lessons', '2025-01-19', '2026-01-22', [8]]] };
  const year = check(fp('old'), 'January18.pdf', { index: withNotice(lastYear) });
  assert.equal(year.answer, 'wrong');
  assert.equal(nbsp(year.detail), 'The school’s notice of Sat, 18 Jan, for another academic period.');
  const campus = check(fp('other'), '', { index: withNotice({ ...lastYear, schoolId: 'another-school', issued: '2026-01-20', digest: fp('other') }) });
  assert.deepEqual([campus.answer, campus.detail], ['wrong', 'A notice for another school or campus.']);
  // Same name as the 18 Jan notice, different bytes: not recognised, and says why.
  const altered = check(fp('edited'), 'January18.pdf');
  assert.equal(altered.answer, 'unknown');
  assert.match(nbsp(altered.detail), /can’t be checked\. .* It has the same name as the school’s notice of Sun, 18 Jan, but the file is different\.$/);
  const stranger = check(fp('random'), 'Holiday list.pdf');
  assert.equal(stranger.answer, 'unknown');
  assert.doesNotMatch(stranger.detail, /same name/);
});

test('offline or out-of-date coverage is "Unable to check", never "in your plan" or "not recognised"', () => {
  for (const [extra, reason] of [[{ stale: true }, /couldn’t be checked just now/], [{ plan: null }, /couldn’t be checked just now/],
    [{ index: { ...index, revision: 1 } }, /isn’t up to date/], [{ index: null }, /isn’t up to date/]]) {
    for (const digest of [fp('S20'), fp('random')]) {
      const result = check(digest, 'January18.pdf', extra);
      assert.equal(result.answer, 'unable');
      assert.match(result.detail, reason);
    }
  }
  assert.equal(check(null).answer, 'unable', 'no fingerprint, no answer');
});

test('no case changes the plan, and the sample list matches the school’s notices', async () => {
  const before = JSON.stringify(plan);
  for (const d of [fp('S14'), fp('S18'), fp('S20'), fp('random'), null]) check(d, 'January18.pdf');
  assert.equal(JSON.stringify(plan), before);
  for (const n of sampleNoticeIndex.notices) {
    const source = load(`notices/${n.document}.json`);
    assert.equal(n.issued, source.issued);
    assert.equal(n.schoolId, source.schoolId);
    assert.equal(n.file, decodeURIComponent(source.sourceUrl.split('/').at(-1)));
    assert.deepEqual(n.clauses, source.clauses.map(c => [c.id, c.topic, c.from, c.through, c.grades]));
  }
  assert.equal(sampleNoticeIndex.revision, plan.revision);
  assert.equal(await fingerprint(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

// Codex's review of #96: a citation alone never proves a clause holds or was replaced.
const patch = (ref, topic, fact) => ({ ...plan, children: plan.children.map(c => c.ref === ref ? { ...c, [topic]: { ...c[topic], ...fact } } : c) });

test('notices that disagree stay a disagreement, never "in your plan" or "replaced"', () => {
  const disputed = patch('K', 'lessons', { state: 'CONFLICT', value: null, evidence: ['S18-lessons', 'S20-senior'] });
  const s20 = check(fp('S20'), '', { plan: disputed });
  assert.equal(s20.answer, 'partlyOpen');
  assert.ok(s20.rows.includes('Lessons for Kabir: the notices disagree, and your plan says so. Check with the school.'));
  assert.ok(s20.rows.includes('Lessons for Mira: in your plan'));
  assert.equal(nbsp(s20.detail), 'The school’s notice of Tue, 20 Jan. Some of what it says for Wed, 21 Jan is in your plan. On some of it the notices disagree, and your plan says so.');
  const s18 = check(fp('S18'), '', { plan: disputed });
  assert.equal(s18.answer, 'partly');
  assert.ok(s18.rows.includes('Lessons for Kabir: the notices disagree, and your plan says so. Check with the school.'));
  assert.doesNotMatch(s18.detail, /is in your plan/);
});

test('"partly" names only what is there: holds + open, and replaced + open, read differently', () => {
  const notice = clauses => ({ document: 'Y1', schoolId: 'sanskriti', issued: '2026-01-19', file: 'y1.pdf', digest: fp('Y1'), clauses });
  const restriction = ['Y1-restriction', 'restriction', '2026-01-21', '2026-01-21', [8]];
  const holdsOpen = check(fp('Y1'), '', { index: withNotice(notice([['S20-transport', 'transport', '2026-01-21', '2026-01-22', [8]], restriction])) });
  assert.equal(holdsOpen.answer, 'partlyOpen');
  assert.equal(nbsp(holdsOpen.detail), 'The school’s notice of Mon, 19 Jan. Some of what it says for Wed, 21 Jan is in your plan. Your plan doesn’t settle some of it.');
  const replacedOpen = check(fp('Y1'), '', { index: withNotice(notice([['Y1-lessons', 'lessons', '2026-01-21', '2026-01-21', [8]], restriction])) });
  assert.equal(replacedOpen.answer, 'partly');
  assert.equal(nbsp(replacedOpen.detail), 'The school’s notice of Mon, 19 Jan. A newer notice replaces some of it. Your plan doesn’t settle some of it.');
  for (const r of [holdsOpen, replacedOpen]) assert.ok(r.rows.includes('Rule for Kabir: your plan doesn’t settle this. Check with the school.'));
});

test('a plan resting on an older notice, or an unknown test membership, is open, not replaced', () => {
  // Issued after S20: the plan's S20 citation is older, so nothing shows this notice was replaced.
  const later = { document: 'Z1', schoolId: 'sanskriti', issued: '2026-01-21', file: 'z1.pdf', digest: fp('Z1'), clauses: [['Z1-lessons', 'lessons', '2026-01-21', '2026-01-21', [8]]] };
  const result = check(fp('Z1'), '', { index: withNotice(later) });
  assert.equal(result.answer, 'unable');
  assert.deepEqual(result.rows, ['Lessons for Kabir: your plan doesn’t settle this. Check with the school.']);
  // The plan cites S20's test clause but can't say whether it applies to Kabir.
  const unsure = check(fp('S20'), '', { plan: patch('K', 'exam', { applies: 'UNKNOWN' }) });
  assert.ok(unsure.rows.includes('Test for Kabir: your plan doesn’t settle this. Check with the school.'));
  assert.equal(unsure.answer, 'partlyOpen');
});

// Vedanshu's review of #96: a mismatch only against verified fingerprints.
test('no trusted fingerprints, or only some: unable to check, never "different"', () => {
  const sameName = 'JAN 20_School _Offline Class Advisory.pdf';
  const other = fp('someone else’s edit');
  // Null, as in the sample list today.
  const none = checkForward({ digest: other, name: sameName }, { ...ctx, index: sampleNoticeIndex });
  assert.equal(none.answer, 'unable');
  assert.match(none.detail, /verified fingerprints/);
  assert.doesNotMatch(none.detail, /file is different/);
  // Partial: one notice verified, the others not. Even a match on the verified one isn't claimed.
  const partial = { ...index, notices: index.notices.map(n => (n.document === 'S20' ? n : { ...n, digest: null })) };
  assert.equal(check(fp('S20'), sameName, { index: partial }).answer, 'unable');
  assert.equal(check(other, sameName, { index: partial }).answer, 'unable');
  // A malformed fingerprint counts as missing.
  assert.equal(check(fp('S20'), sameName, { index: withNotice({ ...index.notices[0], document: 'Z', digest: 'fp-Z' }) }).answer, 'unable');
  // Verified match, and verified mismatch with the same name.
  assert.equal(check(fp('S20'), sameName).answer, 'current');
  const altered = check(other, sameName);
  assert.equal(altered.answer, 'unknown');
  assert.match(nbsp(altered.detail), /same name as the school’s notice of Tue, 20 Jan, but the file is different/);
  // The plan itself is never changed by a check.
  assert.equal(plan.revision, 2);
});

// Reviewed effective academic periods may differ from the date a notice was issued.
test('pre-term and non-April sessions use reviewed periods rather than issue dates', () => {
  for (const [issued, period] of [
    ['2025-03-31', { from: '2025-04-01', through: '2026-03-31' }],
    ['2025-07-15', { from: '2025-08-01', through: '2026-07-31' }],
  ]) {
    const scoped = { ...index, notices: index.notices.map(n => n.document === 'S20' ? { ...n, issued, period } : n) };
    const before = JSON.stringify(plan);
    assert.equal(check(fp('S20'), '', { index: scoped }).answer, 'current');
    assert.equal(JSON.stringify(plan), before);
  }
});

test('a reviewed different academic period is wrong even when clause dates cover the plan', () => {
  const scoped = { ...index, notices: index.notices.map(n => n.document === 'S20'
    ? { ...n, period: { from: '2026-04-01', through: '2027-03-31' } } : n) };
  const result = check(fp('S20'), '', { index: scoped });
  assert.equal(result.answer, 'wrong');
  assert.match(result.detail, /another academic period/);
});

test('undated or invalid academic calendars stay unable and never infer April', () => {
  for (const period of [undefined, null, {}, { from: '2025-04-01' },
    { from: '2025-02-30', through: '2026-03-31' },
    { from: '2026-03-31', through: '2025-04-01' }]) {
    const scoped = { ...index, notices: index.notices.map(n => n.document === 'S20' ? { ...n, period } : n) };
    const result = check(fp('S20'), '', { index: scoped });
    assert.equal(result.answer, 'unable');
    assert.match(result.detail, /academic period has not been checked/);
  }
});

test('trusted campus identity is checked separately from the school and academic period', () => {
  assert.equal(check(fp('S20'), '', { campusId: 'another-campus' }).answer, 'wrong');
  assert.equal(check(fp('S20'), '', { plan: { ...plan, campusId: 'another-campus' } }).answer, 'wrong');
  const scoped = { ...index, notices: index.notices.map(n => n.document === 'S20' ? { ...n, campusId: null } : n) };
  assert.equal(check(fp('S20'), '', { index: scoped }).answer, 'unable');
});

// Vedanshu's follow-up on #96: a reviewed notice without an issue date never gets a made-up one.
test('a notice with no issue date says so, and is never called replaced', () => {
  const undated = { ...index, notices: index.notices.map(n => (n.document === 'S20' ? { ...n, issued: null } : n)) };
  const current = check(fp('S20'), 'x.pdf', { index: undated });
  assert.equal(current.answer, 'current');
  assert.equal(nbsp(current.detail), 'The school’s notice (issue date unavailable). What it says for Wed, 21 Jan is in your plan.');
  assert.doesNotMatch(current.detail, /notice of \./);
  // Same name, different file: no date is invented either.
  const altered = check(fp('someone else’s edit'), 'JAN 20_School _Offline Class Advisory.pdf', { index: undated });
  assert.match(nbsp(altered.detail), /same name as the school’s notice \(issue date unavailable\), but the file is different/);
  // An undated older notice can't be shown to be replaced: open, not replaced.
  const old = { ...index, notices: index.notices.map(n => (n.document === 'S18' ? { ...n, issued: null } : n)) };
  assert.notEqual(check(fp('S18'), 'x.pdf', { index: old }).answer, 'replaced');
  // Codex's cases: an impossible date on the newer notice, or an empty one on the older.
  const feb31 = { ...index, notices: index.notices.map(n => (n.document === 'S20' ? { ...n, issued: '2026-02-31' } : n)) };
  const s18 = check(fp('S18'), 'x.pdf', { index: feb31 });
  assert.notEqual(s18.answer, 'replaced');
  assert.ok(s18.rows.every(r => !/replaced by/.test(r)), 'no "replaced by Tue, 3 Mar"');
  const blank = { ...index, notices: index.notices.map(n => (n.document === 'S18' ? { ...n, issued: '' } : n)) };
  const blankCheck = check(fp('S18'), 'x.pdf', { index: blank });
  assert.notEqual(blankCheck.answer, 'replaced');
  assert.ok(blankCheck.rows.every(r => !/replaced by/.test(r)));
});
