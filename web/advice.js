// Area heads-ups (#67): beside the school's answer, never mixed into it. Each item comes from
// a fixed code with its issuer, time and expiry, so nothing is free text or guessed. What to
// carry or wear follows only from an issuer's own warning, never from a threshold of ours (#70).
// A disruption shows its source and time, and a delay figure only when that source gives one (#66).
// SAMPLE until #68 fetches real alerts: the section and every item say "Sample".
import { freshness } from './travel.js';
import * as copy from './copy.js';
import { fill } from './view.js';
import { clock12, schoolClock } from './prepare.js';
import { store } from './store.js';
import { h } from './dom.js';

export const MAX_ITEMS = 3;
// 'all', or a list of classes 1–12. Anything else is no scope.
const gradeScope = g => (g === 'all' ? 'all'
  : Array.isArray(g) && g.length > 0 && g.every(n => Number.isInteger(n) && n >= 1 && n <= 12) ? [...new Set(g)].sort((x, y) => x - y) : undefined);
// A child who goes in, or may (a hybrid day): only then does advice for the trip or the campus fit.
export const ATTENDS = new Set(['go', 'test', 'hybrid']);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const validNow = now => now instanceof Date && !Number.isNaN(now.getTime());
const minutes = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const story = text => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// A link only to the source's own site, over https.
function sourceLink(url, hosts) {
  try { const u = new URL(url); return u.protocol === 'https:' && (hosts ?? []).includes(u.hostname) ? u.href : null; } catch { return null; }
}

// News and official feeds (#65). sources: the allow-list, { [issuer]: { kind, ttl, maxAge, hosts, cost?, budgetAlert? } }
// with minutes. Anything else is ignored. A retraction removes its item; the same story twice
// shows once, official first, newest; an item without its own expiry gets its source's. A feed
// that failed, is older than its source allows, or claims a time still to come, is named as not
// checked: never read as "nothing to report". Times are judged on the school's clock whenever
// the plan day is today or ahead; a replay day already past keeps its feeds as they stood.
export function collectFeeds(feeds, { day, now, sources = {} } = {}) {
  const clock = validNow(now) ? schoolClock(now) : null;
  const judged = Boolean(clock) && clock.date <= day; // feeds fetched today, on the clock
  const ahead = judged && clock.date < day; // tonight's look at a later plan day
  const failed = [];
  const checked = []; // { source, at }: feeds read and fresh, so "nothing found" means something
  const items = [];
  for (const feed of Array.isArray(feeds) ? feeds : []) {
    const src = sources[feed?.source];
    if (!src || !copy.advice.issuers[feed.source]) continue;
    // A paid source stays off until a budget alert is recorded for it (#68).
    if (src.cost === 'paid' && src.budgetAlert !== true) continue;
    const age = TIME.test(feed.fetchedAt ?? '') && judged ? minutes(clock.time) - minutes(feed.fetchedAt) : 0;
    const fresh = TIME.test(feed.fetchedAt ?? '') && age >= 0 && age <= src.maxAge;
    if (feed.failed || !fresh || !Array.isArray(feed.items)) { failed.push(copy.advice.issuers[feed.source]); continue; }
    checked.push({ source: feed.source, at: feed.fetchedAt });
    for (const it of feed.items) {
      if (typeof it?.id !== 'string' || !TIME.test(it.at ?? '')) continue;
      if (judged && it.at > clock.time) continue; // not issued yet
      if (ahead && it.date !== day && !it.retracts) continue; // today's news isn't about a later day
      if (typeof it.retracts === 'string') { items.push({ retracts: `${feed.source}:${it.retracts}` }); continue; }
      if (typeof it.headline !== 'string' || !it.headline.trim() || !copy.advice.scopes[it.scope]) continue;
      // Only what holds for the plan day goes on to the same-story check, so another day's copy
      // or an expired one can never stand in for, and hide, a current item (#96 review).
      if (it.date && it.date !== day) continue;
      const until = TIME.test(it.until ?? '') ? it.until : hhmm(Math.min(minutes(it.at) + src.ttl, 23 * 60 + 59));
      if (until <= it.at || (clock && clock.date === day && clock.time >= until)) continue;
      items.push({ ...it, until, grades: gradeScope(it.grades), key: `${feed.source}:${it.id}`, source: feed.source, kind: src.kind, hosts: src.hosts });
    }
  }
  const gone = new Set(items.filter(i => i.retracts).map(i => i.retracts));
  const best = new Map();
  for (const it of items.filter(i => !i.retracts && !gone.has(i.key))) {
    // Two similar headlines for different classes are different stories.
    const key = `${typeof it.story === 'string' ? it.story : `${story(it.headline)}|${it.scope}`}|${it.grades ?? '?'}`;
    const prev = best.get(key);
    const rank = x => (x.kind === 'official' ? 1 : 0);
    if (!prev || rank(it) > rank(prev) || (rank(it) === rank(prev) && it.at > prev.at)) best.set(key, it);
  }
  const alerts = [...best.values()].map(it => ({
    id: it.key,
    issuer: it.source,
    at: it.at,
    until: it.until,
    date: it.date,
    headline: it.headline.replace(/\s+/g, ' ').trim().slice(0, 160),
    kind: it.kind,
    scope: it.scope,
    grades: it.grades,
    url: sourceLink(it.url, it.hosts),
    // Only an official source can set a code, and only this one: schools ordered closed.
    reason: it.kind === 'official' && it.effect === 'schoolsClosed' ? 'schoolsClosed' : null,
  }));
  return { alerts, failed: [...new Set(failed)], checked };
}

