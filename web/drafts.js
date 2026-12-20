// Write to school (#69): a late, leave or question draft for one child, in English or Hindi, with an
// optional spoken reason (#64). Nothing is sent from here. The parent edits the draft, then
// hands it to their own mail or chat app (share sheet or copy) and checks the recipient there.
// The draft never goes into a URL, a log or this app's storage, and it is cleared after handoff.
import * as copy from './copy.js';
import { clock12 } from './prepare.js';
import { sampleAdvice } from './sample.js';
import { classLabel, fill, formatDate } from './view.js';
import { store } from './store.js';
import { h } from './dom.js';

const KINDS = ['late', 'leave', 'ask'];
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
  const said = /[.!?।]$/.test(why) ? why : `${why}${end}`;
  const reasonLine = !why ? null : k === 'ask' ? said : fill(t.reason, { reason: said });
  const subject = fill(t[k].subject, vars);
  const body = [t.greet, '', fill(t[k].line, vars), reasonLine, '', t.thanks, fill(t.sign, vars)]
    .filter(line => line !== null).join('\n');
  return { subject, body, text: `${t.subjectLabel} ${subject}\n\n${body}` };
}

// Does this letter need the Sample line? Once a sample reason was tapped, yes, however the parent
// rewords it. Only a letter the app can prove clean goes without: not edited by hand, and its
// reason empty or exactly one of the plan's own.
export function needsSampleMark({ tapped, edited, reason, items = [] }) {
  if (!tapped) return false;
  if (edited) return true;
  const why = cleanReason(reason);
  return why !== '' && !items.some(i => !i.sample && cleanReason(i.text) === why);
}

// The words that leave the app. The Sample line is added here and not in the text box, so
// editing the letter can't take it out.
export function outgoingText(text, { sample, lang }) {
  const mark = copy.drafts.templates[LANGS.includes(lang) ? lang : 'en'].sampleMark;
  return sample && text && !text.startsWith(mark) ? `${mark}\n\n${text}` : text;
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
  if (known(child?.lessons, 'HYBRID')) {
    const text = `${line('hybrid', school)}${lang === 'hi' ? '।' : '.'} ${fill(r.askMode, { name })}`;
    items.push({ id: 'hybrid', kind: 'ask', text, sample: false });
  }
  for (const alert of Array.isArray(advice) ? advice : []) {
    if (!r[alert?.reason] || !r.issuers[alert.issuer] || !clock12(alert.at)) continue;
    const source = fill(r.area, { issuer: r.issuers[alert.issuer], time: draftClock(alert.at, lang) });
    items.push({ id: alert.id, kind: KINDS.includes(alert.kind) ? alert.kind : null, text: line(alert.reason, source), sample: true });
  }
  return { closed: false, items };
}

// Take untouched suggestions out again, each with its own full stop. A suggestion the parent
// reworded is the parent's text, so it stays, like everything else they typed.
export function withoutReasons(current, items) {
  let text = cleanReason(current);
  for (const said of items.map(i => cleanReason(i.text))) {
    const at = said ? text.indexOf(said) : -1;
    if (at < 0) continue;
    text = cleanReason(`${text.slice(0, at)} ${text.slice(at + said.length).replace(/^\s*[.।]/, '')}`);
  }
  return text;
}

// Add a suggested reason to what is already there. A reason for the other draft (a Question
// reason when Late is chosen) is taken out, so a draft never says both; typed words stay.
// One that doesn't fit isn't added at all: cutting it would drop its source, and its Sample mark.
export function addReason(current, item, items, lang = 'en') {
  const prev = withoutReasons(current, item.kind ? items.filter(i => i.kind && i.kind !== item.kind) : []);
  const add = cleanReason(item.text);
  if (prev.includes(add)) return prev;
  const stop = !prev || /[.!?।]$/.test(prev) ? '' : lang === 'hi' ? '।' : '.';
  const next = prev ? `${prev}${stop} ${add}` : add;
  return next.length > MAX_REASON ? cleanReason(current) : next;
}

// The letter changed language: each untouched suggestion changes with it. Anything the parent
// typed or reworded stays as it is. If the new text doesn't fit, nothing changes.
export function switchReasons(current, from, to, lang) {
  let next = current;
  for (const item of from) {
    const old = cleanReason(item.text);
    const other = to.find(i => i.id === item.id);
    const at = next.indexOf(old);
    if (!other || at < 0) continue;
    const rest = next.slice(at + old.length).replace(/^[.।]/, lang === 'hi' ? '।' : '.');
    next = next.slice(0, at) + cleanReason(other.text) + rest;
  }
  return next.length > MAX_REASON ? current : next;
}

