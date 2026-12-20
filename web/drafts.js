// Write to school (#69): a late or leave draft for one child, in English or Hindi, with an
// optional spoken reason (#64). Nothing is sent from here. The parent edits the draft, then
// hands it to their own mail or chat app (share sheet or copy) and checks the recipient there.
// The draft never goes into a URL, a log or this app's storage, and it is cleared after handoff.
import * as copy from './copy.js';
import { clock12 } from './prepare.js';
import { sampleAdvice } from './sample.js';
import { classLabel, fill, formatDate } from './view.js';
import { store } from './store.js';
import { h } from './dom.js';

const KINDS = ['late', 'leave'];
const LANGS = ['en', 'hi'];
const MAX_REASON = 300;
const VOICE_KEY = 'ksh:voice-ok'; // the parent read the provider note once; never any words

const hindiDate = day => new Intl.DateTimeFormat('hi-IN', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
}).format(new Date(`${day}T00:00:00Z`));

// HH:MM in the draft's language, or null when malformed.
export function draftClock(hhmm, lang) {
  const at = clock12(hhmm);
  if (!at || lang !== 'hi') return at;
  const hour = Number(hhmm.slice(0, 2));
  const part = hour < 4 || hour >= 20 ? 'night' : hour < 12 ? 'morning' : hour < 16 ? 'noon' : 'evening';
  return fill(copy.drafts.templates.hi.clock[part], { time: at.split('\u00a0')[0] });
}

// The reason is whatever the parent typed or said, on one line, capped. Nothing is added to it.
export const cleanReason = reason => String(reason ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_REASON);

// pupil: { name, grade }. day: YYYY-MM-DD. time: HH:MM or empty. Returns the draft's words.
export function composeDraft({ kind, lang, name, grade, day, time, reason }) {
  const k = KINDS.includes(kind) ? kind : 'late';
  const l = LANGS.includes(lang) ? lang : 'en';
  const t = copy.drafts.templates[l];
  const why = cleanReason(reason);
  const at = k === 'late' ? draftClock(time, l) : null;
  const vars = {
    name,
    grade: l === 'hi' ? fill(t.grade, { grade }) : classLabel(grade),
    date: l === 'hi' ? hindiDate(day) : formatDate(day),
    time: at ? fill(t.time, { time: at }) : '',
  };
  const end = l === 'hi' ? '।' : '.';
  const reasonLine = why ? fill(t.reason, { reason: /[.!?।]$/.test(why) ? why : `${why}${end}` }) : null;
  const subject = fill(t[k].subject, vars);
  const body = [t.greet, '', fill(t[k].line, vars), reasonLine, '', t.thanks, fill(t.sign, vars)]
    .filter(line => line !== null).join('\n');
  return { subject, body, text: `${t.subjectLabel} ${subject}\n\n${body}` };
}

// The clipboard API where the page may use it; otherwise the older select-and-copy, which
// also works on plain http and in browsers that refuse the API.
async function copyText(text, field) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    field.focus();
    field.select();
    const copied = document.execCommand('copy');
    field.setSelectionRange(0, 0);
    if (!copied) throw new Error('copy refused');
  }
}

