// Kal School Hai? · School day widget for the iPhone Home Screen, in the Scriptable app.
// A historical replay of 21 Jan 2026 for a fictional family: the same rows the web widget
// (web/?view=widget, names on) shows at each time of the replay day, recorded from the preview.
// It reads no real child's data and sends nothing.
//
// Set up: paste this into a new script in Scriptable, add a Scriptable widget to the Home Screen,
// then touch and hold it > Edit Widget > Script: this one. Parameter (optional) pins a replay time
// for recording: morning, school, dismissal, evening, or a time such as 07:35. Empty follows the
// clock in India. Tapping a child opens that child's page in the app at the same replay time.

// The parent screen to open. The preview on the laptop (same network) keeps the replay time;
// the hosted site always follows the real clock.
const APP_URL = 'https://main.d2m1475z9zuogj.amplifyapp.com/';
const DAY = '2026-01-21';
const PINS = { morning: '07:35', school: '09:00', dismissal: '14:50', evening: '19:00' };
const STATES = [{"from": "00:00","date": "Wed, 21 Jan","basis": "Replay · {time} · From notices up to Tue, 20 Jan","kids": [{"href": "#child-K","initial": "K","name": "Kabir","stamp": "Goes in","open": false,"line": "Lessons for this class are back on campus.","note": "Unit test moved to Thu, 22 Jan","sample": false},{"href": "#child-M","initial": "M","name": "Mira","stamp": "Hybrid day","open": false,"line": "Lessons are in hybrid mode.","note": null,"sample": false}]},{"from": "06:00","date": "Wed, 21 Jan","basis": "Replay · {time} · From notices up to Tue, 20 Jan","kids": [{"href": "#child-K","initial": "K","name": "Kabir","stamp": "Goes in","open": false,"line": "Lessons for this class are back on campus.","note": "Cold wave · Warm layers for the trip and the school day","sample": true},{"href": "#child-M","initial": "M","name": "Mira","stamp": "Hybrid day","open": false,"line": "Lessons are in hybrid mode.","note": "Cold wave · Warm layers for the trip and the school day","sample": true}]},{"from": "07:10","date": "Wed, 21 Jan","basis": "Replay · {time} · From notices up to Tue, 20 Jan","kids": [{"href": "#child-K","initial": "K","name": "Kabir","stamp": "Goes in","open": false,"line": "Lessons for this class are back on campus.","note": "Dense fog · Allow extra time for the trip","sample": true},{"href": "#child-M","initial": "M","name": "Mira","stamp": "Hybrid day","open": false,"line": "Lessons are in hybrid mode.","note": "Dense fog · Allow extra time for the trip","sample": true}]},{"from": "07:30","date": "Wed, 21 Jan","basis": "Replay · {time} · From notices up to Tue, 20 Jan","kids": [{"href": "#child-K","initial": "K","name": "Kabir","stamp": "Goes in","open": false,"line": "Lessons for this class are back on campus.","note": "Road closed near school · Check another way before you leave","sample": true},{"href": "#child-M","initial": "M","name": "Mira","stamp": "Bus delayed · 15 min","open": false,"line": "Bus reported delayed by 15 minutes · 7:30 am, school bus app (sample)","note": "Check with the transport desk","sample": true}]},{"from": "07:50","date": "Wed, 21 Jan","basis": "Replay · {time} · From notices up to Tue, 20 Jan","kids": [{"href": "#child-K","initial": "K","name": "Kabir","stamp": "Attendance pending","open": true,"line": "Attendance pending · no confirmation","note": "Unit test moved to Thu, 22 Jan","sample": false},{"href": "#child-M","initial": "M","name": "Mira","stamp": "Bus delayed · 15 min","open": false,"line": "Bus reported delayed by 15 minutes · 7:30 am, school bus app (sample)","note": "Check with the transport desk","sample": true}]},{"from": "07:55","date": "Wed, 21 Jan","basis": "Replay · {time} · From notices up to Tue, 20 Jan","kids": [{"href": "#child-K","initial": "K","name": "Kabir","stamp": "Present","open": false,"line": "Reported at school · 7:52 am, school gate register (sample)","note": "Unit test moved to Thu, 22 Jan","sample": false},{"href": "#child-M","initial": "M","name": "Mira","stamp": "Bus delayed · 15 min","open": false,"line": "Bus reported delayed by 15 minutes · 7:30 am, school bus app (sample)","note": "Check with the transport desk","sample": true}]},{"from": "08:10","date": "Wed, 21 Jan","basis": "Replay · {time} · From notices up to Tue, 20 Jan","kids": [{"href": "#child-K","initial": "K","name": "Kabir","stamp": "Present","open": false,"line": "Reported at school · 7:52 am, school gate register (sample)","note": "Unit test moved to Thu, 22 Jan","sample": false},{"href": "#child-M","initial": "M","name": "Mira","stamp": "Present","open": false,"line": "Reported at school · 8:10 am, school gate register (sample)","note": null,"sample": false}]},{"from": "13:30","date": "Wed, 21 Jan","basis": "Replay · {time} · From notices up to Tue, 20 Jan","kids": [{"href": "#child-K","initial": "K","name": "Kabir","stamp": "Present","open": false,"line": "Reported at school · 7:52 am, school gate register (sample)","note": "Unit test moved to Thu, 22 Jan","sample": false},{"href": "#child-M","initial": "M","name": "Mira","stamp": "End unconfirmed","open": true,"line": "Dismissal unconfirmed","note": null,"sample": false}]},{"from": "13:35","date": "Wed, 21 Jan","basis": "Replay · {time} · From notices up to Tue, 20 Jan","kids": [{"href": "#child-K","initial": "K","name": "Kabir","stamp": "Present","open": false,"line": "Reported at school · 7:52 am, school gate register (sample)","note": "Unit test moved to Thu, 22 Jan","sample": false},{"href": "#child-M","initial": "M","name": "Mira","stamp": "School ended","open": false,"line": "Dismissal confirmed · 1:35 pm, school office (sample)","note": null,"sample": false}]},{"from": "14:40","date": "Wed, 21 Jan","basis": "Replay · {time} · From notices up to Tue, 20 Jan","kids": [{"href": "#child-K","initial": "K","name": "Kabir","stamp": "End unconfirmed","open": true,"line": "Dismissal unconfirmed","note": "Unit test moved to Thu, 22 Jan","sample": false},{"href": "#child-M","initial": "M","name": "Mira","stamp": "School ended","open": false,"line": "Dismissal confirmed · 1:35 pm, school office (sample)","note": null,"sample": false}]},{"from": "14:45","date": "Wed, 21 Jan","basis": "Replay · {time} · From notices up to Tue, 20 Jan","kids": [{"href": "#child-K","initial": "K","name": "Kabir","stamp": "School ended","open": false,"line": "Dismissal confirmed · 2:45 pm, school office (sample)","note": "Unit test moved to Thu, 22 Jan","sample": false},{"href": "#child-M","initial": "M","name": "Mira","stamp": "School ended","open": false,"line": "Dismissal confirmed · 1:35 pm, school office (sample)","note": null,"sample": false}]},{"from": "18:00","date": "Wed, 21 Jan","basis": "Replay · {time} · From notices up to Tue, 20 Jan","kids": [{"href": "#child-K","initial": "K","name": "Kabir","stamp": "Tomorrow","open": true,"line": "On campus lessons · check the timetable","note": "Unit test moved to Thu, 22 Jan","sample": false},{"href": "#child-M","initial": "M","name": "Mira","stamp": "Tomorrow","open": true,"line": "Hybrid lessons · check the timetable","note": null,"sample": false}]}];
const C = {"ground": "#CDEED5", "dot": "#121212", "dotInk": "#FFFFFF", "ink": "#121212", "card": "#F1FAF3", "hue": {"K": "#E9D6FB", "M": "#FBE8A6"}, "stamp": "#121212", "stampInk": "#FFFFFF", "line": "#3E3E3E"};

