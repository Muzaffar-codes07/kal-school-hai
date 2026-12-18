// Every sentence a parent reads on the plan screen. B reviews wording here.
// Keep the codes in step with contracts/responses. view.js fills in {name}, {date},
// {to}, {kind}, {time}, {asOf}, {revision}, {status}, {host} and {value}.

export const actions = {
  GO_FOR_CLASS: { stamp: 'Goes in', tone: 'go' },
  GO_FOR_TEST: { stamp: 'Goes in for the test', tone: 'test' },
  HYBRID: { stamp: 'Hybrid day', tone: 'hybrid' },
  CHECK_TIMETABLE: {
    stamp: 'Check timetable',
    tone: 'check',
    next: 'Check the class timetable to see if {name} sits this test.',
  },
  // Code name from the backend design; to be confirmed with Vedanshu (A).
  CHECK_SCHOOL: {
    stamp: 'Check with school',
    tone: 'check',
    next: 'The notices disagree about {name}. Check with the school before deciding.',
  },
  fallback: { stamp: 'See details', tone: 'check' },
};

export const reasons = {
  ON_SITE_LESSONS: 'Lessons for this class are back on campus.',
  // The notices only say "hybrid mode"; they never say "online where available" (B, #5).
  ONLINE_WHERE_AVAILABLE: 'Lessons are in hybrid mode.',
  TEST_REQUIRES_CAMPUS: 'The test has to be taken in person.',
  TEST_MEMBERSHIP_UNKNOWN: 'The notice does not say whether {name} sits this test.',
  fallback: 'Read the details below.',
};

export const labels = {
  lessons: 'Lessons',
  exam: 'Test',
  transport: 'Bus',
  request: 'School asks',
  onlineAttendance: 'If online',
  restriction: 'Rule',
};

export const values = {
  lessons: { IN_PERSON: 'On campus', HYBRID: 'Hybrid mode. The notice doesn’t say who attends on which day.' },
  transport: { REGULAR: 'Buses run at regular timings' },
  request: { PREFER_CAMPUS: 'The school requests parents of junior classes to send their children. This is a request, not a rule.' },
  onlineAttendance: { CAMERA_EACH_LESSON: 'Keep the camera on in every lesson.' },
  restriction: {},
};

export const examKinds = { UNIT: 'Unit test', fallback: 'Test' };

export const exam = {
  // S20 point 3 says "Middle and Senior classes" and never names a class (B, #5).
  moved: '{kind} for Middle and Senior classes moved to {to}. Check that this includes {name}’s class.',
  pending: '{kind} will be held right after in-person classes resume. No date given yet.',
  was: 'Was {date}',
  inPerson: '{kind} on {date}, in person',
  inPersonMaybe: 'Tests on {date} are in person. Check if {name} has one',
  none: 'No test for {name} that day',
  noneNote: 'From the details you entered',
  noUpdate: 'No update in the notices',
};

export const unknown = 'Not stated in the notices';
// A fact in state CONFLICT: the notices said something, but they disagree.
export const conflict = 'The notices disagree. Check with the school.';
export const conflictNote = 'Tap Why? to open each notice.';
export const unlisted = 'The notice says: {value}'; // safety net for a code with no wording yet
export const noPickupTime = 'No exact pickup time in the notice';
export const pickupAt = 'Pickup at {time}';
export const classLabel = 'Class {grade}';

export const header = {
  checking: 'Checking the latest notices…',
  basis: 'Based on notices up to {asOf} · plan revision {revision}',
  checked: 'Checked at {time}',
};

export const errors = {
  offline: {
    title: 'Can’t reach the plan service',
    detail: 'Check your connection and try again, or read the official notice.',
  },
  unavailable: {
    title: 'Can’t confirm the latest plan',
    detail: 'Unable to verify the latest plan. Retry or consult the official notice.',
  },
  unsupported: {
    title: 'Day not covered',
    detail: 'This replay covers Wednesday, 21 January 2026 only.',
  },
  unreadable: {
    title: 'Unexpected answer',
    detail: 'The plan service sent an answer this page can’t read. Try again shortly.',
  },
  notConfigured: {
    title: 'Plan service not set',
    detail: 'This page has no plan service address yet.',
  },
  other: {
    title: 'Something went wrong',
    detail: 'The plan service replied with error {status}. Try again shortly.',
  },
};

export const changes = {
  heading: 'What changed',
  since: 'Since plan revision {revision}',
  summary: 'Updates for {names} since plan revision {revision}',
  plan: 'Plan',
  was: 'Was: {from}',
  notShown: 'Not mentioned',
  // A higher revision is a newer plan, not necessarily a newer notice (an older notice can arrive last).
  nothing: 'A newer plan was checked. Nothing changes for {names}.',
  updated: 'Updated',
};

export const evidence = {
  heading: 'Why?',
  notice: 'School notice of {date}',
  where: 'Page {page} · {anchor}',
  summaryLabel: 'In short',
  open: 'Open the original notice (PDF)',
  paraphrase: 'Summaries are paraphrased. The original notice is what counts.',
  loading: 'Loading the source…',
  failed: 'Could not load this source.',
};

export const ui = {
  why: 'Why?',
  retry: 'Try again',
  reload: 'Reload',
  official: 'School website',
  service: 'Plan service: {host}',
  requestId: 'Request ID {id}',
  refreshFailed: 'Could not check for updates. Showing the plan checked at {time}.',
  olderPlan: 'The plan service sent an older plan (revision {older}). Still showing revision {shown}. If the plan was reset, reload the page.',
};
