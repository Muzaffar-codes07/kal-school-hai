// Write to school (#69, #64): the draft's words. The page itself is checked in a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addReason, cleanReason, composeDraft, draftClock, suggestReasons } from './drafts.js';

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
  for (const kind of ['late', 'leave', 'ask']) {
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
  assert.match(late.body, /विद्यालय पहुँचने में देरी होगी। पहुँचने का अनुमानित समय: सुबह 8:30 बजे।\n/);
  assert.match(composeDraft({ ...kabir, kind: 'late', lang: 'hi' }).body, /पहुँचने में देरी होगी।\n\nधन्यवाद/);
  assert.match(late.body, /\nकारण: बारिश।\n/);
  assert.match(late.body, /धन्यवाद,\nKabir के अभिभावक$/);
  assert.match(composeDraft({ ...kabir, kind: 'leave', lang: 'hi' }).body, /कृपया Kabir \(कक्षा 8\) को बुधवार, 21 जनवरी 2026 के लिए अवकाश प्रदान करें।/);
});

test('Hindi drafts never guess a child’s gender, and name no real agency for a sample alert (#60, #69)', () => {
  const items = suggestReasons({ ...planChild('M'), transport: fact('SUSPENDED') }, { name: 'Mira', asOf: after.asOf, lang: 'hi' }).items;
  const letters = items.flatMap(i => ['late', 'leave'].map(kind => composeDraft({ name: 'Mira', grade: 4, day: after.day, kind, lang: 'hi', time: '08:30', reason: i.text }).text));
  for (const text of letters) {
    assert.doesNotMatch(text, /Mira[^।\n]*(?:ेंगे|ेंगी|ेगा|ेगी|ूँगा|ूँगी)/);
    assert.doesNotMatch(text, /मौसम विभाग|\b[ap]m\b/);
  }
});

test('draft times read naturally in each language', () => {
  assert.equal(draftClock('08:30', 'en'), '8:30\u00a0am');
  assert.deepEqual(['00:05', '03:59', '04:00', '11:59', '12:00', '15:59', '16:00', '19:59', '20:00'].map(t => draftClock(t, 'hi')), [
    'रात 12:05 बजे', 'रात 3:59 बजे', 'सुबह 4:00 बजे', 'सुबह 11:59 बजे', 'दोपहर 12:00 बजे',
    'दोपहर 3:59 बजे', 'शाम 4:00 बजे', 'शाम 7:59 बजे', 'रात 8:00 बजे']);
  assert.equal(draftClock('8.30', 'hi'), null);
});

