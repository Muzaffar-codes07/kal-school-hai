// Check a forwarded notice (#72). The parent picks a forwarded PDF. It is read on this phone
// and never sent: not the file, its name or its text. Its SHA-256 fingerprint is looked up in
// the school's list of published notices, because a name or link alone can't show the file
// wasn't altered. A recognised notice is then compared, clause by clause, with the plan shown.
// A forward never changes the plan, and nothing about it is stored.
// SAMPLE: the list and the comparison stand in for A's until they are published.
import * as copy from './copy.js';
import { fill, formatDate } from './view.js';
import { h, icon } from './dom.js';

const MAX_BYTES = 20 * 1024 * 1024;

const SHA256 = /^[0-9a-f]{64}$/;
export async function fingerprint(buffer) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// What the plan says about one of the forward's clauses for one child. It holds only when the
// plan cites that clause and the topic is settled; it is replaced only when the plan rests,
// settled, on a notice issued later. Notices that disagree stay a disagreement, and anything
// else is open: a different citation alone doesn't show the forward was superseded.
function statusOf(fact, id, notice, index) {
  if (fact?.state === 'CONFLICT') return { status: 'disputed' };
  const cited = fact?.evidence ?? [];
  const settled = fact?.state === 'KNOWN' && fact.applies !== 'UNKNOWN';
  if (!settled || cited.length === 0) return { status: 'open' };
  if (cited.includes(id)) return { status: 'holds' };
  // Replaced only between two real calendar dates: no invalid or missing date decides it.
  if (!calendarDate(notice.issued)) return { status: 'open' };
  const newest = cited.map(c => index.notices.find(n => n.document === docOf(c))?.issued).filter(calendarDate).sort().at(-1);
  return newest && newest > notice.issued ? { status: 'replaced', by: newest } : { status: 'open' };
}

// Academic periods and campus scope come from the reviewed index, never the issue date.
const calendarDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const validPeriod = period => calendarDate(period?.from) && calendarDate(period?.through) && period.from <= period.through;
const docOf = clauseId => String(clauseId).split('-')[0];

// file: { digest, name }. Returns { answer, detail, rows }. answer is a key of copy.forward.answers.
export function checkForward(file, { index, plan, pupils, schoolId, campusId = plan?.campusId ?? index?.campusId, stale = false }) {
  const f = copy.forward;
  const day = plan?.day;
  const short = date => formatDate(date, 'short');
  // " of Tue, 20 Jan", or " (issue date unavailable)" when the reviewed index has no issue date.
  const of = issued => (calendarDate(issued) ? ` of ${short(issued)}` : ` (${f.undated})`);
  const unable = (key, words = {}) => ({ answer: 'unable', detail: fill(f.details[key], words), rows: [] });
  // Stale coverage never says "Already in your plan" or "Not recognised".
  if (stale || !plan) return unable('offline');
  if (!index || !Array.isArray(index.notices) || index.revision !== plan.revision) return unable('noIndex');
  if (typeof file?.digest !== 'string' || !file.digest) return unable('noCrypto');
  // A file is compared only against verified fingerprints. If any notice on the list lacks one,
  // nothing can be said about a match or a mismatch (#96 review).
  if (index.notices.length === 0 || !index.notices.every(n => SHA256.test(n.digest ?? ''))) return unable('noDigests');
  const notice = index.notices.find(n => typeof n.digest === 'string' && n.digest === file.digest);
  if (!notice) {
    const named = index.notices.find(n => n.file && n.file === file.name);
    const detail = [f.details.unknown, named && fill(f.details.altered, { of: of(named.issued) })].filter(Boolean).join(' ');
    return { answer: 'unknown', detail, rows: [] };
  }
  const date = of(notice.issued);
  if (notice.schoolId !== schoolId) return { answer: 'wrong', detail: f.details.wrongCampus, rows: [] };
  if (!campusId || !notice.campusId) return unable('noCampus');
  if (notice.campusId !== campusId) return { answer: 'wrong', detail: f.details.wrongCampus, rows: [] };
  if (!calendarDate(day) || !validPeriod(notice.period)) return unable('noPeriod');
  if (day < notice.period.from || day > notice.period.through) return { answer: 'wrong', detail: fill(f.details.wrongYear, { of: date }), rows: [] };
  const onDay = notice.clauses.filter(([, , from, through]) => from <= day && day <= through);
  if (onDay.length === 0) {
    const from = notice.clauses.map(c => c[2]).sort()[0];
    const through = notice.clauses.map(c => c[3]).sort().at(-1);
    return unable('otherDay', { of: date, dates: from === through ? short(from) : `${short(from)} – ${short(through)}`, day: short(day) });
  }
  // One row per clause and status, naming the children it touches.
  const rows = new Map();
  for (const [id, topic, , , grades] of onDay) {
    for (const pupil of pupils.filter(p => grades.includes(p.grade))) {
      const { status, by = null } = statusOf(plan.children.find(c => c.ref === pupil.ref)?.[topic], id, notice, index);
      const key = `${topic}|${status}|${by}`;
      if (!rows.has(key)) rows.set(key, { topic, status, by, names: [] });
      if (!rows.get(key).names.includes(pupil.name)) rows.get(key).names.push(pupil.name);
    }
  }
  const list = [...rows.values()];
  if (list.length === 0) return { answer: 'none', detail: fill(f.details.none, { of: date, day: short(day) }), rows: [] };
  const has = status => list.some(r => r.status === status);
  const unsettled = has('open') || has('disputed');
  // Only clauses the plan doesn't settle, or where notices disagree: no answer is made up.
  const answer = !has('holds') && !has('replaced') ? 'unable'
    : !unsettled && !has('replaced') ? 'current'
    : !unsettled && !has('holds') ? 'replaced'
    : has('replaced') ? 'partly' : 'partlyOpen';
  // The sentence names only what is there: never a replacement for a clause left open.
  const words = { of: date, day: short(day) };
  const detail = answer === 'current' || answer === 'replaced' ? fill(f.details[answer], words)
    : [fill(answer === 'unable' ? f.details.unsettled : f.details.mixed, words),
      ...['holds', 'replaced', 'disputed', 'open'].filter(s => has(s) && !(answer === 'unable' && s === 'open')).map(s => fill(f.details.parts[s], words))].join(' ');
  return {
    answer,
    detail,
    rows: list.map(r => fill(f.rows[r.status], {
      topic: copy.labels[r.topic] ?? r.topic,
      names: new Intl.ListFormat('en-IN', { type: 'conjunction' }).format(pupils.map(p => p.name).filter(n => r.names.includes(n))),
      date: r.by ? short(r.by) : '',
    })),
  };
}

