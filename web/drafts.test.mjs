// Write to school (#69, #64): the draft's words. The page itself is checked in a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanReason, composeDraft } from './drafts.js';

const kabir = { name: 'Kabir', grade: 8, day: '2026-01-21' };

test('a late draft is prefilled with the child, class and date, and the time only if given (#69)', () => {
  const plain = composeDraft({ ...kabir, kind: 'late', lang: 'en' });
  assert.equal(plain.subject, 'Kabir (Class VIII) will be late on Wednesday, 21 January 2026');
  assert.match(plain.body, /^Dear Class Teacher,\n\nKabir of Class VIII will reach school late on Wednesday, 21 January 2026\.\n\nThank you,\nParent of Kabir$/);
  assert.match(composeDraft({ ...kabir, kind: 'late', lang: 'en', time: '08:30' }).body, /late on Wednesday, 21 January 2026, at about 8:30\u00a0am\./);
  // A time on a leave draft, or a malformed one, is ignored.
  assert.doesNotMatch(composeDraft({ ...kabir, kind: 'leave', lang: 'en', time: '08:30' }).body, /8:30/);
  assert.doesNotMatch(composeDraft({ ...kabir, kind: 'late', lang: 'en', time: '8.30' }).body, /at about/);
});

test('the reason is only what the parent wrote; nothing about health is added (#69)', () => {
  const none = composeDraft({ ...kabir, kind: 'leave', lang: 'en' });
  assert.doesNotMatch(none.body, /Reason|medical|doctor|ill|sick|fever|certificate/i);
  const rain = composeDraft({ ...kabir, kind: 'leave', lang: 'en', reason: '  heavy   rain\nand flooding ' });
  assert.match(rain.body, /\nReason: heavy rain and flooding\.\n/);
  assert.match(composeDraft({ ...kabir, kind: 'leave', lang: 'en', reason: 'Family trip!' }).body, /Reason: Family trip!\n/);
  assert.equal(cleanReason('x'.repeat(400)).length, 300);
  assert.equal(cleanReason(null), '');
});

test('a draft asks; it never says the school has agreed (#69)', () => {
  for (const kind of ['late', 'leave']) {
    for (const lang of ['en', 'hi']) {
      const { text } = composeDraft({ ...kabir, kind, lang, reason: 'trip' });
      assert.doesNotMatch(text, /approved|granted|sanctioned|confirmed|स्वीकृत|मंजूर/i, `${kind} ${lang}`);
      // No recipient, address or link is ever invented.
      assert.doesNotMatch(text, /@|https?:|mailto/i);
    }
  }
});

test('Hindi drafts use the Hindi date, class and sign-off, and the Hindi full stop (#69)', () => {
  const late = composeDraft({ ...kabir, kind: 'late', lang: 'hi', time: '08:30', reason: 'बारिश' });
  assert.match(late.text, /^विषय: बुधवार, 21 जनवरी 2026 को Kabir \(कक्षा 8\) के देर से पहुँचने की सूचना/);
  assert.match(late.body, /विद्यालय पहुँचने में देरी होगी, लगभग 8:30\u00a0am तक।/);
  assert.match(late.body, /\nकारण: बारिश।\n/);
  assert.match(late.body, /धन्यवाद,\nKabir के अभिभावक$/);
  assert.match(composeDraft({ ...kabir, kind: 'leave', lang: 'hi' }).body, /कृपया बुधवार, 21 जनवरी 2026 को Kabir \(कक्षा 8\) को अवकाश प्रदान करें।/);
});

test('the drafts module never puts a draft in a URL, a log or storage (#69, #64)', () => {
  const source = readFileSync(new URL('./drafts.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /mailto:|location\.|console\.|localStorage|sessionStorage|history\./);
  // The only thing stored is that the voice note was read, never any words.
  assert.deepEqual([...source.matchAll(/store\.set\(([^,]+),/g)].map(m => m[1]), ['VOICE_KEY']);
  assert.match(source, /ksh:voice-ok/);
});
