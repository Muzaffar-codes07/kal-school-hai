// After school (#99): once a child's dismissal is confirmed, the widget turns to the next school
// day. It shows that day's date, says the school's answer isn't out yet (the plan covers one day),
// lists what the notices already say about that day for this child, and the things to bring if
// the child goes in. Nothing is guessed: no answer, no times.
import { nextDay as words } from './copy-status.js';
import { describeCalendar, fill, formatDate } from './view.js';
import { describePrepare, describeWidgetTodo } from './prepare.js';

// The next weekday after `day`. A holiday shows up only through what the notices say about it.
export function nextSchoolDay(day) {
  const d = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}

export function describeNextDay(plan, views, view, extra, { ticks = {}, mine = [] } = {}) {
  const iso = nextSchoolDay(plan?.day);
  if (!iso || !view) return null;
  const agenda = describeCalendar(plan, views, { ref: view.ref }).agenda ?? [];
  const notes = (agenda.find(d => d.iso === iso)?.items ?? [])
    .filter(item => item.ref === view.ref && typeof item.text === 'string').map(item => item.text).slice(0, 2);
  // The answer isn't known, so the list is what to bring if the child goes in, never a must.
  const prep = describePrepare({ ...view, tone: 'hybrid' }, extra, { day: iso, ticks, mine });
  const todo = describeWidgetTodo({ ...prep, campus: true });
  return {
    iso,
    heading: fill(words.heading, { date: formatDate(iso, 'short') }),
    answer: words.notOut,
    notes,
    todo: todo && { ...todo, heading: fill(words.todo, { count: todo.count, name: view.name }) },
  };
}
