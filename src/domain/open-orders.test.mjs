import test from 'node:test';
import assert from 'node:assert/strict';
import { compareOrders, scopeOrder } from './orders.mjs';

const policy = { area: 'zone', institutionType: 'PRIVATE', grades: [3, 7] };
const provider = { effects: ['STOP_IN_PERSON', 'REQUIRE_ONLINE', 'REQUIRE_HYBRID', 'VACATION'] };
const order = { id: 'A', day: '2027-01-20', area: 'zone', institutionTypes: ['PRIVATE'], grades: [3], from: '2027-01-05', effects: ['REQUIRE_ONLINE'] };
const scoped = change => scopeOrder(policy, provider, { ...order, ...change }, 3);

test('an order with no printed end stays in force and shows no end date', () => {
  const got = scoped({ openEnded: true });
  assert.equal(got.openEnded, true);
  assert.equal(Object.hasOwn(got, 'through'), false);
  assert.equal(scoped({ openEnded: true, from: '2027-01-21' }), null);
});

test('an end date is either printed or openly missing, never both or neither', () => {
  assert.equal(scoped({}), null);
  assert.equal(scoped({ openEnded: true, through: '2027-01-31' }), null);
  assert.equal(scoped({ openEnded: false }), null);
  assert.equal(scoped({ through: '2027-01-19' }), null);
  assert.equal(scoped({ through: '2027-01-31' }).through, '2027-01-31');
});

test('a press release is named as one, and an unknown source type is refused', () => {
  assert.equal(scoped({ openEnded: true, sourceType: 'PRESS_RELEASE' }).sourceType, 'PRESS_RELEASE');
  assert.equal(scoped({ openEnded: true, sourceType: 'NEWS' }), null);
});

test('two conflicting orders without an explicit replacement ask for a check', () => {
  const both = [scoped({ openEnded: true }), scoped({ id: 'B', openEnded: true, effects: ['REQUIRE_HYBRID'] })];
  const child = { action: 'CHECK_SCHOOL', restriction: { value: null } };
  assert.equal(compareOrders(both, child).authorityAction, 'CHECK_BOTH_SOURCES');
  assert.equal(compareOrders(both.slice(1), child).authorityAction, 'HYBRID');
});
