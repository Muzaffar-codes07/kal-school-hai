// The family page's cards: the widget (each child's row, the details-hidden version (#76),
// the version for when nothing could be checked (#58)) and the to-do list. Lines come from view.js.
import * as copy from './copy.js';
import { fill, formatDate, hueOf } from './view.js';
import { h, icon } from './dom.js';

// The first thing on a phone. Each child's row opens that child's page.
export function renderWidget(widget, href) {
  // No entrance animation here: it would lift the tilted card behind the widget above it.
  return h('article', { class: 'widget', 'aria-labelledby': 'widget-label' },
    h('div', { class: 'widget-head' },
      h('span', { class: 'icon-dot', 'aria-hidden': 'true' }, icon('day')),
      h('h2', { class: 'widget-label', id: 'widget-label' }, copy.widget.label),
      h('span', { class: 'widget-date' }, widget.date),
    ),
    h('ul', { class: 'widget-kids' }, widget.children.map(kid => h('li', { class: 'kid-item' },
      h('a', { class: `kid hue-${kid.hue}${kid.todo ? ' has-list' : ''}`, href: href(kid.ref) },
        h('span', { class: 'avatar', 'aria-hidden': 'true' }, kid.initial),
        h('span', { class: 'kid-top' },
          h('span', { class: 'kid-name' }, kid.name, h('span', { class: 'visually-hidden' }, `, ${kid.grade}:`)),
          h('span', { class: `stamp${kid.settled ? '' : ' is-open'}` }, kid.stamp),
        ),
        h('span', { class: 'kid-line' }, kid.line),
        // The final answer's second line (#98): under the school's answer, never above it.
        kid.final && h('span', { class: `kid-final is-${kid.final.tone}` }, kid.final.line, ' ', h('span', { class: 'chip is-sample' }, copy.final.sample)),
        // Reported by a named source (#99). Once dismissal is confirmed, the next day's list follows.
        kid.status && h('span', { class: `kid-status is-${kid.status.key}` }, kid.status.label,
          kid.status.source && h('span', { class: 'muted' }, ` · ${fill(copy.widget.reported, { time: kid.status.time, source: kid.status.source })}`)),
        // After school (#99): the next weekday, not confirmed as a school day, with only what the notices say.
        kid.next && h('span', { class: 'kid-next' }, h('strong', {}, kid.next.heading), ` · ${kid.next.answer}`,
          kid.next.notes.map(note => h('span', { class: 'kid-next-note' }, note)),
          kid.next.later && h('span', { class: 'kid-next-note' }, kid.next.later)),
        kid.phase && h('span', { class: 'kid-phase' }, kid.phase, h('span', { class: 'muted' }, ` · ${copy.phase.sample}`)),
        kid.changes.map(change => h('span', { class: 'kid-change' },
          h('span', { class: 'chip is-alert' }, copy.widget.changed), ' ',
          h('strong', {}, `${change.label}: `), change.text)),
        h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'),
      ),
      // Its own link, to Before school for that day (#74). Ticks stay on the child's page.
      kid.todo && h('a', { class: 'kid-list', href: kid.next ? href(kid.ref) : href(kid.ref, `prepare/${widget.day}`) },
        h('span', { class: 'visually-hidden' }, `${fill(copy.widget.list, { name: kid.name })}: `),
        h('span', { class: 'kid-list-head' }, kid.todo.heading,
          kid.todo.school.length > 0 && h('span', { class: 'chip is-sample' }, copy.widget.sample)),
        h('ul', {},
          kid.todo.school.map(text => h('li', {}, text)),
          kid.todo.yours && h('li', { class: 'is-yours' }, kid.todo.yours)),
        kid.todo.more && h('span', { class: 'kid-more' }, kid.todo.more),
        h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')),
    ))),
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

// Everything to act on or check, for everyone, in one list. Alerts first.
export function renderTasks(tasks, date, href, why) {
  return h('section', { class: 'tasks', 'aria-labelledby': 'tasks-title' },
    h('h2', { id: 'tasks-title' }, ...dated(copy.tasks.heading, date)),
    tasks.length === 0
      ? h('p', { class: 'muted' }, copy.tasks.none)
      : h('ul', {}, tasks.map(task => h('li', { class: `task hue-${task.hue}` },
        h('div', { class: 'task-head' },
          h('span', { class: `chip${task.kind === 'alert' ? ' is-alert' : ''}` }, task.kind === 'alert' ? copy.tasks.alert : copy.tasks.todo),
          h('a', { class: 'task-who', href: href(task.ref) }, `${task.name} · ${task.label}`),
        ),
        h('p', {}, task.text),
        task.fact?.evidence.length > 0 && why(task.name, task.fact),
      ))),
  );
}
