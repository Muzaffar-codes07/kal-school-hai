// Every letter the app can write: both drafts, both languages, every class and hour, with and
// without a reason. No placeholder may be left over, and no fact may be lost or added.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanReason, composeDraft, draftClock, suggestReasons } from './drafts.js';
import * as copy from './copy.js';

const day = '2026-01-21';
const child = { transport: { state: 'KNOWN', value: 'SUSPENDED' }, lessons: { state: 'KNOWN', value: 'HYBRID' } };
const hours = ['', ...Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:05`)];
const names = ['Mira', 'मीरा', 'Anne-Marie D’Souza'];
const broken = /[{}]|undefined|null|NaN|Invalid|\[object/;

test('every combination fills every placeholder, and keeps the name, class, date and time (#69)', () => {
  let letters = 0;
  for (const lang of ['en', 'hi']) for (const kind of ['late', 'leave', 'ask']) for (const name of names) {
    const reasons = ['', 'Family travel', ...suggestReasons(child, { name, asOf: '2026-01-20', lang }).items.map(i => i.text)];
    for (const grade of [1, 4, 8, 12]) for (const time of hours) for (const reason of reasons) {
      const { subject, body, text } = composeDraft({ kind, lang, name, grade, day, time, reason });
      const where = JSON.stringify({ kind, lang, name, grade, time, reason });
      assert.doesNotMatch(text, broken, where);
      assert.ok(subject.includes(name) && body.includes(name), where);
      assert.ok(body.includes(lang === 'hi' ? `कक्षा ${grade}` : `Class ${['', 'I', '', '', 'IV', '', '', '', 'VIII', '', '', '', 'XII'][grade]}`), where);
      assert.ok(body.includes(lang === 'hi' ? '21 जनवरी 2026' : '21'), where);
      // Only a late letter carries a time, and only the one the parent gave.
      const at = time && draftClock(time, lang);
      if (at) assert.equal(body.includes(at), kind === 'late', where);
      assert.equal(body.includes(copy.drafts.templates[lang].reason.split('{')[0].trim()), reason !== '' && kind !== 'ask', where);
      if (reason) assert.ok(body.includes(cleanReason(reason)), where);
      letters++;
    }
  }
  assert.equal(letters, 2 * 3 * 3 * 4 * 25 * 6);
});

test('both languages have the same letter strings and the same placeholders (#69)', () => {
  const holders = text => (text.match(/\{\w+\}/g) ?? []).sort();
  const compare = (en, hi, path) => {
    assert.equal(typeof hi, typeof en, path);
    if (typeof en === 'string') assert.deepEqual(holders(hi), holders(en), path);
    else for (const key of Object.keys(en)) compare(en[key], hi[key], `${path}.${key}`);
  };
  const { templates, reasons } = copy.drafts;
  const { clock, ...hindi } = templates.hi; // Hindi only: English uses am and pm
  compare(templates.en, hindi, 'templates');
  compare(reasons.en, reasons.hi, 'reasons');
  for (const part of Object.values(clock)) assert.deepEqual(holders(part), ['{time}']);
});
