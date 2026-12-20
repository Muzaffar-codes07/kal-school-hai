// A day of the week is never evidence of school. Stop at the first gap in coverage.
// Only skip a cited holiday, and only for the child it covers.
import { formatDate } from './view.js';

const cited = fact => fact?.state === 'KNOWN' && fact.evidence?.length > 0;
const moved = (exam, day) => cited(exam) && exam.value === 'MOVED' && exam.applies === 'YES' && exam.newDate === day;
const modes = { IN_PERSON: 'On campus', HYBRID: 'Hybrid', ONLINE: 'Online' };

export async function nextPreparation(plan, ref, read) {
  const original = plan.children.find(c => c.ref === ref);
  const days = [];
  for (let n = 1; n <= 7; n++) {
    const iso = new Date(Date.parse(plan.day) + n * 86400000).toISOString().slice(0, 10);
    const date = formatDate(iso, 'short');
    const test = moved(original?.exam, iso);
    let result;
    try { result = await read(iso); } catch { /* A failed check leaves this date unknown. */ }
    const child = result?.children?.find(c => c.ref === ref);
    if (!child) {
      days.push(date + ' · School day unknown' + (test ? ' · Test moved here, confirm time and venue' : ' · Check the calendar'));
      break;
    }
    const { lessons, exam, action, advice } = child;
    const conflict = advice?.status === 'CHECK_BOTH_SOURCES' || child.reason === 'CONFLICTING_INSTRUCTIONS'
      || [lessons, exam, child.restriction].some(f => f?.state === 'CONFLICT');
    if (conflict || (cited(child.restriction) && child.restriction.value === 'CAMPUS_CLOSED')) {
      days.push(date + (conflict ? ' · Conflicting notices' : ' · Campus closed') + ' · Check with school');
      break;
    }
    if (action === 'NO_CLASS' && cited(lessons) && lessons.value === 'HOLIDAY') {
      if (test || moved(exam, iso)) {
        days.push(date + ' · No class but a test is listed · Check with school');
        break;
      }
      days.push(date + ' · No class');
      continue;
    }
    const mode = cited(lessons) && Object.hasOwn(modes, lessons.value) && modes[lessons.value];
    const tasks = [];
    if (moved(exam, iso)) tasks.push('Test moved here, confirm time and venue');
    if (mode && action !== 'GO_FOR_TEST') tasks.push('Check the class timetable');
    const campus = action === 'GO_FOR_TEST' ? cited(exam)
      : ['GO_FOR_CLASS', 'HYBRID'].includes(action) && mode && lessons.value !== 'ONLINE';
    if (campus && advice?.showTravel !== false && Array.isArray(child.preparation)) {
      const required = child.preparation.filter(p => cited(p) && p.obligation === 'REQUIRED' && p.audience === 'CAMPUS');
      if (required.length) tasks.push((action === 'HYBRID' ? 'If attending campus, prepare ' : 'Prepare ') + required.map(p => p.value).join(', '));
    }
    const answer = action === 'GO_FOR_TEST' && cited(exam) ? 'Go in for the test'
      : mode ? mode + ' lessons' : 'School day unknown';
    if (action === 'CHECK_SCHOOL' || !tasks.length) tasks.push('Check with school');
    days.push([date, answer, ...tasks].join(' · '));
    break;
  }
  return days.join(' / ');
}
