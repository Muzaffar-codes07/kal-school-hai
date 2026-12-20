// Pure functions that turn API replies into what the parent reads. No DOM here,
// so `npm test` can check every sample reply in Node.
import * as copy from './copy.js';

// What the school asks sits next to the lessons line: both are about whether a child goes in.
export const FACTS = ['lessons', 'request', 'exam', 'transport', 'onlineAttendance', 'restriction'];
// Always shown, even when unknown. The others appear only when a notice says something.
const CORE = new Set(['lessons', 'exam', 'transport']);
const UNKNOWN = Object.freeze({ state: 'UNKNOWN', value: null, evidence: [] });
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export class ApiError extends Error {
  constructor(status, body = null) {
    super(`API error ${status}`);
    this.status = status;
    this.body = body;
  }
}

export const fill = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ''));

// API dates are school-local calendar dates, so format them in UTC to avoid shifting the day.
export function formatDate(iso, style = 'long') {
  const match = ISO_DATE.exec(iso ?? '');
  if (!match) return iso ?? '';
  const date = new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
  const options = style === 'short'
    ? { weekday: 'short', day: 'numeric', month: 'short' }
    : { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
  const text = new Intl.DateTimeFormat('en-IN', { ...options, timeZone: 'UTC' }).format(date);
  // Short dates sit inside sentences: keep "Thu, 22 Jan" on one line on a narrow phone.
  return style === 'short' ? text.replace(/ /g, '\u00a0') : text;
}

export const classLabel = grade => fill(copy.classLabel, { grade: ROMAN[grade] ?? grade });

export function isSafeUrl(url) {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

// Reject a reply for another school, another day or a different family before showing it.
export function validatePlan(plan, request, schoolId) {
  const ok = plan && typeof plan === 'object'
    && plan.schoolId === schoolId
    && plan.day === request.day
    && Number.isInteger(plan.revision) && plan.revision >= 0
    && Array.isArray(plan.children)
    && plan.children.length === request.children.length
    && request.children.every(c => plan.children.some(p => p?.ref === c.ref && typeof p.action === 'string'));
  if (!ok) throw new ApiError('BAD_RESPONSE');
  return plan;
}

export function validateEvidence(record, clauseId) {
  const ok = record && typeof record === 'object'
    && record.clauseId === clauseId
    && typeof record.summary === 'string';
  if (!ok) throw new ApiError('BAD_RESPONSE');
  return record;
}

function normalise(fact) {
  if (!fact || typeof fact !== 'object') return UNKNOWN;
  return { ...fact, evidence: Array.isArray(fact.evidence) ? fact.evidence : [] };
}

const plainValue = (key, value, vars) => {
  const words = copy.values[key]?.[value];
  return words ? fill(words, vars) : fill(copy.unlisted, { value });
};

function examFact(fact, pupil) {
  const vars = {
    name: pupil.name,
    kind: copy.examKinds[pupil.exam?.kind] ?? copy.examKinds.fallback,
    date: formatDate(fact.originalDate ?? pupil.exam?.originalDate, 'short'),
    to: formatDate(fact.newDate, 'short'),
  };
  // "No test" comes from the parent's own details, so no notice is offered as proof.
  if (fact.applies === 'NO') {
    return { text: fill(copy.exam.none, vars), note: copy.exam.noneNote, muted: true, evidence: [] };
  }
  if (fact.state === 'CONFLICT') return conflictFact();
  if (fact.state !== 'KNOWN') return { text: fill(copy.exam.noUpdate, vars), unknown: true };
  switch (fact.value) {
    case 'MOVED':
      return {
        text: fill(copy.exam.moved, vars),
        note: fill(copy.exam.was, vars),
        strike: true,
        changed: true,
        caution: fill(copy.exam.movedCaution, vars),
      };
    case 'DATE_PENDING':
      return { text: fill(copy.exam.pending, vars), note: fill(copy.exam.was, vars), strike: true, changed: true };
    case 'IN_PERSON':
      return { text: fill(fact.applies === 'YES' ? copy.exam.inPerson : copy.exam.inPersonMaybe, vars) };
    default:
      return { text: fill(copy.unlisted, { value: fact.value }) };
  }
}

// The notices said something but disagree: never show this as "nothing was said".
// The Why? button stays, so the parent can open each notice.
const conflictFact = () => ({ text: copy.conflict, note: copy.conflictNote, conflict: true });

// Every detail shows a value or names its state in words (#71): never a blank, never a guess.
// "Not covered" is the whole family's 422 card; "stale" is the page's last-checked note.
const stateOf = words => (words.conflict ? 'disputed' : words.muted ? 'notApplicable' : words.unknown ? 'notStated' : 'value');

// A published "14:40" reads "2:40 pm"; any other wording is shown as the plan gives it.
const am = t => { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t); return m ? `${Number(m[1]) % 12 || 12}:${m[2]}\u00a0${m[1] < 12 ? 'am' : 'pm'}` : t; };
function factWords(key, fact, child, pupil) {
  if (key === 'exam') return examFact(fact, pupil);
  if (fact.state === 'CONFLICT') return conflictFact();
  if (fact.state !== 'KNOWN') return { text: copy.unknown, unknown: true };
  const text = plainValue(key, fact.value, { name: pupil.name });
  const caution = copy.valueCautions[key]?.[fact.value];
  const stress = copy.valueStress[key]?.[fact.value];
  const extra = stress && text.endsWith(stress) ? { stress } : {};
  if (caution) return { text, ...extra, caution: fill(caution, { name: pupil.name }) };
  // A pickup time only matters when buses run.
  if (key !== 'transport' || fact.value === 'SUSPENDED') return { text };
  const note = child.pickupTime ? fill(copy.pickupAt, { time: am(child.pickupTime) }) : copy.noPickupTime;
  return { text, note };
}

// pupil: one entry from family.js (name, grade and exam details the parent entered).
export function describeChild(child, pupil) {
  const name = pupil.name;
  const action = copy.actions[child.action] ?? copy.actions.fallback;
  const next = copy.nextByReason[child.reason] ?? action.next;
  const facts = [];
  for (const key of FACTS) {
    const fact = normalise(child[key]);
    if (fact.state !== 'KNOWN' && fact.state !== 'CONFLICT' && !CORE.has(key)) continue;
    const words = factWords(key, fact, child, pupil);
    facts.push({ key, label: copy.labels[key], evidence: fact.evidence, state: stateOf(words), ...words });
  }
  return {
    ref: child.ref,
    name,
    grade: classLabel(pupil.grade),
    tone: action.tone,
    stamp: action.stamp,
    reason: fill(copy.reasons[child.reason] ?? copy.reasons.fallback, { name }),
    codes: { action: child.action, reason: child.reason },
    next: next ? fill(next, { name }) : null,
    // A published closure for this child's campus (#73): no school-day phase is shown.
    closed: child.restriction?.state === 'KNOWN' && child.restriction.value === 'CAMPUS_CLOSED',
    facts,
  };
}

// Join a fact's lines into one, without doubling the full stops some lines already end with.
const sentences = parts => parts.filter(Boolean).map(s => (/[.!?]$/.test(s) ? s : `${s}.`)).join(' ');
const factLine = fact => (fact.note || fact.caution ? sentences([fact.text, fact.note, fact.caution]) : fact.text);
// The main line plus any caution: a caution must never drop out of the summary (B, #7).
export const mainLine = fact => (fact.caution ? sentences([fact.text, fact.caution]) : fact.text);

// What changed for each child between an earlier plan and a newer one, in the words the
// parent sees. Null when there is no earlier revision to compare against.
export function diffPlans(previous, plan, pupils) {
  // The earlier plan may come from browser storage: compare only a complete, readable one.
  const usable = previous && typeof previous === 'object'
    && Number.isInteger(previous.revision) && previous.revision >= 0
    && previous.revision < plan.revision
    && Array.isArray(previous.children)
    && pupils.every(p => previous.children.some(c => c?.ref === p.ref && typeof c.action === 'string'))
    && pupils.every(p => plan.children.some(c => c.ref === p.ref));
  if (!usable) return null;
  const children = [];
  for (const pupil of pupils) {
    const before = previous.children.find(c => c?.ref === pupil.ref);
    const after = plan.children.find(c => c.ref === pupil.ref);
    const was = describeChild(before, pupil);
    const now = describeChild(after, pupil);
    const items = [];
    if (was.stamp !== now.stamp) items.push({ key: 'action', label: copy.changes.plan, from: was.stamp, to: now.stamp });
    for (const fact of now.facts) {
      const old = was.facts.find(f => f.key === fact.key);
      if (old && factLine(old) === factLine(fact)) continue;
      // Show the main line; fall back to the full line when only the note differs.
      const sameText = old?.text === fact.text;
      items.push({
        key: fact.key,
        label: fact.label,
        from: old ? (sameText ? factLine(old) : old.text) : copy.changes.notInEarlier,
        to: sameText ? factLine(fact) : mainLine(fact),
        added: !old, // "from" is a placeholder, not an old line
      });
    }
    for (const old of was.facts) {
      if (!now.facts.some(f => f.key === old.key)) {
        items.push({ key: old.key, label: old.label, from: old.text, to: copy.changes.noLonger });
      }
    }
    if (items.length) children.push({ ref: pupil.ref, name: pupil.name, items });
  }
  const list = type => new Intl.ListFormat('en-IN', { type });
  const revision = previous.revision;
  return {
    fromRevision: revision,
    toRevision: plan.revision,
    since: copy.changes.since,
    summary: children.length
      ? fill(copy.changes.summary, { names: list('conjunction').format(children.map(c => c.name)) })
      : null,
    nothing: children.length ? null : fill(copy.changes.nothing, { names: list('disjunction').format(pupils.map(p => p.name)) }),
    children,
  };
}

export const describeHeader = plan => ({
  day: formatDate(plan.day),
  basis: ISO_DATE.test(plan.asOf ?? '')
    ? fill(copy.header.basis, { asOf: formatDate(plan.asOf, 'short'), revision: plan.revision })
    : fill(copy.header.basisNoDate, { revision: plan.revision }),
});

export function describeEvidence(record) {
  return {
    title: fill(copy.evidence.notice, { date: formatDate(record.issued) }),
    where: fill(copy.evidence.where, { page: record.page, anchor: record.anchor }),
    summary: record.summary,
    url: isSafeUrl(record.url) ? record.url : null,
    // The compact line under a fact (#60). Every registered source is the school's own notice
    // (contracts/v1.md), so no other kind is ever shown.
    kind: copy.sources.school,
    date: formatDate(record.issued, 'short'),
    line: fill(copy.sources.line, { date: formatDate(record.issued, 'short'), page: record.page, anchor: record.anchor }),
  };
}

export function describeError(error) {
  const status = error?.status ?? 0;
  const pick = (message, retry) => ({ ...message, retry });
  if (status === 0) return pick(copy.errors.offline, true);
  if (status === 'BAD_RESPONSE') return pick(copy.errors.unreadable, true);
  if (status === 'NOT_CONFIGURED') return pick(copy.errors.notConfigured, false);
  if (status === 422) return pick(copy.errors.unsupported, false);
  if (status === 503) return pick(copy.errors.unavailable, true);
  return { title: copy.errors.other.title, detail: fill(copy.errors.other.detail, { status }), retry: true };
}

// ---- v2: family page, child pages, your details. Still no DOM here. ----

// A child's colour says whose line it is, never what it says (#76).
export const HUES = ['lilac', 'butter', 'mint', 'sky', 'rose'];
export const hueOf = index => HUES[index % HUES.length];

// Tones that settle the day. "check" means the notices leave it open.
const SETTLED = new Set(['go', 'test', 'hybrid', 'online', 'holiday']);
export const isSettled = view => SETTLED.has(view.tone);

const names = views => new Intl.ListFormat('en-IN', { type: 'conjunction' }).format(views.map(v => v.name));

// The widget: each child's answer and the reason (#59). A published change to a child's day
// stands out on that child's row until the child's page has shown it at this revision (#75).
// seen: { [ref]: revision } of changes already shown. Only the plan's own changes count, never
// news or weather, and each keeps its caution (mainLine), so the row is never more definite than the card.
// todo: { [ref]: count } of things still to do before school (#74). Only the count shows here.
// phases: { [ref]: text } of where each child's day is, only on the day itself (#73).
// Changes waiting for each child (#75), kept until that child's page has shown them.
// marks: { [ref]: { revision, items: [{ key, label, text }] } }. A newer diff replaces a
// child's items key by key and keeps the rest, so a change nobody has opened yet stays.
export function mergeMarks(marks, diff) {
  const next = { ...(marks && typeof marks === 'object' ? marks : {}) };
  for (const child of diff?.children ?? []) {
    const kept = Array.isArray(next[child.ref]?.items) ? next[child.ref].items : [];
    const items = child.items.map(item => ({
      key: item.key,
      label: item.label,
      text: item.added ? item.to : fill(copy.widget.was, { to: item.to, from: item.from }),
    }));
    next[child.ref] = { revision: diff.toRevision, items: [...kept.filter(k => !items.some(i => i.key === k.key)), ...items] };
  }
  return next;
}

// A change the plan itself flags (a moved test) is told apart by its words, so the same
// change carried into a later revision doesn't mark the child again once it was shown.
export const changeId = (ref, fact) => `${ref}|${fact.key}|${mainLine(fact)}`;

function widgetChanges(plan, view, seen, marks) {
  const shown = seen[view.ref];
  const flagged = view.facts.filter(fact => fact.changed)
    // Older devices kept a revision number; newer ones keep the ids of the changes shown.
    .filter(fact => (Array.isArray(shown) ? !shown.includes(changeId(view.ref, fact)) : shown !== plan.revision))
    .map(fact => ({ key: fact.key, label: fact.label, text: mainLine(fact) }));
  const mark = marks[view.ref];
  const diffed = mark && mark.revision <= plan.revision && Array.isArray(mark.items) ? mark.items : [];
  return [...diffed, ...flagged.filter(f => !diffed.some(d => d.key === f.key))].map(({ label, text }) => ({ label, text }));
}

export function describeWidget(plan, views, seen = {}, todo = {}, phases = {}, marks = {}) {
  return {
    day: plan.day,
    date: formatDate(plan.day, 'short'),
    basis: ISO_DATE.test(plan.asOf ?? '')
      ? fill(copy.widget.basis, { asOf: formatDate(plan.asOf, 'short') })
      : describeHeader(plan).basis,
    children: views.map((view, i) => ({
      ref: view.ref,
      // Two children with the same nickname are told apart by their class (#76).
      name: views.filter(v => v.name === view.name).length > 1 ? `${view.name} · ${view.grade}` : view.name,
      initial: view.name.slice(0, 1).toUpperCase(),
      grade: view.grade,
      stamp: view.stamp,
      settled: isSettled(view),
      line: view.reason,
      hue: hueOf(i),
      open: fill(copy.widget.open, { name: view.name }),
      todo: todo[view.ref] ?? null, // describeWidgetTodo's short list, or null
      phase: phases[view.ref] ?? null,
      changes: widgetChanges(plan, view, seen, marks),
    })),
  };
}

// The widget page with details hidden (#76): no names, counts or answers, so nothing about a
// child shows on a screen others can see. It says only whether a change is waiting.
export function describeGenericWidget(widget, { stale = null, closed = false } = {}) {
  const update = widget.children.some(child => child.changes.length > 0 || child.state?.urgent);
  // Still said plainly in private mode (#73): it couldn't check, or a campus is closed.
  // Neither says whose.
  const line = stale ? fill(copy.privacy.stale, { age: stale })
    : closed ? copy.privacy.closed
      : update ? copy.privacy.update : copy.privacy.ready;
  return { date: widget.date, line };
}

// Everything a parent has to act on or check, for every child, in one list.
// Alerts first (a change, or notices that disagree), then things to do. A line that
// carries a caution keeps it (mainLine), so the list never reads more definite than the card.
export function describeTasks(views) {
  const alerts = [];
  const todos = [];
  views.forEach((view, i) => {
    const who = { ref: view.ref, name: view.name, hue: hueOf(i) };
    if (view.next) todos.push({ ...who, kind: 'todo', label: copy.tasks.check, text: view.next, fact: null });
    for (const fact of view.facts) {
      if (fact.changed) alerts.push({ ...who, kind: 'alert', label: fact.label, text: mainLine(fact), fact });
      else if (fact.conflict) alerts.push({ ...who, kind: 'alert', label: fact.label, text: fact.text, fact });
      else if (fact.caution) todos.push({ ...who, kind: 'todo', label: fact.label, text: mainLine(fact), fact });
    }
  });
  return [...alerts, ...todos];
}

// The bell: what changed since the plan this browser last showed, then the alerts.
export function describeNotifications(diff, tasks) {
  const items = [];
  for (const child of diff?.children ?? []) {
    for (const item of child.items) {
      items.push({ kind: 'change', ref: child.ref, name: child.name, label: item.label, text: item.to, was: fill(copy.changes.was, { from: item.from }), added: Boolean(item.added) });
    }
  }
  for (const task of tasks.filter(t => t.kind === 'alert')) {
    items.push({ kind: 'alert', ref: task.ref, name: task.name, label: task.label, text: task.text });
  }
  return { items, summary: diff?.summary ?? diff?.nothing ?? null };
}

// The device alert for a newer plan. It names the replay, so it never reads as today's news.
// It carries the plan's date, like every other surface (#59). With names hidden (#76) it
// names no child: a notification can show on a lock screen.
export const deviceAlert = (diff, day, detail = true) => (diff?.children.length
  ? {
    title: copy.alerts.title,
    body: detail
      ? fill(copy.alerts.body, { day: formatDate(day, 'short'), names: new Intl.ListFormat('en-IN', { type: 'conjunction' }).format(diff.children.map(c => c.name)) })
      : fill(copy.alerts.bodyPrivate, { day: formatDate(day, 'short') }),
  }
  : null);

// Your details: what the plan is worked out from. Read only until setup exists (#61).
// How long ago `then` was, in words (#59). Never negative.
export function ageOf(then, now = new Date()) {
  const min = Math.max(0, Math.floor((now - then) / 60000));
  if (min < 1) return copy.header.age.now;
  if (min < 60) return fill(copy.header.age.min, { n: min });
  const hours = Math.floor(min / 60);
  return hours < 24 ? fill(copy.header.age.hour, { n: hours }) : fill(copy.header.age.day, { n: Math.floor(hours / 24) });
}

export function describeProfile(pupils, school, day = null) {
  const answer = value => copy.profile.answers[value] ?? copy.profile.answers.UNKNOWN;
  return {
    school: school.name,
    children: pupils.map((pupil, i) => ({
      ref: pupil.ref,
      name: pupil.name,
      initial: pupil.name.slice(0, 1).toUpperCase(),
      grade: classLabel(pupil.grade),
      hue: hueOf(i),
      rows: [
        { label: fill(copy.profile.lessons, { day: day ? formatDate(day, 'short') : '' }).replace(/ on $/, ''), value: answer(pupil.lessonScheduled) },
        pupil.exam && {
          label: fill(copy.profile.test, { kind: copy.examKinds[pupil.exam.kind] ?? copy.examKinds.fallback, date: formatDate(pupil.exam.originalDate, 'short') }),
          value: answer(pupil.exam.scheduled),
        },
      ].filter(Boolean),
    })),
  };
}

// ---- Calendar: only dates the plan and the notices give. ----
const utc = iso => { const m = ISO_DATE.exec(iso ?? ''); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null; };
const isoOf = date => date.toISOString().slice(0, 10);
const part = (date, options) => new Intl.DateTimeFormat('en-IN', { ...options, timeZone: 'UTC' }).format(date);

// Every dated item: the latest notice, each child's plan day, and a moved test's old and new dates.
// A line with a caution keeps it (mainLine). Undated things (a test with no new date) stay on the card.
export function calendarEvents(plan, views) {
  const events = [];
  if (utc(plan.asOf)) events.push({ iso: plan.asOf, kind: 'notice', ref: null, title: copy.calendar.notice, text: null });
  views.forEach((view, i) => {
    const who = { ref: view.ref, name: view.name, hue: hueOf(i) };
    // How sure the day is comes from the evidence, never from how far away it is (#58).
    const basis = view.conflict || view.facts.some(f => f.conflict) ? copy.calendar.basis.conflict
      : isSettled(view) ? copy.calendar.basis.confirmed : copy.calendar.basis.open;
    events.push({ ...who, iso: plan.day, kind: 'plan', title: `${view.name} · ${view.stamp}`, text: view.reason, settled: isSettled(view), basis });
    const raw = plan.children.find(c => c.ref === view.ref)?.exam;
    const fact = view.facts.find(f => f.key === 'exam');
    if (raw?.state !== 'KNOWN' || raw.value !== 'MOVED' || !utc(raw.newDate) || !fact) return;
    events.push({ ...who, iso: raw.newDate, kind: 'moved', title: `${view.name} · ${fact.label}`, text: mainLine(fact), fact, basis: copy.calendar.basis.confirmed });
    if (utc(raw.originalDate) && raw.originalDate !== raw.newDate) {
      events.push({ ...who, iso: raw.originalDate, kind: 'was', title: `${view.name} · ${fact.label}`, text: fill(copy.calendar.wasDue, { to: formatDate(raw.newDate, 'short') }) });
    }
  });
  const order = { notice: 0, plan: 1, was: 2, moved: 3 };
  return events.sort((a, b) => a.iso.localeCompare(b.iso) || order[a.kind] - order[b.kind]);
}

// The week in order (#58). A day with nothing dated says so in words, grouped with its
// neighbours: Unknown, never "no notice", "closed" or "usual".
function timelineOf(days) {
  const out = [];
  for (const day of days) {
    const last = out[out.length - 1];
    // A day with only a notice or a "was due" line still has no plan for the children.
    if (day.items.length) out.push({ ...day, unknown: false, open: day.items.some(e => e.kind === 'plan' || e.kind === 'moved') ? null : copy.calendar.unknownOne });
    else if (last?.unknown) last.days.push(day);
    else out.push({ unknown: true, days: [day] });
  }
  return out.map(entry => !entry.unknown ? entry : {
    unknown: true,
    iso: entry.days[0].iso,
    when: entry.days[0].when,
    heading: entry.days.map(d => d.heading).join(' · '),
    tag: copy.calendar.unknown,
    text: entry.days.length === 1 ? copy.calendar.unknownOne : copy.calendar.unknownMany,
  });
}

// One week, Monday first. offset 0 is the plan day's week; -1 the week before, and so on.
// ref shows one child's dates (and the notice); null shows everyone's.
export function describeCalendar(plan, views, { offset = 0, ref = null } = {}) {
  const day = utc(plan.day);
  if (!day) return null;
  const events = calendarEvents(plan, views).filter(e => !ref || !e.ref || e.ref === ref);
  const monday = new Date(day);
  monday.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7) + offset * 7);
  const days = Array.from({ length: 7 }, (_, n) => {
    const date = new Date(monday);
    date.setUTCDate(monday.getUTCDate() + n);
    const iso = isoOf(date);
    const items = events.filter(e => e.iso === iso);
    const when = iso < plan.day ? 'past' : iso === plan.day ? 'plan' : 'later';
    return {
      iso, when, items,
      weekday: part(date, { weekday: 'short' }),
      date: part(date, { day: 'numeric' }),
      heading: formatDate(iso, 'short'),
      long: formatDate(iso),
      tag: copy.calendar.when[when],
      marks: items.map(e => e.hue ?? 'ink'),
    };
  });
  const first = utc(days[0].iso);
  const last = utc(days[6].iso);
  const month = d => part(d, { month: 'long', year: 'numeric' });
  return {
    offset,
    label: month(first) === month(last) ? month(first) : `${part(first, { month: 'short' })} – ${part(last, { month: 'short', year: 'numeric' })}`,
    range: fill(copy.calendar.range, { from: formatDate(days[0].iso, 'short'), to: formatDate(days[6].iso, 'short') }),
    days,
    agenda: days.filter(d => d.items.length),
    timeline: timelineOf(days),
    empty: days.some(d => d.items.length) ? null : copy.calendar.empty,
    covers: fill(copy.calendar.covers, { day: formatDate(plan.day, 'short') }),
  };
}

export const familyNames = names;
