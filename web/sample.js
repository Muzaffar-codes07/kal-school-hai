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
// reason: a key of copy.drafts.reasons. kind: the draft it suggests (late or leave).
export const sampleAdvice = [
  { id: 'fog', reason: 'fog', issuer: 'weatherService', at: '07:10', kind: 'late' },
  { id: 'road', reason: 'roadClosed', issuer: 'trafficPolice', at: '07:30', kind: 'late' },
];
