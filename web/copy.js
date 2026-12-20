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
  // Used both when notices disagree and when there is no reliable evidence (contracts/v1.md).
  // Each fact line says which, so this stays neutral (D, #5).
  CHECK_SCHOOL: {
    stamp: 'Check with school',
    tone: 'check',
    next: 'The notices don’t settle this for {name}. Check with the school before deciding.',
  },
  fallback: { stamp: 'See details', tone: 'check' },
};

export const reasons = {
  ON_SITE_LESSONS_AND_MOVED_TEST: 'Lessons are on campus. The rescheduled test is on this day. Check that it includes {name}’s class.',
  MOVED_TEST_TODAY: 'The rescheduled test is on this day. Check the timetable for the time and venue.',
  ON_SITE_LESSONS: 'Lessons for this class are back on campus.',
  // The notices only say "hybrid mode"; they never say "online where available" (B, #5).
  ONLINE_WHERE_AVAILABLE: 'Lessons are in hybrid mode.',
  TEST_REQUIRES_CAMPUS: 'The test has to be taken in person.',
  TEST_MEMBERSHIP_UNKNOWN: 'The notice does not say whether {name} sits this test.',
  // lessonScheduled UNKNOWN comes from the details the parent entered, not from a notice.
  LESSON_MEMBERSHIP_UNKNOWN: 'The details you entered don’t say whether {name} has lessons that day.',
  CONFLICTING_INSTRUCTIONS: 'The notices give different instructions for this day.',
  NO_CONFIRMED_PLAN: 'The notices don’t confirm a plan for {name} on this day.',
  fallback: 'Read the details below.',
};

// A next step that depends on the reason rather than the action. CHECK_TIMETABLE's own
// next step is about a test, so an unknown lesson day needs its own.
export const nextByReason = {
  LESSON_MEMBERSHIP_UNKNOWN: 'Check the class timetable to see if {name} has lessons that day.',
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
  transport: { REGULAR: 'Buses run at regular timings', SUSPENDED: 'Buses are not running' },
  request: { PREFER_CAMPUS: 'The school requests parents of junior classes to send their children. This is a request, not a rule.' },
  onlineAttendance: { CAMERA_EACH_LESSON: 'Keep the camera on in every lesson.' },
  restriction: { CAMPUS_CLOSED: 'The campus is closed' },
};

// A caution under a value, where the notice is vaguer than the line suggests (B, #7).
// Cautions also stay in the "What changed" summary.
// The closing sentence of a value that a parent must not miss: shown on its own line.
// Display only. It must be the exact end of the value above, so the words never change.
export const valueStress = {
  request: { PREFER_CAMPUS: 'This is a request, not a rule.' },
};

export const valueCautions = {
  request: { PREFER_CAMPUS: 'The notice doesn’t list which classes. Check that this includes {name}’s class.' },
};

export const examKinds = { UNIT: 'Unit test', fallback: 'Test' };

export const exam = {
  // Date first, the class caution in a note (D, #5). S20 point 3 says "Middle and Senior
  // classes" and never names a class (B, #5); the replay's only moved test is S20's.
  moved: '{kind} moved to {to}',
  movedCaution: 'The notice says Middle and Senior classes. Check that this includes {name}’s class.',
  pending: '{kind} will be held right after in-person classes resume. No date given yet.',
  was: 'Was {date}',
  inPerson: '{kind} on {date}, in person',
  inPersonMaybe: 'Tests on {date} are in person. Check if {name} has one',
  none: 'No test for {name} that day',
  noneNote: 'From the family’s details',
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
  basisNoDate: 'Plan revision {revision}', // asOf is null when no cited notice applies (contracts/v1.md)
  checked: 'Checked at {time}',
  checkedSame: 'Same plan · checked {time}',
  // A plan that couldn't be checked again says how old it is (#59).
  stale: 'Last checked {time} · {age}',
  age: { now: 'just now', min: '{n} min ago', hour: '{n} h ago', day: '{n} days ago' },
  today: 'Today',
  tomorrow: 'Tomorrow',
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
    detail: 'We couldn’t load the plan. Try again shortly, or read the official notice.',
  },
};

