// Two tables made from the register and expected.json, so nobody has to keep them by hand:
// coverage.csv (which check covers which instruction) and second-review.csv (for an independent reader).
import { readCsv } from './adapter.mjs';

const csv = rows => `${[Object.keys(rows[0]), ...rows.map(Object.values)].map(r => r.map(v => (/[",\n]/.test(v) ? `"${String(v).replaceAll('"', '""')}"` : v)).join(',')).join('\n')}\n`;
const mentions = (answer, id) => new RegExp(`[<,]${id}(?:_\\d+)?[>,]|"${id} `).test(JSON.stringify(answer));

export function coverage({ clauses, expected }) {
  return csv(clauses.map(c => {
    const carried = Boolean(expected.clauses[c.clause_id]);
    const cases = Object.entries(expected.cases).filter(([, answer]) => mentions(answer, c.clause_id)).map(([id]) => id);
    return {
      clause_id: c.clause_id, for: c.audience === 'staff' ? 'staff' : 'family', topic: c.topic,
      in_scenarios: cases.join(' '), alone_for_every_class: carried ? 'yes' : 'no', drop_is_noticed: carried ? 'yes' : 'no',
      coverage: c.audience === 'staff' ? 'NOT_FOR_PARENTS' : !carried ? 'NOT_CARRIED_BY_API' : cases.length ? 'SCENARIO' : 'ALONE_ONLY',
    };
  }));
}

const plain = { asOf: 'notice date', packIfAttending: 'pack if attending', authority: 'district says', device: 'phone shows', never: 'must not appear', orders: 'orders', imports: 'publishing' };
export function secondReview({ scenarios, clauses, expected, gaps }) {
  return csv(scenarios.map(s => {
    const { http, action, error, revision, neverOnDevice, guard, travel, advice, ...facts } = expected.cases[s.case_id];
    const sources = s.source_ids.split('+');
    const used = clauses.filter(c => sources.includes(c.source_id) && mentions(expected.cases[s.case_id], c.clause_id));
    const basis = used.length ? used : clauses.filter(c => s.basis.includes(c.clause_id));
    return {
      case_id: s.case_id, notice: s.source_ids, day: s.target_day, class: s.grade, boarding: s.boarding, lessons_that_day: s.lesson_scheduled, situation: s.condition,
      claude_expects: [action ?? 'Not answered: the day is not covered', ...Object.entries(facts).filter(([, v]) => v?.length).map(([k, v]) => `${plain[k] ?? k}: ${[v].flat().join('; ')}`)].join(' | '),
      quotes: basis.map(c => `${c.clause_id} p${c.page} "${c.verified_quote}"`).join(' | '),
      why: s.basis, known_gap: gaps.cases[s.case_id]?.why ?? '', reviewer: '', agrees: '', if_not_what_should_it_be: '',
    };
  }));
}

// A reviewer's own columns, once filled in, are never overwritten: the file then belongs to them.
export const reviewed = () => { try { return readCsv('second-review.csv').some(r => r.reviewer || r.agrees || r.if_not_what_should_it_be); } catch { return false; } };