const color = c => (typeof c === 'string' ? new Color(c) : Color.dynamic(new Color(c.light), new Color(c.dark)));
const minutes = hhmm => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const hhmm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// Which replay time to show: the pinned one, or now on the school's clock (IST, UTC+5:30).
const param = String(args.widgetParameter ?? '').trim().toLowerCase();
const pinned = PINS[param] ?? (/^([01]\d|2[0-3]):[0-5]\d$/.test(param) ? param : null);
const ist = new Date(Date.now() + 330 * 60000);
const nowMin = pinned ? minutes(pinned) : ist.getUTCHours() * 60 + ist.getUTCMinutes();
const index = STATES.reduce((at, s, i) => (minutes(s.from) <= nowMin ? i : at), 0);
const state = STATES[index];
const link = hash => `${APP_URL}?now=${DAY}T${hhmm(nowMin)}${hash}`;
// A status read from a simulated report (gate register, bus app, school office) carries Sample
// beside it, as on the family card; a simulated note carries its own.
const simulated = kid => /\(sample\)/i.test(kid.line ?? '');

const family = config.widgetFamily ?? 'medium';
const w = new ListWidget();
w.url = link('#family');
// Live: come back at the next change of the replay day. Pinned: nothing changes.
if (!pinned) {
  const next = STATES[index + 1] ? minutes(STATES[index + 1].from) : 24 * 60;
  w.refreshAfterDate = new Date(Date.now() + Math.max(1, next - nowMin) * 60000);
}

