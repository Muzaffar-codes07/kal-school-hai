// Calendar: a week strip and, below it, the week's dated items on a timeline.
// Only dates the plan and its notices give (#58). Every line comes from describeCalendar.
import * as copy from './copy.js';
import { describeCalendar } from './view.js';
import { h } from './dom.js';

let offset = 0; // the week shown: 0 is the plan day's week
export const resetCalendar = () => { offset = 0; };

// The strip is a picture of the list, so only the list is read out.
export function renderCalendar(plan, views, ref, why) {
  const month = h('span', { class: 'cal-month' });
  const range = h('p', { class: 'visually-hidden', 'aria-live': 'polite' });
  const body = h('div', { class: 'cal-body' });
  const go = step => { offset = step === 0 ? 0 : offset + step; draw(); };
  const draw = () => {
    const cal = describeCalendar(plan, views, { offset: offset, ref });
    month.textContent = cal.label;
    range.textContent = cal.range;
    body.replaceChildren(...[
      h('ol', { class: 'strip', 'aria-hidden': 'true' }, cal.days.map(day => h('li', {
        class: [`is-${day.when}`, day.items.length ? 'has-items' : 'is-quiet'].join(' '),
      },
      h('span', { class: 'wd' }, day.weekday),
      h('span', { class: 'dn' }, day.date),
      h('span', { class: 'marks' }, day.marks.slice(0, 3).map(hue => h('i', { class: `hue-${hue}` })))))),
      cal.offset !== 0 && h('button', { type: 'button', class: 'btn small', onclick: () => go(0) }, copy.calendar.back),
      h('ol', { class: 'agenda' }, cal.timeline.map(day => day.unknown
        ? h('li', { class: 'agenda-day is-unknown' },
          h('h3', { class: 'agenda-date' }, h('span', {}, day.heading), h('span', { class: 'chip is-open' }, day.tag)),
          h('p', { class: 'muted small' }, day.text))
        : h('li', { class: `agenda-day is-${day.when}` },
          h('h3', { class: 'agenda-date' }, h('span', {}, day.heading), h('span', { class: 'chip' }, day.tag),
            day.open && h('span', { class: 'chip is-open' }, copy.calendar.unknown)),
          day.open && h('p', { class: 'muted small' }, day.open),
          h('ul', { class: 'events' }, day.items.map(item => h('li', { class: `event is-${item.kind}${item.hue ? ` hue-${item.hue}` : ''}` },
            h('p', { class: 'event-title' }, item.title),
            item.text && h('p', { class: 'event-text' }, item.text),
            item.basis && h('p', { class: `event-basis${item.basis === copy.calendar.basis.confirmed ? '' : ' is-open'}` }, item.basis),
            item.fact?.evidence.length > 0 && why(item.name, item.fact),
          ))),
        ))),
      h('p', { class: 'cal-note' }, cal.covers),
    ].filter(Boolean));
  };
  draw();
  return h('section', { class: 'calendar', 'aria-labelledby': 'cal-title' },
    h('div', { class: 'cal-head' },
      h('h2', { id: 'cal-title' }, copy.calendar.heading),
      month,
      h('div', { class: 'cal-nav' },
        h('button', { type: 'button', class: 'round', 'aria-label': copy.calendar.earlier, onclick: () => go(-1) }, '‹'),
        h('button', { type: 'button', class: 'round', 'aria-label': copy.calendar.later, onclick: () => go(1) }, '›'),
      ),
    ),
    range,
    body,
  );
}
