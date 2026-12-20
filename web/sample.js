// SAMPLE DATA. Not from the school, its notices or the plan API.
// It stands in for facts A and B will publish later (#70 what to bring, #66 getting there,
// #73 school times), so the parent screen can be laid out and tested now. The screen marks
// every line from here "Sample" and gives none a Why?, because no notice says it.
// When the plan carries these facts, read them from the plan instead and keep this shape.
export const sample = {
  K: {
    times: { gate: '07:45', start: '07:50', end: '14:40' },
    bring: ['N95 mask, worn all school hours', 'RFID card', 'Winter uniform', 'Packed tiffin'],
  },
  M: {
    times: { gate: '07:45', start: '07:50', end: '13:30' },
    bring: ['N95 mask, worn all school hours', 'RFID card', 'Winter uniform', 'Packed tiffin'],
  },
};

// Area alerts for the school's area (#68 will fetch real ones, with source, time and expiry).
// SAMPLE DATA: the issuers are generic on purpose, so nothing reads as a real alert.
// reason: a key of copy.advice.topics (and of copy.drafts.reasons, if it can explain a late or
// leave note). at and until: school times on the plan day. kind: the draft it suggests.
export const sampleAdvice = [
  { id: 'fog', reason: 'fog', issuer: 'weatherService', at: '07:10', until: '10:00', kind: 'late' },
  { id: 'cold', reason: 'cold', issuer: 'weatherService', at: '06:00', until: '18:00' },
  { id: 'road', reason: 'roadClosed', issuer: 'trafficPolice', at: '07:30', until: '12:00', kind: 'late' },
];

// News and official feeds (#65), SAMPLE until #68: generic sources, no links, nothing real.
// sampleSources is the allow-list: kind, expiry (ttl) and how old a feed may be (maxAge), in
// minutes, and the hosts a link may point to. Code alerts above count as official.
export const sampleSources = {
  weatherService: { kind: 'official' }, trafficPolice: { kind: 'official' }, airBoard: { kind: 'official' },
  districtAdmin: { kind: 'official', ttl: 720, maxAge: 180, hosts: [] },
  cityNews: { kind: 'news', ttl: 360, maxAge: 120, hosts: [] },
};
// School-day reports for the replay day (#99), each from a named source. Sample only:
// nothing here tracks a real child.
export const sampleStatus = [
  { ref: 'K', kind: 'attendance', status: 'inSchool', at: '2026-01-21T07:52:00+05:30', source: 'school gate register (sample)' },
  { ref: 'M', kind: 'bus', delay: 15, at: '2026-01-21T07:30:00+05:30', source: 'school bus app (sample)' },
  { ref: 'M', kind: 'attendance', status: 'inSchool', at: '2026-01-21T08:10:00+05:30', source: 'school gate register (sample)' },
  { ref: 'M', kind: 'dismissal', status: 'schoolOver', at: '2026-01-21T13:35:00+05:30', source: 'school office (sample)' },
  { ref: 'K', kind: 'dismissal', status: 'schoolOver', at: '2026-01-21T14:45:00+05:30', source: 'school office (sample)' },
];
export const sampleFeeds = [
  { source: 'districtAdmin', fetchedAt: '07:35', items: [] },
  { source: 'cityNews', fetchedAt: '07:30', items: [{ id: 'n1', headline: 'Fog slows morning traffic on main roads', at: '07:20', scope: 'city' }] },
];

// Forwarded notice check (#72), SAMPLE until A publishes the trusted list and the comparison.
// Each notice the school published, the file name it was published under, its fingerprint
// (SHA-256 of the school's own PDF; null until computed, so it matches nothing) and its
// clauses: [id, topic, from, through, classes]. Kept in step with contracts/notices by a test.
// The campus token and Apr–Mar academic periods below are fictional reviewed-index fixtures.
// They establish no real school's calendar. A must supply reviewed scope in production.
export const sampleNoticeIndex = {
  campusId: 'sample-campus',
  revision: 2, // the plan revision this list was made for
  notices: [
    { document: 'S14', schoolId: 'sanskriti', campusId: 'sample-campus', period: { from: '2025-04-01', through: '2026-03-31', sample: true }, issued: '2025-12-14', file: 'DECEMBER 14,2025.pdf', digest: null, clauses: [
      ['S14-lessons', 'lessons', '2025-12-15', '2025-12-15', [1, 2, 3, 4, 5, 6, 7, 8, 9, 11]], ['S14-exam', 'exam', '2025-12-15', '2025-12-15', [8]],
      ['S14-onlineAttendance', 'onlineAttendance', '2025-12-15', '2025-12-15', [1, 2, 3, 4, 5, 6, 7, 8, 9, 11]]] },
    { document: 'S18', schoolId: 'sanskriti', campusId: 'sample-campus', period: { from: '2025-04-01', through: '2026-03-31', sample: true }, issued: '2026-01-18', file: 'January18.pdf', digest: null, clauses: [
      ['S18-lessons', 'lessons', '2026-01-19', '2026-01-22', [1, 2, 3, 4, 5, 6, 7, 8, 9, 11]], ['S18-exam', 'exam', '2026-01-19', '2026-01-22', [8]]] },
    { document: 'S20', schoolId: 'sanskriti', campusId: 'sample-campus', period: { from: '2025-04-01', through: '2026-03-31', sample: true }, issued: '2026-01-20', file: 'JAN 20_School _Offline Class Advisory.pdf', digest: null, clauses: [
      ['S20-junior', 'lessons', '2026-01-21', '2026-01-22', [1, 2, 3, 4, 5]], ['S20-request', 'request', '2026-01-21', '2026-01-22', [1, 2, 3, 4, 5]],
      ['S20-senior', 'lessons', '2026-01-21', '2026-01-22', [6, 7, 8, 9, 11]], ['S20-exam', 'exam', '2026-01-21', '2026-01-22', [8]],
      ['S20-transport', 'transport', '2026-01-21', '2026-01-22', [1, 2, 3, 4, 5, 6, 7, 8, 9, 11]]] },
  ],
};

// Road advisories for the trip (#66), SAMPLE until #68 verifies a road source: the v2 plan
// contract's shape (contracts/v2 in #100), matching the sample road closure above.
export const sampleTravel = {
  status: 'PARTIAL', showTravel: true, unavailable: [],
  items: [{
    issuer: 'trafficPolice', kind: 'TRAFFIC', direction: 'TO_SCHOOL', road: 'School Road', reference: 'SAMPLE-1', sample: true,
    headline: 'A road near the school is closed for repairs. Follow the signed diversion.',
    issuedAt: '2026-01-21T07:30:00+05:30', verifiedAt: '2026-01-21T07:32:00+05:30',
    refreshBy: '2026-01-21T09:30:00+05:30', expiresAt: '2026-01-21T12:00:00+05:30',
  }],
};