const text = (stack, value, size, weight, ink, lines = 1) => {
  const t = stack.addText(value);
  t.font = Font[`${weight}RoundedSystemFont`](size);
  if (ink) t.textColor = color(ink);
  t.lineLimit = lines;
  return t;
};

if (family.startsWith('accessory')) {
  // Lock Screen: one line per child, in the system's own ink.
  if (family === 'accessoryInline') w.addText(state.kids.map(k => `${k.name}: ${k.stamp}`).join(' · '));
  else for (const kid of state.kids) {
    text(w, `${kid.name} · ${kid.stamp}${simulated(kid) ? ' (sample)' : ''}`, 13, 'semibold', null).minimumScaleFactor = 0.75;
  }
} else {
  const big = family === 'large' || family === 'extraLarge';
  const small = family === 'small';
  w.backgroundColor = color(C.ground);
  w.setPadding(12, 14, 12, 14);

  // Head: the day icon, "School day" and the replay date.
  const head = w.addStack();
  head.centerAlignContent();
  head.spacing = 6;
  const dot = head.addStack();
  dot.size = new Size(20, 20);
  dot.cornerRadius = 10;
  dot.backgroundColor = color(C.dot);
  dot.centerAlignContent();
  const cal = dot.addImage(SFSymbol.named('calendar').image);
  cal.imageSize = new Size(11, 11);
  cal.tintColor = color(C.dotInk);
  text(head, small ? 'Replay' : 'School day', small ? 12 : 14, 'semibold', C.ink);
  head.addSpacer();
  text(head, small ? state.date.replace(/^\w+,\s*/, '') : state.date, small ? 12 : 14, 'semibold', C.ink);
  w.addSpacer(big ? 12 : 8);

  const sampleChip = (row, size) => {
    const chip = row.addStack();
    chip.size = new Size(size * 4 + 8, size + 6); // fixed, so a long note never squeezes it
    chip.centerAlignContent();
    chip.cornerRadius = 7;
    chip.borderWidth = 1;
    chip.borderColor = color(C.ink);
    text(chip, 'Sample', size, 'medium', C.ink);
  };

  state.kids.forEach((kid, i) => {
    if (i) w.addSpacer(small ? 5 : 6);
    const card = w.addStack();
    card.layoutHorizontally();
    card.centerAlignContent();
    card.spacing = small ? 6 : 10;
    card.cornerRadius = small ? 12 : 14;
    card.backgroundColor = color(C.card);
    card.setPadding(6, small ? 6 : 10, 6, small ? 6 : 10);
    card.url = link(kid.href ?? '#family');

    const size = small ? 22 : 28;
    const avatar = card.addStack();
    avatar.size = new Size(size, size);
    avatar.cornerRadius = size / 2;
    avatar.backgroundColor = color(C.hue[kid.initial] ?? C.hue.K);
    avatar.centerAlignContent();
    text(avatar, kid.initial, Math.round(size * 0.45), 'semibold', C.ink);

    const body = card.addStack();
    body.layoutVertically();
    body.spacing = small ? 1 : 2;
    const top = body.addStack();
    top.centerAlignContent();
    top.spacing = 5;
    text(top, kid.name, small ? 13 : 15, 'semibold', C.ink);
    if (!small) {
      // The status stamp: filled when known, outlined while it waits for a report.
      const pill = top.addStack();
      pill.setPadding(1, 7, 1, 7);
      pill.cornerRadius = 9;
      if (kid.open) { pill.borderWidth = 1; pill.borderColor = color(C.ink); } else pill.backgroundColor = color(C.stamp);
      text(pill, kid.stamp, 11, 'semibold', kid.open ? C.ink : C.stampInk);
    }
    if (simulated(kid)) sampleChip(top, small ? 8 : 9);
    top.addSpacer();

    if (small) {
      text(body, kid.stamp.split(' · ')[0], 12, 'medium', C.line).minimumScaleFactor = 0.7;
      return;
    }
    // Medium: one line, the note when there is one (what to do), else the status line. Large: both.
    if (big || !kid.note) text(body, kid.line ?? '', 12, 'regular', C.line, big ? 2 : 1).minimumScaleFactor = 0.9;
    if (kid.note) {
      const note = body.addStack();
      note.centerAlignContent();
      note.spacing = 5;
      if (kid.sample && !simulated(kid)) sampleChip(note, 9);
      text(note, kid.note, 12, 'semibold', C.ink, big ? 2 : 1).minimumScaleFactor = 0.85;
    }
  });

  if (big) {
    w.addSpacer();
    text(w, state.basis.replace('{time}', hhmm(nowMin)), 11, 'regular', C.line, 2);
  }
}

if (config.runsInWidget) Script.setWidget(w);
else await w[`present${family[0].toUpperCase()}${family.slice(1)}`]();
Script.complete();
