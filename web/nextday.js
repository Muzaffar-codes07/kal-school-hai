// After school (#99): once a child's dismissal is confirmed, the widget turns to the next weekday.
// That day is never called a school day: there is no verified school calendar, and a weekday can
// be a holiday (26 Jan, Republic Day) or have a programme of its own. So it says the day isn't
// confirmed and the school's answer isn't out, and lists what the notices already say about this
// child: that day, then the next dated notice after it, kept apart. Nothing is guessed: no answer,
// no times, and no to-do list (today's list and reminders aren't that day's).
import { nextDay as words } from './copy-status.js';
import { describeCalendar, fill, formatDate } from './view.js';

// The next weekday after `day`. Only a date to look at, never a school day by itself.
export function nextSchoolDay(day) {
  const d = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}

const mine = (day, ref) => (day?.items ?? []).filter(item => item.ref === ref && typeof item.text === 'string').map(item => item.text);

export function describeNextDay(plan, views, view) {
  const iso = nextSchoolDay(plan?.day);
  if (!iso || !view) return null;
  const agenda = describeCalendar(plan, views, { ref: view.ref }).agenda ?? [];
  const notes = mine(agenda.find(d => d.iso === iso), view.ref).slice(0, 2);
  // A known date further on (a moved test, say), with its own date, never folded into that day.
  const after = agenda.filter(d => d.iso > iso).sort((a, b) => a.iso.localeCompare(b.iso)).find(d => mine(d, view.ref).length);
  return {
    iso,
    heading: fill(words.heading, { date: formatDate(iso, 'short') }),
    answer: words.notOut,
    notes,
    later: after ? fill(words.later, { date: formatDate(after.iso, 'short'), text: mine(after, view.ref)[0] }) : null,
  };
}
