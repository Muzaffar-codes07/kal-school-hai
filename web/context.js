// Decision context (#65 #66 #67 #68 #99): every source considered for one child's answer, what it
// said, and whether it sets the answer or only changes what the parent does. Three levels:
// the answer (home.js), a short context line on the card, and "How we decided" (renderContext).
// Only the school's notice, or an official order that disagrees with it, can touch the answer.
// Nothing here is invented: a source that isn't connected says so, and a failed or old feed is
// named as not checked, never as "nothing to report". In the replay every non-school source is
// sample data, and each line says "Sample".
import { context as t } from './copy-context.js';
import { ATTENDS } from './advice.js';
import { fill, formatDate } from './view.js';
import { clock12, schoolClock } from './prepare.js';
import { h } from './dom.js';

const WEATHER = new Set(['fog', 'cold', 'rain']);
const names = list => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')}${t.and}${list.at(-1)}`);
const timeOf = ms => clock12(schoolClock(new Date(ms)).time);

// view: describeChild. state: dayState for this child. advice: describeAdvice for the family (or
// null when there is none, or the plan is old). changes: this child's diff items, if any.
// demo: the replay, whose non-school sources are samples standing in for real feeds.
export function describeContext({ view, state = null, advice = null, final = null, changes = [], asOf = null, stale = false, demo = false }) {
  const signals = [];
  const add = (area, status, finding, effect, extra = {}) => signals.push({ area, label: t.areas[area], status, finding, effect, ...extra });
  const conflict = view.facts.some(f => f.conflict);
  const goes = ATTENDS.has(view.tone) && !view.closed;

  // The school's notice: the only source that sets the answer.
  add('school', stale ? 'outdated' : conflict ? 'disputed' : 'official', view.reason, 'decides', {
    why: stale ? t.schoolStale : conflict ? t.schoolConflict : t.schoolWhy,
    source: asOf ? fill(t.noticeOf, { date: formatDate(asOf, 'short') }) : null,
  });
  // Class and child details from the same notices: tests, requests, restrictions.
  const details = view.facts.filter(f => f.evidence?.length && !['lessons', 'transport'].includes(f.key) && f.state === 'value');
  if (details.length) {
    add('class', 'official', details.map(f => f.text).join(' · '), details.some(f => f.changed || f.caution) ? 'act' : 'none', {
      why: details.map(f => f.caution).filter(Boolean).join(' ') || null,
      short: details.find(f => f.changed)?.text ?? null,
    });
  }
  if (stale) return finish(view, signals, changes, state);

  // Only what applies to this child: the plan's own advice names its children (for), samples don't.
  const items = advice ? [...advice.items, ...advice.more].filter(i => !i.for || i.for.includes(view.ref)) : [];
  const failed = new Set(advice?.failedFor?.[view.ref] ?? advice?.failed ?? []);
  const checked = new Map((advice?.checked ?? []).map(c => [c.source, c.at]));
  const checkedBy = (key, source) => (checked.get(key) ? fill(t.checkedAt, { source, time: clock12(checked.get(key)) }) : source);
  const from = item => [item.source, item.until].filter(Boolean).join(' · ');
  const external = { sample: advice?.sample ?? demo };
  // An order that disagrees with the school holds back every travel prompt, here and on the trip.
  const held = final?.tone === 'conflict';

  // Government and district orders: an official order that disagrees with the school.
  const orders = items.filter(i => i.signal === 'AUTHORITY' || i.issuer === 'districtAdmin' || i.reason === 'schoolsClosed');
  const order = orders.find(i => i.conflict && i.refs.includes(view.ref)) ?? orders[0];
  if (order) {
    const differs = order.conflict && order.refs.includes(view.ref);
    add('directive', 'checked', order.title, differs ? 'decides' : 'none', { ...external, why: differs ? t.directiveConflict : t.notFromSchool, source: from(order), short: differs ? t.topics.schoolsClosed : null });
  } else if (held) add('directive', 'disputed', t.directiveConflict, 'decides', { short: t.topics.schoolsClosed });
  else if (failed.has('district administration')) add('directive', 'outdated', t.failed, null, external);
  else if (checked.has('districtAdmin')) add('directive', 'none', t.directiveNone, 'none', { ...external, source: checkedBy('districtAdmin', 'district administration') });
  else add('directive', 'unavailable', null, null);

  // Weather, air and roads: they change the trip, never whether there is school.
  const topical = (area, match, none, source) => {
    const found = items.filter(match);
    const acts = goes && !held;
    if (found.length) {
      add(area, 'checked', found.map(i => i.title).join(' · '), acts ? 'act' : 'none', {
        ...external, why: acts ? found.flatMap(i => i.actions).filter(Boolean).join(' ') : held ? t.travelHeld : t.homeDay,
        source: found.map(from).join(' · '), short: acts ? t.topics[found[0].reason] ?? found[0].title : null,
      });
    } else if (failed.has(source)) add(area, 'outdated', t.failed, null, external);
    else if (area === 'roads' && held) add(area, 'unavailable', t.travelHeld, null, external);
    else if (none) add(area, 'none', none, 'none', external);
    else add(area, 'unavailable', area === 'air' ? t.airMissing : null, null);
  };
  // Only the sample feeds currently supply proof of a successful empty check.
  topical('weather', i => i.signal === 'WEATHER' || WEATHER.has(i.reason), external.sample && t.weatherNone, 'weather service');
  topical('air', i => i.reason === 'air', null, 'air quality board');
  topical('roads', i => i.reason === 'roadClosed', external.sample && t.roadsNone, 'traffic police');

  // School transport: the notice's own line, unless a later report says otherwise.
  const report = state?.latest?.transport;
  const bus = view.facts.find(f => f.key === 'transport');
  if (report && report.key !== 'disputed' && goes) {
    // A delay reported before the child was reported at school no longer changes anything.
    const over = (state.latest.attendance?.time ?? 0) > report.time || state.latest.journey?.key === 'home';
    add('transport', 'report', report.label, over || held ? 'none' : 'act', { ...external, why: over ? t.transportOver : held ? t.travelHeld : fill(t.transportReport, { source: report.source }), source: timeOf(report.time) });
  } else if (bus?.evidence?.length) add('transport', 'official', bus.text, 'none', { why: bus.note ?? null });
  else add('transport', 'unavailable', null, null);

  // Local news: shown when it matters, and never allowed to change the answer.
  const news = items.filter(i => i.kind === 'news');
  if (news.length) add('news', 'checked', news.map(i => i.title).join(' · '), 'none', { ...external, why: t.newsWhy, source: news.map(from).join(' · ') });
  else if (failed.has('city news desk')) add('news', 'outdated', t.failed, null, external);
  else if (checked.has('cityNews')) add('news', 'none', t.newsNone, 'none', external);
  else add('news', 'unavailable', null, null);

  // Arrival: confirmed only by a report from school, never by the absence of one.
  const seen = state?.latest?.attendance;
  if (seen && seen.key !== 'disputed') add('attendance', 'report', `${seen.label} · ${timeOf(seen.time)}`, 'none', { ...external, why: fill(t.transportReport, { source: seen.source }) });
  else if (state?.phase === 'during') add('attendance', 'unavailable', t.attendancePending, null);
  else if (demo && goes) add('attendance', 'none', t.attendanceNone, 'none', external);
  else add('attendance', 'unavailable', t.attendanceMissing, null);

  add('calendar', 'unavailable', t.calendarMissing, null);
  return finish(view, signals, changes, state, final);
}

