import * as copy from './copy.js';
import { describeCalendar, formatDate } from './view.js';
import { emptyOutlook } from './outlook.js';
import { h } from './dom.js';

let offset = 0;
let selected = null;
export function resetCalendar() {
  offset = 0;
  selected = null;
}

export function renderCalendar(plan, views, ref, why, { outlook, local = false, stale = false, evening = false } = {}) {
  const month = h('span', { class: 'cal-month' });
  const range = h('p', { class: 'visually-hidden', 'aria-live': 'polite' });
  const body = h('div', { class: 'cal-body' });
  const details = h('div', { class: 'agenda', 'aria-live': 'polite' });
  let sequence = 0;
  const tomorrow = new Date(Date.parse(plan.day) + 86400000).toISOString().slice(0, 10);
  // A dated test or a bus notice cannot establish that school is open.
  const mark = (button, day, extra = []) => {
    if (local) return;
    const lines = views.filter(v => !ref || ref === v.ref).map(v => {
      const event = [...day.items, ...extra].find(e => e.ref === v.ref && (e.kind === 'plan'
        || e.basis === 'Conflicting' || e.basis?.startsWith('Confirmed by notice')) && e.kind !== 'moved');
      if (stale || !event) return v.name + ' · Unknown';
      const basis = event.basis === copy.calendar.basis.conflict ? 'Conflicting'
        : event.basis === copy.calendar.basis.open ? 'Unknown' : event.basis.split(' · ')[0];
      return event.title + ' · ' + basis;
    });
    button.querySelector('.certainty').replaceChildren(...lines.map(line => h('span', {}, line)));
    button.setAttribute('aria-label', [day.long, ...lines].join(', '));
  };
  const nextWeek = new Date(plan.day).getUTCDay() === 0 ? 1 : 0;
  const jump = (date, label, week) => h('button', { type: 'button', 'data-jump': date, onclick: () => {
    selected = date;
    offset = week;
    draw(0);
  } }, label, h('span', {}, formatDate(date, 'short')));
  const shortcuts = h('div', { class: 'cal-jumps' },
    jump(plan.day, local ? 'Today' : 'Plan day', 0),
    jump(tomorrow, local ? 'Tomorrow' : 'Next day', nextWeek));
  if (evening && !selected && !stale) {
    selected = tomorrow;
    offset = nextWeek;
  }
  const event = item => h('li', { class: 'event is-' + item.kind + (item.hue ? ' hue-' + item.hue : '') },
    h('p', { class: 'event-title' }, item.title),
    item.text && h('p', { class: 'event-text' }, item.text),
    item.basis && h('p', { class: 'event-basis' + (item.basis === copy.calendar.basis.confirmed ? '' : ' is-open') }, item.basis),
    item.fact?.evidence.length > 0 && why(item.name, item.fact));
  const pick = async day => {
    selected = day.iso;
    const seq = ++sequence;
    for (const button of shortcuts.children) {
      button.setAttribute('aria-current', button.dataset.jump === selected ? 'date' : 'false');
    }
    for (const button of body.querySelectorAll('[data-day]')) {
      button.setAttribute('aria-pressed', String(button.dataset.day === selected));
    }
    const items = (local ? [] : day.items).map(item => stale ? { ...item, basis: 'Last saved plan' } : item);
    const list = h('ul', { class: 'events' }, items.map(event));
    const note = h('p', { class: 'muted small' });
    const nextDay = day.iso === tomorrow;
    const tag = local && day.when === 'plan' ? 'Today' : nextDay ? (local ? 'Tomorrow' : 'Next day') : day.tag;
    details.replaceChildren(h('div', { class: 'agenda-day is-' + day.when },
      h('h3', { class: 'agenda-date' }, day.heading, h('span', { class: 'chip' }, tag)), list, note));
    const button = body.querySelector('[aria-pressed="true"]');
    mark(button, day);
    if (stale) { note.textContent = 'Unknown · out of date · check again for updates.'; return; }
    if (!local && day.when === 'plan') { note.remove(); return; }
    note.textContent = 'Checking this date…';
    try {
      const extra = await outlook(day.iso);
      if (seq !== sequence) return;
      const applicable = extra.filter(item => (!ref || ref === item.ref) && !items.some(old =>
        old.ref === item.ref && old.fact && old.fact.key === item.fact?.key));
      // Keep the school outlook above secondary facts, such as bus service.
      const main = [];
      const secondary = [];
      for (const item of applicable) {
        const group = ['transport', 'exam'].includes(item.fact?.key) ? secondary : main;
        group.push(item);
      }
      list.prepend(...main.map(event));
      list.append(...secondary.map(event));
      mark(button, day, main);
      if (main.length) note.remove();
      else note.textContent = emptyOutlook(day);
    } catch {
      if (seq !== sequence) return;
      note.replaceChildren('Unknown · couldn’t check this date. ', h('button', { type: 'button', class: 'btn small', onclick: () => pick(day) }, 'Retry'));
    }
  };
  const draw = (step, focus = false) => {
    const cal = describeCalendar(plan, views, { offset, ref });
    const current = cal.days.find(d => d.iso === (selected ?? plan.day)) ?? cal.days[step < 0 ? 6 : 0];
    month.textContent = cal.label;
    range.textContent = cal.range;
    const strip = h('ol', { class: 'strip' + (local ? '' : ' with-status'), 'aria-label': cal.range }, cal.days.map(day => {
      const button = h('button', { type: 'button', 'data-day': day.iso, 'aria-label': day.long, onclick: () => pick(day) },
        h('span', { class: 'wd' }, day.weekday),
        h('span', { class: 'dn' }, day.date),
        !local && h('span', { class: 'certainty' }));
      mark(button, day);
      return h('li', { class: day.items.length && !local ? 'has-items' : 'is-quiet' }, button);
    }));
    body.replaceChildren(strip, details);
    if (offset) body.append(h('button', { type: 'button', class: 'btn small', onclick: () => {
      resetCalendar(); draw(0, true);
    } }, local ? 'Back to today' : copy.calendar.back));
    if (!local && cal.agenda.length) body.append(h('details', { class: 'week-notices' },
      h('summary', {}, 'This week’s notices'),
      cal.agenda.map(day => h('div', {}, h('h3', { class: 'agenda-date' }, day.heading),
        h('ul', { class: 'events' }, day.items.map(item => event(stale ? { ...item, basis: 'Last saved plan' } : item)))))));
    pick(current);
    if (focus) strip.querySelector('[aria-pressed="true"]').focus();
  };
  const go = step => { offset += step; draw(step); };
  draw(0);
  return h('section', { class: 'calendar', 'aria-labelledby': 'cal-title' },
    h('div', { class: 'cal-head' },
      h('h2', { id: 'cal-title' }, copy.calendar.heading), month,
      h('div', { class: 'cal-nav' },
        h('button', { type: 'button', class: 'round', 'aria-label': copy.calendar.earlier, onclick: () => go(-1) }, '‹'),
        h('button', { type: 'button', class: 'round', 'aria-label': copy.calendar.later, onclick: () => go(1) }, '›'))),
    range, shortcuts, body);
}