const known = (fact, value) => fact?.state === 'KNOWN' && fact.value === value;
const shortDate = (day, lang) => (lang === 'hi'
  ? new Intl.DateTimeFormat('hi-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))
  : formatDate(day, 'short'));

// Reasons the app already knows for this child's day, by rule from fixed codes only (no free
// text, no guessing): the published plan first, then area alerts. Each carries its source.
// child: the plan's entry for this child. asOf: the plan's notice date. Returns
// { closed, items: [{ id, kind, text, sample }] }; kind is the draft it suggests, or null.
export function suggestReasons(child, { name, asOf, lang = 'en', advice = sampleAdvice } = {}) {
  const r = copy.drafts.reasons[LANGS.includes(lang) ? lang : 'en'];
  if (known(child?.restriction, 'CAMPUS_CLOSED')) return { closed: true, items: [] };
  const school = asOf ? fill(r.school, { date: shortDate(asOf, lang) }) : null;
  const line = (key, source) => {
    const reason = fill(r[key], { name });
    return source ? fill(r.withSource, { reason, source }) : reason;
  };
  const items = [];
  if (known(child?.transport, 'SUSPENDED')) items.push({ id: 'buses', kind: null, text: line('busesSuspended', school), sample: false });
  if (known(child?.lessons, 'HYBRID')) items.push({ id: 'hybrid', kind: 'leave', text: line('hybridOnline', school), sample: false });
  for (const alert of Array.isArray(advice) ? advice : []) {
    if (!r[alert?.reason] || !r.issuers[alert.issuer] || !clock12(alert.at)) continue;
    const source = fill(r.area, { issuer: r.issuers[alert.issuer], time: draftClock(alert.at, lang) });
    items.push({ id: alert.id, kind: KINDS.includes(alert.kind) ? alert.kind : null, text: line(alert.reason, source), sample: true });
  }
  return { closed: false, items };
}

// Add a suggested reason to what is already there. A reason for the other draft (a Leave
// reason when Late is chosen) is taken out, so a draft never says both; typed words stay.
export function addReason(current, item, items, lang = 'en') {
  let prev = cleanReason(current);
  if (item.kind) {
    for (const other of items) {
      if (other.kind && other.kind !== item.kind) prev = prev.replace(cleanReason(other.text), '');
    }
    prev = cleanReason(prev.replace(/([.!?।])\s*[.।]/g, '$1').replace(/^\s*[.।]\s*/, ''));
  }
  const add = cleanReason(item.text);
  if (prev.includes(add)) return prev;
  const stop = !prev || /[.!?।]$/.test(prev) ? '' : lang === 'hi' ? '।' : '.';
  return cleanReason(prev ? `${prev}${stop} ${add}` : add);
}

const speechApi = () => globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition || null;

// pupil: family.js entry. day: the plan day. child: the plan's entry for this child.
export function renderDrafts(pupil, day, { child = null, asOf = null } = {}) {
  const c = copy.drafts;
  const id = `draft-${pupil.ref}`;
  const state = { kind: 'late', lang: 'en', edited: false };
  const status = h('p', { class: 'draft-status', role: 'status', 'aria-live': 'polite' });
  const time = h('input', { type: 'time', id: `${id}-time`, autocomplete: 'off' });
  const reason = h('textarea', { id: `${id}-reason`, rows: '2', maxlength: String(MAX_REASON), autocomplete: 'off' });
  const preview = h('textarea', { id: `${id}-text`, rows: '10', autocomplete: 'off', class: 'draft-text' });
  const timeRow = h('div', { class: 'draft-field' }, h('label', { for: time.id }, c.time), time);

  const compose = () => {
    timeRow.hidden = state.kind !== 'late';
    preview.lang = state.lang;
    if (!state.edited) {
      preview.value = composeDraft({ ...state, name: pupil.name, grade: pupil.grade, day, time: time.value, reason: reason.value }).text;
    }
  };
  const clear = () => {
    reason.value = '';
    time.value = '';
    state.edited = false;
    compose();
  };
  const radios = (name, legend, options, key) => h('fieldset', { class: 'draft-choice' },
    h('legend', {}, legend),
    options.map(([value, label]) => h('label', {},
      h('input', {
        type: 'radio', name: `${id}-${name}`, value, checked: state[key] === value,
        onchange: () => { state[key] = value; compose(); if (key === 'lang') showSuggestions(); },
      }), label)));

  // Hand off: the share sheet where there is one, otherwise copy. Then clear, either way.
  const handOff = async how => {
    const text = preview.value.trim();
    if (!text) return;
    try {
      if (how === 'share') await navigator.share({ text });
      else await copyText(text, preview);
      status.textContent = how === 'share' ? c.shared : c.copied;
      clear();
    } catch (error) {
      // Closing the share sheet isn't a failure: the draft stays to edit or try again.
      if (error?.name !== 'AbortError') status.textContent = c.failed;
    }
  };

  const voice = renderVoice(reason, () => state.lang, compose, status);
  const kindInputs = () => [...section.querySelectorAll(`input[name="${id}-kind"]`)];

  // One tap adds a known reason (and suggests Late or Leave); the parent can still edit or switch.
  const suggestions = h('div', { class: 'draft-suggest' });
  const showSuggestions = () => {
    const { closed, items } = suggestReasons(child, { name: pupil.name, asOf, lang: state.lang });
    suggestions.replaceChildren(...(closed ? [h('p', { class: 'hint' }, c.closedNote)] : items.length === 0 ? [] : [
      h('p', { class: 'draft-suggest-head' }, c.suggestHeading, h('span', { class: 'hint' }, ` ${c.suggestHint}`)),
      h('ul', {}, items.map(item => h('li', {},
        h('button', {
          type: 'button',
          class: 'suggest',
          onclick: () => {
            reason.value = addReason(reason.value, item, items, state.lang);
            if (item.kind && item.kind !== state.kind) {
              state.kind = item.kind;
              for (const input of kindInputs()) input.checked = input.value === item.kind;
            }
            compose();
            status.textContent = c.added;
          },
        }, item.text, item.sample && h('span', { class: 'chip is-sample' }, c.sample))))),
    ]));
  };
  time.addEventListener('input', compose);
  reason.addEventListener('input', compose);
  preview.addEventListener('input', () => { state.edited = true; });
  compose();

  const section = h('section', { class: 'drafts', 'aria-labelledby': `${id}-title` },
    h('details', {},
      h('summary', {}, h('h2', { id: `${id}-title` }, c.heading), h('span', { class: 'muted' }, c.summary)),
      h('p', { class: 'muted' }, fill(c.intro, { name: pupil.name })),
      radios('kind', c.kindLabel, [['late', c.late], ['leave', c.leave]], 'kind'),
      radios('lang', c.langLabel, [['en', c.english], ['hi', c.hindi]], 'lang'),
      timeRow,
      suggestions,
      h('div', { class: 'draft-field' },
        h('label', { for: reason.id }, c.reason), reason,
        h('p', { class: 'hint' }, c.reasonHint),
        voice),
      h('div', { class: 'draft-field' }, h('label', { for: preview.id }, c.preview), preview),
      h('p', { class: 'hint' }, c.notApproval),
      h('div', { class: 'actions' },
        typeof navigator !== 'undefined' && navigator.share && h('button', { type: 'button', class: 'btn', onclick: () => handOff('share') }, c.share),
        h('button', { type: 'button', class: 'btn', onclick: () => handOff('copy') }, c.copy),
        h('button', { type: 'button', class: 'btn ghost', onclick: () => { clear(); status.textContent = c.cleared; } }, c.clear)),
      status));
  showSuggestions();
  return section;
}

// Voice for the reason (#64): only where the browser has speech recognition, only after the
// parent has read where their voice may go, and always into the editable reason box.
function renderVoice(reason, lang, changed, status) {
  const Speech = speechApi();
  if (!Speech) return null; // typing works everywhere
  const c = copy.drafts;
  let rec = null;
  const button = h('button', { type: 'button', class: 'btn ghost small' }, c.speak);
  const note = h('div', { class: 'voice-note', hidden: true },
    h('p', {}, c.voiceNote),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn small', onclick: () => { store.set(VOICE_KEY, true); note.hidden = true; start(); } }, c.voiceOk),
      h('button', { type: 'button', class: 'btn ghost small', onclick: () => { note.hidden = true; reason.focus(); } }, c.voiceNo)));
  const stop = () => { rec?.stop(); };
  const start = () => {
    rec = new Speech();
    rec.lang = lang() === 'hi' ? 'hi-IN' : 'en-IN';
    rec.interimResults = false;
    rec.onresult = event => {
      const said = [...event.results].map(r => r[0]?.transcript ?? '').join(' ');
      reason.value = [reason.value, said].map(s => s.trim()).filter(Boolean).join(' ').slice(0, MAX_REASON);
      changed();
    };
    rec.onerror = () => { status.textContent = c.voiceFailed; };
    rec.onend = () => { rec = null; button.textContent = c.speak; };
    rec.start();
    button.textContent = c.stop;
    status.textContent = c.listening;
  };
  button.addEventListener('click', () => {
    if (rec) return stop();
    if (store.get(VOICE_KEY) === true) return start();
    note.hidden = false; // the provider note comes before the first use
    return undefined;
  });
  return h('div', { class: 'voice' }, button, note);
}
