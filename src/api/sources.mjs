// Server-side source register for the limited replay. Each tuple binds a
// public paraphrase to its source location and fact. Grade scope is reviewed
// separately. In #17 the team mapped the tests to VIII and the junior request
// to I–V for this replay. Those scopes are interpretations. The API takes
// numeric grades only, even when the cited lesson notice includes Nursery.
const january = 'https://sanskritischool.edu.in/News2026/Jan/';
const all = [1, 2, 3, 4, 5, 6, 7, 8, 9, 11];
const junior = [1, 2, 3, 4, 5];
const tests = ['2026-01-19', '2026-01-21'];

export const replaySources = {
  S18: {
    issued: '2026-01-18', url: january + 'January18.pdf',
    from: '2026-01-19', through: '2026-01-22',
    facts: {
      'S18-lessons': ['lessons', 'HYBRID', all, 'Opening paragraph',
        'Nursery to IX and XI have hybrid lessons from 19 January.'],
      'S18-exam': ['exam', 'DATE_PENDING', [8], 'Unit test paragraph',
        'Unit tests follow the return to physical classes. No new date is given.', tests],
    },
  },
  S20: {
    issued: '2026-01-20', url: january + 'JAN%2020_School%20_Offline%20Class%20Advisory.pdf',
    from: '2026-01-21', through: '2026-01-22',
    facts: {
      'S20-junior': ['lessons', 'HYBRID', junior, 'Opening paragraph', 'Nursery to V stay in hybrid mode.'],
      'S20-request': ['request', 'PREFER_CAMPUS', junior, 'Paragraph above Important Instructions',
        'The school asks parents of junior classes to send their children to school.'],
      'S20-senior': ['lessons', 'IN_PERSON', [6, 7, 8, 9, 11], 'Opening paragraph',
        'Grades VI to IX and XI return to campus on 21 January.'],
      'S20-exam': ['exam', 'MOVED', [8], 'Point 3',
        'Middle and senior unit tests due on 19 or 21 January move to 22 January.', tests, '2026-01-22'],
      'S20-transport': ['transport', 'REGULAR', all, 'Paragraph above Important Instructions',
        'Buses run on their usual schedule. No exact stop time appears.'],
    },
  },
  S14: {
    issued: '2025-12-14', url: 'https://sanskritischool.edu.in/News2025/Dec/DECEMBER%2014%2C2025.pdf',
    from: '2025-12-15', through: '2025-12-15',
    facts: {
      'S14-lessons': ['lessons', 'HYBRID', all, 'Opening paragraph', 'Class VIII is covered by the hybrid rule.'],
      'S14-exam': ['exam', 'IN_PERSON', [8], 'Unit test paragraph',
        'Scheduled unit tests on 15 December must be taken in person.', ['2025-12-15']],
      'S14-onlineAttendance': ['onlineAttendance', 'CAMERA_EACH_LESSON', all,
        'Final instructions for online students', 'Keep the camera on during each online lesson for attendance.'],
    },
  },
};
