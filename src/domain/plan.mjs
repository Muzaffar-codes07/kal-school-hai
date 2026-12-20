import { activeClauses, resolve, topics } from './resolve.mjs';

function decide({ lessons, exam, restriction }, child, day) {
  const hasLessons = child.lessonScheduled === 'YES';
  const physicalTest = exam.value === 'IN_PERSON' && exam.originalDate === day && exam.applies !== 'NO';
  const testConflict = exam.state === 'CONFLICT' && exam.applies !== 'NO';
  const conflict = ['CHECK_SCHOOL', 'CONFLICTING_INSTRUCTIONS'];
  if (restriction.state === 'CONFLICT' || restriction.value === 'CAMPUS_CLOSED') return conflict;
  if (physicalTest && exam.applies === 'YES') return ['GO_FOR_TEST', 'TEST_REQUIRES_CAMPUS'];
  // S20 establishes a new date only. Only lessons can establish a campus trip here.
  const movedToday = exam.value === 'MOVED' && exam.newDate === day && exam.applies !== 'NO';
  if (hasLessons && lessons.value === 'IN_PERSON') {
    return ['GO_FOR_CLASS', movedToday && exam.applies === 'YES' ? 'ON_SITE_LESSONS_AND_MOVED_TEST' : 'ON_SITE_LESSONS'];
  }
  if (testConflict || (lessons.state === 'CONFLICT' && child.lessonScheduled !== 'NO')) return conflict;
  if (movedToday && exam.applies === 'YES') return ['CHECK_TIMETABLE', 'MOVED_TEST_TODAY'];
  if (physicalTest || movedToday) return ['CHECK_TIMETABLE', 'TEST_MEMBERSHIP_UNKNOWN'];
  if (child.lessonScheduled === 'UNKNOWN') return ['CHECK_TIMETABLE', 'LESSON_MEMBERSHIP_UNKNOWN'];
  if (hasLessons && lessons.value === 'HYBRID') return ['HYBRID', 'ONLINE_WHERE_AVAILABLE'];
  return ['CHECK_SCHOOL', 'NO_CONFIRMED_PLAN'];
}

export function plan(snapshot, { schoolId, day, children }, { allowEmpty = false } = {}) {
  if (snapshot.schoolId !== schoolId) throw new Error('School mismatch');
  const active = activeClauses(snapshot, day);
  // Coverage is a property of the published school day, before filtering
  // by pupil or citation. A covered day can still have entirely unknown facts.
  if (!allowEmpty && active.length === 0) return null;
  const clauses = active.filter(c => snapshot.evidence[c.id]?.clauseId === c.id);
  const asOf = clauses.reduce((latest, c) => !latest || c.issued > latest ? c.issued : latest, null);
  return {
    schoolId, revision: snapshot.revision, day, asOf,
    children: children.map(child => {
      const facts = Object.fromEntries(topics.map(t => [t, resolve(active, t, child.grade, child.exam)]));
      // A missing citation for a winner must not revive an older rule.
      for (const topic of topics) {
        if (facts[topic].evidence.some(id => snapshot.evidence[id]?.clauseId !== id)) {
          facts[topic] = { state: 'UNKNOWN', value: null, evidence: [] };
        }
      }
      facts.exam = { newDate: null, ...facts.exam, applies: child.exam.scheduled, originalDate: child.exam.originalDate };
      const [action, reason] = decide(facts, child, day);
      return { ref: child.ref, action, reason, ...facts, pickupTime: null, onlineLink: null };
    }),
  };
}
