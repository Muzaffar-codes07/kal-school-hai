// The family the plan is worked out for. By default it is the fictional replay family, and
// `request` then stays identical to contracts/requests/family.json, because the mock only
// answers exact bodies. A parent can set up their own family on this device (#61): it is kept
// in this browser only. Names are for display only and are never sent to the API.

export const school = {
  id: 'sanskriti',
  name: 'Sanskriti School, Delhi',
  site: 'https://sanskritischool.edu.in',
};

export const replayPupils = [
  {
    ref: 'K',
    name: 'Kabir',
    grade: 8,
    lessonScheduled: 'YES',
    exam: { kind: 'UNIT', originalDate: '2026-01-21', scheduled: 'YES' },
  },
  {
    ref: 'M',
    name: 'Mira',
    grade: 4,
    lessonScheduled: 'YES',
    exam: { kind: 'UNIT', originalDate: '2026-01-21', scheduled: 'NO' },
  },
];

export const DAY = '2026-01-21';
export const FAMILY_KEY = 'ksh:family';
export const MAX_CHILDREN = 5; // the API takes 1–5 children (contracts/v1.md)
const MEMBERSHIP = new Set(['YES', 'NO', 'UNKNOWN']);
const ISO = /^\d{4}-\d{2}-\d{2}$/;

// A family read back from this device, checked field by field. Anything that doesn't
// read as the API's family shape is refused, and the replay family is used instead.
export function parseFamily(saved) {
  const children = saved?.children;
  if (!Array.isArray(children) || children.length < 1 || children.length > MAX_CHILDREN) return null;
  const refs = new Set();
  const pupils = [];
  for (const c of children) {
    const ok = c && typeof c === 'object'
      && typeof c.ref === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(c.ref) && !refs.has(c.ref)
      && typeof c.name === 'string' && c.name.trim().length >= 1 && c.name.length <= 24
      && Number.isInteger(c.grade) && c.grade >= 1 && c.grade <= 12
      && MEMBERSHIP.has(c.lessonScheduled)
      && c.exam && MEMBERSHIP.has(c.exam.scheduled) && typeof c.exam.originalDate === 'string' && ISO.test(c.exam.originalDate);
    if (!ok) return null;
    refs.add(c.ref);
    pupils.push({
      ref: c.ref, name: c.name.trim(), grade: c.grade, lessonScheduled: c.lessonScheduled,
      exam: { kind: 'UNIT', originalDate: c.exam.originalDate, scheduled: c.exam.scheduled },
    });
  }
  return pupils;
}

// What is sent: refs, classes, lessons and the test. Never a name.
export const requestFor = list => ({ day: DAY, children: list.map(({ name, ...child }) => child) });

function savedFamily() {
  if (typeof window === 'undefined') return null; // tests and tools use the replay family
  try { return parseFamily(JSON.parse(window.localStorage.getItem(FAMILY_KEY) ?? 'null')); } catch { return null; }
}

const own = savedFamily();
export const isReplayFamily = own === null;
export const pupils = own ?? replayPupils;
export const request = requestFor(pupils);
