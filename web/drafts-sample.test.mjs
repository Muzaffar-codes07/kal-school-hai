// A sample alert in a letter must say so wherever the letter goes (#69). These run the real draft
// form on a small stand-in for the browser's page, through every way its text can leave.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

class El extends EventTarget {
  constructor(tag) { super(); Object.assign(this, { tag, kids: [], attrs: {}, value: '', hidden: false, checked: false, selectionStart: 0, selectionEnd: 0 }); }
  setAttribute(k, v) { this.attrs[k] = v; if (['id', 'value', 'type', 'name'].includes(k)) this[k] = v; if (k === 'hidden' || k === 'checked') this[k] = true; }
  append(...kids) { this.kids.push(...kids); }
  replaceChildren(...kids) { this.kids = kids; }
  set textContent(t) { this.kids = [t]; }
  get textContent() { return this.kids.map(k => (typeof k === 'string' ? k : k.textContent)).join(''); }
  all(ok) { return this.kids.flatMap(k => (typeof k === 'string' ? [] : [...(ok(k) ? [k] : []), ...k.all(ok)])); }
  querySelectorAll(q) { const name = /name="([^"]+)"/.exec(q)[1]; return this.all(e => e.name === name); }
  focus() {}
  select() { this.setSelectionRange(0, this.value.length); }
  setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; selected = this; }
  setRangeText(t, a, b) { this.value = this.value.slice(0, a) + t + this.value.slice(b); this.setSelectionRange(a, a); }
}
let selected = null;
let clipboard = null;
let shared = null;
let refuse = false; // the clipboard API refuses, so the page falls back to select-and-copy
const clip = (el, type) => {
  const event = new Event(type, { cancelable: true });
  event.clipboardData = { setData: (_, t) => { clipboard = t; } };
  el.dispatchEvent(event);
  if (!event.defaultPrevented) clipboard = el.value.slice(el.selectionStart, el.selectionEnd);
  return true;
};
globalThis.document = { createElement: tag => new El(tag), execCommand: type => clip(selected, type) };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
  clipboard: { writeText: async t => { if (refuse) throw new Error('refused'); clipboard = t; } },
  share: async ({ text }) => { shared = text; },
} });
globalThis.SpeechRecognition = class { start() { speech = this; } stop() {} };
let speech = null;

const { renderDrafts, addReason, suggestReasons, needsSampleMark, outgoingText } = await import('./drafts.js');
const copy = (await import('./copy.js')).drafts;
const after = JSON.parse(readFileSync(new URL('../contracts/responses/after.json', import.meta.url), 'utf8'));
const MARK = { en: copy.templates.en.sampleMark, hi: copy.templates.hi.sampleMark };
const settled = () => new Promise(done => { setTimeout(done, 0); });

function open(lang = 'en', ref = 'M') {
  clipboard = null; shared = null; refuse = false;
  const form = renderDrafts({ ref, name: 'Mira', grade: 4 }, after.day, { child: after.children.find(c => c.ref === ref), asOf: after.asOf });
  const id = `draft-${ref}`;
  const by = wanted => form.all(e => e.id === `${id}-${wanted}`)[0];
  const type = (el, value) => { el.value = value; el.dispatchEvent(new Event('input')); };
  const pick = (name, value) => form.querySelectorAll(`input[name="${id}-${name}"]`).find(e => e.value === value).dispatchEvent(new Event('change'));
  const press = async label => { form.all(e => e.tag === 'button' && e.textContent === label)[0].dispatchEvent(new Event('click')); await settled(); };
  const tap = word => form.all(e => e.attrs.type === 'button' && e.className === 'suggest').find(e => e.textContent.includes(word)).dispatchEvent(new Event('click'));
  if (lang === 'hi') pick('lang', 'hi');
  return { form, reason: by('reason'), letter: by('text'), mark: by('mark'), type, pick, press, tap };
}
const FOG = { en: 'fog', hi: 'कोहरे' };

for (const lang of ['en', 'hi']) {
  test(`${lang}: a tapped sample alert is marked in the letter, on Copy, on Share and on the older copy`, async () => {
    for (const how of ['copy', 'share', 'fallback']) {
      const page = open(lang);
      assert.equal(page.mark.hidden, true);
      page.tap(FOG[lang]);
      assert.equal(page.mark.hidden, false);
      assert.match(page.letter.value, new RegExp(FOG[lang]));
      refuse = how === 'fallback';
      await page.press(how === 'share' ? copy.share : copy.copy);
      const out = how === 'share' ? shared : clipboard;
      assert.ok(out.startsWith(`${MARK[lang]}\n\n`), how);
      assert.match(out, new RegExp(FOG[lang]));
    }
  });

  test(`${lang}: editing the letter or the reason can't take the mark out`, async () => {
    const reworded = { en: 'Thick fog here, we will be late.', hi: 'यहाँ घना कोहरा है, हमें देर होगी।' }[lang];
    for (const box of ['letter', 'reason']) {
      const page = open(lang);
      page.tap(FOG[lang]);
      page.type(page[box], reworded);
      assert.equal(page.mark.hidden, false, box);
      await page.press(copy.copy);
      assert.ok(clipboard.startsWith(MARK[lang]), box);
      assert.ok(clipboard.includes(reworded), box);
    }
  });

  test(`${lang}: copying or cutting part of the text by hand takes the mark along`, () => {
    for (const box of ['letter', 'reason']) for (const type of ['copy', 'cut']) {
      const page = open(lang);
      page.tap(FOG[lang]);
      const before = page[box].value;
      page[box].setSelectionRange(0, 12);
      clip(page[box], type);
      assert.equal(clipboard, `${MARK[lang]}\n\n${before.slice(0, 12)}`);
      assert.equal(page[box].value, type === 'cut' ? before.slice(12) : before);
      assert.equal(page.mark.hidden, false);
    }
  });
}

