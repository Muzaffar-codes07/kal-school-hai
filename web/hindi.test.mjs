// The Hindi summary (#60) says the same as the English card, for every sample reply.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as copy from './copy.js';
import { hindi } from './copy-hindi.js';
import { pupils } from './family.js';
import { describeChild } from './view.js';
import { describeHindi } from './hindi.js';

test('every action and reason the English card can show has its Hindi line', () => {
  assert.deepEqual(Object.keys(hindi.actions).sort(), Object.keys(copy.actions).sort());
  assert.deepEqual(Object.keys(hindi.reasons).sort(), Object.keys(copy.reasons).sort());
  for (const [key, text] of Object.entries(copy.reasons)) {
    // Same slots: a name in English means a name in Hindi.
    assert.deepEqual(text.match(/\{\w+\}/g) ?? [], hindi.reasons[key].match(/\{\w+\}/g) ?? [], key);
  }
});

test('on every sample reply, the Hindi follows the card\'s own codes, fully filled, in Devanagari', () => {
  const dir = new URL('../contracts/responses/', import.meta.url);
  for (const file of readdirSync(dir)) {
    const plan = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
    for (const child of plan.children ?? []) {
      const pupil = pupils.find(p => p.ref === child.ref);
      const view = describeChild(child, pupil);
      const t = describeHindi(view);
      assert.equal(t.action, hindi.actions[child.action] ?? hindi.actions.fallback, file);
      assert.doesNotMatch(JSON.stringify(t), /\{\w+\}|undefined|null/, file);
      assert.match(t.reason, /[\u0900-\u097f]/, file);
      assert.match(t.counts, /स्कूल का नोटिस ही मान्य है/);
    }
  }
});