// alerts: [{ id, reason, issuer, at, until, date?, delay?, advises? }]. reason and issuer are
// keys of copy.advice; at and until are school times on the plan day (or on `date`).
// feeds and sources: see collectFeeds. Their items join the alerts, with the source's own headline.
// grades: { [ref]: class number }, so an order for some classes names only those children.
export function describeAdvice(alerts, views, { day, now, hidden = [], stale = false, feeds = [], sources = {}, grades = {} } = {}) {
  if (stale || !Array.isArray(alerts)) return null; // an old plan gets no heads-ups beside it
  const t = copy.advice;
  const fed = collectFeeds(feeds, { day, now, sources });
  alerts = [...alerts, ...fed.alerts];
  const going = views.filter(v => ATTENDS.has(v.tone));
  const clock = validNow(now) ? schoolClock(now) : null;
  const conflicts = [];
  const others = [];
  for (const a of alerts) {
    const topic = a?.headline ? { ...t.topics[a.reason], title: a.headline } : t.topics[a?.reason];
    const issuer = t.issuers[a?.issuer];
    // No item without a known source, a time and a later expiry.
    if (!topic || !issuer || !TIME.test(a.at ?? '') || !TIME.test(a.until ?? '') || a.until <= a.at) continue;
    if (a.date && a.date !== day) continue;
    // On the day itself: not issued yet, or expired, on the school's clock. Ahead of the day,
    // only alerts dated for it. A replay day already past keeps them as they stood.
    if (clock && clock.date === day && (a.at > clock.time || clock.time >= a.until)) continue;
    if (clock && clock.date < day && a.date !== day) continue;
    if (topic.campus && going.length === 0) continue; // advice for the trip, with nobody going in
    // A closure order is a conflict only with an explicit class scope, and only for the children
    // going in whose class it covers. Without a scope it stays an unverified heads-up (#96 review).
    const scope = gradeScope(a.grades);
    const covered = topic.conflict && scope ? views.filter(v => scope === 'all' || scope.includes(grades[v.ref])) : [];
    if (topic.conflict && scope && covered.length === 0) continue; // an order for other classes only
    const affected = covered.filter(v => ATTENDS.has(v.tone)); // an agreeing order is a plain heads-up
    const conflict = affected.length > 0;
    if (!conflict && hidden.includes(a.id)) continue; // a conflicting order can't be hidden
    const delay = Number.isInteger(a.delay) && a.delay > 0 && a.delay < 600 ? fill(t.delay, { n: a.delay }) : null;
    const action = conflict
      ? fill(t.conflict, { names: affected.map(v => v.name).join(t.and) })
      : a.headline || topic.conflict ? t.checkSchool : (a.reason === 'air' && a.advises === 'mask' ? topic.mask : topic.action);
    const kind = a.kind ?? sources[a.issuer]?.kind ?? 'official';
    (conflict ? conflicts : others).push({
      id: String(a.id),
      conflict,
      refs: affected.map(v => v.ref), // whose answer it disagrees with
      title: topic.title,
      lines: [delay, action].filter(Boolean),
      source: [fill(t.source, { issuer, time: clock12(a.at) }), t.scopes[a.scope]].filter(Boolean).join(' · '),
      until: fill(t.until, { time: clock12(a.until) }),
      badge: t.badges[kind] ?? t.badges.official,
      url: a.url ?? null,
      // For the decision context (context.js): which source said it, about what, and when.
      issuer: a.issuer, reason: a.reason ?? null, kind, at: a.at, actions: [delay, action].filter(Boolean),
    });
  }
  // The limit never hides a conflicting order: those always show, first.
  const room = Math.max(0, MAX_ITEMS - conflicts.length);
  return { items: [...conflicts, ...others.slice(0, room)], more: others.slice(room), hidden: hidden.length, failed: fed.failed, checked: fed.checked };
}

