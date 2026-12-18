// The fictional family for the historical replay. `request` must stay identical to
// contracts/requests/family.json, because the mock only answers exact bodies.
// Names are for display only and are never sent to the API.

export const school = {
  id: 'sanskriti',
  name: 'Sanskriti School, Delhi',
  site: 'https://sanskritischool.edu.in',
};

export const pupils = [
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

export const request = {
  day: '2026-01-21',
  children: pupils.map(({ name, ...child }) => child),
};
