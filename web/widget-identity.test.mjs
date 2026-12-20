// Whose is whose on the widget (#76): every child keeps their own row, name, answer and dates.
// The widget never folds children into a "Both" or "All" row, so a line can't be read as
// applying to a child it doesn't apply to: not with identical answers, not with different
// dates, not when one child's eligibility is unknown, and not when a row would be cut off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pupils } from './family.js';
import { describeChild, describeGenericWidget, describeWidget } from './view.js';

const load = name => JSON.parse(readFileSync(new URL(`../contracts/responses/${name}`, import.meta.url), 'utf8'));
const after = load('after.json');
const [kabir, mira] = pupils;
const rowsOf = (plan, people) => describeWidget(plan, people.map(p => describeChild(plan.children.find(c => c.ref === p.ref), p))).children;
const GROUPED = /\b(Both|All|Everyone|Each child|Your children)\b/;
const nb = s => s.replace(/\u00a0/g, ' ');

test('identical answers still get one named row per child, never a "Both" or "All" row', () => {
  const same = { ...after, children: [after.children[0], { ...structuredClone(after.children[0]), ref: 'M' }] };
  const rows = rowsOf(same, [kabir, { ...mira, grade: kabir.grade }]);
  assert.deepEqual(rows.map(r => r.name), ['Kabir', 'Mira']);
  assert.equal(rows[0].stamp, rows[1].stamp);
  for (const row of rows) assert.match(row.open, new RegExp(row.name));
  assert.doesNotMatch(JSON.stringify(rows), GROUPED);
});

test('mixed dates: each row carries only its own child\'s dates', () => {
  const rows = rowsOf(after, [kabir, mira]);
  const text = row => nb(JSON.stringify(row));
  assert.match(text(rows[0]), /22 Jan/); // Kabir's test moved
  assert.doesNotMatch(text(rows[1]), /22 Jan/); // Mira has no test
  // Two children whose tests move to different days: neither row borrows the other's date.
  const moved = structuredClone(after.children[0]);
  moved.ref = 'M';
  moved.exam.newDate = '2026-01-27';
  const two = rowsOf({ ...after, children: [after.children[0], moved] }, [kabir, { ...mira, grade: kabir.grade }]);
  assert.match(text(two[0]), /22 Jan/);
  assert.doesNotMatch(text(two[0]), /27 Jan/);
  assert.match(text(two[1]), /27 Jan/);
  assert.doesNotMatch(text(two[1]), /22 Jan/);
});

test('unknown eligibility: that child\'s row says to check, and the sibling\'s row is unchanged', () => {
  const unsure = { ...structuredClone(load('test-unknown.json').children[0]), ref: 'M' };
  const mixed = rowsOf({ ...after, children: [after.children[0], unsure] }, [kabir, { ...mira, grade: kabir.grade }]);
  const alone = rowsOf(after, [kabir])[0];
  assert.equal(mixed[1].settled, false);
  assert.notEqual(mixed[1].stamp, mixed[0].stamp);
  assert.deepEqual({ ...mixed[0], hue: null }, { ...alone, hue: null });
  assert.doesNotMatch(JSON.stringify(mixed), GROUPED);
});

test('no hidden rows: with 5 children every child has a row, a colour and a link of their own', () => {
  const names = ['Kabir', 'Asha', 'Bilal', 'Chitra', 'Dev'];
  const refs = ['K', 'A', 'B', 'C', 'D'];
  const plan = { ...after, children: refs.map(ref => ({ ...structuredClone(after.children[0]), ref })) };
  const rows = rowsOf(plan, refs.map((ref, i) => ({ ...kabir, ref, name: names[i] })));
  assert.deepEqual(rows.map(r => r.name), names);
  assert.equal(new Set(rows.map(r => r.hue)).size, 5);
  assert.deepEqual(rows.map(r => r.open), names.map(name => rows.find(r => r.name === name).open));
  for (const [i, row] of rows.entries()) assert.match(row.open, new RegExp(names[i]));
  assert.doesNotMatch(JSON.stringify(rows), GROUPED);
  // With names off, none of it shows: no names, no count.
  const generic = JSON.stringify(describeGenericWidget({ date: 'x', children: rows }));
  for (const name of names) assert.ok(!generic.includes(name));
  assert.doesNotMatch(generic, /\b5\b|five/i);
});