// The plan's own area advice (contracts/v2, #100), in describeAdvice's shape, so the answer, the
// trip, "How we decided", the widget and the reminders all read this one source. Only what the plan
// carries: no sample fills a gap, and a check the backend couldn't make is named for that child.
const PLAN_ISSUERS = { district: 'districtAdmin', roads: 'trafficPolice' }; // contracts/v2/policy.json
export const carriesAdvice = plan => (plan?.children ?? []).some(c => c && 'advice' in c);
export function adviceFromPlan(plan, views, { stale = false, now = new Date() } = {}) {
  if (stale) return null;
  const t = copy.advice;
  const named = key => t.issuers[PLAN_ISSUERS[key]] ?? String(key);
  const at = iso => schoolClock(new Date(iso));
  const found = new Map();
  const failedFor = Object.create(null);
  for (const view of views) {
    const advice = plan.children.find(c => c.ref === view.ref)?.advice;
    const failed = new Set((Array.isArray(advice?.unavailable) ? advice.unavailable : []).map(named));
    if (!['PARTIAL', 'AVAILABLE', 'CHECK_BOTH_SOURCES'].includes(advice?.status)) {
      failedFor[view.ref] = [...failed];
      continue;
    }
    for (const it of Array.isArray(advice.items) ? advice.items : []) {
      if (!it || typeof it.issuer !== 'string' || !it.issuer.trim()) continue;
      if (it.kind === 'TRAFFIC' && (!advice.showTravel || advice.status === 'CHECK_BOTH_SOURCES')) continue;
      if (typeof it.headline !== 'string' || !it.headline.trim() || freshness(it, now.getTime()) !== 'current') {
        failed.add(named(it.issuer));
        continue;
      }
      const order = it.kind === 'AUTHORITY';
      const key = JSON.stringify([it.kind, it.issuer, it.reference, it.road, it.url, it.headline, it.direction, it.issuedAt, it.expiresAt]);
      const item = found.get(key) ?? {
        id: key, conflict: false, refs: [], for: [], sample: false,
        title: it.headline.replace(/\s+/g, ' ').trim().slice(0, 160),
        source: fill(t.source, { issuer: named(it.issuer), time: clock12(at(it.issuedAt).time) }),
        until: fill(t.until, { time: (at(it.expiresAt).date === plan.day ? '' : `${at(it.expiresAt).date.slice(8)}/${at(it.expiresAt).date.slice(5, 7)} `) + clock12(at(it.expiresAt).time) }),
        badge: it.kind === 'NEWS' ? t.badges.news : t.badges.official, url: /^https:\/\//.test(it.url ?? '') ? it.url : null,
        issuer: PLAN_ISSUERS[it.issuer] ?? it.issuer, reason: order ? null : it.kind === 'TRAFFIC' ? 'roadClosed' : null,
        kind: it.kind === 'NEWS' ? 'news' : 'official', signal: it.kind, at: at(it.issuedAt).time, lines: [], actions: [],
      };
      item.for.push(view.ref);
      // The plan's CHECK_BOTH_SOURCES is the backend's own comparison with this child's school answer.
      if (order && advice.status === 'CHECK_BOTH_SOURCES') { item.conflict = true; item.refs.push(view.ref); }
      found.set(key, item);
    }
    failedFor[view.ref] = [...failed];
  }
  const items = [...found.values()].map(item => {
    const names = views.filter(v => item.refs.includes(v.ref)).map(v => v.name);
    const action = item.conflict ? fill(t.conflict, { names: names.join(t.and) }) : item.reason === 'roadClosed' ? t.topics.roadClosed.action : t.checkSchool;
    return { ...item, lines: [action], actions: [action] };
  }).sort((a, b) => Number(b.conflict) - Number(a.conflict));
  return {
    items, more: [], hidden: 0, sample: false, failedFor,
    failed: [...new Set(Object.values(failedFor).flat())],
    // The contract has no per-provider proof of a successful empty check.
    checked: [],
  };
}