export const changes = {
  heading: 'What changed',
  // Parents don't know what a plan revision is (B, #7).
  since: 'Since the last plan you saw',
  summary: 'Updates for {names} since the last plan you saw',
  plan: 'Plan',
  was: 'Was: {from}',
  // This compares two plans, so say so rather than suggesting the notice was silent (B, #7).
  notInEarlier: 'Not in the earlier plan',
  noLonger: 'No longer in the plan',
  hint: 'Tap Why? on the cards below to see the notice.',
  // A higher revision is a newer plan, not necessarily a newer notice (an older notice can arrive last).
  nothing: 'A newer plan was checked. Nothing changes for {names}.',
  updated: 'Updated',
};

// "Before school" on a child's page (#71, #74). Lines marked Sample come from web/sample.js.
export const prepare = {
  heading: 'Before school',
  bring: 'To bring',
  bringIf: 'Only if {name} goes in.',
  bringCheck: 'Check with the school before packing.',
  mine: 'Your reminders',
  mineNote: 'Kept on this device only.',
  mineNone: 'None yet.',
  add: 'Add',
  addLabel: 'New reminder for {name}',
  remove: 'Delete reminder: {text}',
  full: 'That’s the most reminders for one child.',
  travel: 'Getting there',
  wayLabel: '{name}’s usual way to school',
  wayUnset: 'Not set',
  ways: { bus: 'School bus', drop: 'Dropped off (car or two-wheeler)', walk: 'Walks or cycles', public: 'Public transport' },
  wayNote: 'Kept on this device only. Bus news shows only if you pick the school bus.',
  bus: 'School bus',
  busUnknown: 'The notices don’t say. Ask the school office.',
  fromNotice: 'As the notice states',
  gate: 'Gate closes',
  day: 'School day',
  range: '{start} to {end}',
  ask: 'Whom to ask',
  askText: 'The school office. Its contacts are on the school’s website.',
  site: 'School website',
  sample: 'Sample',
  sampleNote: 'Lines marked Sample show how this will look. They are not from the school’s notices yet.',
};

// Where a child's school day is, on that day only (#73). Times are scheduled, never confirmed.
export const phase = {
  before: 'Before school · starts {start}',
  during: 'School day · scheduled to end {end}',
  after: 'Scheduled end {end} · time passed',
  sample: 'sample times',
};

// The compact source line under each fact on a child's page (#60).
export const sources = {
  school: 'School notice',
  line: '{date} · page {page}, {anchor}',
  open: 'Original',
  openLabel: 'Open the original school notice of {date} (PDF)',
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
  // Opened offline with a plan kept from an earlier check: shown, and flagged (#58, #71).
  staleCopy: 'Couldn’t check. This is the plan as last checked {when}, {age}. It may have changed since.',
  // Opened offline with nothing kept: every child is Unknown, never a guess (#58).
  unknownStamp: 'Unknown',
  unknownLine: 'Couldn’t check the plan, so nothing is assumed.',
  // On each child's card when the plan couldn't be checked again (#71).
  staleCard: 'Last checked {age}. It may have changed.',
  olderPlan: 'The latest check returned an older plan. Still showing the plan already on this page. Reload to check again.',
};

// v2: family page, child pages, your details. B reviews these too.
export const nav = {
  label: 'Family',
  family: 'Family',
  you: 'You',
  familyTitle: 'Your family',
};

export const widget = {
  label: 'School day',
  open: 'Open {name}’s plan',
  basis: 'From notices up to {asOf}',
  nextUp: 'the next school day’s plan isn’t available here',
  reported: '{time}, {source}',
  changed: 'Changed',
  todo: '{count} to do before school',
  // The widget's short list (#74): the parent's own reminders show as a count, never their text.
  yoursOne: 'Your reminder',
  yours: '{count} of your reminders',
  more: '+{count} more',
  sample: 'Sample',
  list: 'Before school for {name}',
  was: '{to} Was: {from}',
  staleLink: 'That link was for {link}. This is the plan for {day}.',
};

export const tasks = {
  heading: 'To do and alerts',
  alert: 'Alert',
  todo: 'To do',
  check: 'Next step',
  none: 'Nothing to do or check for this day.',
};

export const bell = {
  label: 'Notifications',
  unread: 'Notifications, {count} new',
  heading: 'Notifications',
  none: 'Nothing new since you last looked.',
  change: 'Changed',
  alert: 'Alert',
};