function finish(view, signals, changes, state, final) {
  // Changes since the last plan this device saw, or that the notice itself records (a moved test).
  const changed = [...new Set([
    ...changes.map(c => `${c.label}: ${c.to}`),
    ...view.facts.filter(f => f.changed).map(f => `${f.label}: ${[f.text, f.note].filter(Boolean).join('. ')}`),
  ])];
  const uncertain = [...new Set([
    ...view.facts.map(f => f.caution).filter(Boolean),
    ...(view.next ? [view.next] : []),
    ...(final?.tone === 'conflict' ? [t.directiveConflict] : []),
    ...signals.filter(s => s.status === 'outdated').map(s => `${s.label}: ${t.failed}`),
  ])];
  // The card's context line: what the parent should know beyond the answer, two at most.
  const order = ['directive', 'roads', 'weather', 'air'];
  const line = order.map(area => signals.find(s => s.area === area && s.effect && s.short))
    .filter(Boolean).map(s => s.short).slice(0, 2);
  const lineSample = line.length > 0 && signals.some(s => order.includes(s.area) && s.short && s.sample);
  const considered = signals.filter(s => ['official', 'checked', 'none'].includes(s.status) || (s.status === 'report' && s.area !== 'attendance'))
    .filter(s => t.short[s.area]).map(s => t.short[s.area]);
  // The first thing to do, for the widget's note: an action from a source that changes the day.
  const act = ['directive', 'roads', 'weather', 'air', 'transport'].map(area => signals.find(s => s.area === area && s.effect === 'act' && s.why)).find(Boolean);
  return { ref: view.ref, name: view.name, signals, changed, uncertain, line, lineSample, considered: [...new Set(considered)],
    action: act ? { text: act.short ? `${act.short} · ${act.why.split('. ')[0].replace(/\.$/, '')}` : act.why, sample: !!act.sample } : null,
    phase: state?.phase ?? null };
}

const GROUPS = [
  ['decides', s => s.effect === 'decides'],
  ['act', s => s.effect === 'act'],
  ['none', s => s.effect === 'none'],
  ['missing', s => !s.effect],
];