// Hidden ids last for the rest of that day on the school's clock, then come back.
export function hiddenToday(stored, now) {
  if (!validNow(now) || !stored || typeof stored !== 'object' || !Array.isArray(stored.ids)) return [];
  return stored.date === schoolClock(now).date ? stored.ids.filter(id => typeof id === 'string') : [];
}

// The allow-list in words (#68): who may add a heads-up, how fresh it must be, and that a paid
// source stays off until a budget alert is set. Sample sources until a real one is checked.
export function describeSources(sources, t = copy.advice) {
  return Object.entries(sources ?? {}).map(([id, src]) => ({
    name: t.issuers[id] ?? id,
    details: [
      t.sourceKinds[src?.kind] ?? src?.kind,
      Number.isFinite(src?.maxAge) ? fill(t.sourceFresh, { n: src.maxAge }) : null,
      src?.cost === 'paid' && src?.budgetAlert !== true ? t.sourcePaid : null,
    ].filter(Boolean).join(' · '),
  }));
}

function sourceList(sources, t) {
  const rows = describeSources(sources, t);
  if (!rows.length) return null;
  return h('details', { class: 'sources' },
    h('summary', {}, t.sourcesTitle, ' ', h('span', { class: 'chip is-sample' }, t.sample)),
    h('p', { class: 'small muted' }, t.sourcesNote),
    h('ul', { class: 'source-list' }, rows.map(row => h('li', {}, h('strong', {}, row.name), ' · ', row.details))));
}

// The same list as its own fold, for the family stream (#68 with #115).
export function renderSources(sources, t = copy.advice) {
  const el = sourceList(sources, t);
  el?.classList.add('fold');
  return el;
}

export function renderAdvice(alerts, views, { day, now, stale, key, feeds, sources, grades }) {
  const t = copy.advice;
  const section = h('section', { class: 'advice', 'aria-labelledby': 'advice-title' });
  const read = () => hiddenToday(store.get(key), now);
  const save = ids => store.set(key, { date: schoolClock(validNow(now) ? now : new Date()).date, ids });
  let open = false;
  // Each redraw builds a new heading, so focus the one now on screen.
  const redraw = () => { draw(); section.querySelector('h2')?.focus(); };
  const draw = () => {
    const advice = describeAdvice(alerts, views, { day, now, hidden: read(), stale, feeds, sources, grades });
    if (!advice || (!advice.items.length && !advice.more.length && !advice.hidden && !advice.failed.length)) {
      section.hidden = true;
      section.replaceChildren();
      return;
    }
    const heading = h('h2', { id: 'advice-title', tabIndex: -1 }, t.heading, ' ', h('span', { class: 'chip is-sample' }, t.sample));
    const item = a => h('li', { class: a.conflict ? 'advice-item is-conflict' : 'advice-item' },
      h('span', { class: 'advice-badges' }, a.conflict && h('span', { class: 'chip is-alert' }, t.conflictLabel), h('span', { class: 'chip' }, a.badge)),
      h('strong', {}, a.title),
      a.lines.map(line => h('p', {}, line)),
      h('p', { class: 'small muted' }, a.source, ' · ', a.until),
      a.url && h('a', { href: a.url, target: '_blank', rel: 'noopener noreferrer' }, t.open, h('span', { 'aria-hidden': 'true' }, ' ↗')),
      !a.conflict && h('button', {
        type: 'button', class: 'btn small ghost', 'aria-label': fill(t.hideLabel, { title: a.title }),
        onclick: () => { save([...read(), a.id]); redraw(); },
      }, t.hide));
    const shown = open ? [...advice.items, ...advice.more] : advice.items;
    section.hidden = false;
    section.replaceChildren(...[
      heading,
      h('p', { class: 'muted small' }, t.note),
      shown.length > 0 && h('ul', {}, shown.map(item)),
      !open && advice.more.length > 0 && h('button', { type: 'button', class: 'btn small ghost', onclick: () => { open = true; redraw(); } }, fill(t.more, { n: advice.more.length })),
      advice.hidden > 0 && h('p', { class: 'small muted' }, fill(advice.hidden === 1 ? t.hiddenOne : t.hiddenMany, { n: advice.hidden }), ' ',
        h('button', { type: 'button', class: 'btn small ghost', onclick: () => { save([]); redraw(); } }, t.showHidden)),
      advice.failed.length > 0 && h('p', { class: 'small' }, fill(t.failed, { names: advice.failed.join(t.and) })),
      h('p', { class: 'cal-note' }, t.sampleNote),
      sourceList(sources, t),
    ].filter(Boolean));
  };
  draw();
  return section;
}