// Device alerts are opt-in and only fire when a check finds a newer plan.
export const alerts = {
  title: 'Kal School Hai? · replay',
  body: 'The replay plan for {day} changed for {names}. Open to see what changed.',
  bodyPrivate: 'The replay plan for {day} changed. Open to see what changed.',
  heading: 'Alerts on this device',
  explain: 'Get an alert when a check finds a newer plan. This is a replay of January 2026, so alerts are about the replay.',
  turnOn: 'Turn on alerts',
  turnOff: 'Turn off alerts',
  on: 'Alerts are on.',
  off: 'Alerts are off.',
  blocked: 'Alerts are blocked in this browser’s settings.',
  unsupported: 'This browser can’t show alerts.',
};

// Setting up your own family on this device (#61). Nicknames never leave the device.
export const setup = {
  heading: 'Your family',
  replay: 'This is the fictional replay family.',
  own: 'This is the family you set up on this device.',
  edit: 'Edit family',
  useReplay: 'Use the replay family',
  child: 'Child {n}',
  name: 'Nickname',
  nameHint: 'Stays on this device. It is never sent.',
  grade: 'Class',
  chooseGrade: 'Choose a class',
  lessons: 'Lessons on {day}',
  test: 'Unit test',
  testDate: 'Original test date',
  testDateHint: 'The service needs this date for now. Take it from the school’s notice.',
  options: { YES: 'Yes', NO: 'No', UNKNOWN: 'Don’t know' },
  add: 'Add a child',
  remove: 'Remove {name}',
  removeUnnamed: 'Remove child {n}',
  save: 'Save',
  cancel: 'Cancel',
  invalid: 'Check each child: a nickname, a class, both answers and the original test date.',
  missing: 'Child {n} needs {fields}.',
  and: ' and ',
  fields: { name: 'a nickname', grade: 'a class', lessons: 'the lessons answer', test: 'the unit test answer', date: 'the original test date' },
  removed: '{who} removed. Press Save to keep this.',
  saved: 'Saved on this device.',
  notCoveredTitle: 'This family isn’t covered',
  notCovered: 'The replay only answers for the fictional family. Use it, or edit your family under Your details once more schools and families are supported.',
  tape: 'Historical replay · your family',
};

// What the widget page shows, and clearing this device (#76, #61).
export const privacy = {
  heading: 'What the widget shows',
  explain: 'The widget page and alerts can show on a screen others may see, so at first they show only that there is an update. You can let them show each child’s name and answer. The rest of this app always shows the details.',
  on: 'The widget shows names and answers.',
  off: 'The widget shows no names or answers.',
  show: 'Show names and answers',
  hide: 'Hide names and answers',
  update: 'Update for your family · tap to view',
  ready: 'Your family’s plan · tap to view',
  stale: 'Couldn’t check · last checked {age} · tap to open',
  closed: 'Closure notice · tap to view',
  device: 'This device',
  deviceExplain: 'Your reminders, ticks and settings are kept only in this browser.',
  clear: 'Clear this device',
  confirm: 'Yes, clear everything',
  cancel: 'Keep it',
  cleared: 'Cleared. Nothing from this app is left in this browser.',
  blocked: 'This browser blocks storage, so nothing from this app was kept.',
};

// The calendar shows only dates the plan and the notices give. The replay plans one day.
export const calendar = {
  heading: 'Calendar',
  earlier: 'Earlier week',
  later: 'Later week',
  back: 'Back to the plan day',
  range: '{from} to {to}',
  notice: 'Latest notice used for this plan',
  wasDue: 'Was due this day. Moved to {to}.',
  when: { past: 'Earlier', plan: 'Plan day', later: 'Coming up' },
  // Certainty in words, from the evidence (#58). There is no "usual timetable" line: no
  // timetable source exists yet, and a day without a notice is never shown as a school day.
  basis: { confirmed: 'Confirmed by notice', conflict: 'Notices disagree', open: 'Not settled by the notices' },
  // Says "this plan": an older notice may exist that this plan doesn't use (S18 after S20).
  empty: 'This plan has nothing dated in this week.',
  unknown: 'Unknown',
  unknownOne: 'Not covered by this plan, so nothing is assumed for this day.',
  unknownMany: 'Not covered by this plan, so nothing is assumed for these days.',
  covers: 'This replay plans {day} only. Other days show only dates the notices give.',
};

export const profile = {
  heading: 'Your details',
  intro: 'The plan is worked out from these details. The family is fictional, for the replay.',
  introOwn: 'The plan is worked out from these details, which you set up on this device.',
  school: 'School',
  lessons: 'Lessons on {day}',
  test: '{kind} on {date}',
  answers: { YES: 'Yes', NO: 'No', UNKNOWN: 'Not sure' },
};