const speechApi = () => globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition || null;

// pupil: family.js entry. day: the plan day. child: the plan's entry for this child.
export function renderDrafts(pupil, day, { child = null, asOf = null, advice = sampleAdvice } = {}) {
  const c = copy.drafts;
  const id = `draft-${pupil.ref}`;
  const state = { kind: 'late', lang: 'en', edited: false, tapped: false, builtFor: '' };
  let offered = []; // the suggestions on screen
  const status = h('p', { class: 'draft-status', role: 'status', 'aria-live': 'polite' });
  const time = h('input', { type: 'time', id: `${id}-time`, autocomplete: 'off' });
  const reason = h('textarea', { id: `${id}-reason`, rows: '2', maxlength: String(MAX_REASON), autocomplete: 'off' });
  const preview = h('textarea', { id: `${id}-text`, rows: '10', autocomplete: 'off', class: 'draft-text', 'aria-describedby': `${id}-mark` });
  const markText = h('strong', {});
  const mark = h('p', { class: 'draft-mark', id: `${id}-mark`, hidden: true }, markText, ' ', h('span', { class: 'hint' }, c.markHint));
  const timeRow = h('div', { class: 'draft-field' }, h('label', { for: time.id }, c.time), time);
  // A draft edited by hand is never rewritten. If the type or language changes after that, the
  // letter no longer matches the choice: say so, hold Copy and Share, and offer to start again.
  const stale = () => state.edited && state.builtFor !== `${state.kind}|${state.lang}`;
  const sendButtons = [];
  const staleNote = h('div', { class: 'draft-stale', role: 'status', hidden: true },
    h('p', {}, c.stale),
    h('button', { type: 'button', class: 'btn small', onclick: () => { state.edited = false; dropQuestion(); compose(); status.textContent = c.rebuilt; } }, c.rebuild));

  // The hybrid question belongs in a Question letter only, so it goes when the parent picks Late or
  // Leave. An edited letter isn't rewritten, so its reason waits until the parent starts again.
  const dropQuestion = () => {
    if (state.edited || state.kind === 'ask') return;
    const questions = LANGS.flatMap(lang => suggestReasons(child, { name: pupil.name, asOf, advice, lang }).items).filter(i => i.kind === 'ask');
    reason.value = withoutReasons(reason.value, questions);
  };

  const compose = () => {
    timeRow.hidden = state.kind !== 'late';
    preview.lang = state.lang;
    state.sample = needsSampleMark({ ...state, reason: reason.value, items: offered });
    mark.hidden = !state.sample;
    markText.textContent = c.templates[state.lang].sampleMark;
    markText.lang = state.lang;
    if (!state.edited) {
      preview.value = composeDraft({ ...state, name: pupil.name, grade: pupil.grade, day, time: time.value, reason: reason.value }).text;
      state.builtFor = `${state.kind}|${state.lang}`;
    }
    staleNote.hidden = !stale();
    for (const button of sendButtons) button.disabled = stale();
  };
  const clear = () => {
    voice?.cancel(); // words still on their way must not refill a cleared draft
    reason.value = '';
    time.value = '';
    state.edited = false;
    state.tapped = false;
    compose();
  };
  // Copying or cutting by hand takes the Sample line along too.
  const onClipboard = event => {
    const { value, selectionStart: from, selectionEnd: to } = event.target;
    if (!state.sample || from === to || !event.clipboardData) return;
    event.clipboardData.setData('text/plain', outgoingText(value.slice(from, to), state));
    event.preventDefault();
    if (event.type !== 'cut') return;
    event.target.setRangeText('', from, to, 'end');
    event.target.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const radios = (name, legend, options, key) => h('fieldset', { class: 'draft-choice' },
    h('legend', {}, legend),
    options.map(([value, label]) => h('label', {},
      h('input', {
        type: 'radio', name: `${id}-${name}`, value, checked: state[key] === value,
        onchange: () => {
          const before = offered;
          state[key] = value;
          if (key === 'lang') {
            showSuggestions();
            reason.value = switchReasons(reason.value, before, offered, value);
          }
          if (key === 'kind') dropQuestion();
          compose();
        },
      }), label)));

  // Hand off: the share sheet where there is one, otherwise copy. Then clear, either way.
  const handOff = async how => {
    if (stale()) { status.textContent = c.stale; return; }
    const text = outgoingText(preview.value.trim(), state);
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
    const { closed, items } = suggestReasons(child, { name: pupil.name, asOf, advice, lang: state.lang });
    offered = items;
    suggestions.replaceChildren(...(closed ? [h('p', { class: 'hint' }, c.closedNote)] : items.length === 0 ? [] : [
      h('p', { class: 'draft-suggest-head' }, c.suggestHeading, h('span', { class: 'hint' }, ` ${c.suggestHint}`)),
      h('ul', {}, items.map(item => h('li', {},
        h('button', {
          type: 'button',
          class: 'suggest',
          onclick: () => {
            const next = addReason(reason.value, item, items, state.lang);
            if (!next.includes(cleanReason(item.text))) { status.textContent = c.noRoom; return; }
            reason.value = next;
            state.tapped ||= item.sample;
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
  preview.addEventListener('input', () => { state.edited = true; compose(); });
  for (const box of [reason, preview]) for (const type of ['copy', 'cut']) box.addEventListener(type, onClipboard);
  const sent = button => { sendButtons.push(button); return button; };
  compose();

  const section = h('section', { class: 'drafts', 'aria-labelledby': `${id}-title` },
    h('details', {},
      h('summary', {}, h('h2', { id: `${id}-title` }, c.heading), h('span', { class: 'muted' }, c.summary)),
      h('p', { class: 'muted' }, fill(c.intro, { name: pupil.name })),
      radios('kind', c.kindLabel, [['late', c.late], ['leave', c.leave], ['ask', c.ask]], 'kind'),
      // Hindi drafts stay off until a native speaker has reviewed the wording (#60): English only.
      Object.assign(radios('lang', c.langLabel, [['en', c.english], ['hi', c.hindi]], 'lang'), { hidden: true }),
      timeRow,
      suggestions,
      h('div', { class: 'draft-field' },
        h('label', { for: reason.id }, c.reason), reason,
        h('p', { class: 'hint' }, c.reasonHint),
        voice),
      h('div', { class: 'draft-field' }, h('label', { for: preview.id }, c.preview), mark, preview, staleNote),
      h('p', { class: 'hint' }, c.notApproval),
      h('div', { class: 'actions' },
        typeof navigator !== 'undefined' && navigator.share && sent(h('button', { type: 'button', class: 'btn', onclick: () => handOff('share') }, c.share)),
        sent(h('button', { type: 'button', class: 'btn', onclick: () => handOff('copy') }, c.copy)),
        h('button', { type: 'button', class: 'btn ghost', onclick: () => { clear(); status.textContent = c.cleared; } }, c.clear)),
      status));
  showSuggestions();
  compose(); // the send buttons exist now
  return section;
}

// Voice for the reason (#64): only where the browser has speech recognition, only after the
// parent has read where their voice may go, and always into the editable reason box.
export function renderVoice(reason, lang, changed, status) {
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
  // Stop cancels: abort() drops anything not yet delivered, and a late event from an old
  // session is ignored, so a reason the parent has cleared is never filled again.
  // Cancel keeps the status line, so "Copied" or "Cleared" stays after a hand-off.
  const cancel = () => { const old = rec; rec = null; button.textContent = c.speak; old?.abort(); };
  const stop = () => { cancel(); status.textContent = ''; };
  const start = () => {
    const mine = new Speech();
    rec = mine;
    mine.lang = lang() === 'hi' ? 'hi-IN' : 'en-IN';
    mine.interimResults = false;
    mine.onresult = event => {
      if (rec !== mine) return;
      const said = [...event.results].map(r => r[0]?.transcript ?? '').join(' ');
      reason.value = [reason.value, said].map(s => s.trim()).filter(Boolean).join(' ').slice(0, MAX_REASON);
      changed();
    };
    mine.onerror = () => { if (rec === mine) status.textContent = c.voiceFailed; };
    mine.onend = () => { if (rec !== mine) return; rec = null; button.textContent = c.speak; };
    mine.start();
    button.textContent = c.stop;
    status.textContent = c.listening;
  };
  button.addEventListener('click', () => {
    if (rec) return stop();
    if (store.get(VOICE_KEY) === true) return start();
    note.hidden = false; // the provider note comes before the first use
    return undefined;
  });
  const box = h('div', { class: 'voice' }, button, note);
  box.cancel = cancel;
  return box;
}