test('the mark survives a change of language, of draft, of time, and added speech', async () => {
  const page = open('en');
  page.tap('fog');
  page.pick('kind', 'leave');
  page.pick('lang', 'hi');
  await page.press(copy.speak);
  await page.press(copy.voiceOk);
  speech.onresult({ results: [[{ transcript: 'and the car is slow' }]] });
  assert.match(page.reason.value, /कोहरे.*and the car is slow/);
  await page.press(copy.copy);
  assert.ok(clipboard.startsWith(MARK.hi));
});

test('a tapped reason follows the letter into the other language; typed words stay', async () => {
  const page = open('en');
  page.type(page.reason, 'We are at my aunt’s house.');
  page.tap('fog');
  page.tap('road');
  page.pick('lang', 'hi');
  assert.match(page.reason.value, /^We are at my aunt’s house\. क्षेत्र में घने कोहरे की चेतावनी है \(नमूना सूचना: [^)]+\)। हमारे रोज़ के रास्ते की एक सड़क बंद है \(नमूना सूचना: [^)]+\)$/);
  assert.doesNotMatch(page.letter.value, /fog|sample alert/);
  await page.press(copy.copy);
  assert.ok(clipboard.startsWith(MARK.hi));
  // And back again. A reworded suggestion is the parent's own text, so it isn't touched.
  const back = open('hi');
  back.tap('हाइब्रिड');
  back.pick('lang', 'en');
  assert.match(back.letter.value, /Reason: Lessons are in hybrid mode on this day \(school notice, [^)]+\)\. Please tell us/);
  back.type(back.reason, 'Lessons are in hybrid mode, and Mira has a cold');
  back.pick('lang', 'hi');
  assert.equal(back.reason.value, 'Lessons are in hybrid mode, and Mira has a cold');
});

test('a letter without a sample alert is never marked', async () => {
  const page = open();
  page.type(page.reason, 'Thick fog here');
  await page.press(copy.copy);
  assert.ok(clipboard.startsWith('Subject:'));
  // The plan's own reason replaces the sample one: nothing made up is left.
  page.tap('fog');
  page.tap('hybrid');
  assert.equal(page.mark.hidden, true);
  // Bringing the old words back, for example with Undo, brings the mark back.
  page.type(page.reason, 'There is a dense fog warning');
  assert.equal(page.mark.hidden, false);
  page.type(page.reason, '');
  assert.equal(page.mark.hidden, true);
});

test('Clear, and a finished hand-off, start a clean letter', async () => {
  for (const how of [copy.clear, copy.copy, copy.share]) {
    const page = open();
    page.tap('fog');
    await page.press(how);
    assert.equal(page.mark.hidden, true, how);
    page.type(page.reason, 'Family function');
    await page.press(copy.copy);
    assert.ok(clipboard.startsWith('Subject:'), how);
  }
});

test('closing the share sheet, or a share that fails, keeps the letter and its mark', async () => {
  const share = navigator.share;
  try {
    for (const lang of ['en', 'hi']) for (const name of ['AbortError', 'NotAllowedError']) {
      const page = open(lang);
      page.tap(FOG[lang]);
      const letter = page.letter.value;
      navigator.share = async () => { throw Object.assign(new Error('no'), { name }); };
      await page.press(copy.share);
      assert.equal(page.letter.value, letter);
      assert.equal(page.mark.hidden, false);
      const status = page.form.all(e => e.className === 'draft-status')[0].textContent;
      assert.equal(status === copy.failed, name !== 'AbortError', name);
      navigator.share = share;
      await page.press(copy.share);
      assert.ok(shared.startsWith(`${MARK[lang]}\n\n`), `${lang}: second try`);
    }
  } finally { navigator.share = share; }
});

test('a suggestion that does not fit is not cut short: nothing is added, and the page says so', () => {
  for (const lang of ['en', 'hi']) {
    const { items } = suggestReasons(after.children[0], { name: 'Kabir', asOf: after.asOf, lang });
    const typed = 'We are running late at home today '.repeat(8).trim();
    assert.equal(addReason(typed, items[0], items, lang), typed);
    const page = open(lang);
    page.type(page.reason, typed);
    page.tap(FOG[lang]);
    assert.equal(page.reason.value, typed);
    assert.equal(page.form.all(e => e.className === 'draft-status')[0].textContent, copy.noRoom);
    assert.equal(page.mark.hidden, true);
  }
});

test('the rule itself: in doubt, the mark stays', () => {
  const items = [{ text: 'Plan reason', sample: false }, { text: 'Fog', sample: true }];
  assert.equal(needsSampleMark({ tapped: false, edited: true, reason: 'Fog', items }), false);
  assert.equal(needsSampleMark({ tapped: true, edited: true, reason: '', items }), true);
  assert.equal(needsSampleMark({ tapped: true, edited: false, reason: 'Plan reason', items }), false);
  assert.equal(needsSampleMark({ tapped: true, edited: false, reason: 'Plan reason and more', items }), true);
  assert.equal(outgoingText('', { sample: true, lang: 'en' }), '');
});