// Write to school (#69, #64). Nothing is sent from the app; the parent's own app sends it.
// Hindi wording needs a native speaker's review (#60) before anyone relies on it.
// Area heads-ups (#67, #70, #66), sample until #68. Each topic is a fixed code: an item is
// never free text. campus: only fits a day a child goes in. conflict: an order that can
// disagree with the school's answer, so it always shows and can't be hidden.
export { forward } from './copy-forward.js';
export { final } from './copy-final.js';
export { travel } from './copy-travel.js';

export const advice = {
  heading: 'Area heads-ups',
  note: 'Not from the school, and they never change its answer. Each says who issued it and until when.',
  sample: 'Sample',
  sampleNote: 'Sample alerts with generic sources, to show how real ones will look. Not real alerts.',
  source: '{issuer}, {time}',
  until: 'until {time}',
  hide: 'Hide for the rest of the day',
  hideLabel: 'Hide “{title}” for the rest of the day',
  hiddenOne: '1 heads-up hidden for the rest of the day.',
  hiddenMany: '{n} heads-ups hidden for the rest of the day.',
  showHidden: 'Show again',
  more: 'Show {n} more',
  and: ' and ',
  conflictLabel: 'Differs from the school',
  conflict: 'The school’s answer for {names} says otherwise. Check both sources before you go.',
  checkSchool: 'Not from your school. Check with the school.',
  badges: { official: 'Official', news: 'News, not from your school' },
  scopes: { city: 'Whole city', district: 'This district', area: 'Near the school' },
  open: 'Open the source',
  failed: 'Couldn’t check {names}. Nothing is assumed from it.',
  delay: 'Delays of about {n} min reported.',
  issuers: { weatherService: 'weather service', trafficPolice: 'traffic police', districtAdmin: 'district administration', airBoard: 'air quality board', cityNews: 'city news desk' },
  topics: {
    fog: { title: 'Dense fog warning', action: 'Allow extra time for the trip.', campus: true },
    cold: { title: 'Cold wave warning', action: 'Warm layers for the trip and the school day.', campus: true },
    rain: { title: 'Rain expected', action: 'Carry an umbrella or a raincoat.', campus: true },
    air: { title: 'Poor air quality advisory', action: 'Follow the advisory’s guidance for children outdoors.', mask: 'The advisory asks for a mask outdoors.', campus: true },
    roadClosed: { title: 'Road closed near the school', action: 'Check another way before you leave.', campus: true },
    schoolsClosed: { title: 'Order: schools in the area closed', conflict: true },
  },
};