export function renderForward({ plan, pupils, schoolId, stale, index, site }) {
  const f = copy.forward;
  const status = h('p', { class: 'small', role: 'status' });
  const result = h('div', { class: 'forward-result' });
  const input = h('input', { id: 'forward-file', class: 'visually-hidden', type: 'file', accept: 'application/pdf,.pdf', onchange: async () => {
    const file = input.files?.[0];
    input.value = ''; // nothing about the file stays on the page
    result.replaceChildren();
    if (!file) return;
    if (file.size > MAX_BYTES) { status.textContent = f.tooBig; return; }
    status.textContent = f.checking;
    let digest = null;
    try { digest = globalThis.crypto?.subtle ? await fingerprint(await file.arrayBuffer()) : null; } catch { digest = null; }
    const check = checkForward({ digest, name: file.name }, { index, plan, pupils, schoolId, stale });
    status.textContent = '';
    result.replaceChildren(...[
      h('h3', {}, f.answers[check.answer], ' ', h('span', { class: 'chip is-sample' }, f.sample)),
      h('p', {}, check.detail),
      check.rows.length > 0 && h('ul', { class: 'forward-rows' }, check.rows.map(row => h('li', {}, row))),
      check.answer === 'unknown' && h('p', { class: 'small muted' }, fill(f.privacy, { fp: digest.slice(0, 12), kb: Math.max(1, Math.round(file.size / 1024)) })),
      (check.answer === 'unknown' || check.answer === 'wrong') && site && h('a', { href: site, target: '_blank', rel: 'noopener noreferrer' }, f.website, h('span', { 'aria-hidden': 'true' }, ' ↗')),
      h('p', { class: 'small' }, f.never),
    ].filter(Boolean));
    result.querySelector('h3').tabIndex = -1;
    result.querySelector('h3').focus();
  } });
  // Laid out like "Write to school": a closed section until the parent opens it.
  return h('section', { class: 'drafts forward', 'aria-label': f.heading }, h('details', {},
    h('summary', {}, h('h2', {}, f.heading), h('span', { class: 'muted small' }, f.summary)),
    h('p', { class: 'muted' }, f.intro),
    // The input stays in the page for keyboard and screen readers; the label is the button.
    h('div', { class: 'forward-pick' }, input, h('label', { for: 'forward-file', class: 'btn' }, icon('upload'), f.pick)),
    status,
    result,
    h('p', { class: 'cal-note' }, f.sampleNote)));
}
