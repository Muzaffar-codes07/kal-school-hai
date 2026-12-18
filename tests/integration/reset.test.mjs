import { test } from 'node:test';
import assert from 'node:assert/strict';
import { belongsTo, label } from '../../infra/reset.mjs';

const receipt = { schoolId: 'sanskriti', noticeId: 'S18', revision: 1 };

test('a reset covers the school, its history, its drafts and its publish receipts', () => {
  for (const item of [
    { PK: 'SCHOOL#sanskriti', SK: 'HEAD' },
    { PK: 'SCHOOL#sanskriti', SK: 'REV#000001' },
    { PK: 'SCHOOL#sanskriti', SK: 'NOTICE#S18' },
    { PK: 'REQUEST#seed-S18', SK: 'RECEIPT', receipt },
  ]) assert.equal(belongsTo('sanskriti', item), true, item.SK);
});

test('a reset leaves other schools and separate test runs alone', () => {
  for (const item of [
    { PK: 'SCHOOL#sanskriti-2', SK: 'HEAD' },
    { PK: 'RUN#a#SCHOOL#sanskriti', SK: 'HEAD' },
    { PK: 'RUN#a#REQUEST#seed-S18', SK: 'RECEIPT', receipt },
    { PK: 'REQUEST#seed-S18', SK: 'RECEIPT', receipt: { ...receipt, schoolId: 'sanskriti-2' } },
  ]) assert.equal(belongsTo('sanskriti', item), false, item.PK);
});

test('the list hides publish keys, so it is safe to film', () => {
  assert.equal(label({ PK: 'REQUEST#my-key', SK: 'RECEIPT' }), 'REQUEST#(hidden) RECEIPT');
  assert.equal(label({ PK: 'SCHOOL#sanskriti', SK: 'HEAD' }), 'SCHOOL#sanskriti HEAD');
});
