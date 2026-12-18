import { requireThat } from './errors.mjs';

export const matches = (value, pattern) => typeof value === 'string' && pattern.test(value);
export const exact = (obj, fields) => obj !== null && typeof obj === 'object' && !Array.isArray(obj)
  && Object.keys(obj).length === fields.length && fields.every(key => Object.hasOwn(obj, key));
const membership = value => ['YES', 'NO', 'UNKNOWN'].includes(value);
const grade = n => Number.isInteger(n) && n >= 1 && n <= 12;
const day = s => matches(s, /^\d{4}-\d{2}-\d{2}$/) && Number.isFinite(Date.parse(s))
  && new Date(s).toISOString().slice(0, 10) === s;
const covered = s => s === '2025-12-15' || (s >= '2026-01-19' && s <= '2026-01-22');

export function validateFamily(body) {
  requireThat(exact(body, ['day', 'children']) && day(body.day) && Array.isArray(body.children)
    && body.children.length >= 1 && body.children.length <= 5, 'INVALID_REQUEST');
  requireThat(covered(body.day), 'UNSUPPORTED_DAY');
  const refs = new Set();
  for (const child of body.children) {
    requireThat(exact(child, ['ref', 'grade', 'lessonScheduled', 'exam'])
      && matches(child.ref, /^[A-Za-z0-9_-]{1,32}$/) && !refs.has(child.ref)
      && grade(child.grade) && membership(child.lessonScheduled)
      && exact(child.exam, ['kind', 'originalDate', 'scheduled']) && child.exam.kind === 'UNIT'
      && day(child.exam.originalDate) && membership(child.exam.scheduled), 'INVALID_REQUEST');
    refs.add(child.ref);
  }
}

export function validateCommand(body, key) {
  requireThat(exact(body, ['draftVersion', 'expectedRevision'])
    && Number.isSafeInteger(body.draftVersion) && body.draftVersion > 0
    && Number.isSafeInteger(body.expectedRevision) && body.expectedRevision >= 0
    && matches(key, /^[a-zA-Z0-9_.:-]{1,128}$/), 'INVALID_COMMAND');
}
