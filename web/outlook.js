// Date-specific evidence always wins. Never copy a child's lesson membership to another day.
import { describeChild, formatDate, hueOf, mainLine, validatePlan } from './view.js';

export const dateRequest = (request, day) => ({
  day, children: request.children.map(c => ({ ...c, lessonScheduled: 'UNKNOWN' })),
});

export function checkedDate(body, request, plan) {
  const result = validatePlan(body, request, plan.schoolId);
  if (result.revision !== plan.revision) throw new Error('Plan changed');
  return result;
}

const modes = { IN_PERSON: 'On campus', HYBRID: 'Hybrid', ONLINE: 'Online', HOLIDAY: 'No class' };
const weekend = iso => [0, 6].includes(new Date(iso).getUTCDay());
const distance = (a,b) => (Date.parse(b) - Date.parse(a)) / 86400000;

// The selected day's response is the only source of a school outlook.
export function replayOutlook(views, pupils, resolved) {
  if (!resolved) return [];
  const iso = resolved.day;
  return views.flatMap((view, i) => {
    const pupil = pupils.find(p => p.ref === view.ref);
    const child = resolved.children.find(c => c.ref === view.ref);
    const v = describeChild(child, pupil);
    const item = (title, text, basis, fact) => ({
      ref: v.ref, name: v.name, label: title, title: v.name + ' · ' + title, text, basis, fact, hue: hueOf(i), kind: 'outlook',
    });
    const disputed = v.facts.find(f => f.conflict);
    if (disputed || child.advice?.status === 'CHECK_BOTH_SOURCES' || child.reason === 'CONFLICTING_INSTRUCTIONS') {
      return [item('Check with school', 'Confirm this date with the school.', 'Conflicting', disputed)];
    }
    if (v.closed) return [item('Campus closed', v.reason, 'Confirmed by notice', v.facts.find(f => f.key === 'restriction'))];
    const lessons = child.lessons;
    const mode = lessons?.state === 'KNOWN' && Object.hasOwn(modes, lessons.value) && lessons.evidence?.length && modes[lessons.value];
    const fact = v.facts.find(f => f.key === 'lessons');
    const events = [];
    if (mode) {
      const holiday = lessons.value === 'HOLIDAY';
      events.push(item(holiday ? mode : mode + ' lessons', holiday ? v.reason : 'Check the class timetable for this date.',
        'Confirmed by notice' + (resolved.asOf ? ' · ' + formatDate(resolved.asOf, 'short') : ''), fact));
    }
    if (['IN_PERSON', 'HYBRID'].includes(lessons?.value) && mode) {
      const bus = v.facts.find(f => f.key === 'transport' && f.evidence.length);
      if (bus && child.advice?.showTravel !== false && child.transport?.state === 'KNOWN') events.push(item(bus.label, mainLine(bus), 'School notice', bus));
    }
    const exam = v.facts.find(f => f.key === 'exam' && f.evidence.length);
    if (exam && child.exam.applies === 'YES' && (child.exam.newDate === iso || child.exam.originalDate === iso))
      events.push(item(exam.label, mainLine(exam), 'School notice', exam));
    return events;
  });
}

// A repeated weekday pattern on this device can suggest a day to prepare for.
// Even several past reports never verify an opening or a holiday.
export function weekdayOutlook(today, iso, read) {
  const ahead = distance(today, iso);
  if (ahead < 1 || ahead > 7) return null;
  const previous = [1,2,3,4,5].map(n => new Date(Date.parse(iso) - n * 604800000).toISOString().slice(0,10))
    .filter(date => date < today).slice(0, 4);
  const records = previous.map(read);
  if (records.slice(0,2).some(key => !['open','delayed'].includes(key))) return null;
  if (records.some(key => key && !['open','delayed'].includes(key))) return null;
  return 'Open both previous ' + new Date(iso).toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' }) + 's. Check for exceptions.';
}

export function emptyOutlook(day) {
  if (weekend(day.iso)) return 'School day unknown · Weekend · check the school calendar for classes or events.';
  return 'School day unknown · check the school calendar.';
}
