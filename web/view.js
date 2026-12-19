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
  const note = child.pickupTime ? fill(copy.pickupAt, { time: child.pickupTime }) : copy.noPickupTime;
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
    facts.push({ key, label: copy.labels[key], evidence: fact.evidence, ...factWords(key, fact, child, pupil) });
  }
  return {
    ref: child.ref,
    name,
    grade: classLabel(pupil.grade),
    tone: action.tone,
    stamp: action.stamp,
    reason: fill(copy.reasons[child.reason] ?? copy.reasons.fallback, { name }),
    next: next ? fill(next, { name }) : null,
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

// ---- v2 layout: widget, tiles, week strip, notices. Still no DOM here. ----

// A child's colour says whose line it is, never what it says (#76).
export const HUES = ['lilac', 'butter', 'mint', 'sky', 'rose'];
export const hueOf = index => HUES[index % HUES.length];

// Tones that settle the day. "check" means the notices leave it open.
const SETTLED = new Set(['go', 'test', 'hybrid']);
export const isSettled = view => SETTLED.has(view.tone);

// The widget: each child's answer and the reason, nothing that needs a caution (#59).
export function describeWidget(plan, views) {
  const header = describeHeader(plan);
  return {
    date: formatDate(plan.day, 'short'),
    basis: ISO_DATE.test(plan.asOf ?? '') ? fill(copy.widget.basis, { asOf: formatDate(plan.asOf, 'short') }) : header.basis,
    openLabel: fill(copy.widget.openLabel, { names: new Intl.ListFormat('en-IN', { type: 'conjunction' }).format(views.map(v => v.name)) }),
    children: views.map((view, i) => ({
      ref: view.ref,
      name: view.name,
      initial: view.name.slice(0, 1).toUpperCase(),
      grade: view.grade,
      stamp: view.stamp,
      settled: isSettled(view),
      line: view.reason,
      hue: hueOf(i),
    })),
  };
}

// The family at a glance: how many children go in, stay hybrid or still need checking.
export function describeTiles(views) {
  const count = test => views.filter(test).length;
  return [
    { key: 'go', label: copy.tiles.go, count: count(v => v.tone === 'go' || v.tone === 'test') },
    { key: 'hybrid', label: copy.tiles.hybrid, count: count(v => v.tone === 'hybrid') },
    { key: 'check', label: copy.tiles.check, count: count(v => !isSettled(v)) },
  ];
}

const isoParts = iso => ISO_DATE.exec(iso ?? '');
const utc = iso => { const m = isoParts(iso); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null; };
const isoOf = date => date.toISOString().slice(0, 10);
const part = (date, options) => new Intl.DateTimeFormat('en-IN', { ...options, timeZone: 'UTC' }).format(date);

// The week around the plan's day, Monday first. Only the plan's day and dates the notices
// give (a moved test) carry marks; every other day stays quiet, because the replay covers one day.
export function describeWeek(plan, views) {
  const day = utc(plan.day);
  if (!day) return null;
  const monday = new Date(day);
  monday.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  const coming = [];
  views.forEach((view, i) => {
    const raw = plan.children.find(c => c.ref === view.ref)?.exam;
    const fact = view.facts.find(f => f.key === 'exam');
    if (raw?.state !== 'KNOWN' || raw.value !== 'MOVED' || !utc(raw.newDate) || !fact) return;
    coming.push({ iso: raw.newDate, when: formatDate(raw.newDate, 'short'), ref: view.ref, name: view.name, hue: hueOf(i), text: mainLine(fact), label: fact.label, fact });
  });
  const days = Array.from({ length: 7 }, (_, n) => {
    const date = new Date(monday);
    date.setUTCDate(monday.getUTCDate() + n);
    const iso = isoOf(date);
    const marks = iso === plan.day
      ? views.map((v, i) => ({ ref: v.ref, hue: hueOf(i) }))
      : coming.filter(c => c.iso === iso).map(c => ({ ref: c.ref, hue: c.hue }));
    return { iso, weekday: part(date, { weekday: 'short' }), date: part(date, { day: 'numeric' }), long: formatDate(iso), plan: iso === plan.day, marks };
  });
  return {
    month: part(day, { month: 'long', year: 'numeric' }),
    days,
    coming: coming.sort((a, b) => a.iso.localeCompare(b.iso)),
    covers: fill(copy.week.covers, { day: formatDate(plan.day, 'short') }),
  };
}

// Every clause the plan cites, once, so the notices list can load them.
export const citedClauses = plan => [...new Set(plan.children.flatMap(child =>
  FACTS.flatMap(key => (Array.isArray(child?.[key]?.evidence) ? child[key].evidence : []))))];

// Evidence records grouped by notice, newest first. Only https links are offered.
export function describeNotices(records) {
  const byDoc = new Map();
  for (const record of records) {
    const key = record.document ?? record.url ?? record.clauseId;
    const entry = byDoc.get(key) ?? { key, issued: record.issued, title: fill(copy.evidence.notice, { date: formatDate(record.issued) }), date: formatDate(record.issued, 'short'), url: isSafeUrl(record.url) ? record.url : null, summaries: [] };
    if (!entry.summaries.includes(record.summary)) entry.summaries.push(record.summary);
    byDoc.set(key, entry);
  }
  return [...byDoc.values()].sort((a, b) => String(b.issued).localeCompare(String(a.issued)));
}
