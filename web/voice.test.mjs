// Exercise the real voice control with an in-memory DOM and recognizer. No audio is captured.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as drafts from './drafts.js';

class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.listeners = {}; this.value = ''; this.textContent = ''; }
  setAttribute(key, value) { this[key] = value; }
  addEventListener(key, callback) { this.listeners[key] = callback; }
  append(...children) { this.children.push(...children); }
  focus() { this.focused = true; }
  click() { this.listeners.click?.({ target: this }); }
}
class Speech {
  static instances = [];
  constructor() { Speech.instances.push(this); }
  start() { this.started = true; }
  stop() { this.stopped = true; }
  abort() { this.aborted = true; }
  emit(text) { this.onresult?.({ results: [[{ transcript: text }]] }); }
}
function fixture(run, { supported = true, lang = 'en' } = {}) {
  const names = ['document', 'SpeechRecognition', 'webkitSpeechRecognition', 'localStorage'];
  const old = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
  const memory = new Map();
  Object.assign(globalThis, {
    document: { createElement: tag => new Element(tag) },
    SpeechRecognition: supported ? Speech : undefined, webkitSpeechRecognition: undefined,
    localStorage: { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) },
  });
  Speech.instances = [];
  try {
    const reason = new Element('textarea'), status = new Element('p');
    let changes = 0;
    assert.equal(typeof drafts.renderVoice, 'function', 'drafts.js must export renderVoice');
    const voice = drafts.renderVoice(reason, () => lang, () => changes++, status);
    run({ voice, reason, status, changes: () => changes, memory });
  } finally {
    names.forEach((name, i) => old[i] ? Object.defineProperty(globalThis, name, old[i]) : delete globalThis[name]);
  }
}
const buttons = root => root.children.flatMap(c => c instanceof Element ? [...(c.tag === 'button' ? [c] : []), ...buttons(c)] : []);

test('unsupported voice leaves typing available without constructing a recognizer', () => fixture(({ voice, reason }) => {
  assert.equal(voice, null); reason.value = 'Written reason'; assert.equal(reason.value, 'Written reason');
  assert.equal(Speech.instances.length, 0);
}, { supported: false }));

test('declining voice before capture keeps typed input and focuses it', () => fixture(({ voice, reason }) => {
  reason.value = 'My words'; const [speak, , decline] = buttons(voice);
  speak.click(); decline.click();
  assert.equal(Speech.instances.length, 0); assert.equal(reason.value, 'My words'); assert.equal(reason.focused, true);
}));

test('confirmed transcript remains editable and clearable in the actual reason field', () => {
  for (const [lang, locale] of [['en', 'en-IN'], ['hi', 'hi-IN']]) fixture(({ voice, reason, changes }) => {
    const [speak, agree] = buttons(voice); speak.click(); agree.click();
    const rec = Speech.instances[0]; assert.equal(rec.lang, locale); assert.equal(rec.started, true);
    rec.emit('A spoken reason'); assert.equal(reason.value, 'A spoken reason'); assert.equal(changes(), 1);
    reason.value = 'Edited reason'; assert.equal(reason.value, 'Edited reason');
    rec.onend(); reason.value = ''; assert.equal(reason.value, '');
  }, { lang });
});

test('stopping capture ignores a late result so cancelled text cannot reappear', () => fixture(({ voice, reason }) => {
  const [speak, agree] = buttons(voice); speak.click(); agree.click();
  const rec = Speech.instances[0]; speak.click(); reason.value = '';
  rec.emit('Late result'); assert.equal(reason.value, '');
}));

// Codex's review of #103: Clear, Copy and Share end capture too, keeping their own status line.
test('cancelling capture drops a late result and keeps the status line', () => fixture(({ voice, reason, status }) => {
  const [speak, agree] = buttons(voice); speak.click(); agree.click();
  const rec = Speech.instances[0];
  status.textContent = 'Cleared';
  voice.cancel(); reason.value = '';
  assert.equal(rec.aborted, true);
  rec.emit('Late result'); assert.equal(reason.value, '');
  assert.equal(status.textContent, 'Cleared');
  voice.cancel(); // nothing running: no error
}));