// Level 3: every source, grouped by what it did to the answer, then what changed and what's open.
export function renderContext(ctx) {
  const row = s => h('li', { class: `ctx-row is-${s.status}` },
    h('span', { class: 'ctx-head' }, h('strong', {}, s.label),
      h('span', { class: `ctx-status is-${s.status}` }, t.status[s.status]),
      s.sample && h('span', { class: 'chip is-sample' }, t.sample)),
    s.finding && h('span', { class: 'ctx-finding' }, s.finding),
    s.why && h('span', { class: 'ctx-why' }, s.why),
    s.source && h('span', { class: 'ctx-source' }, s.source));
  const list = (key, lines) => lines.length > 0 && h('section', { class: `ctx-group is-${key}` },
    h('h3', {}, t.groups[key]), h('ul', {}, lines));
  return h('div', { class: 'ctx' },
    h('p', { class: 'ctx-intro' }, t.sheetIntro),
    ...GROUPS.map(([key, match]) => list(key, ctx.signals.filter(match).map(row))),
    list('changed', ctx.changed.map(text => h('li', { class: 'ctx-line' }, text))),
    list('uncertain', ctx.uncertain.map(text => h('li', { class: 'ctx-line' }, text))));
}

// Level 2 on a card: this child's own context line, if any, and the way into "How we decided".
// skip: phrases the family strip already shows for everyone, so no card repeats them.
export function renderContextRow(ctx, open, skip = []) {
  const own = ctx.line.filter(p => !skip.includes(p));
  return h('div', { class: 'kid-context' },
    own.length > 0 && h('p', { class: 'ctx-brief' }, own.join(' · '),
      ctx.lineSample && h('span', { class: 'chip is-sample' }, t.sample)),
    h('button', { type: 'button', class: 'ctx-open', 'aria-label': fill(t.openLabel, { name: ctx.name }), onclick: open },
      h('span', { class: 'ctx-open-label' }, t.open), h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')));
}

// What holds for every child, once, under the cards: the shared context and the sources checked.
export function sharedContext(contexts) {
  const lines = contexts.filter(Boolean).map(c => c.line);
  const shared = lines.length > 1 ? lines[0].filter(p => lines.every(l => l.includes(p))) : [];
  const considered = [...new Set(contexts.filter(Boolean).flatMap(c => c.considered))];
  return { shared, considered, sample: shared.length > 0 && contexts.some(c => c?.lineSample) };
}

export function renderContextStrip({ shared, considered, sample }) {
  if (!shared.length && considered.length < 2) return null;
  return h('div', { class: 'ctx-strip' },
    shared.length > 0 && h('p', { class: 'ctx-brief' }, t.everyone, ' ', h('span', {}, shared.join(' · ')),
      sample && h('span', { class: 'chip is-sample' }, t.sample)),
    considered.length > 1 && h('p', { class: 'ctx-considered' }, fill(t.considered, { list: names(considered) })));
}

// The family's stream (#67): each area heads-up once, naming everyone it affects and what to do.
// An order that differs from the school is left out here: it already leads as "Check school".
// High: something to do before the trip. Low: news and orders that change nothing.
export function headsUps(advice, views, { demo = false, hueOf = () => 'all', held = new Set() } = {}) {
  if (!advice) return [];
  const sample = advice.sample ?? demo;
  const rank = { roadClosed: 62, fog: 60, rain: 60, air: 60, cold: 58 };
  return [...advice.items, ...advice.more].filter(i => !i.conflict).map(item => {
    const trip = item.reason in rank;
    const mine = views.filter(v => !item.for || item.for.includes(v.ref));
    const who = trip ? mine.filter(v => ATTENDS.has(v.tone) && !v.closed && !held.has(v.ref)) : mine;
    if (who.length === 0) return null;
    const one = who.length === 1;
    return {
      kind: 'heads', ref: one ? who[0].ref : null, name: one ? who[0].name : names(who.map(v => v.name)),
      hue: one ? hueOf(views.indexOf(who[0])) : 'all', label: item.title,
      text: trip ? item.actions.join(' ') : item.kind === 'news' ? t.newsWhy : t.notFromSchool,
      source: [item.source, item.until].filter(Boolean).join(' · '), sample,
      priority: trip ? rank[item.reason] : 20, id: item.id,
    };
  }).filter(Boolean).sort((a, b) => b.priority - a.priority);
}

// The widget's one line under a child (#59): what to do or know now, in a few words.
// Before the trip, a disruption to it comes first; after, the change the notice records.
export function widgetNote(kid, view, ctx) {
  const state = kid.state;
  if (!state || state.stale) return null;
  if (state.urgent && state.message) return { text: state.message.replace(/^Sample · /, ''), sample: state.message.startsWith('Sample · ') };
  const change = kid.changes?.[0] && view.facts.find(f => f.label === kid.changes[0].label)?.text;
  const early = !state.phase || state.phase === 'before';
  if (early && ctx?.action && !state.latest?.attendance) return ctx.action;
  if (change) return { text: change, sample: false };
  if (ctx?.action && !state.latest?.attendance && state.phase !== 'after') return ctx.action;
  return null;
}
