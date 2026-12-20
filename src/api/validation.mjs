import { requireThat } from './errors.mjs';
import { replaySources } from './sources.mjs';

export const matches = (value, pattern) => typeof value === 'string' && pattern.test(value);
export const exact = (obj, fields) => obj !== null && typeof obj === 'object' && !Array.isArray(obj)
  && Object.keys(obj).length === fields.length && fields.every(key => Object.hasOwn(obj, key));
const membership = value => ['YES', 'NO', 'UNKNOWN'].includes(value);
const grade = n => Number.isInteger(n) && n >= 1 && n <= 12;
export const day = s => matches(s, /^\d{4}-\d{2}-\d{2}$/) && Number.isFinite(Date.parse(s))
  && new Date(s).toISOString().slice(0, 10) === s;
const covered = s => Object.values(replaySources).some(({ from, through }) => from <= s && s <= through);

export function validateFamily(body, policy) {
  requireThat(exact(body, ['day', 'children']) && day(body.day) && Array.isArray(body.children)
    && body.children.length >= 1 && body.children.length <= 5, 'INVALID_REQUEST');
  if (!policy) requireThat(covered(body.day), 'UNSUPPORTED_DAY');
  const refs = new Set();
  for (const child of body.children) {
    requireThat(exact(child, ['ref', 'grade', 'lessonScheduled', 'exam'])
      && matches(child.ref, /^[A-Za-z0-9_-]{1,32}$/) && !refs.has(child.ref)
      && (policy ? policy.grades.includes(child.grade) : grade(child.grade)) && membership(child.lessonScheduled)
      && exact(child.exam, ['kind', 'originalDate', 'scheduled']) && (policy ? policy.examKinds.includes(child.exam.kind) : child.exam.kind === 'UNIT')
      && day(child.exam.originalDate) && membership(child.exam.scheduled), 'INVALID_REQUEST');
    refs.add(child.ref);
  }
}

export function validateCommand(body, key) {
  requireThat(exact(body, ['draftVersion', 'expectedRevision', 'reviewedClauses'])
    && Array.isArray(body.reviewedClauses) && body.reviewedClauses.length <= 50
    && body.reviewedClauses.every(id => matches(id, /^[A-Za-z0-9_-]{1,64}$/))
    && Number.isSafeInteger(body.draftVersion) && body.draftVersion > 0
    && Number.isSafeInteger(body.expectedRevision) && body.expectedRevision >= 0
    && matches(key, /^[a-zA-Z0-9_.:-]{1,128}$/), 'INVALID_COMMAND');
}

const clauseFields = ['id', 'schoolId', 'issuer', 'series', 'issued', 'from', 'through',
  'topic', 'value', 'grades', 'page', 'anchor'];

// A narrower scope would silently restore an older instruction for the missing pupils or dates.
function sameScope(items, registered) {
  return Array.isArray(items) && items.length > 0 && items.length === registered.length
    && new Set(items).size === items.length && items.every(item => registered.includes(item));
}

// Bind each claim to registered public evidence. Reject extra fields at both
// levels, including client approval, reviewer, section and private upload data.
export function validateNotice(notice, schoolId, sources) {
  const check = ok => requireThat(ok, 'INVALID_NOTICE');
  check(exact(notice, ['document', 'schoolId', 'sourceUrl', 'issued', 'clauses'])
    && notice.schoolId === schoolId && matches(notice.document, /^[A-Za-z0-9_-]{1,32}$/)
    && Object.hasOwn(sources, notice.document));
  const source = sources[notice.document];
  check(notice.sourceUrl === source.url && notice.issued === source.issued && day(notice.issued)
    && Array.isArray(notice.clauses) && notice.clauses.length === Object.keys(source.facts).length);
  const evidence = {};
  for (const c of notice.clauses) {
    check(matches(c?.id, /^[A-Za-z0-9_-]{1,64}$/) && c.id.startsWith(notice.document + '-')
      && Object.hasOwn(source.facts, c.id) && !Object.hasOwn(evidence, c.id));
    const [topic, value, grades, anchor, summary, dates, move] = source.facts[c.id];
    const fields = [...clauseFields];
    if (topic === 'exam') fields.push('examKind', 'originalDates');
    if (value === 'MOVED') fields.push('newDate');
    check(exact(c, fields) && c.schoolId === schoolId && c.issuer === schoolId && c.issued === notice.issued
      && c.series === 'winter' && c.topic === topic && c.value === value && c.page === 1 && c.anchor === anchor
      && sameScope(c.grades, grades) && c.grades.every(grade)
      && day(c.from) && day(c.through) && c.from === source.from && c.through === source.through && c.from <= c.through);
    if (topic === 'exam') {
      check(c.examKind === 'UNIT' && sameScope(c.originalDates, dates) && c.originalDates.every(day));
      if (value === 'MOVED') check(day(c.newDate) && c.newDate === move && c.from <= move && move <= c.through);
    }
    evidence[c.id] = {
      clauseId: c.id, document: notice.document, url: source.url, issued: source.issued, page: c.page, anchor, summary,
    };
  }
  return evidence;
}