export const drafts = {
  heading: 'Write to school',
  summary: 'Late, leave or question draft',
  intro: 'A draft for {name}’s class teacher. Nothing is sent from here: your own mail or chat app sends it, after you check the recipient.',
  kindLabel: 'Draft',
  late: 'Late',
  leave: 'Leave / absent',
  ask: 'Question',
  langLabel: 'Language',
  english: 'English',
  hindi: 'हिंदी',
  time: 'Arriving at about (optional)',
  reason: 'Reason (optional)',
  reasonHint: 'Only what you want the school to know. Nothing about health is added for you.',
  preview: 'Your draft. You can edit it.',
  notApproval: 'Sending this asks the school. It doesn’t mean they have agreed.',
  share: 'Share to mail or chat',
  copy: 'Copy',
  clear: 'Clear',
  shared: 'Handed to your app. It isn’t sent until you press send there. Nothing is kept here.',
  copied: 'Copied. Paste it into your mail app, check the recipient, then send. Nothing is kept here.',
  cleared: 'Cleared.',
  failed: 'Couldn’t hand it over. Select the text and copy it yourself.',
  speak: 'Speak the reason',
  stop: 'Stop',
  listening: 'Listening. Speak, then tap Stop.',
  voiceNote: 'Your browser may send your voice to its provider (for example Google or Apple) to turn it into text, and we can’t say how long they keep it. For health or other private reasons, type instead.',
  voiceOk: 'Use voice',
  voiceNo: 'Type instead',
  voiceFailed: 'Couldn’t use the microphone. You can type instead.',
  // Reasons the app already knows (plan facts, area alerts): offered, never added on their own.
  suggestHeading: 'Reasons the app knows about',
  suggestHint: 'Tap one to add it. You can still edit it.',
  added: 'Reason added. You can edit it.',
  stale: 'You edited this draft by hand, so it wasn’t rewritten for your new choice. Start again to write it for this choice (your edits will go), or switch back.',
  rebuild: 'Start again with this choice',
  rebuilt: 'Draft written again for your choice. You can edit it.',
  closedNote: 'The notice says the campus is closed on this day, so you may not need to write.',
  sample: 'Sample',
  markHint: 'Goes at the top when you copy or share. To write without the sample, press Clear.',
  noRoom: 'There’s no room for this reason. Shorten yours first.',
  reasons: {
    en: {
      busesSuspended: 'School buses are not running on this day',
      // The notice says hybrid, never who comes in on which day, so the letter asks (B).
      hybrid: 'Lessons are in hybrid mode on this day',
      askMode: 'Please tell us whether {name} should come to school or join online',
      fog: 'There is a dense fog warning for the area',
      roadClosed: 'A road on our usual route is closed',
      school: 'school notice, {date}',
      // Area alerts are samples until #68. The words say so, because they leave the app in a letter
      // and the Sample chip doesn't (B). Drop 'sample alert' only when a real feed supplies them.
      area: 'sample alert: {issuer}, {time}',
      issuers: { weatherService: 'weather service', trafficPolice: 'traffic police' },
      withSource: '{reason} ({source})',
    },
    hi: {
      busesSuspended: 'इस दिन स्कूल बसें नहीं चल रही हैं',
      // Nothing here may depend on whether the child is a boy or a girl: the app never asks (B).
      hybrid: 'इस दिन कक्षाएँ हाइब्रिड मोड में हैं',
      askMode: 'कृपया बताएँ कि {name} को विद्यालय आना है या ऑनलाइन जुड़ना है',
      fog: 'क्षेत्र में घने कोहरे की चेतावनी है',
      roadClosed: 'हमारे रोज़ के रास्ते की एक सड़क बंद है',
      school: 'विद्यालय की सूचना, {date}',
      area: 'नमूना सूचना: {issuer}, {time}',
      // Not 'मौसम विभाग': readers take that as the real IMD, and these issuers are generic (B).
      issuers: { weatherService: 'मौसम सेवा', trafficPolice: 'यातायात पुलिस' },
      withSource: '{reason} ({source})',
    },
  },
  templates: {
    en: {
      sampleMark: 'SAMPLE: this letter uses a made-up alert. Don’t send it to a school.',
      subjectLabel: 'Subject:',
      grade: 'Class {grade}',
      time: ', at about {time}',
      greet: 'Dear Class Teacher,',
      reason: 'Reason: {reason}',
      thanks: 'Thank you,',
      sign: 'Parent of {name}',
      late: { subject: '{name} ({grade}) will be late on {date}', line: '{name} of {grade} will reach school late on {date}{time}.' },
      leave: { subject: 'Leave request for {name} ({grade}) on {date}', line: 'Please grant leave to {name} of {grade} on {date}.' },
      // A hybrid day is a question, not a request for leave (B). Its words follow without "Reason:".
      ask: { subject: 'Question about attendance for {name} ({grade}) on {date}', line: 'We have a question about attendance for {name} of {grade} on {date}.' },
    },
    hi: {
      sampleMark: 'नमूना: इस पत्र में दी गई चेतावनी असली नहीं है। इसे स्कूल को न भेजें।',
      subjectLabel: 'विषय:',
      grade: 'कक्षा {grade}',
      time: ' पहुँचने का अनुमानित समय: {time}।',
      // Parts of the day, so a letter says सुबह 8:30 बजे and not 8:30 am.
      clock: { morning: 'सुबह {time} बजे', noon: 'दोपहर {time} बजे', evening: 'शाम {time} बजे', night: 'रात {time} बजे' },
      greet: 'आदरणीय कक्षा अध्यापक/अध्यापिका जी,',
      reason: 'कारण: {reason}',
      thanks: 'धन्यवाद,',
      sign: '{name} के अभिभावक',
      late: { subject: '{date} को {name} ({grade}) के देर से पहुँचने की सूचना', line: '{date} को {name} ({grade}) के विद्यालय पहुँचने में देरी होगी।{time}' },
      leave: { subject: '{name} ({grade}) के लिए {date} के अवकाश का अनुरोध', line: 'कृपया {name} ({grade}) को {date} के लिए अवकाश प्रदान करें।' },
      ask: { subject: '{date} को {name} ({grade}) की उपस्थिति के संबंध में', line: 'हमें {date} को {name} ({grade}) की उपस्थिति व्यवस्था के बारे में आपसे पुष्टि करनी है।' },
    },
  },
};
