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
export const sampleFeeds = [
  { source: 'districtAdmin', fetchedAt: '07:35', items: [] },
  { source: 'cityNews', fetchedAt: '07:40', items: [{ id: 'n1', headline: 'Fog slows morning traffic on main roads', at: '07:20', scope: 'city' }] },
];
