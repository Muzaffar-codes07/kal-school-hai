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

const modes = { IN_PERSON: 'On campus', HYBRID: 'Hybrid' };
const weekend = iso => [0, 6].includes(new Date(iso).getUTCDay());
const distance = (a,b) => (Date.parse(b) - Date.parse(a)) / 86400000;

// Where the replay mock can't resolve a date, match the actual winning citation
// against the replay's date index. The index alone cannot establish a decision.
export function replayOutlook(plan, views, pupils, iso, index, resolved = null) {
  return views.flatMap((view, i) => {
    const pupil = pupils.find(p => p.ref === view.ref);
    const child = (resolved ?? plan).children.find(c => c.ref === view.ref);
    const v = resolved ? describeChild(child, pupil) : view;
    const item = (title, text, basis, fact) => ({
      ref: v.ref, name: v.name, label: title, title: v.name + ' · ' + title, text, basis, fact, hue: hueOf(i), kind: 'outlook',
    });
    const disputed = v.facts.find(f => f.conflict);
    if (disputed || v.closed || child.advice?.status === 'CHECK_BOTH_SOURCES') {
      if (!resolved) return [];
      return [item(v.closed ? 'Campus closed' : 'Check with school', v.reason,
        v.closed ? 'School restriction' : 'Conflicting information', disputed ?? v.facts.find(f => f.key === 'restriction'))];
    }
    const lessons = child.lessons;
    const mode = lessons?.state === 'KNOWN' && Object.hasOwn(modes, lessons.value) && lessons.evidence?.length && modes[lessons.value];
    const fact = v.facts.find(f => f.key === 'lessons');
    const events = [];
    if (mode) {
      const notice = !resolved && index?.revision === plan.revision && index.notices.find(n =>
        n.schoolId === plan.schoolId && n.issued <= plan.asOf && n.clauses.some(([id, topic, from, through, grades]) =>
          topic === 'lessons' && lessons.evidence.includes(id) && grades.includes(pupil.grade) && from <= iso && iso <= through));
      if (resolved || notice) {
        const issued = notice?.issued ?? resolved.asOf;
        events.push(item(mode + ' lessons', 'Check the class timetable for this date.',
          'Lesson mode by notice' + (issued ? ' · ' + formatDate(issued, 'short') : ''), fact));
      } else if (!weekend(iso) && distance(plan.day, iso) > 0 && distance(plan.day, iso) <= 2 && view.tone !== 'check') {
        events.push(item(mode + ' possible', 'Based on ' + formatDate(plan.day, 'short') + ' only. Check for a new notice.',
          'Forecast · unconfirmed', fact));
      }
    }
    if (resolved) {
      const bus = v.facts.find(f => f.key === 'transport' && f.evidence.length);
      if (bus && child.advice?.showTravel !== false && child.transport?.state === 'KNOWN') events.push(item(bus.label, mainLine(bus), 'School notice', bus));
      const exam = v.facts.find(f => f.key === 'exam' && f.evidence.length);
      if (exam && (child.exam.newDate === iso || child.exam.originalDate === iso))
        events.push(item(exam.label, mainLine(exam), 'School notice', exam));
    }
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
  if (weekend(day.iso)) return 'Weekend · check the school calendar for classes or events.';
  return day.when === 'past' ? 'No school record for this date.' : 'No reliable forecast yet. Check the next school notice.';
}
