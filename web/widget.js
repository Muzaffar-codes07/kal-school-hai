// The family page's cards: the widget (each child's row, the details-hidden version (#76),
// the version for when nothing could be checked (#58)) and the to-do list. Lines come from view.js.
import * as copy from './copy.js';
import { fill, formatDate, hueOf } from './view.js';
import { h, icon } from './dom.js';

// The first thing on a phone, and much simpler than the app (#59): for each child, the status
// right now, one line, and at most one note on what to do. Each row opens that child's page.
// A status about arrival or attendance shows only when a named source reported it (#99).
export function renderWidget(widget, href, showNext) {
  // No entrance animation here: it would lift the tilted card behind the widget above it.
  return h('article', { class: 'widget is-glance', 'aria-labelledby': 'widget-label' },
    h('div', { class: 'widget-head' },
      h('span', { class: 'icon-dot', 'aria-hidden': 'true' }, icon('day')),
      h('h2', { class: 'widget-label', id: 'widget-label' }, copy.widget.label),
      h('span', { class: 'widget-date' }, widget.children.some(k => k.next) && 'Plan · ', widget.date),
    ),
    h('ul', { class: 'widget-kids' }, widget.children.map(kid => {
      // A conflicting order outranks everything; then a named report; then after school, the next day.
      // In the evening the next school day leads; during the day, the latest named report.
      const report = kid.status && [kid.status.label, kid.status.time && kid.status.source && fill(copy.widget.reported, { time: kid.status.time, source: kid.status.source })].filter(Boolean).join(' · ');
      // Under "Tomorrow" the line is the next day's answer: today's reports are done with.
      const line = kid.final?.tone === 'conflict' ? kid.final.line
        : kid.stamp === 'Tomorrow' ? kid.line : report || kid.line;
      const note = kid.note && kid.note.text !== line ? kid.note : null;
      return h('li', { class: 'kid-item' },
        h('a', { class: `kid hue-${kid.hue}`, href: href(kid.ref) },
          h('span', { class: 'avatar', 'aria-hidden': 'true' }, kid.initial),
          h('span', { class: 'kid-top' },
            h('span', { class: 'kid-name' }, kid.name, h('span', { class: 'visually-hidden' }, `, ${kid.grade}:`)),
            h('span', { class: `stamp${kid.settled ? '' : ' is-open'}` }, kid.stamp),
          ),
          line && h('span', { class: 'kid-line' }, line),
          kid.next ? showNext(kid) : note && h('span', { class: 'kid-note' }, note.text, note.sample && h('span', { class: 'chip is-sample' }, copy.widget.sample)),
          h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'),
        ));
    })),
    h('p', { class: 'widget-basis' }, widget.basis),
  );
}

// The widget page with details hidden: one line and one way into the app (#76).
export function renderGenericWidget(widget) {
  const url = new URL(location.href);
  url.searchParams.delete('view');
  url.hash = 'family';
  return h('article', { class: 'widget', 'aria-labelledby': 'widget-label' },
    h('div', { class: 'widget-head' },
      h('span', { class: 'icon-dot', 'aria-hidden': 'true' }, icon('day')),
      h('h2', { class: 'widget-label', id: 'widget-label' }, copy.widget.label),
      h('span', { class: 'widget-date' }, widget.date)),
    h('a', { class: 'kid is-generic', href: url.href },
      h('span', { class: 'kid-line' }, widget.line),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')));
}

// Nothing could be checked and nothing is kept: each child is Unknown, in words (#58).
export function renderUnknownWidget(pupils, day, generic) {
  const head = h('div', { class: 'widget-head' },
    h('span', { class: 'icon-dot', 'aria-hidden': 'true' }, icon('day')),
    h('h2', { class: 'widget-label', id: 'widget-label' }, copy.widget.label),
    h('span', { class: 'widget-date' }, formatDate(day, 'short')));
  const rows = generic
    ? h('div', { class: 'kid is-generic' }, h('span', { class: 'kid-line' }, copy.ui.unknownLine))
    : h('ul', { class: 'widget-kids' }, pupils.map((pupil, i) => h('li', { class: 'kid-item' },
      h('div', { class: `kid hue-${hueOf(i)}` },
        h('span', { class: 'avatar', 'aria-hidden': 'true' }, pupil.name.slice(0, 1).toUpperCase()),
        h('span', { class: 'kid-top' }, h('span', { class: 'kid-name' }, pupil.name), h('span', { class: 'stamp is-open' }, copy.ui.unknownStamp)),
        h('span', { class: 'kid-line' }, copy.ui.unknownLine)))));
  return h('article', { class: 'widget is-unknown', 'aria-labelledby': 'widget-label' }, head, rows);
}

export const dated = (text, date) => [text, ' ', h('span', { class: 'h-date' }, date)];

// Everything to act on or check, for everyone, in one list: what happened, who it affects and
// what to do. Alerts first, then changes, then the trip's heads-ups, then to-dos, then news.
export function renderTasks(tasks, date, href, why) {
  const chip = task => task.kind === 'heads' ? copy.tasks.heads
    : task.kind === 'alert' ? (task.fact?.changed ? copy.tasks.changed : copy.tasks.alert) : copy.tasks.todo;
  return h('section', { class: 'tasks', 'aria-labelledby': 'tasks-title' },
    h('h2', { id: 'tasks-title' }, ...dated(copy.tasks.heading, date)),
    tasks.length === 0
      ? h('p', { class: 'muted' }, copy.tasks.none)
      : h('ul', {}, tasks.map(task => h('li', { class: `task hue-${task.hue}${task.kind === 'heads' ? ' is-heads' : ''}` },
        h('div', { class: 'task-head' },
          h('span', { class: `chip${task.kind === 'alert' ? ' is-alert' : ''}` }, chip(task)),
          task.sample && h('span', { class: 'chip is-sample' }, copy.tasks.sample),
          task.ref
            ? h('a', { class: 'task-who', href: href(task.ref) }, `${task.name} · ${task.label}`)
            : h('strong', { class: 'task-who' }, `${task.name} · ${task.label}`),
        ),
        h('p', {}, task.text),
        task.source && h('p', { class: 'task-source' }, task.source),
        task.fact?.evidence.length > 0 && why(task.name, task.fact),
      ))),
  );
}
