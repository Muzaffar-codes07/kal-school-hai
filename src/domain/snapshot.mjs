import { activeClauses, resolve, scope } from './resolve.mjs';

// A correction replaces only the same document. A different document remains
// available for days, grades and topics outside the correction's scope.
export function candidate(head, notice, sources) {
  const clauses = head.clauses.filter(c => head.evidence[c.id]?.document !== notice.document);
  const evidence = Object.fromEntries(clauses.map(c => [c.id, head.evidence[c.id]]));
  const ids = new Set(clauses.map(c => c.id));
  for (const c of notice.clauses) {
    if (ids.has(c.id) || sources[c.id]?.document !== notice.document) throw new Error('Invalid evidence binding');
    ids.add(c.id);
    clauses.push({ ...c, approved: true });
    evidence[c.id] = { ...sources[c.id] };
  }
  return { schoolId: head.schoolId, revision: head.revision + 1, clauses, evidence };
}

export function preview(snapshot, notice) {
  const grades = new Set(), topics = new Set(), conflicts = new Map();
  for (const c of notice.clauses) {
    topics.add(c.topic);
    const scoped = { ...snapshot, clauses: snapshot.clauses.filter(other => scope(other) === scope(c)) };
    for (const grade of c.grades) {
      grades.add(grade);
      for (const originalDate of c.originalDates ?? [null]) {
        for (let day = c.from; day <= c.through; day = nextDay(day)) {
          const fact = resolve(activeClauses(scoped, day), c.topic, grade, { kind: c.examKind, originalDate });
          if (fact.state === 'CONFLICT') {
            const entry = { day, grade, topic: c.topic, originalDate, evidence: fact.evidence };
            conflicts.set(JSON.stringify(entry), entry);
          }
          if (day === c.through) break;
        }
      }
    }
  }
  return { grades: [...grades].sort((a, b) => a - b), topics: [...topics].sort(), conflicts: [...conflicts.values()] };
}

function nextDay(day) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}
