export const topics = ['lessons', 'exam', 'transport', 'request', 'restriction', 'onlineAttendance'];

// Instructions about two items, school times or directions cannot replace one another.
export function scope(c) {
  return JSON.stringify([c.topic, c.activity, c.item, c.direction, c.slot,
    c.topic === 'hours' ? c.audience ?? 'CAMPUS' : null, c.topic === 'event' ? c.value : null]);
}

// Only comparable instructions can replace each other. An older instruction
// outside the new grade, date or exam scope still applies to its own slice.
export function resolve(clauses, topic, grade, exam) {
  const groups = new Map();
  for (const c of clauses) {
    if (c.topic !== topic || !c.grades.includes(grade)) continue;
    if (topic === 'exam' && (c.examKind !== exam.kind || !c.originalDates.includes(exam.originalDate))) continue;
    // An undated calendar cannot supersede, or be superseded by, a dated notice.
    const key = JSON.stringify([c.issuer, c.series, c.issued === null]);
    const previous = groups.get(key);
    if (!previous || c.issued > previous[0].issued) groups.set(key, [c]);
    else if (c.issued === previous[0].issued) previous.push(c);
  }
  const winners = [...groups.values()].flat();
  if (!winners.length) return { state: 'UNKNOWN', value: null, evidence: [] };
  const evidence = winners.map(c => c.id).sort();
  const { value, newDate } = winners[0];
  if (value === 'HOLD' || winners.some(c => c.value !== value || c.newDate !== newDate
    || c.obligation !== winners[0].obligation || c.audience !== winners[0].audience
    || c.force !== winners[0].force || c.service !== winners[0].service)) {
    return { state: 'CONFLICT', value: null, evidence };
  }
  return { state: 'KNOWN', value, evidence, ...(newDate ? { newDate } : {}) };
}

export function activeClauses(snapshot, day) {
  const weekday = new Date(day).getUTCDay() || 7;
  return snapshot.clauses.filter(c => c.approved === true && c.schoolId === snapshot.schoolId
    && c.from <= day && day <= c.through && (!c.weekdays || c.weekdays.includes(weekday)));
}
