// Area heads-ups (#67): beside the school's answer, never mixed into it. Each item comes from
// a fixed code with its issuer, time and expiry, so nothing is free text or guessed. What to
// carry or wear follows only from an issuer's own warning, never from a threshold of ours (#70).
// A disruption shows its source and time, and a delay figure only when that source gives one (#66).
// SAMPLE until #68 fetches real alerts: the section and every item say "Sample".
import * as copy from './copy.js';
import { fill } from './view.js';
import { clock12, schoolClock } from './prepare.js';
import { store } from './store.js';
import { h } from './dom.js';

export const MAX_ITEMS = 3;
// A child who goes in, or may (a hybrid day): only then does advice for the trip or the campus fit.
const ATTENDS = new Set(['go', 'test', 'hybrid']);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const validNow = now => now instanceof Date && !Number.isNaN(now.getTime());

// alerts: [{ id, reason, issuer, at, until, date?, delay?, advises? }]. reason and issuer are
// keys of copy.advice; at and until are school times on the plan day (or on `date`).
export function describeAdvice(alerts, views, { day, now, hidden = [], stale = false } = {}) {
  if (stale || !Array.isArray(alerts)) return null; // an old plan gets no heads-ups beside it
  const t = copy.advice;
  const going = views.filter(v => ATTENDS.has(v.tone));
  const clock = validNow(now) ? schoolClock(now) : null;
  const conflicts = [];
  const others = [];
  for (const a of alerts) {
    const topic = t.topics[a?.reason];
    const issuer = t.issuers[a?.issuer];
    // No item without a known source, a time and a later expiry.
    if (!topic || !issuer || !TIME.test(a.at ?? '') || !TIME.test(a.until ?? '') || a.until <= a.at) continue;
    if (a.date && a.date !== day) continue;
    // On the day itself: not issued yet, or expired, on the school's clock. Ahead of the day,
    // only alerts dated for it. A replay day already past keeps them as they stood.
    if (clock && clock.date === day && (a.at > clock.time || clock.time >= a.until)) continue;
    if (clock && clock.date < day && a.date !== day) continue;
    if (topic.campus && going.length === 0) continue; // advice for the trip, with nobody going in
    const conflict = Boolean(topic.conflict) && going.length > 0;
    if (!conflict && hidden.includes(a.id)) continue; // a conflicting order can't be hidden
    const delay = Number.isInteger(a.delay) && a.delay > 0 && a.delay < 600 ? fill(t.delay, { n: a.delay }) : null;
    const action = conflict
      ? fill(t.conflict, { names: going.map(v => v.name).join(t.and) })
      : (a.reason === 'air' && a.advises === 'mask' ? topic.mask : topic.action);
    (conflict ? conflicts : others).push({
      id: String(a.id),
      conflict,
      title: topic.title,
      lines: [delay, action].filter(Boolean),
      source: fill(t.source, { issuer, time: clock12(a.at) }),
      until: fill(t.until, { time: clock12(a.until) }),
    });
  }
  // The limit never hides a conflicting order: those always show, first.
  const room = Math.max(0, MAX_ITEMS - conflicts.length);
  return { items: [...conflicts, ...others.slice(0, room)], more: others.slice(room), hidden: hidden.length };
}

// Hidden ids last for the rest of that day on the school's clock, then come back.
export function hiddenToday(stored, now) {
  if (!validNow(now) || !stored || typeof stored !== 'object' || !Array.isArray(stored.ids)) return [];
  return stored.date === schoolClock(now).date ? stored.ids.filter(id => typeof id === 'string') : [];
}

export function renderAdvice(alerts, views, { day, now, stale, key }) {
  const t = copy.advice;
  const section = h('section', { class: 'advice', 'aria-labelledby': 'advice-title' });
  const read = () => hiddenToday(store.get(key), now);
  const save = ids => store.set(key, { date: schoolClock(validNow(now) ? now : new Date()).date, ids });
  let open = false;
  // Each redraw builds a new heading, so focus the one now on screen.
  const redraw = () => { draw(); section.querySelector('h2')?.focus(); };
  const draw = () => {
    const advice = describeAdvice(alerts, views, { day, now, hidden: read(), stale });
    if (!advice || (!advice.items.length && !advice.more.length && !advice.hidden)) {
      section.hidden = true;
      section.replaceChildren();
      return;
    }
    const heading = h('h2', { id: 'advice-title', tabIndex: -1 }, t.heading, ' ', h('span', { class: 'chip is-sample' }, t.sample));
    const item = a => h('li', { class: a.conflict ? 'advice-item is-conflict' : 'advice-item' },
      a.conflict && h('span', { class: 'chip is-alert' }, t.conflictLabel),
      h('strong', {}, a.title),
      a.lines.map(line => h('p', {}, line)),
      h('p', { class: 'small muted' }, a.source, ' · ', a.until),
      !a.conflict && h('button', {
        type: 'button', class: 'btn small ghost', 'aria-label': fill(t.hideLabel, { title: a.title }),
        onclick: () => { save([...read(), a.id]); redraw(); },
      }, t.hide));
    const shown = open ? [...advice.items, ...advice.more] : advice.items;
    section.hidden = false;
    section.replaceChildren(...[
      heading,
      h('p', { class: 'muted small' }, t.note),
      shown.length > 0 && h('ul', {}, shown.map(item)),
      !open && advice.more.length > 0 && h('button', { type: 'button', class: 'btn small ghost', onclick: () => { open = true; redraw(); } }, fill(t.more, { n: advice.more.length })),
      advice.hidden > 0 && h('p', { class: 'small muted' }, fill(advice.hidden === 1 ? t.hiddenOne : t.hiddenMany, { n: advice.hidden }), ' ',
        h('button', { type: 'button', class: 'btn small ghost', onclick: () => { save([]); redraw(); } }, t.showHidden)),
      h('p', { class: 'cal-note' }, t.sampleNote),
    ].filter(Boolean));
  };
  draw();
  return section;
}