test('the drafts module never puts a draft in a URL, a log or storage (#69, #64)', () => {
  const source = readFileSync(new URL('./drafts.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /mailto:|location\.|console\.|localStorage|sessionStorage|history\./);
  // The only thing stored is that the voice note was read, never any words.
  assert.deepEqual([...source.matchAll(/store\.set\(([^,]+),/g)].map(m => m[1]), ['VOICE_KEY']);
  assert.match(source, /ksh:voice-ok/);
});

// ---- Suggested reasons: by rule, from fixed codes, each with its source ----
const after = JSON.parse(readFileSync(new URL('../contracts/responses/after.json', import.meta.url), 'utf8'));
const planChild = ref => after.children.find(c => c.ref === ref);
const fact = (value) => ({ state: 'KNOWN', value, evidence: [] });

test('the plan’s own facts suggest a reason with the notice date; sample alerts say Sample', () => {
  const mira = suggestReasons(planChild('M'), { name: 'Mira', asOf: after.asOf });
  assert.equal(mira.closed, false);
  assert.deepEqual(mira.items.map(i => [i.id, i.kind, i.sample]), [['hybrid', 'ask', false], ['fog', 'late', true], ['road', 'late', true]]);
  assert.equal(mira.items[0].text, 'Lessons are in hybrid mode on this day (school notice, Tue,\u00a020\u00a0Jan). Please tell us whether Mira should come to school or join online');
  assert.equal(mira.items[1].text, 'There is a dense fog warning for the area (sample alert: weather service, 7:10\u00a0am)');
  // Kabir is on campus with buses running: only the sample alerts.
  assert.deepEqual(suggestReasons(planChild('K'), { name: 'Kabir', asOf: after.asOf }).items.map(i => i.id), ['fog', 'road']);
});

test('buses not running is offered for either draft; a closed campus needs no note', () => {
  const buses = suggestReasons({ ...planChild('K'), transport: fact('SUSPENDED') }, { name: 'Kabir', asOf: after.asOf, advice: [] });
  assert.deepEqual(buses.items, [{ id: 'buses', kind: null, text: 'School buses are not running on this day (school notice, Tue,\u00a020\u00a0Jan)', sample: false }]);
  const closed = suggestReasons({ ...planChild('K'), restriction: fact('CAMPUS_CLOSED') }, { name: 'Kabir', asOf: after.asOf });
  assert.deepEqual(closed, { closed: true, items: [] });
  // Unknown or disputed facts suggest nothing; neither does a malformed alert.
  const unsure = { ...planChild('M'), lessons: { state: 'CONFLICT', value: null, evidence: [] } };
  assert.deepEqual(suggestReasons(unsure, { name: 'Mira', asOf: after.asOf, advice: [{ id: 'x', reason: 'nope', issuer: 'trafficPolice', at: '07:00' }, { id: 'y', reason: 'fog', issuer: 'someone', at: '07:00' }] }).items, []);
  // No notice date: the plan reason still shows, without a made-up date.
  assert.equal(suggestReasons(planChild('M'), { name: 'Mira', asOf: null, advice: [] }).items[0].text, 'Lessons are in hybrid mode on this day. Please tell us whether Mira should come to school or join online');
});

test('suggested reasons in Hindi, and none mentions health', () => {
  const hi = suggestReasons({ ...planChild('M'), transport: fact('SUSPENDED') }, { name: 'Mira', asOf: after.asOf, lang: 'hi' });
  assert.match(hi.items[0].text, /^इस दिन स्कूल बसें नहीं चल रही हैं \(विद्यालय की सूचना, .+20 .+\)$/);
  assert.match(hi.items.find(i => i.id === 'fog').text, /^क्षेत्र में घने कोहरे की चेतावनी है \(नमूना सूचना: मौसम सेवा, सुबह 7:10 बजे\)$/);
  for (const lang of ['en', 'hi']) {
    const all = suggestReasons({ ...planChild('M'), transport: fact('SUSPENDED') }, { name: 'Mira', asOf: after.asOf, lang }).items.map(i => i.text).join(' ');
    assert.doesNotMatch(all, /\b(ill|sick|fever|doctor|medical)\b|बीमार|डॉक्टर/i);
  }
});

test('a hybrid notice never becomes an online instruction: the letter asks the school (#69)', () => {
  for (const lang of ['en', 'hi']) {
    const { text } = suggestReasons(planChild('M'), { name: 'Mira', asOf: after.asOf, lang }).items[0];
    assert.match(text, lang === 'en' ? /\(school notice, [^)]+\)\. Please tell us whether Mira should come to school or join online$/
      : /^इस दिन कक्षाएँ हाइब्रिड मोड में हैं \(विद्यालय की सूचना, [^)]+\)। कृपया बताएँ कि Mira को विद्यालय आना है या ऑनलाइन जुड़ना है$/);
    assert.doesNotMatch(text, /will join|इसलिए|ऑनलाइन होगी|जुड़ेंग/);
  }
});

test('a hybrid day gives a question, never a leave request or a late notice (#69)', () => {
  for (const lang of ['en', 'hi']) {
    const item = suggestReasons(planChild('M'), { name: 'Mira', asOf: after.asOf, lang }).items[0];
    const { subject, body, text } = composeDraft({ name: 'Mira', grade: 4, day: after.day, kind: item.kind, lang, time: '08:30', reason: item.text });
    assert.match(subject, lang === 'en' ? /^Question about attendance for Mira \(Class IV\) on Wednesday, 21 January 2026$/ : /^बुधवार, 21 जनवरी 2026 को Mira \(कक्षा 4\) की उपस्थिति के संबंध में$/);
    assert.doesNotMatch(text, /leave|grant|late|Reason:|8:30|अवकाश|अनुरोध|देरी|कारण/i);
    assert.ok(body.includes(`\n${cleanReason(item.text)}${lang === 'hi' ? '।' : '.'}\n`), 'the notice, then the question');
  }
});

test('a sample alert still says it is a sample once it is in the letter (#69)', () => {
  for (const [lang, mark] of [['en', /sample alert/], ['hi', /नमूना सूचना/]]) {
    const { items } = suggestReasons(planChild('M'), { name: 'Mira', asOf: after.asOf, lang });
    for (const item of items) {
      const { text } = composeDraft({ name: 'Mira', grade: 4, day: after.day, kind: 'late', lang, reason: item.text });
      assert.equal(mark.test(text), item.sample, `${lang} ${item.id}`);
    }
  }
});

test('a suggested reason goes into the draft like a typed one', () => {
  const text = suggestReasons(planChild('M'), { name: 'Mira', asOf: after.asOf }).items[0].text;
  const draft = composeDraft({ name: 'Mira', grade: 4, day: after.day, kind: 'leave', lang: 'en', reason: text });
  assert.match(draft.body, /\nReason: Lessons are in hybrid mode on this day \(school notice, Tue, 20 Jan\)\. Please tell us whether Mira should come to school or join online\.\n/);
});

test('adding reasons: no repeats, and a draft never carries a Late reason and the hybrid question together', () => {
  const { items } = suggestReasons(planChild('M'), { name: 'Mira', asOf: after.asOf });
  const [hybrid, fog, road] = items;
  let r = addReason('', hybrid, items);
  assert.equal(addReason(r, hybrid, items), r); // tapping twice adds nothing
  r = addReason(r, fog, items); // a Late reason replaces the question
  assert.equal(r, cleanReason(fog.text));
  r = addReason(r, road, items); // two Late reasons sit together
  assert.equal(r, `${cleanReason(fog.text)}. ${cleanReason(road.text)}`);
  // Words the parent typed always stay.
  assert.equal(addReason('Family function', fog, items), `Family function. ${cleanReason(fog.text)}`);
  assert.equal(addReason(`We are travelling. ${cleanReason(hybrid.text)}`, fog, items), `We are travelling. ${cleanReason(fog.text)}`);
  // Hindi uses the Hindi full stop between reasons.
  const hi = suggestReasons(planChild('M'), { name: 'Mira', asOf: after.asOf, lang: 'hi' }).items;
  assert.match(addReason('पारिवारिक कार्यक्रम', hi[1], hi, 'hi'), /^पारिवारिक कार्यक्रम। क्षेत्र में/);
});
