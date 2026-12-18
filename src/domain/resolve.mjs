export const topics = ['lessons', 'exam', 'transport', 'request', 'restriction', 'onlineAttendance'];

// Only comparable instructions can replace each other. An older instruction
// outside the new grade, date or exam scope still applies to its own slice.
export function resolve(clauses, topic, grade, exam) {
  const groups = new Map();
  for (const c of clauses) {
    if (c.topic !== topic || !c.grades.includes(grade)) continue;
    if (topic === 'exam' && (c.examKind !== exam.kind || !c.originalDates.includes(exam.originalDate))) continue;
    const key = JSON.stringify([c.issuer, c.series]);
    const previous = groups.get(key);
    if (!previous || c.issued > previous[0].issued) groups.set(key, [c]);
    else if (c.issued === previous[0].issued) previous.push(c);
  }
  const winners = [...groups.values()].flat();
  if (!winners.length) return { state: 'UNKNOWN', value: null, evidence: [] };
  const evidence = winners.map(c => c.id).sort();
  const { value, newDate } = winners[0];
  if (value === 'HOLD' || winners.some(c => c.value !== value || c.newDate !== newDate)) {
    return { state: 'CONFLICT', value: null, evidence };
  }
  return { state: 'KNOWN', value, evidence, ...(newDate ? { newDate } : {}) };
}

export function activeClauses(snapshot, day) {
  return snapshot.clauses.filter(c => c.approved === true && c.schoolId === snapshot.schoolId
    && c.from <= day && day <= c.through);
}
